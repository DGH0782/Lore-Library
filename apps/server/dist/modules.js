import { ServiceError } from './core.js';
import { db } from './db.js';
import { terminologyModule } from './modules/terminology.js';
export const bundledModules = [
    { metadata: { id: 'lore-archive', name: 'Lore Archive', description: 'Create, edit, organize and cross-reference lore entries.', required: true, status: 'implemented' } },
    terminologyModule
];
export function moduleEnabled(projectId, module) {
    if (module.metadata.required)
        return true;
    const setting = db.prepare('SELECT enabled FROM module_settings WHERE project_id = ? AND module_id = ?')
        .get(projectId, module.metadata.id);
    return setting?.enabled !== 0;
}
export function listModules(scope) {
    return bundledModules.map(module => ({ ...module.metadata, enabled: moduleEnabled(scope.project.id, module) }));
}
export function setModuleEnabled(scope, id, enabled) {
    const module = bundledModules.find(item => item.metadata.id === id);
    if (!module)
        throw new ServiceError(404, 'Module not found');
    if (module.metadata.required)
        throw new ServiceError(400, 'Required modules cannot be changed');
    db.prepare(`INSERT INTO module_settings(project_id,module_id,enabled) VALUES(?,?,?)
    ON CONFLICT(project_id,module_id) DO UPDATE SET enabled=excluded.enabled`)
        .run(scope.project.id, id, enabled ? 1 : 0);
    return { id, enabled };
}
export function moduleSearch(scope, query) {
    return Object.fromEntries(bundledModules.flatMap(module => module.search ? [[module.metadata.id,
            query && moduleEnabled(scope.project.id, module) ? module.search(scope, query) : []]] : []));
}
