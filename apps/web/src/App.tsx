import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  BookOpen,
  Download,
  LayoutDashboard,
  Library,
  Plus,
  Puzzle,
  Search,
  Settings,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { errorMessage, isAbortError, projectApi, projectsApi } from './api';
import type {
  Entry,
  EntryInput,
  ModuleInfo,
  Project,
  ProjectUpdateInput,
} from './api';
import type { ProjectApi } from './api';
import { contributionIds, contributionMap, frontendContributions } from './contributions';

type CoreNavItem = { id: string; label: string; icon: LucideIcon };

const workspaceNav: CoreNavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'lore', label: 'Lore Archive', icon: BookOpen },
];

const modulesNavItem: CoreNavItem = { id: 'modules', label: 'Modules', icon: Puzzle };

const CORE_PAGE_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  lore: 'Lore Archive',
  modules: 'Modules',
  settings: 'Settings',
};

const ENTRY_STATUSES = [
  'draft',
  'in-development',
  'under-review',
  'confirmed',
  'canon',
  'deprecated',
  'archived',
];

type EntryFormState = {
  title: string;
  category: string;
  status: string;
  summary: string;
  content: string;
  tags: string;
};

const EMPTY_ENTRY_FORM: EntryFormState = {
  title: '',
  category: 'general',
  status: 'draft',
  summary: '',
  content: '',
  tags: '',
};

function isModuleEnabled(modules: ModuleInfo[], moduleId: string): boolean {
  return modules.some((module) => module.id === moduleId && module.enabled);
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  const [page, setPage] = useState('dashboard');
  const [query, setQuery] = useState('');

  const [entries, setEntries] = useState<Entry[]>([]);
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [selected, setSelected] = useState<Entry | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<EntryFormState>(EMPTY_ENTRY_FORM);
  const [savingEntry, setSavingEntry] = useState(false);
  const [entrySaveError, setEntrySaveError] = useState<string | null>(null);

  const [modulePending, setModulePending] = useState<Set<string>>(new Set<string>());
  const [moduleError, setModuleError] = useState<string | null>(null);

  const [creatingProject, setCreatingProject] = useState(false);

  const activeProjectIdRef = useRef<string | null>(null);
  const projectsSeq = useRef(0);
  const projectLoadSeq = useRef(0);
  const projectAbort = useRef<AbortController | null>(null);
  // Increments whenever the active project changes (including away and back), so
  // late responses from a previous project epoch are always discarded.
  const switchEpoch = useRef(0);

  const activeProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );

  const api = useMemo<ProjectApi | null>(
    () => (activeProjectId ? projectApi(activeProjectId) : null),
    [activeProjectId],
  );

  const resetProjectView = useCallback(() => {
    setEntries([]);
    setModules([]);
    setQuery('');
    setSelected(null);
    setEditing(false);
    setForm(EMPTY_ENTRY_FORM);
    setEntrySaveError(null);
    setSavingEntry(false);
    setModulePending(new Set<string>());
    setModuleError(null);
    setDataError(null);
  }, []);

  /**
   * Loads every project-scoped collection from the project-scoped endpoints.
   * A sequence number and AbortController make sure only the newest load for
   * the active project can write state.
   */
  const runProjectLoad = useCallback(async (projectId: string, showLoading = false) => {
    const seq = ++projectLoadSeq.current;
    projectAbort.current?.abort();
    const controller = new AbortController();
    projectAbort.current = controller;
    if (showLoading) setDataLoading(true);
    setDataError(null);
    try {
      const client = projectApi(projectId);
      const [entriesData, modulesData] = await Promise.all([
        client.listEntries(controller.signal),
        client.listModules(controller.signal),
      ]);
      if (
        seq !== projectLoadSeq.current ||
        activeProjectIdRef.current !== projectId ||
        controller.signal.aborted
      ) {
        return;
      }
      setEntries(entriesData);
      setModules(modulesData);
      setDataLoading(false);
    } catch (error) {
      if (
        seq !== projectLoadSeq.current ||
        activeProjectIdRef.current !== projectId ||
        controller.signal.aborted ||
        isAbortError(error)
      ) {
        return;
      }
      setDataError(errorMessage(error));
      setDataLoading(false);
    }
  }, []);

  const selectProject = useCallback(
    (projectId: string) => {
      if (!projectId || activeProjectIdRef.current === projectId) return;
      projectLoadSeq.current += 1;
      projectAbort.current?.abort();
      projectAbort.current = null;
      switchEpoch.current += 1;
      activeProjectIdRef.current = projectId;
      setActiveProjectId(projectId);
      resetProjectView();
      setDataLoading(true);
      setCreatingProject(false);
      // Never leave the user on a module page that belongs to the previous project.
      setPage((current) => (contributionIds.has(current) ? 'dashboard' : current));
    },
    [resetProjectView],
  );

  const loadProjects = useCallback(
    async (signal?: AbortSignal) => {
      const seq = ++projectsSeq.current;
      setProjectsLoading(true);
      setProjectsError(null);
      try {
        const list = await projectsApi.list(signal);
        if (seq !== projectsSeq.current) return;
        setProjects(list);
        setProjectsLoading(false);
        const current = activeProjectIdRef.current;
        const nextId =
          current && list.some((project) => project.id === current) ? current : list[0]?.id ?? null;
        if (nextId === null) {
          projectLoadSeq.current += 1;
          projectAbort.current?.abort();
          projectAbort.current = null;
          switchEpoch.current += 1;
          activeProjectIdRef.current = null;
          setActiveProjectId(null);
          resetProjectView();
          setDataLoading(false);
        } else if (nextId !== current) {
          selectProject(nextId);
        }
      } catch (error) {
        if (isAbortError(error) || seq !== projectsSeq.current) return;
        setProjectsLoading(false);
        setProjectsError(errorMessage(error));
      }
    },
    [resetProjectView, selectProject],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadProjects(controller.signal);
    return () => controller.abort();
  }, [loadProjects]);

  useEffect(() => {
    if (!activeProjectId) return;
    activeProjectIdRef.current = activeProjectId;
    void runProjectLoad(activeProjectId);
    return () => {
      projectLoadSeq.current += 1;
      projectAbort.current?.abort();
      projectAbort.current = null;
    };
  }, [activeProjectId, runProjectLoad]);

  const requestedContribution = contributionMap.get(page);
  const effectivePage =
    requestedContribution && !isModuleEnabled(modules, requestedContribution.id)
      ? 'dashboard'
      : page;
  const activeContribution = contributionMap.get(effectivePage);
  const contributionApi = useMemo(
    () => api && activeContribution ? api.forModule(activeContribution.id) : null,
    [api, activeContribution],
  );
  const pageLabel =
    effectivePage === 'settings'
      ? 'Settings'
      : activeContribution?.nav.label ?? CORE_PAGE_LABELS[effectivePage] ?? 'Dashboard';

  // If a module is disabled while its page is active, hide that page by moving
  // to the dashboard. Navigation availability itself comes from the module GET.
  useEffect(() => {
    if (effectivePage !== page) setPage(effectivePage);
  }, [effectivePage, page]);

  const availableContributions = frontendContributions.filter((contribution) =>
    isModuleEnabled(modules, contribution.id),
  );

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) =>
      [entry.title, entry.id, entry.summary, entry.content, entry.category, ...entry.tags]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [entries, query]);

  function navigate(nextPage: string) {
    setPage(nextPage);
    setEditing(false);
    setSelected(null);
    setEntrySaveError(null);
  }

  function startNew() {
    setSelected(null);
    setForm(EMPTY_ENTRY_FORM);
    setEntrySaveError(null);
    setEditing(true);
  }

  function startEdit(entry: Entry) {
    setSelected(entry);
    setForm({
      title: entry.title,
      category: entry.category,
      status: entry.status,
      summary: entry.summary,
      content: entry.content,
      tags: entry.tags.join(', '),
    });
    setEntrySaveError(null);
    setEditing(true);
  }

  function closeEditor() {
    if (savingEntry) return;
    setEditing(false);
    setSelected(null);
    setEntrySaveError(null);
  }

  async function saveEntry() {
    if (!activeProjectId || savingEntry) return;
    const projectId = activeProjectId;
    const epoch = switchEpoch.current;
    const title = form.title.trim();
    if (!title) return;
    setSavingEntry(true);
    setEntrySaveError(null);
    try {
      const client = projectApi(projectId);
      const payload: EntryInput = {
        title,
        category: form.category.trim() || 'general',
        status: form.status,
        summary: form.summary,
        content: form.content,
        tags: form.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      };
      if (selected) await client.updateEntry(selected.id, payload);
      else await client.createEntry(payload);
      if (activeProjectIdRef.current !== projectId || switchEpoch.current !== epoch) return;
      setEditing(false);
      setSelected(null);
      setForm(EMPTY_ENTRY_FORM);
      // Refresh from the server so the archive reflects the saved entry.
      await runProjectLoad(projectId);
    } catch (error) {
      if (isAbortError(error)) return;
      if (activeProjectIdRef.current === projectId && switchEpoch.current === epoch) {
        setEntrySaveError(errorMessage(error));
      }
    } finally {
      if (activeProjectIdRef.current === projectId && switchEpoch.current === epoch) {
        setSavingEntry(false);
      }
    }
  }

  async function toggleModule(moduleId: string, enabled: boolean) {
    if (!activeProjectId) return;
    const projectId = activeProjectId;
    const epoch = switchEpoch.current;
    setModuleError(null);
    setModulePending((previous) => {
      const next = new Set(previous);
      next.add(moduleId);
      return next;
    });
    try {
      const client = projectApi(projectId);
      await client.setModuleEnabled(moduleId, enabled);
      if (activeProjectIdRef.current !== projectId || switchEpoch.current !== epoch) return;
      // Re-read the module GET rather than trusting the PATCH body, so nav
      // availability always reflects the authoritative per-project state.
      await runProjectLoad(projectId);
    } catch (error) {
      if (isAbortError(error)) return;
      if (activeProjectIdRef.current === projectId && switchEpoch.current === epoch) {
        setModuleError(errorMessage(error));
      }
    } finally {
      if (activeProjectIdRef.current === projectId && switchEpoch.current === epoch) {
        setModulePending((previous) => {
          const next = new Set(previous);
          next.delete(moduleId);
          return next;
        });
      }
    }
  }

  async function createProject(input: { name: string; brief: string }) {
    const name = input.name.trim();
    const brief = input.brief.trim();
    if (!name) throw new Error('Project name is required.');
    const created = await projectsApi.create(brief ? { name, brief } : { name });
    // Invalidate any in-flight project list load so a stale response cannot
    // overwrite this fresh project or switch the active project back.
    projectsSeq.current += 1;
    setProjectsLoading(false);
    setProjectsError(null);
    setProjects((previous) => {
      if (previous.some((project) => project.id === created.id)) {
        return previous.map((project) => (project.id === created.id ? created : project));
      }
      return [...previous, created];
    });
    setCreatingProject(false);
    if (activeProjectIdRef.current === created.id) {
      void runProjectLoad(created.id);
    } else {
      selectProject(created.id);
    }
  }

  async function updateProject(projectId: string, input: ProjectUpdateInput): Promise<Project> {
    const updated = await projectsApi.update(projectId, input);
    // A pending initial/refresh list load must not replace the edited project
    // with the older server snapshot.
    projectsSeq.current += 1;
    setProjectsLoading(false);
    setProjectsError(null);
    setProjects((previous) =>
      previous.map((project) => (project.id === updated.id ? updated : project)),
    );
    return updated;
  }

  let content: ReactNode;

  if (!activeProjectId) {
    if (projectsError && projects.length === 0) {
      content = (
        <div className="empty" role="alert">
          <Library size={25} />
          <h3>Could not load projects</h3>
          <p>{projectsError}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              void loadProjects();
            }}
          >
            Retry
          </button>
        </div>
      );
    } else if (projectsLoading) {
      content = <div className="loading-state">Loading projects…</div>;
    } else {
      content = (
        <div className="empty">
          <Library size={25} />
          <h3>No projects yet</h3>
          <p>Create a project to start building your lore library.</p>
          <button type="button" className="primary" onClick={() => setCreatingProject(true)}>
            <Plus size={15} /> New project
          </button>
        </div>
      );
    }
  } else if (!activeProject) {
    content = <div className="loading-state">Loading project…</div>;
  } else {
    content = (
      <>
        {dataError && (
          <ErrorBanner
            message={dataError}
            onRetry={() => {
              void runProjectLoad(activeProjectId, true);
            }}
          />
        )}

        {effectivePage === 'dashboard' && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">OVERVIEW</div>
                <h1>Dashboard</h1>
                <p>Your project's knowledge at a glance.</p>
              </div>
              <button
                type="button"
                className="primary"
                onClick={startNew}
                disabled={dataLoading}
              >
                <Plus size={16} /> New entry
              </button>
            </div>
            {dataLoading ? (
              <LoadingState text="Loading project data…" />
            ) : dataError ? null : (
              <>
                <div className="stats">
                  <Stat label="Lore entries" value={entries.length} />
                  <Stat
                    label="Canon entries"
                    value={entries.filter((entry) => entry.status === 'canon').length}
                  />
                  <Stat
                    label="In development"
                    value={entries.filter((entry) => entry.status === 'in-development').length}
                  />
                  <Stat label="Enabled modules" value={modules.filter((module) => module.enabled).length} />
                </div>
                <div className="section-head">
                  <h2>Recently updated</h2>
                  <button type="button" className="text-button" onClick={() => setPage('lore')}>
                    View archive →
                  </button>
                </div>
                <div className="entry-list">
                  {entries.slice(0, 6).map((entry) => (
                    <EntryRow key={entry.id} entry={entry} onClick={() => startEdit(entry)} />
                  ))}
                  {entries.length === 0 && (
                    <Empty
                      title="Your archive is empty"
                      text="Create your first lore entry to get started."
                      action={startNew}
                    />
                  )}
                </div>
              </>
            )}
          </>
        )}

        {effectivePage === 'lore' && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">KNOWLEDGE BASE</div>
                <h1>Lore Archive</h1>
                <p>Organize and connect your project's lore.</p>
              </div>
              <button
                type="button"
                className="primary"
                onClick={startNew}
                disabled={dataLoading}
              >
                <Plus size={16} /> New entry
              </button>
            </div>
            {dataLoading ? (
              <LoadingState text="Loading project data…" />
            ) : dataError ? null : (
              <>
                <div className="filter-line">
                  <span>{filteredEntries.length} entries</span>
                  <span>Search by title, content, category or tag</span>
                </div>
                <div className="entry-list">
                  {filteredEntries.map((entry) => (
                    <EntryRow key={entry.id} entry={entry} onClick={() => startEdit(entry)} />
                  ))}
                  {filteredEntries.length === 0 && (
                    <Empty
                      title="No matching entries"
                      text="Try another search or create a new entry."
                      action={startNew}
                    />
                  )}
                </div>
              </>
            )}
          </>
        )}

        {effectivePage === 'modules' && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">CONFIGURATION</div>
                <h1>Modules</h1>
                <p>
                  Enable only the tools your project needs. Disabling a module preserves its data.
                </p>
              </div>
            </div>
            {moduleError && <ErrorBanner message={moduleError} />}
            {dataLoading && modules.length === 0 ? (
              <LoadingState text="Loading modules…" />
            ) : modules.length > 0 ? (
              <div className="module-grid">
                {modules.map((module) => (
                  <ModuleCard
                    key={module.id}
                    module={module}
                    pending={modulePending.has(module.id)}
                    onToggle={(moduleId, enabled) => {
                      void toggleModule(moduleId, enabled);
                    }}
                  />
                ))}
              </div>
            ) : !dataError ? (
              <div className="empty">
                <Puzzle size={25} />
                <h3>No modules registered</h3>
                <p>This project has no available modules.</p>
              </div>
            ) : null}
          </>
        )}

        {effectivePage === 'settings' && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">PREFERENCES</div>
                <h1>Settings</h1>
                <p>Project information and integration endpoints.</p>
              </div>
            </div>
            <div className="settings-card">
              <h3>Project brief</h3>
              <p>Update the name and brief for the active project.</p>
              <ProjectDetailsForm
                key={activeProject.id}
                project={activeProject}
                onSave={updateProject}
              />
            </div>
            <div className="settings-card">
              <h3>AI integration</h3>
              <p>Connect an MCP-compatible client to the read-only lore tools.</p>
              <div className="endpoint">
                <code>/mcp/{encodeURIComponent(activeProject.id)}</code>
                <span>Streamable HTTP · Read-only</span>
              </div>
              <p className="hint">
                Use /mcp for project discovery. This endpoint advertises the lore tools and any enabled module tools.
              </p>
            </div>
            <div className="settings-card">
              <h3>Data portability</h3>
              <p>Export the active project's lore archive as Markdown.</p>
              {api ? (
                <a className="secondary-button" href={api.exportUrl}>
                  <Download size={15} /> Download Markdown export
                </a>
              ) : (
                <span className="muted-text">Select a project to export its archive.</span>
              )}
            </div>
          </>
        )}

        {activeContribution && contributionApi && (
          <activeContribution.Page
            key={`${activeProjectId}:${activeContribution.id}`}
            projectId={activeProjectId}
            api={contributionApi}
          />
        )}
      </>
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Library size={20} />
          </div>
          <div>
            <b>LORE ARCHIVE</b>
            <small>Knowledge workspace</small>
          </div>
        </div>

        <div className="workspace-label">PROJECT</div>
        <div className="project-picker">
          <select
            aria-label="Active project"
            value={activeProjectId ?? ''}
            onChange={(event) => selectProject(event.target.value)}
            disabled={projects.length === 0}
          >
            {projects.length === 0 && (
              <option value="">{projectsLoading ? 'Loading projects…' : 'No projects'}</option>
            )}
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="new-project-button"
            onClick={() => setCreatingProject(true)}
            disabled={projectsLoading && projects.length === 0}
          >
            <Plus size={13} /> New project
          </button>
        </div>
        {projectsError && (
          <div className="sidebar-error" role="alert">
            <span>Projects: {projectsError}</span>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                void loadProjects();
              }}
            >
              Retry
            </button>
          </div>
        )}

        <div className="workspace-label nav-section-label">WORKSPACE</div>
        <nav aria-label="Workspace">
          {workspaceNav.map((item) => (
            <button
              key={item.id}
              type="button"
              className={effectivePage === item.id ? 'nav active' : 'nav'}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={17} />
              {item.label}
            </button>
          ))}
          {availableContributions.map((contribution) => (
            <button
              key={contribution.id}
              type="button"
              className={effectivePage === contribution.id ? 'nav active' : 'nav'}
              onClick={() => navigate(contribution.id)}
            >
              <contribution.nav.icon size={17} />
              {contribution.nav.label}
            </button>
          ))}
          <button
            type="button"
            className={effectivePage === modulesNavItem.id ? 'nav active' : 'nav'}
            onClick={() => navigate(modulesNavItem.id)}
          >
            <modulesNavItem.icon size={17} />
            {modulesNavItem.label}
          </button>
        </nav>

        <div className="sidebar-bottom">
          <div className="workspace-label">SYSTEM</div>
          <button
            type="button"
            className={effectivePage === 'settings' ? 'nav active' : 'nav'}
            onClick={() => navigate('settings')}
          >
            <Settings size={17} /> Settings
          </button>
          <div className="version">LORE ARCHIVE · V0.1.0</div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumb">
            Workspace <span>/</span>{' '}
            {activeProject && (
              <>
                {activeProject.name} <span>/</span>{' '}
              </>
            )}
            {pageLabel}
          </div>
          <div className="global-search">
            <Search size={16} />
            <input
              placeholder="Search this archive..."
              value={query}
              disabled={!activeProjectId}
              onChange={(event) => {
                setQuery(event.target.value);
                // The search box lives in the global topbar and filters the
                // archive, so typing from any other page should show results.
                if (effectivePage !== 'lore') setPage('lore');
              }}
            />
            <kbd>⌘ K</kbd>
          </div>
          {api ? (
            <a className="export" href={api.exportUrl}>
              <Download size={15} /> Export
            </a>
          ) : (
            <span className="export disabled">
              <Download size={15} /> Export
            </span>
          )}
        </header>

        <div className="content">{content}</div>
      </main>

      {editing && activeProjectId && (
        <div className="overlay">
          <div
            className="editor"
            role="dialog"
            aria-modal="true"
            aria-label={selected ? 'Edit entry' : 'New entry'}
          >
            <div className="editor-head">
              <div>
                <div className="eyebrow">LORE ENTRY</div>
                <h2>{selected ? 'Edit entry' : 'New entry'}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={closeEditor}
                disabled={savingEntry}
                aria-label="Close entry editor"
              >
                ×
              </button>
            </div>
            <div className="editor-body">
              {entrySaveError && (
                <div className="error-banner" role="alert">
                  {entrySaveError}
                </div>
              )}
              <label>
                Title
                <input
                  value={form.title}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, title: event.target.value }))
                  }
                  disabled={savingEntry}
                  autoFocus
                />
              </label>
              <div className="two-col">
                <label>
                  Category
                  <input
                    value={form.category}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, category: event.target.value }))
                    }
                    disabled={savingEntry}
                  />
                </label>
                <label>
                  Status
                  <select
                    value={form.status}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, status: event.target.value }))
                    }
                    disabled={savingEntry}
                  >
                    {!ENTRY_STATUSES.includes(form.status) && (
                      <option value={form.status}>{form.status}</option>
                    )}
                    {ENTRY_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Summary
                <textarea
                  rows={2}
                  value={form.summary}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, summary: event.target.value }))
                  }
                  disabled={savingEntry}
                />
              </label>
              <label>
                Content (Markdown supported)
                <textarea
                  className="content-editor"
                  rows={13}
                  value={form.content}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, content: event.target.value }))
                  }
                  disabled={savingEntry}
                />
              </label>
              <label>
                Tags <small>Comma-separated</small>
                <input
                  value={form.tags}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, tags: event.target.value }))
                  }
                  placeholder="history, empire, magic"
                  disabled={savingEntry}
                />
              </label>
            </div>
            <div className="editor-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={closeEditor}
                disabled={savingEntry}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  void saveEntry();
                }}
                disabled={!form.title.trim() || savingEntry}
              >
                {savingEntry ? 'Saving…' : 'Save entry'}
              </button>
            </div>
          </div>
        </div>
      )}

      {creatingProject && (
        <div className="overlay">
          <div
            className="editor compact"
            role="dialog"
            aria-modal="true"
            aria-label="New project"
          >
            <ProjectCreateForm
              onCreate={createProject}
              onCancel={() => setCreatingProject(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function EntryRow({ entry, onClick }: { entry: Entry; onClick: () => void }) {
  return (
    <button type="button" className="entry-row" onClick={onClick}>
      <div className="entry-main">
        <div className="entry-title">{entry.title}</div>
        <div className="entry-summary">
          {entry.summary || entry.content.slice(0, 130) || 'No summary provided.'}
        </div>
        <div className="entry-meta">
          <code>{entry.id}</code>
          <span>{entry.category}</span>
          {entry.tags.slice(0, 3).map((tag) => (
            <span className="tag" key={tag}>
              {tag}
            </span>
          ))}
        </div>
      </div>
      <span className={`status status-${entry.status}`}>{entry.status}</span>
    </button>
  );
}

function Empty({ title, text, action }: { title: string; text: string; action: () => void }) {
  return (
    <div className="empty">
      <BookOpen size={25} />
      <h3>{title}</h3>
      <p>{text}</p>
      <button type="button" className="secondary-button" onClick={action}>
        <Plus size={15} /> Create
      </button>
    </div>
  );
}

function LoadingState({ text }: { text: string }) {
  return (
    <div className="loading-state" role="status">
      {text}
    </div>
  );
}

function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-banner" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="text-button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

function ModuleCard({
  module,
  pending,
  onToggle,
}: {
  module: ModuleInfo;
  pending: boolean;
  onToggle: (moduleId: string, enabled: boolean) => void;
}) {
  const planned = module.status === 'scaffold';
  return (
    <article className="module-card">
      <div className="module-card-head">
        <div className="module-symbol">
          <Puzzle size={18} />
        </div>
        <span className={planned ? 'pill muted' : 'pill green'}>
          {planned ? 'planned' : 'implemented'}
        </span>
      </div>
      <h3>{module.name}</h3>
      <p>{module.description}</p>
      <div className="module-foot">
        {planned ? (
          <span className="muted-text">Planned · not available yet</span>
        ) : module.required ? (
          <span className="muted-text">Required</span>
        ) : (
          <label
            className="switch"
            title={`${module.enabled ? 'Disable' : 'Enable'} ${module.name}`}
          >
            <input
              type="checkbox"
              checked={module.enabled}
              disabled={pending}
              aria-label={`Enable ${module.name}`}
              onChange={(event) => onToggle(module.id, event.target.checked)}
            />
            <span />
          </label>
        )}
      </div>
    </article>
  );
}

function ProjectCreateForm({
  onCreate,
  onCancel,
}: {
  onCreate: (input: { name: string; brief: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [brief, setBrief] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onCreate({ name: trimmedName, brief });
    } catch (err) {
      if (!isAbortError(err) && mounted.current) setError(errorMessage(err));
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="project-create-form">
      <div className="editor-head">
        <div>
          <div className="eyebrow">PROJECT</div>
          <h2>New project</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onCancel}
          disabled={saving}
          aria-label="Close new project"
        >
          ×
        </button>
      </div>
      <div className="editor-body">
        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
        <label>
          Name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={saving}
            autoFocus
            placeholder="e.g. The Ashen Realms"
          />
        </label>
        <label>
          Brief <small>Optional</small>
          <textarea
            rows={5}
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            disabled={saving}
            placeholder="A short description of this project."
          />
        </label>
      </div>
      <div className="editor-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </button>
        <button type="submit" className="primary" disabled={!name.trim() || saving}>
          {saving ? 'Creating…' : 'Create project'}
        </button>
      </div>
    </form>
  );
}

function ProjectDetailsForm({
  project,
  onSave,
}: {
  project: Project;
  onSave: (projectId: string, input: ProjectUpdateInput) => Promise<Project>;
}) {
  const [name, setName] = useState(project.name);
  const [brief, setBrief] = useState(project.brief ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await onSave(project.id, { name: trimmedName, brief });
      if (!mounted.current) return;
      setName(updated.name);
      setBrief(updated.brief ?? '');
      setSaved(true);
    } catch (err) {
      if (!isAbortError(err) && mounted.current) setError(errorMessage(err));
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const dirty = name.trim() !== project.name || brief !== (project.brief ?? '');

  return (
    <form className="settings-form" onSubmit={submit}>
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}
      {saved && (
        <div className="success-banner" role="status">
          Project details saved.
        </div>
      )}
      <label>
        Project name
        <input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
          disabled={saving}
        />
      </label>
      <label>
        Project brief
        <textarea
          rows={4}
          value={brief}
          onChange={(event) => {
            setBrief(event.target.value);
            setSaved(false);
          }}
          disabled={saving}
          placeholder="What is this project about?"
        />
      </label>
      <div className="settings-form-actions">
        <button
          type="submit"
          className="primary"
          disabled={!name.trim() || saving || !dirty}
        >
          {saving ? 'Saving…' : 'Save project details'}
        </button>
      </div>
    </form>
  );
}
