/**
 * AlphaFDE Studio — Dashboard Service (TypeScript)
 *
 * Aggregates live counts from the shared SQLite connection, so SOP and
 * confirmation actions performed through the API show up on the board
 * immediately.
 */
import { DatabaseConnection } from "../db/connection";
import { DashboardStats } from "../types/schema";

function count(conn: DatabaseConnection, sql: string): number {
  return conn.queryOne<{ cnt: number }>(sql)?.cnt ?? 0;
}

export class DashboardService {
  public static getDashboardData(): DashboardStats {
    const conn = DatabaseConnection.getInstance();

    const totalCompanies = count(conn, "SELECT count(*) AS cnt FROM companies");
    const totalPolicies = count(conn, "SELECT count(*) AS cnt FROM policies");
    const activeMatches = count(conn, "SELECT count(*) AS cnt FROM matches WHERE sop_status = 'active'");
    const passedMatches = count(conn, "SELECT count(*) AS cnt FROM matches WHERE sop_status = 'passed'");
    const urgentPolicies = count(conn, "SELECT count(*) AS cnt FROM policies WHERE urgency = 'urgent'");
    const confirmedMatches = count(conn, "SELECT count(*) AS cnt FROM matches WHERE state = '符合'");
    const totalMatches = count(conn, "SELECT count(*) AS cnt FROM matches");

    return {
      total_companies: totalCompanies,
      total_policies: totalPolicies,
      stats: {
        enterprises: totalCompanies,
        active_policies: totalPolicies,
        in_progress: activeMatches,
        passed: passedMatches,
        urgent: urgentPolicies
      },
      // Stage widths are fixed presentation constants, mirroring the in-browser
      // client (src/client/alpha_db.ts). Only the counts are live data.
      funnel: [
        { label: "政策雷达初筛", count: totalPolicies, pct: 100 },
        { label: "适企智能匹配", count: totalMatches, pct: 75 },
        { label: "专员确认放行", count: confirmedMatches, pct: 50 },
        { label: "SOP 申报辅导", count: activeMatches + passedMatches, pct: 35 },
        { label: "通过获得补贴", count: passedMatches, pct: 20 }
      ]
    };
  }
}
