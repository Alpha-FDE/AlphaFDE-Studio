/**
 * AlphaFDE Studio — TypeScript Test Suite
 *
 * Runs against a throwaway database in the OS temp directory, so `npm test`
 * never touches the developer's runtime `alphafde.db`. The HTTP section spawns
 * the real entry point (`node dist/server.js`) and asserts that malformed
 * requests are answered rather than crashing the process.
 *
 * Run with: npm test   (builds first via the `pretest` hook)
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// ---------------------------------------------------------------------------
// Isolated runtime environment — must be set before any app module is loaded.
// ---------------------------------------------------------------------------
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "alphafde-test-"));
const TEST_DB = path.join(TMP_ROOT, "test.db");
process.env.DB_PATH = TEST_DB;
process.env.HOST = "127.0.0.1";
delete process.env.PORT;
delete process.env.ALPHAFDE_HOME;

const DIST_DIR = __dirname;
const SERVER_ENTRY = path.join(DIST_DIR, "server.js");
const CLI_ENTRY = path.join(DIST_DIR, "cli.js");

const app = {
  config: () => import("./config"),
  policyRepo: () => import("./repositories/policyRepository"),
  companyRepo: () => import("./repositories/companyRepository"),
  matchRepo: () => import("./repositories/matchRepository"),
  radar: () => import("./services/radarService"),
  dashboard: () => import("./services/dashboardService"),
  matchService: () => import("./services/matchService"),
  sop: () => import("./services/sopStateMachine"),
  engine: () => import("./services/matchingEngine"),
  confirmActions: () => import("./services/confirmActions"),
  benefitFilter: () => import("./services/benefitFilter"),
  errors: () => import("./services/errors")
};

/** Fetch a JSON endpoint and return the parsed envelope. */
async function httpJson(url: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const res = await fetch(url, init);
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

interface RunningServer {
  base: string;
  proc: ChildProcess;
}

/** Start the real server entry point on an ephemeral port and wait for its ready line. */
function spawnServer(dbPath: string): Promise<RunningServer> {
  return new Promise<RunningServer>((resolve, reject) => {
    const proc = spawn(process.execPath, [SERVER_ENTRY], {
      env: { ...process.env, PORT: "0", HOST: "127.0.0.1", DB_PATH: dbPath },
      stdio: ["ignore", "pipe", "pipe"]
    });

    let out = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      proc.kill();
      reject(new Error(`server did not start within 30s:\n${out}`));
    }, 30_000);

    proc.stdout!.on("data", (chunk: Buffer) => {
      out += String(chunk);
      const match = out.match(/本地地址: http:\/\/127\.0\.0\.1:(\d+)\//);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ base: `http://127.0.0.1:${match[1]}`, proc });
      }
    });
    proc.stderr!.on("data", (chunk: Buffer) => {
      out += String(chunk);
    });
    proc.on("exit", code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`server exited with ${code}:\n${out}`));
    });
    proc.on("error", err => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

after(() => {
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. Configuration validation
// ---------------------------------------------------------------------------
describe("config", () => {
  it("defaults PORT to 8766 and accepts an ephemeral port", async () => {
    const { readPort, DEFAULT_PORT } = await app.config();
    assert.equal(readPort(undefined), DEFAULT_PORT);
    assert.equal(readPort(""), DEFAULT_PORT);
    assert.equal(readPort("0"), 0);
    assert.equal(readPort(" 8766 "), 8766);
  });

  it("rejects a non-numeric PORT with an actionable message", async () => {
    const { readPort, ConfigurationError } = await app.config();
    assert.throws(
      () => readPort("abc"),
      (err: unknown) =>
        err instanceof ConfigurationError && /Invalid PORT "abc"/.test((err as Error).message)
    );
    assert.throws(() => readPort("70000"), /between 0 and 65535/);
    assert.throws(() => readPort("-1"), /Invalid PORT/);
  });

  it("rejects an empty HOST", async () => {
    const { readHost } = await app.config();
    const previous = process.env.HOST;
    delete process.env.HOST;
    assert.equal(readHost(undefined), "0.0.0.0", "unset HOST falls back to the documented default");
    process.env.HOST = previous;
    assert.equal(readHost("127.0.0.1"), "127.0.0.1");
    assert.throws(() => readHost("   "), /Invalid HOST/);
  });

  it("rejects a DB_PATH whose directory is missing", async () => {
    const { readDbPath } = await app.config();
    assert.throws(
      () => readDbPath(TMP_ROOT, path.join(TMP_ROOT, "does", "not", "exist", "x.db")),
      /DB_PATH directory does not exist/
    );
    assert.equal(readDbPath(TMP_ROOT, path.join(TMP_ROOT, "ok.db")), path.join(TMP_ROOT, "ok.db"));
  });

  it("locates the project root from the compiled dist directory", async () => {
    const { resolveRepoRoot } = await app.config();
    const root = resolveRepoRoot(DIST_DIR);
    assert.ok(fs.existsSync(path.join(root, "static_db.json")), "root must hold static_db.json");
    assert.ok(fs.existsSync(path.join(root, "src", "db", "schema.sql")), "root must hold schema.sql");
  });
});

// ---------------------------------------------------------------------------
// 2. Repositories — seed integrity, raw fidelity, filters
// ---------------------------------------------------------------------------
describe("repositories", () => {
  it("seeds the database from static_db.json", async () => {
    const { PolicyRepository } = await app.policyRepo();
    const { CompanyRepository } = await app.companyRepo();
    const { MatchRepository } = await app.matchRepo();

    assert.equal(new PolicyRepository().countTotal(), 48);
    assert.equal(new CompanyRepository().countTotal(), 7);
    assert.equal(new MatchRepository().findAll().length, 24);

    const stats = new MatchRepository().getStats();
    assert.equal(stats["符合"], 14);
    assert.equal(stats["待核验"], 10);
  });

  it("applies the urgency and minDaysLeft filters", async () => {
    const { PolicyRepository } = await app.policyRepo();
    const repo = new PolicyRepository();

    // Regression: `urgency` was declared in PolicyFilter but never reached the SQL,
    // so this call used to return all 48 rows.
    const urgent = repo.findAll({ urgency: "urgent" });
    assert.equal(urgent.length, 5, "the seed holds 5 urgent policies");
    assert.ok(urgent.every(p => p.urgency === "urgent"));

    const watch = repo.findAll({ urgency: "watch" });
    assert.equal(watch.length, 8);
    assert.ok(watch.every(p => p.urgency === "watch"));

    // Regression: `minDaysLeft` was likewise ignored.
    const farOut = repo.findAll({ minDaysLeft: 400 });
    assert.ok(farOut.length > 0, "seeded defaults keep a few open-ended windows");
    assert.ok(farOut.length < repo.countTotal(), "minDaysLeft must narrow the result set");
    assert.ok(farOut.every(p => p.days_left >= 400));
  });

  it("excludes expired items unless explicitly requested", async () => {
    const { PolicyRepository } = await app.policyRepo();
    const repo = new PolicyRepository();
    const withoutExpired = repo.findAll();
    const withExpired = repo.findAll({ includeExpired: true });
    assert.ok(withoutExpired.every(p => p.urgency !== "expired"));
    assert.ok(withExpired.length >= withoutExpired.length);
  });

  it("filters radar items by channel", async () => {
    const { PolicyRepository } = await app.policyRepo();
    const government = new PolicyRepository().findAll({ channel: "政府政策" });
    assert.equal(government.length, 14);
    assert.ok(government.every(p => p.channel === "政府政策" || p.track === "政府政策"));
  });

  it("preserves channel-specific source fields through raw_json", async () => {
    const { PolicyRepository } = await app.policyRepo();
    const repo = new PolicyRepository();

    const event = repo.findById("evt_yunqi_2026") as Record<string, any> | null;
    assert.ok(event, "seed policy evt_yunqi_2026 must exist");
    assert.equal(event.channel, "公开活动");
    assert.equal(event.event_start, "2026-09-22", "raw-only field must survive the round trip");
    assert.equal(typeof event.agency, "string");
    assert.equal(typeof event.doc_no, "string");

    const withAmount = repo.findAll().filter(p => (p as Record<string, any>).amount_label);
    assert.equal(withAmount.length, 28, "amount_label lives in raw_json only");
  });

  it("round-trips a policy through insert/findById/delete", async () => {
    const { PolicyRepository } = await app.policyRepo();
    const repo = new PolicyRepository();
    const id = "test_policy_round_trip";

    repo.insert({
      id,
      title: "单元测试政策",
      channel: "园区服务",
      days_left: 12,
      urgency: "urgent",
      benefit: "park",
      helps_park: true,
      helps_enterprise: false,
      value_one_liner: "round trip",
      company_ids: ["corp_opc_1"],
      hard_criteria: ["条件甲"]
    });

    const loaded = repo.findById(id);
    assert.ok(loaded);
    assert.equal(loaded.title, "单元测试政策");
    assert.equal(loaded.days_left, 12);
    assert.equal(loaded.helps_park, true);
    assert.deepEqual(loaded.hard_criteria, ["条件甲"]);
    assert.deepEqual(loaded.company_ids, ["corp_opc_1"]);

    repo.delete(id);
    assert.equal(repo.findById(id), null);
  });

  it("keeps company records intact and counts matches", async () => {
    const { CompanyRepository } = await app.companyRepo();
    const company = new CompanyRepository().findById("corp_opc_1");
    assert.ok(company);
    assert.equal(company.code, "企业甲");
    assert.equal(company.display_name, "云雀工坊");
    assert.equal(company.match_count, 7, "match_count comes from the join");
    assert.ok(company.logo, "logo comes from a normalized column");
    assert.ok((company.service_needs || []).length > 0);
  });
});

// ---------------------------------------------------------------------------
// 3. Services — filters, state machines, error mapping
// ---------------------------------------------------------------------------
describe("services", () => {
  it("serves the radar list with expired accounting and ordering", async () => {
    const { RadarService } = await app.radar();
    const all = RadarService.getRadarPolicies({});
    assert.equal(all.items.length, 48);
    assert.equal(all.skipped_expired, 0, "the demo seed holds no expired entries");

    assert.equal(RadarService.getRadarPolicies({ channel: "政府政策" }).items.length, 14);

    const ranks: Record<string, number> = { urgent: 0, watch: 1, ok: 2, expired: 3 };
    for (let i = 1; i < all.items.length; i += 1) {
      const prev = ranks[all.items[i - 1].urgency] ?? 2;
      const curr = ranks[all.items[i].urgency] ?? 2;
      assert.ok(prev <= curr, "items must stay sorted with urgent first");
    }
  });

  it("applies the documented benefit scope to the radar list", async () => {
    const { RadarService } = await app.radar();

    const parkOnly = RadarService.getRadarPolicies({ benefit: "park" });
    assert.equal(parkOnly.items.length, 46);
    assert.ok(parkOnly.items.every(p => p.helps_park === true));

    const enterpriseOnly = RadarService.getRadarPolicies({ benefit: "enterprise" });
    assert.equal(enterpriseOnly.items.length, 46);
    assert.ok(enterpriseOnly.items.every(p => p.helps_enterprise === true));

    const both = RadarService.getRadarPolicies({ benefit: "both" });
    assert.ok(both.items.length > 0);
    assert.ok(
      both.items.every(p => p.benefit === "both" || (p.helps_park === true && p.helps_enterprise === true)),
      "benefit=both follows the documented predicate: benefit='both' OR both sides served"
    );
  });

  it("evaluates the benefit predicate directly", async () => {
    const { policyMatchesBenefit } = await app.benefitFilter();

    const park = { benefit: "park", helps_park: true, helps_enterprise: false };
    const enterprise = { benefit: "enterprise", helps_park: false, helps_enterprise: true };
    const both = { benefit: "both", helps_park: true, helps_enterprise: true };

    assert.equal(policyMatchesBenefit(park, undefined), true, "no scope means no filter");
    assert.equal(policyMatchesBenefit(park, "park"), true);
    assert.equal(policyMatchesBenefit(park, "enterprise"), false);
    assert.equal(policyMatchesBenefit(enterprise, "park"), false);
    assert.equal(policyMatchesBenefit(both, "both"), true);
    assert.equal(policyMatchesBenefit(park, "both"), false);
    assert.equal(policyMatchesBenefit(null, "park"), false);
    assert.equal(policyMatchesBenefit(null, undefined), true);
    assert.equal(policyMatchesBenefit(park, "unknown-scope"), true, "unknown scopes do not filter");
  });

  it("returns policy bodies and null for unknown ids", async () => {
    const { RadarService } = await app.radar();
    const body = RadarService.getPolicyBody("evt_yunqi_2026");
    assert.ok(body);
    assert.ok(body.body.length > 0);
    assert.ok(body.citation.length > 0);
    assert.equal(RadarService.getPolicyBody("nope"), null);
  });

  it("honours the benefit scope on policy_match_for and the match board", async () => {
    const { MatchingEngine } = await app.engine();
    const { MatchService } = await app.matchService();
    const { PolicyRepository } = await app.policyRepo();
    const { DatabaseConnection } = await import("./db/connection");

    const engine = new MatchingEngine();
    const policyRepo = new PolicyRepository();
    const conn = DatabaseConnection.getInstance();

    // The seeded matches all belong to dual-benefit items, so insert a
    // single-sided policy + match to prove the scope is really applied.
    policyRepo.insert({
      id: "test_scope_policy",
      title: "仅惠企测试项",
      channel: "园区服务",
      days_left: 30,
      urgency: "ok",
      benefit: "enterprise",
      helps_park: false,
      helps_enterprise: true
    });
    conn.execute(
      "INSERT INTO matches (id, company_id, radar_id, state, label, sop_step, sop_status) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ["test_scope_match", "corp_opc_1", "test_scope_policy", "待核验", "初筛", 0, "active"]
    );

    try {
      const unfiltered = engine.getMatchesForRadar("test_scope_policy");
      assert.ok(unfiltered);
      assert.equal(unfiltered.items.length, 1);

      const asPark = engine.getMatchesForRadar("test_scope_policy", "park");
      assert.ok(asPark);
      assert.equal(asPark.items.length, 0, "an enterprise-only item has no park-scoped companies");

      const asEnterprise = engine.getMatchesForRadar("test_scope_policy", "enterprise");
      assert.ok(asEnterprise);
      assert.equal(asEnterprise.items.length, 1);

      const boardAll = MatchService.getMatchBoard({});
      const boardPark = MatchService.getMatchBoard({ benefit: "park" });
      assert.ok(
        boardAll.items.some(m => m.id === "test_scope_match"),
        "the unscoped board includes the new match"
      );
      assert.ok(
        !boardPark.items.some(m => m.id === "test_scope_match"),
        "the park-scoped board excludes an enterprise-only match"
      );
      assert.equal(boardPark.items.length, boardAll.items.length - 1);
    } finally {
      conn.execute("DELETE FROM matches WHERE id = ?", ["test_scope_match"]);
      policyRepo.delete("test_scope_policy");
    }

    assert.equal(engine.getMatchesForRadar("no_such_radar"), null);
  });

  it("maps every documented confirm action to a state and rejects unknown ones", async () => {
    const { CONFIRM_STATE_BY_ACTION, resolveConfirmState } = await app.confirmActions();
    assert.deepEqual(CONFIRM_STATE_BY_ACTION, {
      confirm: "符合",
      reject: "排除",
      escalate: "待审核",
      submit: "待审核",
      return: "待检验"
    });
    const { ValidationError } = await app.errors();
    assert.throws(() => resolveConfirmState("destroy"), ValidationError);
    assert.equal(resolveConfirmState("submit"), "待审核");
  });

  it("records the review outcomes the workspace buttons promise", async () => {
    const { MatchingEngine } = await app.engine();
    const { NotFoundError } = await app.errors();
    const engine = new MatchingEngine();

    // Regression: /api/review used to answer 200 while leaving the state untouched.
    const submit = engine.confirmMatch({
      company_id: "corp_opc_1",
      match_id: "m_opc1_glm_coding",
      action: "submit",
      operator: "OP-TEST"
    });
    assert.equal(submit.state, "待审核", "「已送审 · 进入待审核」must actually change state");

    const returned = engine.confirmMatch({
      company_id: "corp_opc_1",
      match_id: "m_opc1_glm_coding",
      action: "return",
      operator: "OP-TEST"
    });
    assert.equal(returned.state, "待检验");

    const escalated = engine.confirmMatch({
      company_id: "corp_opc_1",
      match_id: "m_opc1_glm_coding",
      action: "escalate",
      operator: "OP-TEST"
    });
    assert.equal(escalated.state, "待审核");

    assert.throws(
      () =>
        engine.confirmMatch({
          company_id: "corp_opc_1",
          match_id: "m_opc1_glm_coding",
          action: "destroy" as any,
          operator: "OP-TEST"
        }),
      /Unsupported confirm action/
    );

    assert.throws(
      () =>
        engine.confirmMatch({
          company_id: "corp_opc_1",
          match_id: "no_such_match",
          action: "confirm",
          operator: "OP-TEST"
        }),
      NotFoundError
    );
  });

  it("advances, clamps and resets SOP transitions", async () => {
    const { SopStateMachine } = await app.sop();
    const { MatchRepository } = await app.matchRepo();
    const { NotFoundError, ValidationError } = await app.errors();
    const machine = new SopStateMachine();
    const matchId = "m_opc_tax_1";

    let step = new MatchRepository().findById(matchId)!.sop_step;
    for (let i = step; i < 4; i += 1) {
      step = machine.transition({ match_id: matchId, action: "next", operator: "OP-TEST" }).current;
    }
    assert.equal(step, 4);

    const terminal = machine.transition({ match_id: matchId, action: "next", operator: "OP-TEST" });
    assert.equal(terminal.current, 4, "the step counter must clamp at 4");
    assert.equal(terminal.sop_status, "passed");

    const reset = machine.transition({ match_id: matchId, action: "reset", operator: "OP-TEST" });
    assert.equal(reset.current, 3);
    assert.equal(reset.sop_status, "active");

    const accepted = machine.transition({ match_id: matchId, action: "accept", operator: "OP-TEST" });
    assert.ok(accepted.current >= 3, "accept never moves the step backwards");

    assert.throws(
      () => machine.transition({ match_id: matchId, action: "explode" as any, operator: "OP-TEST" }),
      ValidationError
    );
    assert.throws(
      () => machine.transition({ match_id: "no_such_match", action: "next", operator: "OP-TEST" }),
      NotFoundError
    );
  });

  it("reflects operator mutations on the dashboard and match board", async () => {
    const { DashboardService } = await app.dashboard();
    const { MatchService } = await app.matchService();
    const { MatchingEngine } = await app.engine();
    const { SopStateMachine } = await app.sop();

    const before = DashboardService.getDashboardData();

    // Regression: confirm/SOP writes used to land in a second, disconnected database.
    new MatchingEngine().confirmMatch({
      company_id: "corp_opc_1",
      match_id: "m_opc1_hightech",
      action: "confirm",
      operator: "OP-TEST"
    });
    const afterConfirm = DashboardService.getDashboardData();
    assert.equal(afterConfirm.stats.in_progress, before.stats.in_progress, "confirming is not a SOP move");
    assert.equal(afterConfirm.funnel[2].count, before.funnel[2].count + 1);

    const machine = new SopStateMachine();
    for (let i = 0; i < 4; i += 1) {
      machine.transition({ match_id: "m_opc1_clinic", action: "next", operator: "OP-TEST" });
    }

    const after = DashboardService.getDashboardData();
    assert.equal(after.stats.passed, before.stats.passed + 1, "a completed SOP must show up as passed");
    assert.equal(after.stats.in_progress, before.stats.in_progress - 1, "in-progress must drop");

    const board = MatchService.getMatchBoard({});
    assert.equal(board.stats["符合"], afterConfirm.funnel[2].count);
    assert.ok(
      board.items.some(m => m.id === "m_opc1_clinic" && m.sop_status === "passed"),
      "the match board must observe the SOP write"
    );
  });
});

// ---------------------------------------------------------------------------
// 4. Generated artifacts
// ---------------------------------------------------------------------------
describe("generated artifacts", () => {
  it("keeps the browser bundle in sync with its TypeScript source", async () => {
    const { resolveRepoRoot } = await app.config();
    const served = path.join(resolveRepoRoot(DIST_DIR), "alpha_db.js");
    const built = path.join(DIST_DIR, "client", "alpha_db.js");

    assert.ok(fs.existsSync(served), "alpha_db.js must be committed for static mode");
    assert.ok(fs.existsSync(built), "dist/client/alpha_db.js must exist after a build");
    assert.equal(
      fs.readFileSync(served, "utf-8"),
      fs.readFileSync(built, "utf-8"),
      "alpha_db.js is stale — run `npm run build` to regenerate it"
    );
  });

  it("keeps the browser bundle free of runtime requires", async () => {
    const { resolveRepoRoot } = await app.config();
    const source = fs.readFileSync(path.join(resolveRepoRoot(DIST_DIR), "alpha_db.js"), "utf-8");
    assert.ok(
      !/\brequire\s*\(/.test(source),
      "alpha_db.js is served as a plain browser script and must not call require()"
    );
  });

  it("mirrors the confirm-action contract in the browser bundle", async () => {
    const { resolveRepoRoot } = await app.config();
    const { CONFIRM_STATE_BY_ACTION } = await app.confirmActions();
    const source = fs.readFileSync(path.join(resolveRepoRoot(DIST_DIR), "alpha_db.js"), "utf-8");

    for (const [action, state] of Object.entries(CONFIRM_STATE_BY_ACTION)) {
      assert.ok(
        new RegExp(`${action}:\\s*"${state}"`).test(source),
        `alpha_db.js must map ${action} -> ${state}; run \`npm run build\``
      );
    }
  });
});

// ---------------------------------------------------------------------------
// 5. HTTP layer — spawned as a real process so a crash is observable
// ---------------------------------------------------------------------------
describe("http", () => {
  const childDb = path.join(TMP_ROOT, "http.db");
  let proc: ChildProcess | null = null;
  let base = "";

  before(async () => {
    const started = await spawnServer(childDb);
    proc = started.proc;
    base = started.base;
  });

  after(() => {
    proc?.kill();
  });

  it("starts on an ephemeral port and reports health", async () => {
    const { status, body } = await httpJson(`${base}/api/health`);
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.records.policies, 48);
    assert.equal(body.records.companies, 7);
    assert.equal(body.records.matches, 24);
  });

  it("answers the documented read endpoints", async () => {
    for (const route of [
      "/api/dashboard",
      "/api/policy_radar",
      "/api/policy_radar?channel=%E6%94%BF%E5%BA%9C%E6%94%BF%E7%AD%96",
      "/api/companies",
      "/api/match_board",
      "/api/match_board?state=%E7%AC%A6%E5%90%88",
      "/api/company_profile?company_id=corp_opc_1",
      "/api/policy_match?company_id=corp_opc_1",
      "/api/policy_match_for?radar_id=rad_hz_chuying",
      "/api/corp_home?company_id=corp_opc_1",
      "/api/policy_body?id=evt_yunqi_2026",
      "/api/media_hotspots"
    ]) {
      assert.equal((await httpJson(base + route)).status, 200, `${route} must return 200`);
    }
  });

  it("requires the documented query parameters", async () => {
    for (const route of [
      "/api/company_profile",
      "/api/policy_match",
      "/api/policy_match_for",
      "/api/corp_home",
      "/api/policy_body"
    ]) {
      assert.equal((await httpJson(base + route)).status, 400, `${route} must require its id`);
    }
    assert.equal((await httpJson(`${base}/api/company_profile?company_id=nope`)).status, 404);
    assert.equal((await httpJson(`${base}/api/policy_match_for?radar_id=nope`)).status, 404);
    assert.equal((await httpJson(`${base}/api/policy_body?id=nope`)).status, 404);
  });

  it("serves static assets and rejects traversal and directories", async () => {
    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get("content-type") || "", /text\/html/);

    const shot = await fetch(`${base}/screenshots/${encodeURIComponent("01_看板总览.png")}`);
    assert.equal(shot.status, 200);
    assert.equal(shot.headers.get("content-type"), "image/png");

    assert.equal(
      (await httpJson(`${base}/screenshots/..%2Fpackage.json`)).status,
      403,
      "encoded traversal must be refused"
    );

    // Regression: reading a directory used to raise an unhandled EISDIR error.
    assert.equal((await httpJson(`${base}/screenshots/`)).status, 404);
    assert.equal((await httpJson(`${base}/logos/`)).status, 404);
    assert.equal((await httpJson(`${base}/nope.png`)).status, 404);
  });

  it("survives a malformed percent-encoded path", async () => {
    // Regression: `GET /%E0%A4%A` used to throw URIError and kill the process.
    const { status, body } = await httpJson(`${base}/%E0%A4%A`);
    assert.equal(status, 400);
    assert.match(body.error, /Malformed request URL/);

    assert.equal((await httpJson(`${base}/api/health`)).status, 200, "still serving after a bad URL");
    assert.equal(proc?.exitCode, null, "the server process must still be alive");
  });

  it("handles CORS preflight and HEAD", async () => {
    const options = await fetch(`${base}/api/health`, { method: "OPTIONS" });
    assert.equal(options.status, 204);
    assert.equal(options.headers.get("access-control-allow-origin"), "*");

    const head = await fetch(`${base}/`, { method: "HEAD" });
    assert.equal(head.status, 200);
  });

  it("rejects malformed bodies and unknown actions with client errors", async () => {
    const json = { "Content-Type": "application/json" };
    const post = (body: string) => httpJson(`${base}/api/sop`, { method: "POST", headers: json, body });

    assert.equal((await post("{ not json")).status, 400);
    assert.equal((await post(JSON.stringify({ match_id: "m_opc1_clinic", action: "explode" }))).status, 400);
    assert.equal((await post(JSON.stringify({ match_id: "no_such_match", action: "next" }))).status, 404);
    assert.equal((await post(JSON.stringify({ action: "next" }))).status, 400, "missing match_id is a bad request");

    const missingField = await httpJson(`${base}/api/remind`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ note: "x" })
    });
    assert.equal(missingField.status, 400);
  });

  it("rejects an oversized body without buffering it", async () => {
    const { status } = await httpJson(`${base}/api/sop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ match_id: "m_opc1_clinic", action: "next", note: "x".repeat(2 * 1024 * 1024) })
    });
    assert.equal(status, 413);
    assert.equal((await httpJson(`${base}/api/health`)).status, 200);
  });

  it("persists an SOP transition so the read APIs observe it", async () => {
    const before = (await httpJson(`${base}/api/dashboard`)).body;

    const { status, body } = await httpJson(`${base}/api/sop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ match_id: "m_opc1_clinic", action: "next", operator: "OP-HTTP" })
    });
    assert.equal(status, 200);
    assert.equal(body.current, 1);

    const after = (await httpJson(`${base}/api/dashboard`)).body;
    assert.equal(after.funnel[3].count, before.funnel[3].count, "step 1 of 4 does not finish the SOP");

    const profile = (await httpJson(`${base}/api/company_profile?company_id=corp_opc_1`)).body;
    const entry = profile.sop.find((s: any) => s.match_id === "m_opc1_clinic");
    assert.equal(entry.current, 1, "the write must be visible through the read API");
  });

  it("confirms a match and surfaces it on the match board", async () => {
    const json = { "Content-Type": "application/json" };
    const before = (await httpJson(`${base}/api/match_board`)).body;

    const { status, body } = await httpJson(`${base}/api/confirm`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ company_id: "corp_opc_1", match_id: "m_opc1_hightech", action: "confirm", operator: "OP-HTTP" })
    });
    assert.equal(status, 200);
    assert.equal(body.state, "符合");

    const after = (await httpJson(`${base}/api/match_board`)).body;
    assert.equal(after.stats["符合"], before.stats["符合"] + 1, "the board must reflect the confirmation");
    assert.ok(after.items.some((m: any) => m.id === "m_opc1_hightech" && m.state === "符合"));
  });

  it("answers 501 for UI-only draft routes instead of a misleading 404", async () => {
    const json = { "Content-Type": "application/json" };
    assert.equal(
      (await httpJson(`${base}/api/radar`, { method: "POST", headers: json, body: JSON.stringify({ title: "x" }) })).status,
      501
    );
    assert.equal(
      (
        await httpJson(`${base}/api/attract/handover`, {
          method: "POST",
          headers: json,
          body: JSON.stringify({ name: "x" })
        })
      ).status,
      501
    );
  });

  it("reports unknown endpoints clearly", async () => {
    const { status, body } = await httpJson(`${base}/api/does_not_exist`);
    assert.equal(status, 404);
    assert.match(body.error, /Endpoint not found/);
  });

  it("exits with a clear message when configuration is invalid", () => {
    const badPort = spawnSync(process.execPath, [SERVER_ENTRY], {
      env: { ...process.env, PORT: "abc", DB_PATH: childDb },
      encoding: "utf-8",
      timeout: 30_000
    });
    assert.equal(badPort.status, 1);
    assert.match(badPort.stderr, /\[ConfigurationError\] Invalid PORT "abc"/);
    assert.ok(!/ERR_SOCKET_BAD_PORT/.test(badPort.stderr), "no raw driver error should surface");

    const badDb = spawnSync(process.execPath, [SERVER_ENTRY], {
      env: { ...process.env, PORT: "0", DB_PATH: path.join(TMP_ROOT, "missing-dir", "x.db") },
      encoding: "utf-8",
      timeout: 30_000
    });
    assert.equal(badDb.status, 1);
    assert.match(badDb.stderr, /DB_PATH directory does not exist/);
  });
});

// ---------------------------------------------------------------------------
// 6. Legacy database upgrade — in-place migration of pre-existing files
// ---------------------------------------------------------------------------
describe("legacy database upgrade", () => {
  /**
   * Schema written by the former `scripts/build_sqlite_db.py`: it kept the whole
   * record in `raw_json` and had no `hard_criteria`, `citation`, `old_step`,
   * `new_step`, `created_at` or `remind_logs`.
   */
  const PYTHON_BUILDER_DDL = `
    CREATE TABLE system_meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE policies (id TEXT PRIMARY KEY, title TEXT, channel TEXT, track TEXT, version TEXT,
      window TEXT, window_kind TEXT, window_start TEXT, window_end TEXT, days_left INTEGER,
      urgency TEXT, benefit TEXT, helps_park INTEGER, helps_enterprise INTEGER,
      value_one_liner TEXT, citation TEXT, company_ids TEXT, auth_status TEXT, raw_json TEXT);
    CREATE TABLE companies (id TEXT PRIMARY KEY, code TEXT, display_name TEXT, alias TEXT,
      direction TEXT, direction_tag TEXT, industry TEXT, size_band TEXT, headcount_range TEXT,
      funding_stage TEXT, address TEXT, contact_lead TEXT, contact_phone TEXT, service_needs TEXT,
      raw_json TEXT);
    CREATE TABLE matches (id TEXT PRIMARY KEY, company_id TEXT, radar_id TEXT, state TEXT, label TEXT,
      gap TEXT, sop_step INTEGER, sop_status TEXT, primary_action TEXT, draft TEXT, raw_json TEXT,
      FOREIGN KEY (company_id) REFERENCES companies(id),
      FOREIGN KEY (radar_id) REFERENCES policies(id));
    CREATE TABLE sop_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, match_id TEXT,
      company_id TEXT, action TEXT, operator TEXT, note TEXT);
    CREATE TABLE confirm_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, company_id TEXT,
      match_id TEXT, action TEXT, operator TEXT, draft TEXT);
  `;

  const SCHEMA_SQL_PATH = path.join(DIST_DIR, "..", "src", "db", "schema.sql");

  /** The previous TypeScript schema, reconstructed by stripping the raw_json columns. */
  function preRawJsonSchema(): string {
    return fs
      .readFileSync(SCHEMA_SQL_PATH, "utf-8")
      .split("\n")
      .filter(line => !/raw_json TEXT/.test(line))
      .filter(line => !/Full source record as published/.test(line))
      .filter(line => !/\(agency, amount_label, event dates/.test(line))
      .join("\n");
  }

  function createLegacyDb(file: string, ddl: string, rows: Array<[string, any[]]>): string {
    const db = new DatabaseSync(file);
    try {
      db.exec(ddl);
      for (const [sql, params] of rows) db.prepare(sql).run(...params);
    } finally {
      db.close();
    }
    return file;
  }

  it("upgrades a database created before raw_json existed", async () => {
    const dbFile = createLegacyDb(path.join(TMP_ROOT, "legacy-pre-raw.db"), preRawJsonSchema(), [
      [
        "INSERT INTO policies (id, title, channel, days_left, urgency, benefit, helps_park, helps_enterprise) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ["legacy_p", "旧库政策", "园区服务", 30, "ok", "park", 1, 0]
      ],
      ["INSERT INTO companies (id, code, direction) VALUES (?, ?, ?)", ["legacy_c", "旧企业", "智能工具"]],
      [
        "INSERT INTO matches (id, company_id, radar_id, state, label, sop_step, sop_status) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ["legacy_m", "legacy_c", "legacy_p", "待核验", "初筛", 0, "active"]
      ]
    ]);

    const { base, proc } = await spawnServer(dbFile);
    try {
      const health = await httpJson(`${base}/api/health`);
      assert.equal(health.status, 200);
      assert.equal(health.body.records.policies, 1);
      assert.equal(health.body.records.companies, 1);
      assert.equal(health.body.records.matches, 1);

      // Regression: this used to answer 500 `no such column: raw_json`.
      const board = await httpJson(`${base}/api/match_board`);
      assert.equal(board.status, 200, JSON.stringify(board.body));
      assert.equal(board.body.stats["待核验"], 1);
      assert.equal(board.body.items[0].company_name, "旧企业");

      assert.equal((await httpJson(`${base}/api/policy_radar`)).status, 200);
      assert.equal((await httpJson(`${base}/api/companies`)).status, 200);
      assert.equal((await httpJson(`${base}/api/dashboard`)).status, 200);
    } finally {
      proc.kill();
    }
  });

  it("upgrades a database created by the former Python builder", async () => {
    const dbFile = createLegacyDb(path.join(TMP_ROOT, "legacy-python.db"), PYTHON_BUILDER_DDL, [
      ["INSERT INTO system_meta VALUES (?, ?)", ["product", "legacy"]],
      [
        "INSERT INTO policies (id, title, channel, days_left, urgency, benefit, helps_park, helps_enterprise, raw_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          "legacy_p",
          "旧库政策",
          "政府政策",
          30,
          "urgent",
          "both",
          1,
          1,
          JSON.stringify({
            id: "legacy_p",
            title: "旧库政策",
            channel: "政府政策",
            days_left: 30,
            urgency: "urgent",
            benefit: "both",
            helps_park: true,
            helps_enterprise: true,
            agency: "旧发文机关",
            event_start: "2020-01-01"
          })
        ]
      ],
      [
        "INSERT INTO companies (id, code, direction, raw_json) VALUES (?, ?, ?, ?)",
        ["legacy_c", "旧企业", "智能工具", JSON.stringify({ id: "legacy_c", code: "旧企业", direction: "智能工具" })]
      ],
      [
        "INSERT INTO matches (id, company_id, radar_id, state, label, sop_step, sop_status, raw_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ["legacy_m", "legacy_c", "legacy_p", "待核验", "初筛", 0, "active", JSON.stringify({ id: "legacy_m" })]
      ]
    ]);

    const { base, proc } = await spawnServer(dbFile);
    try {
      assert.equal((await httpJson(`${base}/api/health`)).status, 200);

      const radar = await httpJson(`${base}/api/policy_radar`);
      assert.equal(radar.status, 200);
      const item = radar.body.items.find((p: any) => p.id === "legacy_p");
      assert.ok(item, "the legacy policy must be listed");
      assert.equal(item.agency, "旧发文机关", "raw_json fields must survive the upgrade");

      // Regression: these writes failed because the legacy log tables lack
      // old_step, new_step and created_at.
      const sop = await httpJson(`${base}/api/sop`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ match_id: "legacy_m", action: "next", operator: "OP-LEGACY" })
      });
      assert.equal(sop.status, 200, JSON.stringify(sop.body));
      assert.equal(sop.body.current, 1);

      const confirm = await httpJson(`${base}/api/confirm`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          company_id: "legacy_c",
          match_id: "legacy_m",
          action: "confirm",
          operator: "OP-LEGACY"
        })
      });
      assert.equal(confirm.status, 200, JSON.stringify(confirm.body));

      // `remind_logs` does not exist in the legacy file at all.
      const remind = await httpJson(`${base}/api/remind`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ company_id: "legacy_c", channel: "sms", operator: "OP-LEGACY" })
      });
      assert.equal(remind.status, 200, JSON.stringify(remind.body));

      const dashboard = await httpJson(`${base}/api/dashboard`);
      assert.equal(dashboard.body.funnel[2].count, 1, "the confirmed match must reach the dashboard");
    } finally {
      proc.kill();
    }
  });
});

// ---------------------------------------------------------------------------
// 7. CLI — including the db:reset safety guard
// ---------------------------------------------------------------------------
describe("cli", () => {
  const runCli = (args: string[], dbPath: string) =>
    spawnSync(process.execPath, [CLI_ENTRY, ...args], {
      env: { ...process.env, DB_PATH: dbPath },
      encoding: "utf-8",
      timeout: 30_000
    });

  it("rebuilds the runtime database from the seed", () => {
    const fresh = path.join(TMP_ROOT, "cli-reset.db");
    const res = runCli(["db:reset"], fresh);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /已从 static_db.json 重建/);
    assert.ok(fs.existsSync(fresh));
  });

  it("refuses to discard operator audit rows without --force", () => {
    // The main test database holds SOP and confirm rows written by earlier tests.
    const res = runCli(["db:reset"], TEST_DB);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /operator audit rows/);
    assert.match(res.stderr, /db:reset --force/);
    assert.ok(fs.existsSync(TEST_DB), "the database must not be deleted");
  });

  it("prints usage for an unknown command", () => {
    const res = runCli(["nonsense"], TEST_DB);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /db:reset/);
  });

  it("reports statistics from the live database", () => {
    const res = runCli(["stats"], TEST_DB);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /总在园企业: 7/);
  });

  it("exits non-zero with a clear message for an unknown company", () => {
    const res = runCli(["match", "corp_does_not_exist"], TEST_DB);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /企业不存在/);
  });
});
