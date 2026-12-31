import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Router } from 'express';
import { type ProjectScope } from './core.js';
type ModuleMetadata = {
    id: string;
    name: string;
    description: string;
    required?: boolean;
    status: 'implemented';
};
export interface BundledModule {
    metadata: ModuleMetadata;
    rest?: (scope: (projectId: string) => ProjectScope) => Router;
    mcp?: (server: McpServer, scope: (projectId: string) => ProjectScope) => void;
    search?: (scope: ProjectScope, query: string) => unknown[];
}
export declare const bundledModules: readonly BundledModule[];
export declare function moduleEnabled(projectId: string, module: BundledModule): boolean;
export declare function listModules(scope: ProjectScope): {
    enabled: boolean;
    id: string;
    name: string;
    description: string;
    required?: boolean;
    status: "implemented";
}[];
export declare function setModuleEnabled(scope: ProjectScope, id: string, enabled: boolean): {
    id: string;
    enabled: boolean;
};
export declare function moduleSearch(scope: ProjectScope, query: string): {
    [k: string]: unknown[];
};
export {};
