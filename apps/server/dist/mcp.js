import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { entryMarkdown, getProject, listProjects, openProject, ServiceError } from './core.js';
import { bundledModules, moduleEnabled } from './modules.js';
const projectInput = { projectId: z.string().min(1) };
const text = (value) => ({ content: [{ type: 'text', text: value }] });
const json = (value) => text(JSON.stringify(value, null, 2));
function createMcpServer(endpointProjectId) {
    const server = new McpServer({ name: 'lore-library', version: '0.1.0' });
    const scoped = (projectId) => {
        if (endpointProjectId !== undefined && endpointProjectId !== projectId) {
            throw new ServiceError(404, 'Project ID does not match this MCP endpoint');
        }
        return openProject(projectId);
    };
    if (endpointProjectId === undefined) {
        server.tool('list_projects', 'Discover available projects and their IDs.', {}, async () => json(listProjects().map(({ id, name }) => ({ id, name }))));
    }
    else {
        // A scoped endpoint advertises and discovers only its own project.
        server.tool('list_projects', 'Discover the project served by this endpoint.', {}, async () => {
            const { id, name } = getProject(endpointProjectId);
            return json([{ id, name }]);
        });
    }
    server.tool('get_project_brief', 'Read the project brief before using the archive.', projectInput, async ({ projectId }) => {
        const { id, name, brief, updated_at } = scoped(projectId).project;
        return json({ id, name, brief, updated_at });
    });
    if (endpointProjectId === undefined)
        return server;
    getProject(endpointProjectId);
    server.tool('search_lore', 'Search lore entries in this project by ID, title, summary, content, category, status or tag.', {
        ...projectInput, query: z.string().trim().min(1), limit: z.number().int().min(1).max(50).optional()
    }, async ({ projectId, query, limit }) => json(scoped(projectId).entries.list({ query, limit: limit ?? 20 })
        .map(({ id, title, category, status, summary, tags, updated_at }) => ({ id, title, category, status, summary, tags, updated_at }))));
    server.tool('get_entry', 'Retrieve the full Markdown content and references of an entry in this project.', {
        ...projectInput, id: z.string().min(1)
    }, async ({ projectId, id }) => text(entryMarkdown(scoped(projectId).entries.get(id))));
    server.tool('list_lore_categories', 'List this project’s categories and entry counts.', projectInput, async ({ projectId }) => json(scoped(projectId).entries.categories()));
    for (const module of bundledModules) {
        if (module.mcp && moduleEnabled(endpointProjectId, module)) {
            module.mcp(server, projectId => {
                const scope = scoped(projectId);
                if (!moduleEnabled(projectId, module))
                    throw new ServiceError(404, 'Module not enabled in this project');
                return scope;
            });
        }
    }
    return server;
}
export async function handleMcp(req, res, projectId) {
    const server = createMcpServer(projectId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    const cleanup = async () => {
        try {
            await server.close();
        }
        catch (error) {
            console.error('MCP close failed:', error);
        }
    };
    res.once('close', () => { void cleanup(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
}
