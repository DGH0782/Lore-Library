# Lore Library

Lore Library is a self-hosted worldbuilding archive for humans and AI clients. The core stores projects, lore entries, relationships and revisions; optional modules add capabilities without duplicating the archive.

## Start locally

Use **Node.js 22** and npm 10 or later. SQLite uses a native dependency; other Node releases may require a native build toolchain.

```sh
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies REST and MCP to `http://127.0.0.1:3000`. To verify changes:

```sh
npm run build
npm test
```

Alternatively, `docker compose up -d --build` serves the app at `http://127.0.0.1:3001` using the `lore_archive_data` volume. See [Installation](docs/installation.md) for upgrades and backups.

## What works now

- A project selector, project creation, and an editable brief for each project.
- An Archive with Markdown entries, categories, statuses, tags, entry links, and revision snapshots. Entries can share an ID across different projects but not within the same project. Link editing and browsing revisions are API-only for now.
- Project-scoped REST, search, Markdown entry export, and read-only MCP.
- **Terminology** as the first optional bundled module. Disabling it in one project removes its UI, REST, search and MCP contributions without deleting its terms or affecting other projects.
- Automatic migration from v0.1 into **Default Project** without changing existing IDs, timestamps, links or snapshots. Back up existing SQLite data before starting the new server.

Roadmaps, Flowcharts and Timetables are design scaffolds, not active modules. A dedicated Lore Index, typed character/event modules, attachments and third-party module loading are later work.

## REST and MCP

Project discovery and creation: `GET /api/projects` and `POST /api/projects`. To read or edit project metadata, use `GET` or `PATCH /api/projects/{projectId}`. All content routes use `/api/projects/{projectId}/` followed by `entries`, `entries/{id}/links`, `entries/{id}/revisions`, `search`, `export/markdown`, `terminology` or `modules`. The legacy unscoped content routes are no longer served.

Use `/mcp` for project discovery and briefs, then `/mcp/{projectId}` for read-only lore tools in the selected project. See the [MCP integration guide](docs/mcp-integration.md) for inputs and tool availability.

**Project scope prevents accidental data mixing; it is not authentication.** Anyone who can reach this server can discover and modify projects through REST. Keep it on loopback or put it behind an authenticated reverse proxy on a trusted network.

## Developing modules

See the [architecture](docs/architecture.md) and [development guide](docs/development.md). The license is [MIT](LICENSE).
