export type Entry = {
  id: string;
  title: string;
  category: string;
  status: string;
  summary: string;
  content: string;
  tags: string[];
  updated_at: string;
};

export type Project = {
  id: string;
  name: string;
  brief: string;
  created_at: string;
  updated_at: string;
};

export type ModuleInfo = {
  id: string;
  name: string;
  description: string;
  required?: boolean;
  dependencies?: string[];
  status: 'implemented' | 'scaffold';
  enabled: boolean;
};

export type EntryInput = {
  title: string;
  category: string;
  status: string;
  summary: string;
  content: string;
  tags: string[];
};

export type ProjectCreateInput = { name: string; brief?: string };
export type ProjectUpdateInput = { name?: string; brief?: string };

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Request failed. Please try again.';
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body,
    signal: options.signal,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const payload: unknown = await response.json();
      if (payload && typeof payload === 'object' && 'error' in payload) {
        const candidate = (payload as { error?: unknown }).error;
        if (typeof candidate === 'string' && candidate.trim()) message = candidate;
      }
    } catch {
      // Keep the status-based message when the body is not JSON.
    }
    throw new ApiError(message, response.status);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

/**
 * Project-scoped API callbacks. Every path segment is encoded and every call is
 * rooted at the active project so project content can never leak between projects.
 */
export function projectApi(projectId: string) {
  const base = `/api/projects/${encodeURIComponent(projectId)}`;
  return {
    projectId,
    base,
    exportUrl: `${base}/export/markdown`,
    listEntries: (signal?: AbortSignal) => request<Entry[]>(`${base}/entries`, { signal }),
    createEntry: (input: EntryInput) =>
      request<{ id: string }>(`${base}/entries`, { method: 'POST', body: input }),
    updateEntry: (entryId: string, input: EntryInput) =>
      request<{ id: string; updated_at: string }>(
        `${base}/entries/${encodeURIComponent(entryId)}`,
        { method: 'PUT', body: input },
      ),
    forModule: (moduleId: string) => <T,>(segments: string[] = [], options?: RequestOptions) =>
      request<T>([base, ...[moduleId, ...segments].map(encodeURIComponent)].join('/'), options),
    listModules: (signal?: AbortSignal) =>
      request<ModuleInfo[]>(`${base}/modules`, { signal }),
    setModuleEnabled: (moduleId: string, enabled: boolean) =>
      request<{ id: string; enabled: boolean }>(
        `${base}/modules/${encodeURIComponent(moduleId)}`,
        { method: 'PATCH', body: { enabled } },
      ),
  };
}

export type ProjectApi = ReturnType<typeof projectApi>;

function normalizeProjectList(payload: unknown): Project[] {
  if (Array.isArray(payload)) return payload as Project[];
  if (payload && typeof payload === 'object') {
    const nested = (payload as { projects?: unknown }).projects;
    if (Array.isArray(nested)) return nested as Project[];
  }
  return [];
}

export const projectsApi = {
  list: async (signal?: AbortSignal): Promise<Project[]> =>
    normalizeProjectList(await request<unknown>('/api/projects', { signal })),
  create: (input: ProjectCreateInput): Promise<Project> =>
    request<Project>('/api/projects', { method: 'POST', body: input }),
  update: (projectId: string, input: ProjectUpdateInput): Promise<Project> =>
    request<Project>(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'PATCH',
      body: input,
    }),
};
