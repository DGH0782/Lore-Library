# Installation

Run `docker compose up -d --build` from the project directory, then open `http://127.0.0.1:3001`. Compose publishes the server to loopback only and stores `/app/data/lore-archive.sqlite` in the named `lore_archive_data` volume. The volume survives `docker compose down`; `docker compose down -v` removes it and its data.

## Upgrading from v0.1

1. Stop the old application and back up its SQLite database/volume. If backing up a live instance, use SQLite's online backup mechanism rather than copying only the main file while WAL is active.
2. Rebuild and start with the **same** data directory or Compose volume. The server migrates the archive to the `default` project. IDs, revisions, terminology and module settings are retained.
3. Confirm your project, entries and glossary are visible. To return to v0.1, restore the v0.1 backup rather than pointing v0.1 at the migrated database. Reconfigure REST and MCP clients to use the new project-scoped endpoints.

## Remote access

Use an authenticated HTTPS reverse proxy and protect both REST and MCP. The application does not implement authentication. Do not expose the listener directly to an untrusted network. Set `CORS_ORIGIN` to an explicit comma-separated allowlist only if browser clients need cross-origin access; it is not a substitute for authentication.
