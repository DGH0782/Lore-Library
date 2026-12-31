import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, DEFAULT_PROJECT_ID } from './db.js';
export class ServiceError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const requiredText = z.string().trim().min(1);
const projectFields = z.object({ name: requiredText.max(120), brief: z.string().max(100_000) });
const entryFields = z.object({
    title: requiredText, category: requiredText, status: requiredText,
    summary: z.string(), content: z.string(), tags: z.array(requiredText)
});
const newEntry = entryFields.partial({ category: true, status: true, summary: true, content: true, tags: true })
    .extend({ id: requiredText.max(128).optional() });
const entryLink = z.object({ target_id: requiredText, relation: requiredText.default('related') });
const entryColumns = 'id, title, category, status, summary, content, tags, created_at, updated_at';
export function readStringList(data) {
    const value = JSON.parse(data);
    return Array.isArray(value) ? value.filter((part) => typeof part === 'string') : [];
}
const entryDto = (row) => ({ ...row, tags: readStringList(row.tags) });
const now = () => new Date().toISOString();
export const likePattern = (query) => `%${query.replace(/[!%_]/g, '!$&')}%`;
export function listProjects() {
    return db.prepare('SELECT * FROM projects ORDER BY (id = ?) DESC, name, id').all(DEFAULT_PROJECT_ID);
}
export function getProject(id) {
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!project)
        throw new ServiceError(404, 'Project not found');
    return project;
}
export function createProject(input) {
    const { name, brief = '' } = projectFields.partial({ brief: true }).parse(input);
    const id = randomUUID();
    const timestamp = now();
    db.prepare('INSERT INTO projects(id, name, brief, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, name, brief, timestamp, timestamp);
    return getProject(id);
}
export function updateProject(id, input) {
    const current = getProject(id);
    const { name = current.name, brief = current.brief } = projectFields.partial().parse(input);
    db.prepare('UPDATE projects SET name = ?, brief = ?, updated_at = ? WHERE id = ?').run(name, brief, now(), id);
    return getProject(id);
}
// Only adapters and bundled modules receive this scope after project resolution.
export function openProject(projectId) {
    const project = getProject(projectId);
    const where = 'WHERE project_id = ?';
    const findEntry = (id) => db.prepare(`SELECT ${entryColumns} FROM entries ${where} AND id = ?`)
        .get(projectId, id);
    const requireEntry = (id) => {
        const row = findEntry(id);
        if (!row)
            throw new ServiceError(404, 'Entry not found');
        return row;
    };
    const linksFor = (id) => db.prepare(`SELECT target_id, relation FROM entry_links ${where} AND source_id = ? ORDER BY target_id, relation`)
        .all(projectId, id);
    return {
        project,
        entries: {
            list({ query = '', category = '', status = '', limit = 500 } = {}) {
                const like = likePattern(query);
                return db.prepare(`SELECT ${entryColumns} FROM entries ${where}
          AND (? = '' OR title LIKE ? ESCAPE '!' OR summary LIKE ? ESCAPE '!' OR content LIKE ? ESCAPE '!'
            OR category LIKE ? ESCAPE '!' OR status LIKE ? ESCAPE '!' OR id LIKE ? ESCAPE '!' OR tags LIKE ? ESCAPE '!')
          AND (? = '' OR category = ?) AND (? = '' OR status = ?) ORDER BY updated_at DESC, id LIMIT ?`)
                    .all(projectId, query, like, like, like, like, like, like, like, category, category, status, status, limit).map(entryDto);
            },
            get(id) { return { ...entryDto(requireEntry(id)), links: linksFor(id) }; },
            categories() {
                return db.prepare(`SELECT category, COUNT(*) AS count FROM entries ${where} GROUP BY category ORDER BY category`).all(projectId);
            },
            create(input) {
                const { id = `LORE-${randomUUID().toUpperCase()}`, title, category = 'general', status = 'draft', summary = '', content = '', tags = [] } = newEntry.parse(input);
                const timestamp = now();
                const result = db.prepare(`INSERT INTO entries(project_id,id,title,category,status,summary,content,tags,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id,id) DO NOTHING`)
                    .run(projectId, id, title, category, status, summary, content, JSON.stringify(tags), timestamp, timestamp);
                if (!result.changes)
                    throw new ServiceError(409, 'Entry ID already exists in this project');
                return { id };
            },
            update(id, input) {
                const patch = entryFields.partial().parse(input);
                return db.transaction(() => {
                    const old = requireEntry(id);
                    const { title, category, status, summary, content, tags } = { ...entryDto(old), ...patch };
                    const timestamp = now();
                    db.prepare('INSERT INTO revisions(project_id,entry_id,snapshot,created_at) VALUES(?,?,?,?)')
                        .run(projectId, id, JSON.stringify(old), timestamp);
                    db.prepare(`UPDATE entries SET title=?, category=?, status=?, summary=?, content=?, tags=?, updated_at=? ${where} AND id=?`)
                        .run(title, category, status, summary, content, JSON.stringify(tags), timestamp, projectId, id);
                    return { id, updated_at: timestamp };
                })();
            },
            remove(id) {
                if (!db.prepare(`DELETE FROM entries ${where} AND id = ?`).run(projectId, id).changes) {
                    throw new ServiceError(404, 'Entry not found');
                }
            },
            replaceLinks(id, input) {
                const { links } = z.object({ links: z.array(entryLink) }).parse(input);
                return db.transaction(() => {
                    requireEntry(id);
                    for (const link of links) {
                        if (link.target_id === id)
                            throw new ServiceError(400, 'An entry cannot link to itself');
                        if (!findEntry(link.target_id))
                            throw new ServiceError(404, 'Link target not found in this project');
                    }
                    db.prepare(`DELETE FROM entry_links ${where} AND source_id = ?`).run(projectId, id);
                    const insert = db.prepare(`INSERT INTO entry_links(project_id,source_id,target_id,relation) VALUES(?,?,?,?)
            ON CONFLICT(project_id,source_id,target_id,relation) DO NOTHING`);
                    for (const link of links)
                        insert.run(projectId, id, link.target_id, link.relation);
                    return { links: linksFor(id) };
                })();
            },
            revisions(id) {
                requireEntry(id);
                return db.prepare(`SELECT id, entry_id, snapshot, created_at FROM revisions ${where} AND entry_id = ? ORDER BY id DESC`)
                    .all(projectId, id);
            },
            exportMarkdown() {
                return db.prepare(`SELECT ${entryColumns} FROM entries ${where} ORDER BY category,title,id`).all(projectId)
                    .map(row => entryMarkdown(entryDto(row))).join('\n---\n\n');
            }
        }
    };
}
export function entryMarkdown(entry) {
    const metadata = `ID: ${entry.id}\nCategory: ${entry.category}\nStatus: ${entry.status}\nTags: ${entry.tags.join(', ')}\nUpdated: ${entry.updated_at}`;
    const references = entry.links?.length ? `\n\n## Related entries\n${entry.links.map(link => `- ${link.target_id} (${link.relation})`).join('\n')}` : '';
    return `# ${entry.title}\n\n${metadata}\n\n${entry.summary ? `> ${entry.summary}\n\n` : ''}${entry.content}${references}\n`;
}
