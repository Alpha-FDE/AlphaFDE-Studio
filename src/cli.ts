#!/usr/bin/env node
/**
 * AlphaFDE Studio — TypeScript CLI Tool
 *
 * Operational entry points that share the server's database layer:
 *   node dist/cli.js list [channel]     radar inventory
 *   node dist/cli.js companies          company ledger
 *   node dist/cli.js match <company_id> matches and SOP state for one company
 *   node dist/cli.js stats              dashboard statistics
 *   node dist/cli.js db:reset [--force] rebuild the runtime database from the seed
 */
import * as fs from "node:fs";

import { ConfigurationError, formatStartupError, loadConfig } from "./config";
import { DatabaseConnection } from "./db/connection";
import { PolicyRepository } from "./repositories/policyRepository";
import { CompanyRepository } from "./repositories/companyRepository";
import { MatchingEngine } from "./services/matchingEngine";
import { DashboardService } from "./services/dashboardService";

const args = process.argv.slice(2);
const command = args[0] || "help";

const HELP = `
AlphaFDE Studio TypeScript CLI
使用方式:
  node dist/cli.js list [channel]       查看政策雷达清单
  node dist/cli.js companies            查看在园企业底账
  node dist/cli.js match <company_id>   查看指定企业政策匹配与SOP
  node dist/cli.js stats                查看全景运营统计
  node dist/cli.js db:reset [--force]   从 static_db.json 重建运行库（会清空审计日志）
`;

/**
 * Rebuild the runtime SQLite database from the shipped seed.
 *
 * Replaces the former `scripts/build_sqlite_db.py`, which wrote a schema the
 * TypeScript server cannot read. Refuses to discard operator audit history
 * unless `--force` is given.
 */
function resetDatabase(): void {
  const config = loadConfig();
  const dbPath = config.dbPath;

  if (fs.existsSync(dbPath)) {
    if (fs.statSync(dbPath).isDirectory()) {
      throw new ConfigurationError(`Refusing to reset: ${dbPath} is a directory.`);
    }

    const existing = DatabaseConnection.getInstance();
    const auditRows =
      (existing.queryOne<{ cnt: number }>("SELECT count(*) AS cnt FROM sop_logs")?.cnt ?? 0) +
      (existing.queryOne<{ cnt: number }>("SELECT count(*) AS cnt FROM confirm_logs")?.cnt ?? 0) +
      (existing.queryOne<{ cnt: number }>("SELECT count(*) AS cnt FROM remind_logs")?.cnt ?? 0);
    DatabaseConnection.resetInstance();

    if (auditRows > 0 && !args.includes("--force")) {
      throw new ConfigurationError(
        `${dbPath} holds ${auditRows} operator audit rows. ` +
          `Re-run with "db:reset --force" to discard them, or back the file up first.`
      );
    }

    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
    console.log(`已删除运行库: ${dbPath}`);
  }

  const recreated = DatabaseConnection.getInstance();
  const policies = recreated.queryOne<{ cnt: number }>("SELECT count(*) AS cnt FROM policies")?.cnt ?? 0;
  const companies = recreated.queryOne<{ cnt: number }>("SELECT count(*) AS cnt FROM companies")?.cnt ?? 0;
  const matches = recreated.queryOne<{ cnt: number }>("SELECT count(*) AS cnt FROM matches")?.cnt ?? 0;
  console.log(`已从 static_db.json 重建: 政策 ${policies} 条 / 企业 ${companies} 家 / 匹配 ${matches} 条`);
}

function main(): void {
  switch (command) {
    case "list": {
      const policyRepo = new PolicyRepository();
      const channel = args[1];
      const policies = policyRepo.findAll({ channel });
      console.log(`\n=== 政策雷达列表 (共 ${policies.length} 条) ===`);
      for (const p of policies) {
        console.log(`[${p.urgency}] ${p.title} (剩余 ${p.days_left} 天, 适企: ${p.company_ids?.length || 0} 家)`);
      }
      break;
    }

    case "companies": {
      const companyRepo = new CompanyRepository();
      const comps = companyRepo.findAll();
      console.log(`\n=== 在园企业底账 (共 ${comps.length} 家) ===`);
      for (const c of comps) {
        console.log(`- [${c.code}] ${c.display_name} (${c.direction}) - 诉求: ${c.service_needs.join(", ")}`);
      }
      break;
    }

    case "match": {
      const matchingEngine = new MatchingEngine();
      const cid = args[1] || "corp_opc_1";
      const res = matchingEngine.getMatchesForCompany(cid);
      if (!res) {
        console.error(`企业不存在: ${cid}`);
        process.exitCode = 1;
        return;
      }
      console.log(`\n=== 企业匹配结果: ${res.company.display_name} (${res.company.code}) ===`);
      for (const m of res.matches) {
        console.log(`- [${m.state}] ${m.radar?.title || m.label} | SOP当前: ${m.sop_step} 步 (${m.primary_action})`);
      }
      break;
    }

    case "stats": {
      const stats = DashboardService.getDashboardData();
      console.log("\n=== 运营看板实时统计 ===");
      console.log(`总在园企业: ${stats.total_companies}`);
      console.log(`总现行政策: ${stats.total_policies}`);
      console.log(`待办推进中: ${stats.stats.in_progress}`);
      console.log(`已办结通过: ${stats.stats.passed}`);
      console.log(`紧急倒计时: ${stats.stats.urgent}`);
      break;
    }

    case "db:reset":
      resetDatabase();
      break;

    default:
      console.log(HELP);
      break;
  }
}

try {
  main();
} catch (err) {
  console.error(formatStartupError(err));
  process.exitCode = 1;
} finally {
  // Close the connection so the process exits promptly with the right status.
  DatabaseConnection.resetInstance();
}
