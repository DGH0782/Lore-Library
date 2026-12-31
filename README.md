# Lore Archive

**Lore Archive** is a modular, self-hosted knowledge archive for worldbuilding and lore-heavy projects. It is designed to keep project content readable by people and AI clients, while allowing optional modules to be enabled independently.

> V0.1 is an early foundation release. The lore archive, terminology, basic module registry, Markdown export and read-only MCP tools are implemented. Roadmaps, flowcharts and timetables are registered scaffolds; their editors are not implemented yet.

## Features in V0.1

- Lore entry creation, editing, categorization, status and tags
- Full-text-like search across lore entries
- Terminology glossary
- Entry revision snapshots on update
- Markdown archive export
- JSON REST API
- Read-only MCP tools: `search_lore`, `get_entry`, `list_lore_categories`, `get_terminology`
- Module registry with enable/disable settings
- Docker Compose deployment with persistent SQLite storage

## Quick start: Docker

```bash
git clone https://github.com/YOUR-ORG/lore-archive.git
cd lore-archive
docker compose up -d --build
```

Open `http://YOUR-SERVER:3000`.

The SQLite database is stored in the named Docker volume `lore_archive_data`, not in the container layer. Recreating the container does not remove this volume.

To stop the application:

```bash
docker compose down
```

To remove the application **and its stored data**, explicitly remove the volume:

```bash
docker compose down -v
```

## Local development

Requirements: Node.js 22+ and npm 10+.

```bash
npm install
npm run dev
```

The web development server runs on port 5173 and proxies `/api` and `/mcp` to the backend on port 3000.

## AI / MCP access

The Streamable HTTP MCP endpoint is exposed at `/mcp`. V0.1 tools are read-only:

- `search_lore` — search title, summary, body and category
- `get_entry` — retrieve a complete entry as plain Markdown
- `list_lore_categories` — list categories and entry counts
- `get_terminology` — retrieve glossary terms

**Security note:** V0.1 does not yet include user authentication or API-token authorization. Do not expose the service or MCP endpoint directly to the public internet. Put it behind a trusted private network or authenticated reverse proxy until authentication is implemented.

## API overview

- `GET /api/health`
- `GET /api/modules`
- `PATCH /api/modules/:id`
- `GET /api/entries`
- `GET /api/entries/:id`
- `POST /api/entries`
- `PUT /api/entries/:id`
- `DELETE /api/entries/:id`
- `GET /api/terminology`
- `POST /api/terminology`
- `GET /api/search?q=...`
- `GET /api/export/markdown`

## Project structure

```text
apps/
  server/       Express API, SQLite persistence and MCP endpoint
  web/          React interface
modules/        Declarative module manifests
  lore-archive/
  terminology/
  status-tags/
  roadmaps/
  flowcharts/
  timetables/
docs/            Architecture and development notes
```

Modules are kept separate from the core. The current module registry is declarative and provides enable/disable state. V0.1's first modules establish the pattern; a full third-party plugin runtime and strict module sandbox are future work.

## Data and backups

The Docker named volume `lore_archive_data` contains `lore-archive.sqlite`. Back it up while the application is stopped, or use SQLite's online backup mechanism. Markdown export is useful for content portability but does not include every metadata field or revision snapshot.

## License

MIT. See [LICENSE](LICENSE).

## Current limitations

- Authentication and multi-user roles are not implemented yet; protect the service at the network/reverse-proxy layer.
- Roadmaps, Flowcharts and Timetables are registered but currently scaffolds.
- Module toggles currently store enablement preferences; the full module lifecycle (dynamic route registration, dependency resolution, migrations and third-party loading) is not yet implemented.
- Entry links can be stored through the API, but a dedicated relationship editor is not yet present in the UI.
- Markdown export currently exports lore entries; terminology and revision snapshots are not included in that export.
- Automated tests and a successful production build still need to be run in an environment with npm registry access.
