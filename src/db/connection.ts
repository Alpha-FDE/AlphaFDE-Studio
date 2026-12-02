/**
 * AlphaFDE Studio — SQLite Database Connection & Transaction Manager
 *
 * Single source of truth for the runtime database. Every repository and service
 * reads and writes through this connection so that operator actions (SOP steps,
 * confirmations) are immediately visible on the dashboard and the match board.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  ConfigurationError,
  SEED_FILENAME,
  readDbPath,
  resolveRepoRoot
} from "../config";

/**
 * Columns that `schema.sql` defines but an older database may lack.
 *
 * SQLite refuses `ALTER TABLE ... ADD COLUMN` with an expression default, so the
 * definitions here use constant defaults only. Any column that needs a real
 * timestamp default is filled by `ADDITIVE_BACKFILLS` after the schema is applied.
 * Statements for columns that already exist fail and are ignored.
 */
const ADDITIVE_COLUMNS: readonly { table: string; column: string; definition: string }[] = [
  // policies
  { table: "policies", column: "raw_json", definition: "TEXT" },
  { table: "policies", column: "hard_criteria", definition: "TEXT" },
  { table: "policies", column: "doc_no", definition: "TEXT" },
  { table: "policies", column: "full_body", definition: "TEXT" },
  { table: "policies", column: "created_at", definition: "TEXT" },
  { table: "policies", column: "updated_at", definition: "TEXT" },
  // companies
  { table: "companies", column: "logo", definition: "TEXT" },
  { table: "companies", column: "headcount_bands_json", definition: "TEXT" },
  { table: "companies", column: "fields_json", definition: "TEXT" },
  { table: "companies", column: "raw_json", definition: "TEXT" },
  { table: "companies", column: "created_at", definition: "TEXT" },
  { table: "companies", column: "updated_at", definition: "TEXT" },
  // matches
  { table: "matches", column: "citation", definition: "TEXT" },
  { table: "matches", column: "conflict", definition: "INTEGER NOT NULL DEFAULT 0" },
  { table: "matches", column: "conflict_radar_id", definition: "TEXT" },
  { table: "matches", column: "raw_json", definition: "TEXT" },
  { table: "matches", column: "created_at", definition: "TEXT" },
  { table: "matches", column: "updated_at", definition: "TEXT" },
  // audit tables
  { table: "sop_logs", column: "old_step", definition: "INTEGER" },
  { table: "sop_logs", column: "new_step", definition: "INTEGER" },
  { table: "sop_logs", column: "created_at", definition: "TEXT" },
  { table: "confirm_logs", column: "created_at", definition: "TEXT" },
  { table: "system_meta", column: "updated_at", definition: "TEXT" }
];

/** Give upgraded rows a timestamp now that the columns exist. */
const ADDITIVE_BACKFILLS: readonly string[] = [
  "UPDATE policies SET created_at = datetime('now') WHERE created_at IS NULL",
  "UPDATE policies SET updated_at = datetime('now') WHERE updated_at IS NULL",
  "UPDATE companies SET created_at = datetime('now') WHERE created_at IS NULL",
  "UPDATE companies SET updated_at = datetime('now') WHERE updated_at IS NULL",
  "UPDATE matches SET created_at = datetime('now') WHERE created_at IS NULL",
  "UPDATE matches SET updated_at = datetime('now') WHERE updated_at IS NULL",
  "UPDATE sop_logs SET created_at = datetime('now') WHERE created_at IS NULL",
  "UPDATE confirm_logs SET created_at = datetime('now') WHERE created_at IS NULL",
  "UPDATE system_meta SET updated_at = datetime('now') WHERE updated_at IS NULL"
];

/** Tables that must be non-empty for the database to count as seeded. */
const CORE_TABLES = ["policies", "companies", "matches"] as const;

export class DatabaseConnection {
  private static instance: DatabaseConnection | null = null;

  private readonly db: DatabaseSync;
  private readonly dbPath: string;
  private readonly root: string;

  private constructor(customPath?: string, root?: string) {
    this.root = root ?? resolveRepoRoot();
    this.dbPath = readDbPath(this.root, customPath);

    this.db = new DatabaseSync(this.dbPath);

    // Enforce the foreign keys declared in schema.sql and wait instead of
    // failing instantly when another process (CLI, cron) holds the write lock.
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 5000;");

    this.applyAdditiveColumns();
    this.applySchema();
    this.applyAdditiveBackfills();

    if (this.isEmpty()) {
      this.seedInitialData();
    } else {
      this.backfillRawJson();
    }
  }

  public static getInstance(customPath?: string): DatabaseConnection {
    if (!DatabaseConnection.instance) {
      DatabaseConnection.instance = new DatabaseConnection(customPath);
    }
    return DatabaseConnection.instance;
  }

  /** Drop the cached singleton so the next call reconnects (used by tests). */
  public static resetInstance(): void {
    if (DatabaseConnection.instance) {
      DatabaseConnection.instance.close();
      DatabaseConnection.instance = null;
    }
  }

  public getDb(): DatabaseSync {
    return this.db;
  }

  public getDbPath(): string {
    return this.dbPath;
  }

  public getRoot(): string {
    return this.root;
  }

  public close(): void {
    try {
      this.db.close();
    } catch {
      // Already closed — nothing to do.
    }
  }

  /**
   * Create the tables, indexes and view.
   *
   * Runs after `applyAdditiveMigrations` so that indexes over columns an older
   * database lacks resolve against the upgraded table. A failure here means the
   * file is not a database this build can use, so say that plainly.
   */
  private applySchema(): void {
    const candidates = [
      path.join(__dirname, "schema.sql"),
      path.join(this.root, "src", "db", "schema.sql")
    ];
    const schemaPath = candidates.find(candidate => fs.existsSync(candidate));
    if (!schemaPath) {
      throw new ConfigurationError(
        `Unable to locate schema.sql. Looked in: ${candidates.join(", ")}. ` +
          `Run "npm run build" before starting the server, or set ALPHAFDE_HOME to the project root.`
      );
    }
    try {
      this.db.exec(fs.readFileSync(schemaPath, "utf-8"));
    } catch (err) {
      throw new ConfigurationError(
        `Unable to apply ${schemaPath} to ${this.dbPath}: ${(err as Error).message}. ` +
          `The file is not a database this build can migrate; move it aside or run "npm run db:reset".`
      );
    }
  }

  /**
   * Add columns a pre-existing database lacks. Must run before the schema so
   * that the indexes in `schema.sql` resolve against the upgraded tables.
   */
  private applyAdditiveColumns(): void {
    for (const { table, column, definition } of ADDITIVE_COLUMNS) {
      try {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      } catch {
        // Column already present (or table not created yet) — the schema file wins.
      }
    }
  }

  /** Fill timestamp columns on rows that predate them. */
  private applyAdditiveBackfills(): void {
    for (const statement of ADDITIVE_BACKFILLS) {
      try {
        this.db.exec(statement);
      } catch {
        // Table missing on a database this build cannot repair — schema.sql will create it.
      }
    }
  }

  private isEmpty(): boolean {
    return CORE_TABLES.every(table => {
      const row = this.queryOne<{ cnt: number }>(`SELECT count(*) AS cnt FROM ${table}`);
      return (row?.cnt ?? 0) === 0;
    });
  }

  private seedPath(): string {
    return path.join(this.root, SEED_FILENAME);
  }

  private readSeed(): Record<string, any> | null {
    const seedPath = this.seedPath();
    if (!fs.existsSync(seedPath)) {
      console.warn(
        `[DatabaseConnection] Seed file not found at ${seedPath}; starting with an empty database.`
      );
      return null;
    }
    try {
      return JSON.parse(fs.readFileSync(seedPath, "utf-8"));
    } catch (err) {
      throw new ConfigurationError(
        `Seed file ${seedPath} is not valid JSON: ${(err as Error).message}`
      );
    }
  }

  private seedInitialData(): void {
    const data = this.readSeed();
    if (!data) return;

    this.transaction(() => {
      const metaStmt = this.db.prepare(
        "INSERT OR REPLACE INTO system_meta (key, value) VALUES (?, ?)"
      );
      metaStmt.run("product", "云谷企服雷达智能匹配系统");
      metaStmt.run("version", "1.0.0");
      metaStmt.run("engine", "TypeScript SQLite Engine");

      const policyStmt = this.db.prepare(`
        INSERT OR REPLACE INTO policies (
          id, title, channel, track, version, window, window_kind, window_start, window_end,
          days_left, urgency, benefit, helps_park, helps_enterprise, value_one_liner, citation,
          company_ids, auth_status, hard_criteria, doc_no, full_body, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const p of data.radar || []) {
        policyStmt.run(
          p.id,
          p.title,
          p.channel,
          p.track || "",
          p.version || "2026正式执行版",
          p.window || "",
          p.window_kind || "",
          p.window_start || "",
          p.window_end || "",
          p.days_left ?? 999,
          p.urgency || "ok",
          p.benefit || "both",
          p.helps_park ? 1 : 0,
          p.helps_enterprise ? 1 : 0,
          p.value_one_liner || "",
          p.citation || "",
          (p.company_ids || []).join(","),
          p.auth_status || "official_verified",
          JSON.stringify(p.hard_criteria || []),
          p.doc_no || "",
          p.full_body || p.value_one_liner || "",
          JSON.stringify(p)
        );
      }

      const companyStmt = this.db.prepare(`
        INSERT OR REPLACE INTO companies (
          id, code, display_name, alias, logo, direction, direction_tag, industry,
          size_band, headcount_range, funding_stage, address, contact_lead, contact_phone,
          service_needs, headcount_bands_json, fields_json, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of data.companies || []) {
        companyStmt.run(
          c.id,
          c.code,
          c.display_name || c.code,
          c.alias || c.display_name || c.code,
          c.logo || "",
          c.direction || "",
          c.direction_tag || "",
          c.industry || "",
          c.size_band || "sme",
          c.headcount_range || "",
          c.funding_stage || "",
          c.address || "",
          c.contact_lead || "",
          c.contact_phone || "",
          (c.service_needs || []).join(","),
          JSON.stringify(c.headcount_bands || {}),
          JSON.stringify(c.fields || {}),
          JSON.stringify(c)
        );
      }

      const matchStmt = this.db.prepare(`
        INSERT OR REPLACE INTO matches (
          id, company_id, radar_id, state, label, gap, sop_step, sop_status,
          primary_action, draft, citation, conflict, conflict_radar_id, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const m of data.all_matches || []) {
        matchStmt.run(
          m.id,
          m.company_id,
          m.radar_id,
          m.state || "待核验",
          m.label || "初筛",
          m.gap || null,
          m.current ?? m.sop_step ?? 0,
          m.sop_status || "active",
          m.primary_action || "发送",
          m.draft || null,
          m.citation || "",
          m.conflict ? 1 : 0,
          m.conflicts && m.conflicts[0] ? m.conflicts[0].radar_id : null,
          JSON.stringify(m)
        );
      }
    });

    console.log(`[DatabaseConnection] Seeded ${this.dbPath} from ${SEED_FILENAME}`);
  }

  /**
   * Restore `raw_json` for databases created before the column existed, so an
   * existing install keeps full radar fidelity instead of silently degrading.
   */
  private backfillRawJson(): void {
    const pending = this.queryOne<{ cnt: number }>(
      "SELECT count(*) AS cnt FROM policies WHERE raw_json IS NULL"
    );
    if ((pending?.cnt ?? 0) === 0) return;

    const data = this.readSeed();
    if (!data) return;

    let restored = 0;
    this.transaction(() => {
      const policyStmt = this.db.prepare(
        "UPDATE policies SET raw_json = ? WHERE id = ? AND raw_json IS NULL"
      );
      for (const p of data.radar || []) {
        restored += Number(policyStmt.run(JSON.stringify(p), p.id).changes);
      }
      const companyStmt = this.db.prepare(
        "UPDATE companies SET raw_json = ? WHERE id = ? AND raw_json IS NULL"
      );
      for (const c of data.companies || []) {
        restored += Number(companyStmt.run(JSON.stringify(c), c.id).changes);
      }
      const matchStmt = this.db.prepare(
        "UPDATE matches SET raw_json = ? WHERE id = ? AND raw_json IS NULL"
      );
      for (const m of data.all_matches || []) {
        restored += Number(matchStmt.run(JSON.stringify(m), m.id).changes);
      }
    });

    if (restored > 0) {
      console.log(
        `[DatabaseConnection] Backfilled raw_json for legacy database ${this.dbPath} (${restored} rows).`
      );
    }
  }

  public query<T = any>(sql: string, params: any[] = []): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  public queryOne<T = any>(sql: string, params: any[] = []): T | null {
    const stmt = this.db.prepare(sql);
    return (stmt.get(...params) as T) || null;
  }

  public execute(sql: string, params: any[] = []): void {
    const stmt = this.db.prepare(sql);
    stmt.run(...params);
  }

  public transaction<T>(callback: () => T): T {
    this.db.exec("BEGIN TRANSACTION;");
    try {
      const result = callback();
      this.db.exec("COMMIT;");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Rollback after a failed BEGIN/COMMIT — surface the original error.
      }
      throw error;
    }
  }
}
