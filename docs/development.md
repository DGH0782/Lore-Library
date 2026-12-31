# Development notes

## Add a module

1. Create a directory under `modules/` with a `module.json` manifest.
2. Give the module a stable, unique ID.
3. Declare dependencies explicitly.
4. Keep module-specific UI, API handlers, schema and migrations in that module's own package/directory as implementation grows.
5. Use core services for shared persistence, permissions, storage and search rather than importing another module's internals.
6. Ensure disabling the module does not delete its data.

V0.1's registry is intentionally simple. Dynamic loading and third-party module execution are not enabled; manifests are descriptive metadata at this stage.

## Development commands

```bash
npm install
npm run dev
npm run build
```

## Database

SQLite is initialized in `apps/server/src/db.ts`. The database path is `<DATA_DIR>/lore-archive.sqlite`. Schema changes should be introduced through versioned migrations before the first stable release; V0.1 initializes missing tables on startup.
