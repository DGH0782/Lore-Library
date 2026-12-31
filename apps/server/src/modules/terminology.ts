import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { likePattern, ServiceError, type ProjectScope } from '../core.js';
import { db } from '../db.js';
import type { BundledModule } from '../modules.js';

const termInput = z.object({
  term: z.string().trim().min(1), definition: z.string().trim().min(1),
  aliases: z.array(z.string().trim().min(1)).default([])
});

function listTerms({ project }: ProjectScope, query = '', limit = 500) {
  const like = likePattern(query);
  return db.prepare(`SELECT id,term,definition,aliases,related_entry_ids,created_at,updated_at FROM terminology
    WHERE project_id = ? AND (? = '' OR term LIKE ? ESCAPE '!' OR definition LIKE ? ESCAPE '!'
      OR aliases LIKE ? ESCAPE '!') ORDER BY term,id LIMIT ?`).all(project.id, query, like, like, like, limit);
}

function createTerm({ project }: ProjectScope, input: unknown) {
  const { term, definition, aliases } = termInput.parse(input);
  const id = `TERM-${randomUUID().toUpperCase()}`;
  const timestamp = new Date().toISOString();
  const result = db.prepare(`INSERT INTO terminology(project_id,id,term,definition,aliases,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(project_id,term) DO NOTHING`)
    .run(project.id, id, term, definition, JSON.stringify(aliases), timestamp, timestamp);
  if (!result.changes) throw new ServiceError(409, 'Term already exists in this project');
  return { id };
}

export const terminologyModule: BundledModule = {
  metadata: { id: 'terminology', name: 'Terminology', description: 'Maintain a searchable project glossary.', status: 'implemented' },
  rest(resolve) {
    const router = Router({ mergeParams: true });
    router.get<{ projectId: string }>('/', (req, res) => {
      res.json(listTerms(resolve(req.params.projectId), typeof req.query.q === 'string' ? req.query.q.trim() : ''));
    });
    router.post<{ projectId: string }>('/', (req, res) => {
      res.status(201).json(createTerm(resolve(req.params.projectId), req.body));
    });
    return router;
  },
  mcp(server, resolve) {
    server.tool('get_terminology', 'Look up glossary terms in this project.', {
      projectId: z.string().min(1), query: z.string().optional()
    }, async ({ projectId, query }) => ({ content: [{ type: 'text',
      text: JSON.stringify(listTerms(resolve(projectId), query?.trim(), query ? 50 : 200), null, 2) }] }));
  },
  search: (scope, query) => listTerms(scope, query, 30)
};
