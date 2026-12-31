import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Router } from 'express';
import { ServiceError, type ProjectScope } from './core.js';
import { db } from './db.js';
import { terminologyModule } from './modules/terminology.js';

type ModuleMetadata = { id: string; name: string; description: string; required?: boolean; status: 'implemented' };
export interface BundledModule {
  metadata: ModuleMetadata;
  rest?: (scope: (projectId: string) => ProjectScope) => Router;
  mcp?: (server: McpServer, scope: (projectId: string) => ProjectScope) => void;
  search?: (scope: ProjectScope, query: string) => unknown[];
}

export const bundledModules: readonly BundledModule[] = [
  { metadata: { id: 'lore-archive', name: 'Lore Archive', description: 'Create, edit, organize and cross-reference lore entries.', required: true, status: 'implemented' } },
  terminologyModule
];

export function moduleEnabled(projectId: string, module: BundledModule) {
  if (module.metadata.required) return true;
  const setting = db.prepare('SELECT enabled FROM module_settings WHERE project_id = ? AND module_id = ?')
    .get(projectId, module.metadata.id) as { enabled: number } | undefined;
  return setting?.enabled !== 0;
}

export function listModules(scope: ProjectScope) {
  return bundledModules.map(module => ({ ...module.metadata, enabled: moduleEnabled(scope.project.id, module) }));
}

export function setModuleEnabled(scope: ProjectScope, id: string, enabled: boolean) {
  const module = bundledModules.find(item => item.metadata.id === id);
  if (!module) throw new ServiceError(404, 'Module not found');
  if (module.metadata.required) throw new ServiceError(400, 'Required modules cannot be changed');
  db.prepare(`INSERT INTO module_settings(project_id,module_id,enabled) VALUES(?,?,?)
    ON CONFLICT(project_id,module_id) DO UPDATE SET enabled=excluded.enabled`)
    .run(scope.project.id, id, enabled ? 1 : 0);
  return { id, enabled };
}

export function moduleSearch(scope: ProjectScope, query: string) {
  return Object.fromEntries(bundledModules.flatMap(module => module.search ? [[module.metadata.id,
    query && moduleEnabled(scope.project.id, module) ? module.search(scope, query) : []]] : []));
}
