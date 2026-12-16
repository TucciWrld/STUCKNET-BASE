# STUCKNET BASE

**Your backend. Your infrastructure. Your ecosystem.**

Created by **VERTEX WEB DESIGN AGENCY** · Powered by **TUCCI CYBER NATION** · Project owner: **TUCCI WRLD**.

STUCKNET BASE is an independent, free-first Backend-as-a-Service project. The current foundation includes persistent SQLite storage, project-isolated dynamic tables and record CRUD APIs, and a responsive dashboard connected to live project/system data. This is early development, not a production-ready hosted BaaS: API keys, user authentication, table editing UI, file storage, monitoring, and hosted deployment remain future work.

## Requirements and local run

- Node.js 22.5 or newer (uses the built-in `node:sqlite` module; no runtime dependencies).
- Copy `.env.example` to `.env` and adjust values if needed. The server does not load `.env` itself; export environment values with your process manager or use your preferred environment loader.
- Start with `npm start` and open `http://127.0.0.1:8787`.
- SQLite data is persisted at `.data/stucknet.sqlite` by default. Set `DATABASE_PATH` to move it. Back up the database file and its WAL safely while the service is stopped.

The default bind address is loopback. Set `HOST=0.0.0.0` only behind a trusted HTTPS reverse proxy and configure `CORS_ORIGIN` for the exact dashboard origin before exposing it on a network. Do not put secrets in the frontend or commit `.env`.

## Implemented API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | API and SQLite health |
| GET | `/api/overview` | Live project count, migration version, and honest zero counts for unbuilt modules |
| GET | `/api/projects` | List persisted projects |
| POST | `/api/projects` | Create a project (`{ "name": "TCN Workers", "description": "..." }`) |
| GET / POST | `/api/projects/:project/tables` | List or create project-owned tables (`{ "name": "customers", "columns": [{"name":"email","type":"TEXT","nullable":false}] }`) |
| GET / POST | `/api/projects/:project/tables/:table/records` | Paginated record reads (`?limit=50&offset=0`) or typed inserts |
| GET / PATCH / DELETE | `/api/projects/:project/tables/:table/records/:id` | Read, update, or delete one record |

The dashboard creates and reloads real projects through these endpoints and displays live project/table counts. Table operations are currently exposed through the REST API; a visual table editor is not implemented yet. Every table is scoped to a project and uses a generated internal SQLite identifier, while request values are bound parameters. The built-in `id` UUID, `_created_at`, and `_updated_at` fields are reserved. Supported declared types are UUID, TEXT, VARCHAR, INTEGER, BIGINT, DECIMAL, BOOLEAN, DATE, TIMESTAMP, JSON, and JSONB. SQLite affinities apply locally; this is not a substitute for PostgreSQL semantics.

Example with a locally created project slug:

```sh
curl -X POST http://127.0.0.1:8787/api/projects/tcn-workers/tables \
  -H 'content-type: application/json' \
  -d '{"name":"customers","columns":[{"name":"email","type":"TEXT","nullable":false},{"name":"active","type":"BOOLEAN"}]}'

curl -X POST http://127.0.0.1:8787/api/projects/tcn-workers/tables/customers/records \
  -H 'content-type: application/json' \
  -d '{"email":"dev@example.test","active":true}'
```

## Milestones

1. **Foundation (complete):** repository, dashboard shell, HTTP API, SQLite persistence and schema migration markers.
2. **Core data foundation (started):** project creation, isolated dynamic table creation and record CRUD APIs. Visual table editor, schema alteration, indexes, relations, import/export, and stronger migration tooling remain.
3. Password authentication, roles, hashed API keys and authorization.
4. Dropbox OAuth connection management.
5. File indexing and controlled preview/download retrieval.
6. Request logs, monitoring, SDK and API documentation.
7. Security and performance hardening.
8. Select hosting, deploy, verify public endpoints and document live URLs.

## Checks

Run `npm test`. The integration test checks the served dashboard, API/database health, validation, project creation, unique slugs, table creation, typed CRUD, project isolation, live counts, and persistence across a process restart. Tests use a temporary database and do not modify local workspace data.

## Deployment status

No cloud provider or account has been configured and no public deployment exists yet. Hosting should be selected after the persistent database needs and free-tier limits are evaluated; do not use static hosting as an API server. GitHub Actions and a provider-specific deploy workflow are deferred until a hosting target is selected.
