import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { db } from './db.js';

function createMcpServer() {
  const server = new McpServer({ name: 'lore-archive', version: '0.1.0' });
  server.tool('search_lore', 'Search lore entries by title, summary, content, category or status.', {
    query: z.string().min(1), limit: z.number().int().min(1).max(50).optional()
  }, async ({ query, limit }) => {
    const q = `%${query}%`;
    const rows = db.prepare(`SELECT id,title,category,status,summary,updated_at FROM entries WHERE title LIKE ? OR summary LIKE ? OR content LIKE ? OR category LIKE ? ORDER BY updated_at DESC LIMIT ?`).all(q,q,q,q,limit ?? 20);
    return { content: [{ type: 'text', text: JSON.stringify(rows, null, 2) }] };
  });
  server.tool('get_entry', 'Retrieve the full Markdown-friendly content of one lore entry by ID.', {
    id: z.string().min(1)
  }, async ({ id }) => {
    const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(id) as any;
    if (!row) return { content: [{ type: 'text', text: `Entry not found: ${id}` }], isError: true };
    const tags = JSON.parse(row.tags || '[]');
    const links = db.prepare('SELECT target_id, relation FROM entry_links WHERE source_id = ?').all(id);
    const markdown = `# ${row.title}\n\nID: ${row.id}\nCategory: ${row.category}\nStatus: ${row.status}\nTags: ${tags.join(', ')}\nUpdated: ${row.updated_at}\n\n${row.summary ? `## Summary\n${row.summary}\n\n` : ''}## Content\n${row.content}\n\n## Related entries\n${links.map((x: any) => `- ${x.target_id} (${x.relation})`).join('\n')}`;
    return { content: [{ type: 'text', text: markdown }] };
  });
  server.tool('list_lore_categories', 'List available lore categories and entry counts.', {}, async () => {
    const rows = db.prepare('SELECT category, COUNT(*) AS count FROM entries GROUP BY category ORDER BY category').all();
    return { content: [{ type: 'text', text: JSON.stringify(rows, null, 2) }] };
  });
  server.tool('get_terminology', 'Look up a term or list matching terminology entries.', {
    query: z.string().optional()
  }, async ({ query }) => {
    const rows = query
      ? db.prepare('SELECT * FROM terminology WHERE term LIKE ? OR definition LIKE ? ORDER BY term LIMIT 50').all(`%${query}%`,`%${query}%`)
      : db.prepare('SELECT * FROM terminology ORDER BY term LIMIT 200').all();
    return { content: [{ type: 'text', text: JSON.stringify(rows, null, 2) }] };
  });
  return server;
}

export async function handleMcp(req: any, res: any) {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  const server = createMcpServer();
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
  res.on('close', () => { void transport.close(); void server.close(); });
}
