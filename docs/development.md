# Development

Use Node.js 22 with npm 10 or later.

```sh
npm ci
npm run dev
npm run build
npm test
```

The regression suite starts a compiled server against temporary SQLite databases. It covers v0.1 migration, project isolation, REST, MCP and the Terminology lifecycle. It does not touch local project data.

## Add a bundled module

1. Define a stable module ID and place server-side behavior in `apps/server/src/modules/`. See `terminology.ts` for REST, MCP and search contributions.
2. Register it in `apps/server/src/modules.ts`. Contributions receive a resolved project scope. Use shared core operations for entries, scope any module-specific queries by project ID, and never delete module data on disable.
3. If it has a page, add a web contribution in `apps/web/src/contributions/` and register it there under the same ID. Use the supplied project request function rather than constructing unscoped URLs.
4. Put any schema changes in a versioned SQLite migration in `apps/server/src/db.ts`. Test both upgrades and fresh installs. Also test disable/re-enable independently across two projects.

SQLite lives at `<DATA_DIR>/lore-archive.sqlite`. When `DATA_DIR` is not set, development uses the workspace's `data/` directory. Use a test data directory for destructive experiments.
