# Architecture

## Principles

- Core owns shared infrastructure, not every feature's business logic.
- Each feature belongs to an independently maintained module.
- Modules declare dependencies explicitly.
- Disabling a module must not delete its data.
- AI integrations consume stable APIs and content, not frontend implementation details.
- Markdown and JSON are supported interchange formats.

## V0.1 boundaries

The core currently provides SQLite initialization, Express API hosting, module registration and shared entry persistence. Lore Archive and Terminology have working persistence and UI. Status & Tags are part of the shared entry model. Roadmaps, Flowcharts and Timetables are registered scaffolds only.

The module registry is currently a first-stage registry, not a dynamic plugin loader. Module-specific route and migration isolation, dependency graph validation, third-party plugin installation and sandboxing are planned for later versions.

## AI access

The MCP endpoint provides read-only tools. It reads from the same SQLite content used by the web application and returns Markdown or structured text. The REST API is also available for integrations that do not support MCP.
