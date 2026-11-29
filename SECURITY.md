# Security Policy

## Supported versions

The `main` branch is the supported line. Security fixes are applied there first.

## Reporting a vulnerability

Please report vulnerabilities privately through the repository's GitHub Security Advisories
tab. Do not open a public issue for a security report.

Include:

- the affected endpoint, file or commit;
- reproduction steps or a proof of concept;
- the impact you believe is possible;
- any suggested fix.

We aim to acknowledge reports within five working days.

## Scope

In scope:

- the HTTP server in `src/server.ts` and its static-file handling;
- the SQLite data layer in `src/db/` and the repositories;
- the browser workspace in `index.html` and `src/client/`.

Out of scope:

- the demo seed data, which is synthetic and intentionally public;
- third-party services listed in `REFERENCES.md`;
- vulnerabilities that require a compromised host or an already-exported `.env`.

## Data handling

This repository ships synthetic demo data only. Do not deploy it with real enterprise or
personal records unless you have a lawful basis and a retention policy. Runtime databases,
JSONL logs and audit logs are git-ignored and must never be committed.