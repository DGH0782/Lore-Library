import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import path from 'node:path';
import { ZodError, z } from 'zod';
import { createProject, getProject, listProjects, openProject, ServiceError, updateProject } from './core.js';
import { bundledModules, listModules, moduleEnabled, moduleSearch, setModuleEnabled } from './modules.js';
import { handleMcp } from './mcp.js';

const app = express();
const port = Number(process.env.PORT || 3000);
if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map(origin => origin.trim()) }));
app.use(express.json({ limit: '5mb' }));

const api = express.Router();
const projects = express.Router({ mergeParams: true });
type ScopeParams = { projectId: string };
type EntryParams = ScopeParams & { id: string };
const getText = (value: unknown) => typeof value === 'string' ? value.trim() : '';

api.get('/health', (_req, res) => res.json({ status: 'ok', version: '0.1.0' }));
api.get('/projects', (_req, res) => res.json(listProjects()));
api.post('/projects', (req, res) => res.status(201).json(createProject(req.body)));
api.use('/projects/:projectId', projects);
app.use('/api', api);

projects.get<ScopeParams>('/', (req, res) => res.json(getProject(req.params.projectId)));
projects.patch<ScopeParams>('/', (req, res) => res.json(updateProject(req.params.projectId, req.body)));
projects.get<ScopeParams>('/modules', (req, res) => res.json(listModules(openProject(req.params.projectId))));
projects.patch<ScopeParams & { moduleId: string }>('/modules/:moduleId', (req, res) => {
  const scope = openProject(req.params.projectId);
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  res.json(setModuleEnabled(scope, req.params.moduleId, enabled));
});

projects.get<ScopeParams>('/entries', (req, res) => {
  res.json(openProject(req.params.projectId).entries.list({
    query: getText(req.query.q), category: getText(req.query.category), status: getText(req.query.status)
  }));
});
projects.post<ScopeParams>('/entries', (req, res) => {
  res.status(201).json(openProject(req.params.projectId).entries.create(req.body));
});
projects.get<EntryParams>('/entries/:id', (req, res) => {
  res.json(openProject(req.params.projectId).entries.get(req.params.id));
});
projects.put<EntryParams>('/entries/:id', (req, res) => {
  res.json(openProject(req.params.projectId).entries.update(req.params.id, req.body));
});
projects.delete<EntryParams>('/entries/:id', (req, res) => {
  openProject(req.params.projectId).entries.remove(req.params.id);
  res.sendStatus(204);
});
projects.put<EntryParams>('/entries/:id/links', (req, res) => {
  res.json(openProject(req.params.projectId).entries.replaceLinks(req.params.id, req.body));
});
projects.get<EntryParams>('/entries/:id/revisions', (req, res) => {
  res.json(openProject(req.params.projectId).entries.revisions(req.params.id));
});
projects.get<ScopeParams>('/search', (req, res) => {
  const scope = openProject(req.params.projectId);
  const query = getText(req.query.q);
  const entries = query ? scope.entries.list({ query, limit: 30 }).map(({ id, title, category, status, summary }) =>
    ({ id, title, category, status, summary })) : [];
  res.json({ ...moduleSearch(scope, query), entries });
});
projects.get<ScopeParams>('/export/markdown', (req, res) => {
  const markdown = openProject(req.params.projectId).entries.exportMarkdown();
  res.attachment('lore-archive.md').type('text/markdown').send(markdown);
});

for (const module of bundledModules) {
  if (!module.rest) continue;
  projects.use(`/${module.metadata.id}`, module.rest(projectId => {
    const scope = openProject(projectId);
    if (!moduleEnabled(projectId, module)) throw new ServiceError(404, 'Module not enabled in this project');
    return scope;
  }));
}
api.use((_req, res) => { res.status(404).json({ error: 'API route not found' }); });

if (process.env.MCP_ENABLED !== 'false') {
  app.all('/mcp', (req, res, next) => { void handleMcp(req, res).catch(next); });
  app.all('/mcp/:projectId', (req, res, next) => { void handleMcp(req, res, req.params.projectId).catch(next); });
}
app.use('/mcp', (_req, res) => { res.status(404).json({ error: 'MCP endpoint not available' }); });

const webDist = path.resolve(process.cwd(), '../web/dist');
app.use(express.static(webDist));
app.get('*', (_req, res, next) => {
  res.sendFile(path.join(webDist, 'index.html'), err => { if (err) next(); });
});

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof ServiceError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof ZodError) {
    res.status(400).json({ error: error.issues.map(issue => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ') });
    return;
  }
  if (error.status === 400 || error.status === 413 || error.status === 404) {
    res.status(error.status).json({ error: error.status === 413 ? 'Request body is too large' : error.status === 400 ? 'Invalid request' : 'Not found' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Internal server error' });
};
app.use(handleError);

app.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Lore Library API listening on :${port}`));
