# AlphaFDE Studio — Yungu Policy Radar

**Province/municipal policy matching and enterprise-service pipeline for technology parks and incubators.**

English | [中文](README_ZH.md)

Maintained by [Alpha-FDE](https://github.com/Alpha-FDE) · Product site: [alphafde.cn](https://alphafde.cn)

---

## Positioning

Yungu Policy Radar ("云谷政策雷达") turns scattered public policies into an auditable service
pipeline. It answers two questions for a park operator with a very small service team:

1. Which current policies, public events, platform rules and park resources fit a given company?
2. Which companies should be contacted first when a filing window is about to close?

The system never files on behalf of a company and never sends messages automatically.
It produces a reviewed draft, and an operator confirms every outbound action.

Data in this repository is **anonymized demo data**. Company profiles are synthetic samples;
policy entries are compiled from public channels. Always verify conditions, amounts and deadlines
against the official document and the acceptance window.

---

## Core capabilities

- **Three-state matching** — `符合` / `待核验` / `排除`, each with the citation, the gap and the confirmed source field.
- **Six radar channels** — government policies, public events, platform rules, Alibaba services, park services, institution services.
- **Lifecycle hygiene** — `active` / `superseded` / `expired`; superseded and closed items are hidden automatically.
- **Deadline-driven outreach** — ranks eligible companies when a window is closing, so the smallest team can act first.
- **Five-step SOP** — send → accepted → submitted → in progress → passed, with a state machine and audit trail.
- **Dual benefit view** — shows whether an item helps the park (`helps_park`) and the enterprise (`helps_enterprise`).
- **Agent-ready API** — JSON endpoints and a `skills.md` contract for AI agents.

---

## Architecture

```
index.html                  Browser workspace (static mode, in-browser SQLite via sql.js)
        │
        ├── src/client/     TypeScript client database layer
        │
src/server.ts               Native Node HTTP server (no web framework)
        ├── services/       Matching engine, radar, dashboard, SOP state machine
        ├── repositories/   Policy / company / match / audit repositories
        └── db/             node:sqlite connection, schema and seeding
                │
                ├── static_db.json   Seed data (read on first boot)
                └── alphafde.db      Runtime SQLite database (generated, git-ignored)
```

- Runtime: Node.js 22.13+ (`node:sqlite`), TypeScript 5.9, zero production dependencies.
- Storage: native SQLite. The database is created and seeded from `static_db.json` automatically.
- Static mode: `index.html` runs entirely in the browser and can be opened without a backend.

---

## Quick start

### Requirements

- Node.js 22.13 or newer (`node:sqlite` is available without flags; Node 24 LTS recommended).
  Node 22.5–22.12 also works if you start the server with `NODE_OPTIONS=--experimental-sqlite`.
- npm 10 or newer
- Docker 24+ and Docker Compose v2 (optional, for container deployment)

### Local

```bash
git clone https://github.com/Alpha-FDE/yunguserver.git
cd yunguserver
npm ci
npm run build
npm start
```

Open `http://127.0.0.1:8766/`.

`npm start` fails fast with a readable message when `PORT`, `HOST`, `DB_PATH` or the project
layout is wrong; it never starts half-configured.

### Checks

```bash
npm run typecheck   # tsc --noEmit, strict
npm run lint        # ESLint
npm test            # builds, then runs the suite against a temporary database
npm run check       # all of the above
```

`npm test` never touches `./alphafde.db`: the suite provisions its own database under the OS
temp directory, spawns `dist/server.js` on an ephemeral port, and asserts that malformed
requests are answered rather than crashing the process.

### Development

```bash
npm run watch   # terminal 1 — recompile on change
npm run dev     # terminal 2 — run dist/server.js and restart when it changes
```

Run `npm run build` once first so `dist/` exists.

### Docker

```bash
docker compose up -d --build
# http://127.0.0.1:8766/
```

The SQLite database is persisted in the `radar-data` volume at `/data/alphafde.db`.
The health check probes `/api/health` with Node's built-in `fetch`; no extra image packages are required.
The container runs the HTTP server only: no cron job is scheduled inside it.

### Static mode

Open `index.html` directly, or serve the repository root with any static server.
This mode uses the `static_db.js` seed and stores operator actions in browser storage.
It loads `sql.js` from a CDN, so it needs network access on first load.

---

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8766` | HTTP listen port (`0` picks a free port) |
| `HOST` | `0.0.0.0` | HTTP bind address |
| `DB_PATH` | `./alphafde.db` | SQLite file path; created and seeded if missing. The parent directory must exist |
| `ALPHAFDE_HOME` | auto-detected | Project root, only needed when the compiled output is relocated |

Copy `.env.example` to `.env` for local overrides. Never commit `.env`.

Invalid values stop startup with a `[ConfigurationError]` message naming the variable and what was
expected, for example:

```
[ConfigurationError] Invalid PORT "abc": expected an integer between 0 and 65535 (received a non-numeric value).
```

---

## API surface

Every `GET` route below is read-only. `POST` routes write to the SQLite database and are visible to
the next read on any endpoint.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health probe and record counts |
| GET | `/api/dashboard` | Operator dashboard summary and funnel |
| GET | `/api/policy_radar?channel=&benefit=&include_expired=` | Radar items by channel and benefit scope |
| GET | `/api/policy_body?id=` | Full text and citation for one radar item |
| GET | `/api/policy_match?company_id=` | Match result for one company |
| GET | `/api/policy_match_for?radar_id=&benefit=` | Companies eligible for one radar item |
| GET | `/api/company_profile?company_id=` | Company profile and evidence state |
| GET | `/api/corp_home?company_id=` | Company-facing portal payload |
| GET | `/api/companies?size_band=&direction=` | Company ledger |
| GET | `/api/match_board?state=&benefit=` | Match board with per-state counts |
| GET | `/api/media_hotspots` | Media hotspot panel (offline demo payload) |
| POST | `/api/sop` | Advance the SOP state machine: `next` / `accept` / `reject` / `reset` |
| POST | `/api/confirm`, `/api/review` | Confirm/reject/escalate a match: `confirm` / `reject` / `escalate` / `submit` / `return` |
| POST | `/api/remind` | Record an outreach note; never sends anything |
| GET | `/skills.md` | Agent skill contract |

Requests are answered with a documented status code rather than a crash: `400` for a malformed URL,
malformed JSON body, unknown action or missing parameter, `403` for path traversal, `404` for an
unknown record, `413` for a body over 1 MiB, and `501` for the two workspace draft routes
(`POST /api/radar` and `POST /api/attract/handover`) that this runtime does not persist.

`/api/media_hotspots` returns a fixed offline sample. No external media API is configured or called
by this build.

---

## CLI

```bash
node dist/cli.js list [channel]        # radar inventory
node dist/cli.js companies             # company ledger
node dist/cli.js match <company_id>    # matches and SOP state for one company
node dist/cli.js stats                 # dashboard statistics
node dist/cli.js db:reset [--force]    # drop the database and re-seed from static_db.json
```

`db:reset` refuses to run while the database still holds confirm, review, remind or SOP audit
rows; pass `--force` to discard them. It is the supported recovery path after a schema change,
and it replaces the removed Python data-build scripts.

Run `npm run build` first, or use `npm run db:reset`, which does the same thing after compiling.

---

## Data and privacy

- `static_db.json` and `static_db.js` are the shipped demo seed. All company names, contacts and
  phone numbers are synthetic; phone numbers are masked (`138****8001`).
- `alphafde.db`, `*.jsonl`, `pipeline_audit.log` and media caches are runtime artifacts and are
  git-ignored. They are regenerated locally and must never contain real enterprise data.
- Do not deploy this project with real company records unless you have a lawful basis and a
  data-retention policy. The public demo intentionally contains no personal data.

---

## Project layout

```
src/            TypeScript server, services, repositories, database layer
src/client/     In-browser database layer used by index.html (sql.js)
scripts/        sync-client-db.mjs (keeps alpha_db.js in step with the build) and the optional
                daily_policy_cron.sh wrapper; the pipeline it calls is not shipped here
policies/       Markdown source notes for policy entries
screenshots/    Product screenshots used in documentation
logos/          Brand and platform marks
index.html      Static workspace
docs/           Readiness and project documentation
```

---

## Security

Please report vulnerabilities privately through GitHub Security Advisories on this repository.
Do not open a public issue for a security report. See [SECURITY.md](SECURITY.md).

---

## License

Apache License 2.0. See [LICENSE](LICENSE).

---

## Links

- Organization: [github.com/Alpha-FDE](https://github.com/Alpha-FDE)
- Product: [alphafde.cn](https://alphafde.cn)
- Open-source readiness report: [docs/OPEN_SOURCE_READINESS.md](docs/OPEN_SOURCE_READINESS.md)