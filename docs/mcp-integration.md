# MCP integration

Lore Library serves stateless Streamable HTTP MCP. For a local Compose deployment, use `http://127.0.0.1:3001/mcp`; the development backend uses port `3000`. Clients should use MCP initialization and tool discovery as usual. Set `MCP_ENABLED=false` to disable all MCP endpoints.

## Discover and orient

Connect to `/mcp`:

- `list_projects({})` returns project IDs and names.
- `get_project_brief({ projectId })` returns the editable brief and its update time. Put the project premise, canon rules and key lore entry IDs in the brief from the Settings page.

## Read lore in one project

Connect to `/mcp/{projectId}` using that project’s ID. This endpoint’s `list_projects` only lists that project. Its tools require the same project ID as the URL:

- `get_project_brief({ projectId })`
- `search_lore({ projectId, query, limit? })`
- `get_entry({ projectId, id })` — returns Markdown with entry metadata and outgoing links.
- `list_lore_categories({ projectId })`
- `get_terminology({ projectId, query? })` — only advertised and available when Terminology is enabled for this project. Re-run tool discovery after changing enablement.

v0.1 clients that used lore tools directly at `/mcp` must move them to the scoped endpoint and supply `projectId`. MCP cannot write lore. Project selection is not an authorization boundary: configure an authenticated proxy for remote access.
