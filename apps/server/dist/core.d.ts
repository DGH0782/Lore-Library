import { z } from 'zod';
export declare class ServiceError extends Error {
    status: number;
    constructor(status: number, message: string);
}
declare const entryLink: z.ZodObject<{
    target_id: z.ZodString;
    relation: z.ZodDefault<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    target_id: string;
    relation: string;
}, {
    target_id: string;
    relation?: string | undefined;
}>;
export type Project = {
    id: string;
    name: string;
    brief: string;
    created_at: string;
    updated_at: string;
};
type EntryRow = {
    id: string;
    title: string;
    category: string;
    status: string;
    summary: string;
    content: string;
    tags: string;
    created_at: string;
    updated_at: string;
};
type Link = z.infer<typeof entryLink>;
export type EntryFilters = {
    query?: string;
    category?: string;
    status?: string;
    limit?: number;
};
export declare function readStringList(data: string): string[];
declare const entryDto: (row: EntryRow) => {
    tags: string[];
    id: string;
    title: string;
    category: string;
    status: string;
    summary: string;
    content: string;
    created_at: string;
    updated_at: string;
};
export declare const likePattern: (query: string) => string;
export declare function listProjects(): Project[];
export declare function getProject(id: string): Project;
export declare function createProject(input: unknown): Project;
export declare function updateProject(id: string, input: unknown): Project;
export declare function openProject(projectId: string): {
    project: Project;
    entries: {
        list({ query, category, status, limit }?: EntryFilters): {
            tags: string[];
            id: string;
            title: string;
            category: string;
            status: string;
            summary: string;
            content: string;
            created_at: string;
            updated_at: string;
        }[];
        get(id: string): {
            links: {
                target_id: string;
                relation: string;
            }[];
            tags: string[];
            id: string;
            title: string;
            category: string;
            status: string;
            summary: string;
            content: string;
            created_at: string;
            updated_at: string;
        };
        categories(): unknown[];
        create(input: unknown): {
            id: string;
        };
        update(id: string, input: unknown): {
            id: string;
            updated_at: string;
        };
        remove(id: string): void;
        replaceLinks(id: string, input: unknown): {
            links: {
                target_id: string;
                relation: string;
            }[];
        };
        revisions(id: string): unknown[];
        exportMarkdown(): string;
    };
};
export type ProjectScope = ReturnType<typeof openProject>;
type MarkdownEntry = ReturnType<typeof entryDto> & {
    links?: Link[];
};
export declare function entryMarkdown(entry: MarkdownEntry): string;
export {};
