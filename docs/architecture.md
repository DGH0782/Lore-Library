# Architecture

## The project core

SQLite is the source of truth. Projects have stable IDs and an editable brief. Every content query and export is scoped to a resolved project; the same entry ID may exist in different projects. Composite foreign keys prevent links from crossing project boundaries. Entry updates and revision writes share a transaction. A versioned migration preserves the v0.1 archive in `default`.

`apps/server/src/core.ts` exposes project and archive operations to REST, MCP and bundled modules. HTTP paths and MCP inputs supply project context; neither adapter queries the entry tables directly. Views such as the Dashboard and a future Lore Index use the same underlying records, rather than copying lore into independent databases.

Project isolation is not access control. The app is intended for trusted local use or deployment behind an authenticated proxy. REST can edit project data; MCP is read-only.

## Optional bundled modules

A module declares its identity and can contribute REST routes, MCP tools and a scoped search provider through the server registry. The web registry contributes project-aware navigation and a React page. Terminology is the reference implementation. A per-project setting controls whether these contributions are available, not whether their data exists. The Archive service is required.

The earlier JSON manifests under `modules/` are design metadata, not executable manifests. The registries load trusted code bundled at build time. They are not a plugin marketplace, a dependency resolver, or a sandbox for third-party code. Terminology owns its query and write logic; database migrations still run centrally and transactionally.

## What belongs outside the core

Character, location, and faction tools should reference stable entries and extend them with typed data; indexes and relationship graphs should be derived views. Timetables and Roadmaps can own structured data such as calendar coordinates and task dependencies while linking to the original entries.
