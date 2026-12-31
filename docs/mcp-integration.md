# MCP integration

V0.1 exposes a Streamable HTTP MCP endpoint at `http://HOST:3000/mcp`.

Available read-only tools:

- `search_lore({ query, limit? })`
- `get_entry({ id })`
- `list_lore_categories({})`
- `get_terminology({ query? })`

The endpoint has no built-in authentication in V0.1. Use it only on a trusted network or behind an authenticated proxy. Do not provide write access to an AI client until an explicit permission and audit model exists.
