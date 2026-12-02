/**
 * AlphaFDE Studio — Runtime Configuration & Startup Validation
 *
 * Every environment value the server depends on is read and validated exactly
 * once here. Invalid values fail fast with an actionable message instead of
 * surfacing later as an opaque driver error such as `ERR_SOCKET_BAD_PORT` or
 * `unable to open database file`.
 */
import * as fs from "node:fs";
import * as path from "node:path";

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

export const DEFAULT_PORT = 8766;
export const DEFAULT_HOST = "0.0.0.0";
export const DEFAULT_DB_FILENAME = "alphafde.db";
export const SEED_FILENAME = "static_db.json";

/** Marker files that identify the project root from either `src/` or `dist/`. */
const ROOT_MARKERS = [SEED_FILENAME, "package.json"];
const MAX_ROOT_WALK_UP = 6;

/**
 * Locate the project root that holds the seed data and static assets.
 *
 * Works from `src/` (ts-node/tsc) and from `dist/` (compiled output), and for
 * deployments that only ship the compiled tree. `ALPHAFDE_HOME` overrides the
 * lookup for packaged or relocated installs.
 */
export function resolveRepoRoot(startDir: string = __dirname): string {
  const override = process.env.ALPHAFDE_HOME?.trim();
  if (override) {
    const resolved = path.resolve(override);
    if (!fs.existsSync(resolved)) {
      throw new ConfigurationError(
        `ALPHAFDE_HOME points to a directory that does not exist: ${resolved}`
      );
    }
    if (!fs.statSync(resolved).isDirectory()) {
      throw new ConfigurationError(`ALPHAFDE_HOME is not a directory: ${resolved}`);
    }
    return resolved;
  }

  let dir = path.resolve(startDir);
  for (let depth = 0; depth <= MAX_ROOT_WALK_UP; depth += 1) {
    if (ROOT_MARKERS.some(marker => fs.existsSync(path.join(dir, marker)))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  throw new ConfigurationError(
    `Unable to locate the AlphaFDE Studio project root from ${path.resolve(startDir)}. ` +
      `Expected to find ${ROOT_MARKERS.join(" or ")} in a parent directory; ` +
      `set ALPHAFDE_HOME to the checkout directory to override.`
  );
}

/** Parse `PORT`, defaulting to 8766. Accepts 0 (ephemeral port) through 65535. */
export function readPort(raw: string | undefined = process.env.PORT): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_PORT;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new ConfigurationError(
      `Invalid PORT "${raw}": expected an integer between 0 and 65535 (received a non-numeric value).`
    );
  }
  const port = Number(trimmed);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ConfigurationError(
      `Invalid PORT "${raw}": expected an integer between 0 and 65535.`
    );
  }
  return port;
}

/** Read `HOST`, defaulting to 0.0.0.0. */
export function readHost(raw: string | undefined = process.env.HOST): string {
  if (raw === undefined) return DEFAULT_HOST;
  const trimmed = raw.trim();
  if (trimmed === "") {
    throw new ConfigurationError(
      `Invalid HOST "${raw}": expected a bind address such as 0.0.0.0, 127.0.0.1 or ::1.`
    );
  }
  return trimmed;
}

/**
 * Resolve and validate `DB_PATH`. Defaults to `<root>/alphafde.db`.
 *
 * The parent directory must already exist and be writable; SQLite cannot create
 * missing directories, and the raw driver error gives no hint about `DB_PATH`.
 */
export function readDbPath(root: string, raw: string | undefined = process.env.DB_PATH): string {
  const trimmed = raw?.trim();
  const dbPath = trimmed ? path.resolve(trimmed) : path.join(root, DEFAULT_DB_FILENAME);
  const dir = path.dirname(dbPath);

  if (!fs.existsSync(dir)) {
    throw new ConfigurationError(
      `DB_PATH directory does not exist: ${dir}${trimmed ? ` (from DB_PATH="${trimmed}")` : ""}. ` +
        `Create the directory or point DB_PATH at an existing one (for example DB_PATH=./alphafde.db).`
    );
  }
  if (!fs.statSync(dir).isDirectory()) {
    throw new ConfigurationError(`DB_PATH parent is not a directory: ${dir}`);
  }
  try {
    fs.accessSync(dir, fs.constants.W_OK);
  } catch {
    throw new ConfigurationError(
      `DB_PATH directory is not writable: ${dir}. Check filesystem permissions or pick another DB_PATH.`
    );
  }
  if (fs.existsSync(dbPath) && fs.statSync(dbPath).isDirectory()) {
    throw new ConfigurationError(`DB_PATH points at a directory, not a database file: ${dbPath}`);
  }
  return dbPath;
}

export interface RuntimeConfig {
  root: string;
  host: string;
  port: number;
  dbPath: string;
}

/** Read and validate the full runtime configuration. Throws `ConfigurationError`. */
export function loadConfig(startDir: string = __dirname): RuntimeConfig {
  const root = resolveRepoRoot(startDir);
  return {
    root,
    host: readHost(),
    port: readPort(),
    dbPath: readDbPath(root)
  };
}

/** Render a startup failure without a stack trace when it is a configuration fault. */
export function formatStartupError(err: unknown): string {
  if (err instanceof ConfigurationError) {
    return `[ConfigurationError] ${err.message}`;
  }
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}
