<p align="center">
  <img src="screenshots/AlphaFDE_logo.jpg" alt="Alpha-FDE" width="96" />
</p>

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

- Runtime: Node.js 22.5+ (`node:sqlite`), TypeScript 5.9, zero production dependencies.
- Storage: native SQLite. The database is created and seeded from `static_db.json` automatically.
- Static mode: `index.html` runs entirely in the browser and can be opened without a backend.

---

## Quick start

### Requirements

- Node.js 22.5 or newer (Node 24 recommended; early Node 22.x exposes `node:sqlite` behind `--experimental-sqlite`)
- npm 10 or newer
- Docker 24+ and Docker Compose v2 (optional, for container deployment)

### Local

```bash
git clone https://github.com/Alpha-FDE/AlphaFDE-Studio.git
cd AlphaFDE-Studio
npm ci
npm run build
npm start
```

Open `http://127.0.0.1:8766/`.

Run the test suite:

```bash
npm test
```

### Docker

```bash
docker compose up -d --build
# http://127.0.0.1:8766/
```

The SQLite database is persisted in the `radar-data` volume at `/data/alphafde.db`.
The health check probes `/api/health` with Node's built-in `fetch`; no extra image packages are required.

### Static mode

Open `index.html` directly, or serve the repository root with any static server.
This mode uses the `static_db.js` seed and stores operator actions in browser storage.
It loads `sql.js` from a CDN, so it needs network access on first load.

---

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8766` | HTTP listen port |
| `HOST` | `0.0.0.0` | HTTP bind address |
| `DB_PATH` | `./alphafde.db` | SQLite file path; created and seeded if missing |
| `ALLNET_API_KEY` | empty | Optional media-hotspot enrichment; leave empty to disable |
| `TIKHUB_API_KEY` | empty | Optional media-hotspot enrichment; leave empty to disable |

Copy `.env.example` to `.env` for local overrides. Never commit `.env`.

---

## API surface

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health probe and record counts |
| GET | `/api/dashboard` | Operator dashboard summary |
| GET | `/api/policy_radar?channel=` | Radar items by channel |
| GET | `/api/policy_match?company_id=` | Match result for one company |
| GET | `/api/policy_match_for?radar_id=&benefit=` | Companies eligible for one radar item |
| GET | `/api/company_profile?company_id=` | Company profile and evidence state |
| POST | `/api/sop` | Advance the SOP state machine for a match |
| GET | `/skills.md` | Agent skill contract |

---

## CLI

```bash
node dist/cli.js list [channel]        # radar inventory
node dist/cli.js companies             # company ledger
node dist/cli.js match <company_id>    # matches and SOP state for one company
node dist/cli.js stats                 # dashboard statistics
```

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
scripts/        Data build, export and fetch utilities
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