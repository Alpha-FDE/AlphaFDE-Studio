/**
 * AlphaFDE Studio — Production TypeScript HTTP Server
 *
 * A native Node HTTP server with no web framework. Request handling is
 * defensive: malformed URLs, oversized bodies and missing files all resolve to
 * a documented status code instead of terminating the process.
 */
import * as http from "node:http";
import * as fs from "node:fs";
import * as path from "node:path";

import { ConfigurationError, RuntimeConfig, formatStartupError, loadConfig } from "./config";
import { AppError, ValidationError } from "./services/errors";
import { PolicyRepository } from "./repositories/policyRepository";
import { CompanyRepository } from "./repositories/companyRepository";
import { MatchRepository } from "./repositories/matchRepository";
import { AuditRepository } from "./repositories/auditRepository";
import { RadarService } from "./services/radarService";
import { MatchService } from "./services/matchService";
import { DashboardService } from "./services/dashboardService";
import { SopStateMachine } from "./services/sopStateMachine";
import { MatchingEngine } from "./services/matchingEngine";

/** Largest accepted JSON request body. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Reject requests that take longer than this to arrive (slow-loris guard). */
const REQUEST_TIMEOUT_MS = 30_000;
const HEADERS_TIMEOUT_MS = 15_000;
const KEEP_ALIVE_TIMEOUT_MS = 5_000;

/** Endpoints the workspace UI drafts but this runtime does not persist. */
const NOT_IMPLEMENTED_ROUTES = new Set(["/api/radar", "/api/attract/handover"]);

/** Fail fast on bad configuration: a clear message, not a driver stack trace. */
function loadConfigOrExit(): RuntimeConfig {
  try {
    return loadConfig();
  } catch (err) {
    console.error(formatStartupError(err));
    if (err instanceof ConfigurationError) process.exit(1);
    throw err;
  }
}

const config = loadConfigOrExit();
const ROOT = config.root;
const PORT = config.port;
const HOST = config.host;

const policyRepo = new PolicyRepository();
const companyRepo = new CompanyRepository();
const matchRepo = new MatchRepository();
const auditRepo = new AuditRepository();
const sopMachine = new SopStateMachine();
const matchingEngine = new MatchingEngine();

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Studio-Token");
}

function sendJson(res: http.ServerResponse, statusCode: number, data: any): void {
  setCorsHeaders(res);
  const payload = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload)
  });
  res.end(payload);
}

function sendText(res: http.ServerResponse, statusCode: number, body: string): void {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

/**
 * Serve a file from disk. Directories and missing paths return 404, and a read
 * failure after the headers are sent destroys the response instead of raising
 * an unhandled stream error.
 */
function sendFile(res: http.ServerResponse, filePath: string, contentType: string): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return sendText(res, 404, "Not Found");
  }
  if (!stat.isFile()) {
    return sendText(res, 404, "Not Found");
  }

  setCorsHeaders(res);
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": String(stat.size)
  });

  const stream = fs.createReadStream(filePath);
  stream.on("error", err => {
    console.error(`[StaticError] ${filePath}: ${err.message}`);
    res.destroy();
  });
  stream.pipe(res);
}

/**
 * Read and parse a JSON request body under a hard size cap.
 * Rejects with an `AppError` (400 for malformed JSON, 413 for oversized bodies).
 */
function readJsonBody<T = any>(req: http.IncomingMessage): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const declaredLength = Number(req.headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      req.resume();
      reject(new AppError(413, `Request body exceeds ${MAX_BODY_BYTES} bytes`));
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        settle(() => reject(new AppError(413, `Request body exceeds ${MAX_BODY_BYTES} bytes`)));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () =>
      settle(() => {
        const raw = Buffer.concat(chunks).toString("utf-8").trim();
        if (!raw) {
          resolve({} as T);
          return;
        }
        try {
          resolve(JSON.parse(raw) as T);
        } catch {
          reject(new ValidationError("Invalid JSON body"));
        }
      })
    );

    req.on("error", err => settle(() => reject(err)));
    req.on("aborted", () => settle(() => reject(new ValidationError("Request aborted"))));
  });
}

function requireStringField(body: any, field: string): string {
  const value = body?.[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`Missing or empty required field: ${field}`);
  }
  return value.trim();
}

const server = http.createServer(async (req, res) => {
  let pathname = "/";
  let query: Record<string, string> = {};

  // URL parsing and percent-decoding must not be able to terminate the process:
  // a request such as `GET /%E0%A4%A` is malformed UTF-8, not a crash.
  try {
    const parsedUrl = new URL(req.url || "/", "http://localhost");
    pathname = decodeURIComponent(parsedUrl.pathname);
    query = Object.fromEntries(parsedUrl.searchParams.entries());
  } catch {
    return sendJson(res, 400, { error: "Malformed request URL" });
  }

  const method = req.method?.toUpperCase() || "GET";

  if (method === "OPTIONS") {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // 1. Static Files
    if (pathname === "/" || pathname === "/index.html") {
      return sendFile(res, path.join(ROOT, "index.html"), "text/html; charset=utf-8");
    }
    if (pathname === "/skills.md") {
      return sendFile(res, path.join(ROOT, "skills.md"), "text/markdown; charset=utf-8");
    }
    if (pathname === "/static_db.js") {
      return sendFile(res, path.join(ROOT, "static_db.js"), "application/javascript; charset=utf-8");
    }
    if (pathname === "/static_db.json") {
      return sendFile(res, path.join(ROOT, "static_db.json"), "application/json; charset=utf-8");
    }
    if (pathname === "/alpha_db.js") {
      return sendFile(res, path.join(ROOT, "alpha_db.js"), "application/javascript; charset=utf-8");
    }
    if (pathname === "/README.md") {
      return sendFile(res, path.join(ROOT, "README.md"), "text/markdown; charset=utf-8");
    }
    if (pathname === "/LICENSE") {
      return sendFile(res, path.join(ROOT, "LICENSE"), "text/plain; charset=utf-8");
    }

    if (pathname.startsWith("/screenshots/") || pathname.startsWith("/logos/")) {
      const isScreenshots = pathname.startsWith("/screenshots/");
      const subPath = isScreenshots ? pathname.slice(13) : pathname.slice(7);
      const targetDir = isScreenshots ? "screenshots" : "logos";
      const targetRoot = path.resolve(ROOT, targetDir);
      const fullPath = path.resolve(targetRoot, subPath);

      // Reject path traversal: the resolved file must stay inside the asset root.
      if (fullPath !== targetRoot && !fullPath.startsWith(targetRoot + path.sep)) {
        return sendText(res, 403, "Forbidden");
      }

      const ext = path.extname(fullPath).toLowerCase();
      const mimeTypes: Record<string, string> = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".svg": "image/svg+xml",
        ".webp": "image/webp",
        ".ico": "image/x-icon"
      };
      // Directory listings are not served; sendFile answers 404 for them.
      return sendFile(res, fullPath, mimeTypes[ext] || "application/octet-stream");
    }

    // 2. API Endpoints
    if (pathname === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        name: "云谷企服雷达智能匹配系统",
        product: "云谷企服雷达智能匹配系统",
        engine: "TypeScript Node.js SQLite Engine",
        host: HOST,
        port: PORT,
        records: {
          policies: policyRepo.countTotal(),
          companies: companyRepo.countTotal(),
          matches: matchRepo.findAll().length
        }
      });
    }

    if (pathname === "/api/dashboard") {
      return sendJson(res, 200, DashboardService.getDashboardData());
    }

    if (pathname === "/api/policy_radar") {
      const resp = RadarService.getRadarPolicies({
        channel: query.channel as string,
        benefit: query.benefit as string,
        include_expired: query.include_expired as string
      });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/company_profile") {
      const cid = query.company_id as string;
      if (!cid) return sendJson(res, 400, { error: "Missing required query parameter: company_id" });
      const resp = matchingEngine.getCompanyProfile(cid);
      if (!resp) return sendJson(res, 404, { error: "Company not found" });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/policy_match") {
      const cid = query.company_id as string;
      if (!cid) return sendJson(res, 400, { error: "Missing required query parameter: company_id" });
      const resp = matchingEngine.getMatchesForCompany(cid);
      if (!resp) return sendJson(res, 404, { error: "Company not found" });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/policy_match_for") {
      const rid = query.radar_id as string;
      if (!rid) return sendJson(res, 400, { error: "Missing required query parameter: radar_id" });
      const resp = matchingEngine.getMatchesForRadar(rid, query.benefit as string);
      if (!resp) return sendJson(res, 404, { error: "Radar item not found" });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/companies") {
      const resp = MatchService.getCompanies({
        size_band: query.size_band as string,
        direction: query.direction as string
      });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/corp_home") {
      const cid = query.company_id as string;
      if (!cid) return sendJson(res, 400, { error: "Missing required query parameter: company_id" });
      const resp = matchingEngine.getCorpHome(cid);
      if (!resp) return sendJson(res, 404, { error: "Company not found" });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/match_board") {
      const resp = MatchService.getMatchBoard({
        state: query.state as string,
        benefit: query.benefit as string
      });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/policy_body") {
      const rid = query.id as string;
      if (!rid) return sendJson(res, 400, { error: "Missing required query parameter: id" });
      const resp = RadarService.getPolicyBody(rid);
      if (!resp) return sendJson(res, 404, { error: "Policy not found" });
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/media_hotspots" || pathname === "/api/media_hot") {
      // Offline demo payload. No external media API is called from this build.
      return sendJson(res, 200, {
        meta: {
          product: "云谷企服雷达",
          source: "demo",
          allnet_configured: false,
          allnet_notice: "未接入：本仓库为离线演示数据",
          tikhub_notice: "未接入：本仓库为离线演示数据",
          sources: [
            { name: "Allnet", ok: false, detail: "未接入（演示数据）" },
            { name: "TikHub", ok: false, detail: "未接入（演示数据）" }
          ]
        },
        items: [
          {
            id: "demo_media_zj_digital",
            title: "2026 浙江省数字经济创新提质一号工程深入推进",
            source: "浙江经信",
            media_type: "article",
            published_at: "2026-12-01",
            is_sample: true,
            summary: "演示条目：用于展示媒体热点面板的排布，非实时抓取结果。"
          },
          {
            id: "demo_media_xihu_compute",
            title: "西湖区发放首批普惠算力券，最高支持 30 万元",
            source: "西湖科技",
            media_type: "article",
            published_at: "2026-11-30",
            is_sample: true,
            summary: "演示条目：用于展示媒体热点面板的排布，非实时抓取结果。"
          },
          {
            id: "demo_media_opc_pilot",
            title: "一人公司（OPC）扶持创新载体落地首批试点名单发布",
            source: "创投观察",
            media_type: "article",
            published_at: "2026-11-28",
            is_sample: true,
            summary: "演示条目：用于展示媒体热点面板的排布，非实时抓取结果。"
          }
        ]
      });
    }

    // Mutations (POST)
    if (pathname === "/api/sop" && method === "POST") {
      const body = await readJsonBody(req);
      requireStringField(body, "match_id");
      const resp = sopMachine.transition(body);
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/confirm" && method === "POST") {
      const body = await readJsonBody(req);
      requireStringField(body, "company_id");
      requireStringField(body, "match_id");
      const resp = matchingEngine.confirmMatch(body);
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/review" && method === "POST") {
      const body = await readJsonBody(req);
      requireStringField(body, "company_id");
      requireStringField(body, "match_id");
      const resp = matchingEngine.confirmMatch(body);
      return sendJson(res, 200, resp);
    }

    if (pathname === "/api/remind" && method === "POST") {
      const body = await readJsonBody(req);
      const companyId = requireStringField(body, "company_id");
      auditRepo.recordRemind(companyId, body.channel, body.operator, body.note);
      return sendJson(res, 200, { ok: true, notice: "演示通道 · 不发公网", recorded: true });
    }

    // Routes the workspace UI drafts locally but this runtime does not persist.
    if (NOT_IMPLEMENTED_ROUTES.has(pathname)) {
      return sendJson(res, 501, {
        error: `Not implemented: ${method} ${pathname}`,
        detail:
          "This action is a workspace draft and is not persisted by the server runtime. See the API table in README.md."
      });
    }

    // Fallback 404
    sendJson(res, 404, { error: `Endpoint not found: ${pathname}` });
  } catch (err: any) {
    if (err instanceof AppError) {
      return sendJson(res, err.statusCode, { error: err.message });
    }
    console.error("[ServerError]", err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || "Internal Server Error" });
    } else {
      res.destroy();
    }
  }
});

// A malformed request line or header must not surface as an unhandled error.
server.on("clientError", (err: NodeJS.ErrnoException, socket) => {
  if (!socket.writable) return;
  const status = err.code === "HPE_HEADER_OVERFLOW" ? 431 : 400;
  socket.end(
    `HTTP/1.1 ${status} ${status === 431 ? "Request Header Fields Too Large" : "Bad Request"}\r\nConnection: close\r\n\r\n`
  );
});

server.requestTimeout = REQUEST_TIMEOUT_MS;
server.headersTimeout = HEADERS_TIMEOUT_MS;
server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;

server.listen(PORT, HOST, () => {
  const shownPort = (server.address() as { port?: number } | null)?.port ?? PORT;
  console.log(`📡 [TypeScript] 云谷企服雷达智能匹配系统 监听 http://${HOST}:${shownPort}/`);
  console.log(`   本地地址: http://127.0.0.1:${shownPort}/`);
  console.log(`   数据库: ${config.dbPath}`);
});

export default server;
