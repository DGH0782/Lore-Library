import express from 'express';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { db } from './db.js';
import { moduleDefinitions } from './modules.js';
import { handleMcp } from './mcp.js';

const app = express();
const port = Number(process.env.PORT || 3000);
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') ?? true }));
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req,res) => res.json({ status: 'ok', version: '0.1.0' }));
app.get('/api/modules', (_req,res) => {
  const settings = db.prepare('SELECT module_id, enabled FROM module_settings').all() as {module_id:string;enabled:number}[];
  const map = new Map(settings.map(x => [x.module_id, Boolean(x.enabled)]));
  res.json(moduleDefinitions.map(m => ({ ...m, enabled: m.required || map.get(m.id) !== false })));
});
app.patch('/api/modules/:id', (req,res) => {
  const mod = moduleDefinitions.find(m => m.id === req.params.id);
  if (!mod) return res.status(404).json({ error: 'Module not found' });
  if (mod.required) return res.status(400).json({ error: 'Required modules cannot be disabled' });
  const enabled = Boolean(req.body.enabled);
  if (enabled && mod.dependencies?.some(dep => {
    const row = db.prepare('SELECT enabled FROM module_settings WHERE module_id = ?').get(dep) as any;
    return row?.enabled === 0;
  })) return res.status(409).json({ error: 'Enable module dependencies first' });
  db.prepare('INSERT INTO module_settings(module_id,enabled) VALUES(?,?) ON CONFLICT(module_id) DO UPDATE SET enabled=excluded.enabled').run(mod.id, enabled ? 1 : 0);
  res.json({ id: mod.id, enabled });
});

app.get('/api/entries', (req,res) => {
  const search = String(req.query.q || '');
  const category = String(req.query.category || '');
  const status = String(req.query.status || '');
  const rows = db.prepare(`SELECT * FROM entries WHERE (? = '' OR title LIKE ? OR summary LIKE ? OR content LIKE ?) AND (? = '' OR category = ?) AND (? = '' OR status = ?) ORDER BY updated_at DESC LIMIT 500`).all(search,`%${search}%`,`%${search}%`,`%${search}%`,category,category,status,status);
  res.json(rows.map((r:any) => ({ ...r, tags: JSON.parse(r.tags || '[]') })));
});
app.get('/api/entries/:id', (req,res) => {
  const row = db.prepare('SELECT * FROM entries WHERE id=?').get(req.params.id) as any;
  if (!row) return res.status(404).json({ error: 'Entry not found' });
  res.json({ ...row, tags: JSON.parse(row.tags || '[]'), links: db.prepare('SELECT target_id,relation FROM entry_links WHERE source_id=?').all(req.params.id) });
});
app.post('/api/entries', (req,res) => {
  const { title, category='general', status='draft', summary='', content='', tags=[] } = req.body ?? {};
  if (!title?.trim()) return res.status(400).json({ error: 'Title is required' });
  const id = req.body.id?.trim() || `LORE-${randomUUID().slice(0,8).toUpperCase()}`;
  const now = new Date().toISOString();
  try {
    db.prepare('INSERT INTO entries(id,title,category,status,summary,content,tags,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,title.trim(),category,status,summary,content,JSON.stringify(tags),now,now);
    res.status(201).json({ id });
  } catch { res.status(409).json({ error: 'Entry ID already exists' }); }
});
app.put('/api/entries/:id', (req,res) => {
  const old = db.prepare('SELECT * FROM entries WHERE id=?').get(req.params.id) as any;
  if (!old) return res.status(404).json({ error: 'Entry not found' });
  const now = new Date().toISOString();
  db.prepare('INSERT INTO revisions(entry_id,snapshot,created_at) VALUES(?,?,?)').run(old.id,JSON.stringify(old),now);
  const { title=old.title, category=old.category, status=old.status, summary=old.summary, content=old.content, tags=JSON.parse(old.tags) } = req.body ?? {};
  db.prepare('UPDATE entries SET title=?,category=?,status=?,summary=?,content=?,tags=?,updated_at=? WHERE id=?').run(title,category,status,summary,content,JSON.stringify(tags),now,old.id);
  res.json({ id: old.id, updated_at: now });
});
app.delete('/api/entries/:id', (req,res) => {
  const result = db.prepare('DELETE FROM entries WHERE id=?').run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Entry not found' });
  res.status(204).end();
});
app.put('/api/entries/:id/links', (req,res) => {
  const exists = db.prepare('SELECT id FROM entries WHERE id=?').get(req.params.id);
  if (!exists) return res.status(404).json({ error: 'Source entry not found' });
  const links = Array.isArray(req.body.links) ? req.body.links : [];
  const save = db.transaction(() => {
    db.prepare('DELETE FROM entry_links WHERE source_id=?').run(req.params.id);
    for (const link of links) {
      if (!link.target_id || link.target_id === req.params.id) continue;
      const target = db.prepare('SELECT id FROM entries WHERE id=?').get(link.target_id);
      if (target) db.prepare('INSERT OR IGNORE INTO entry_links(source_id,target_id,relation) VALUES(?,?,?)').run(req.params.id,link.target_id,link.relation || 'related');
    }
  });
  save();
  res.json({ links: db.prepare('SELECT target_id,relation FROM entry_links WHERE source_id=?').all(req.params.id) });
});
app.get('/api/terminology', (req,res) => {
  const q = String(req.query.q || '');
  res.json(db.prepare('SELECT * FROM terminology WHERE (? = \'\' OR term LIKE ? OR definition LIKE ?) ORDER BY term').all(q,`%${q}%`,`%${q}%`));
});
app.post('/api/terminology', (req,res) => {
  const { term, definition, aliases=[] } = req.body ?? {};
  if (!term?.trim() || !definition?.trim()) return res.status(400).json({ error: 'Term and definition are required' });
  const id = `TERM-${randomUUID().slice(0,8).toUpperCase()}`;
  const now = new Date().toISOString();
  try {
    db.prepare('INSERT INTO terminology(id,term,definition,aliases,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(id,term.trim(),definition.trim(),JSON.stringify(aliases),now,now);
    res.status(201).json({ id });
  } catch { res.status(409).json({ error: 'Term already exists' }); }
});
app.get('/api/search', (req,res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ entries: [], terminology: [] });
  const like = `%${q}%`;
  res.json({ entries: db.prepare('SELECT id,title,category,status,summary FROM entries WHERE title LIKE ? OR summary LIKE ? OR content LIKE ? LIMIT 30').all(like,like,like), terminology: db.prepare('SELECT id,term,definition FROM terminology WHERE term LIKE ? OR definition LIKE ? LIMIT 30').all(like,like) });
});
app.get('/api/export/markdown', (_req,res) => {
  const rows = db.prepare('SELECT * FROM entries ORDER BY category,title').all() as any[];
  const markdown = rows.map(r => `# ${r.title}\n\nID: ${r.id}\nCategory: ${r.category}\nStatus: ${r.status}\nTags: ${JSON.parse(r.tags || '[]').join(', ')}\n\n${r.summary ? `> ${r.summary}\n\n` : ''}${r.content}\n`).join('\n---\n\n');
  res.type('text/markdown').attachment('lore-archive.md').send(markdown);
});
if (process.env.MCP_ENABLED !== 'false') {
  app.all('/mcp', (req,res,next) => { void handleMcp(req,res).catch(next); });
}
// In the production container, serve the compiled web client from the same origin.
const webDist = path.resolve(process.cwd(), '../web/dist');
app.use(express.static(webDist));
app.get('*', (_req,res,next) => {
  if (_req.path.startsWith('/api/') || _req.path === '/mcp') return next();
  res.sendFile(path.join(webDist, 'index.html'), err => { if (err) next(); });
});
app.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`Lore Archive API listening on :${port}`));
