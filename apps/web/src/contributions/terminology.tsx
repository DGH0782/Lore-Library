import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Tags } from 'lucide-react';
import { errorMessage, isAbortError } from '../api';
import type { ContributionPageProps, FrontendContribution } from './types';

type Term = { id: string; term: string; definition: string };

/**
 * Bundled Terminology module page. It owns its own form/loading/error state and
 * talks to the project-scoped API callback supplied by the host, so switching
 * projects (which remounts this page) clears every stale result and form.
 */
export function TerminologyPage({ api }: ContributionPageProps) {
  const [terms, setTerms] = useState<Term[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [definition, setDefinition] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const loadSeq = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadError(null);
    api<Term[]>([], { signal: controller.signal })
      .then((list) => {
        if (seq !== loadSeq.current || controller.signal.aborted) return;
        setTerms(list);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (seq !== loadSeq.current || controller.signal.aborted || isAbortError(error)) return;
        setLoadError(errorMessage(error));
        setLoading(false);
      });
    return () => controller.abort();
  }, [api, reloadKey]);

  function openForm() {
    setTerm('');
    setDefinition('');
    setSaveError(null);
    setFormOpen(true);
  }

  function closeForm() {
    if (saving) return;
    setFormOpen(false);
    setTerm('');
    setDefinition('');
    setSaveError(null);
  }

  async function saveTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTerm = term.trim();
    const trimmedDefinition = definition.trim();
    if (!trimmedTerm || !trimmedDefinition || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api<{ id: string }>([], { method: 'POST', body: { term: trimmedTerm, definition: trimmedDefinition } });
      if (!mounted.current) return;
      setTerm('');
      setDefinition('');
      setFormOpen(false);
      setReloadKey((key) => key + 1);
    } catch (error) {
      if (!isAbortError(error) && mounted.current) setSaveError(errorMessage(error));
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const showInitialLoading = loading && terms.length === 0 && !loadError;

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">REFERENCE</div>
          <h1>Terminology</h1>
          <p>A shared glossary for project-specific language.</p>
        </div>
        <button type="button" className="primary" onClick={openForm}>
          <Plus size={16} /> Add term
        </button>
      </div>

      {loadError && (
        <div className="error-banner" role="alert">
          <span>Could not load terminology: {loadError}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => setReloadKey((key) => key + 1)}
          >
            Retry
          </button>
        </div>
      )}

      {showInitialLoading && <div className="loading-state">Loading terminology…</div>}

      {!loading && !loadError && terms.length === 0 && (
        <div className="empty">
          <Tags size={25} />
          <h3>No terminology yet</h3>
          <p>Add definitions for names, concepts and specialized vocabulary.</p>
          <button type="button" className="secondary-button" onClick={openForm}>
            <Plus size={15} /> Add term
          </button>
        </div>
      )}

      {terms.length > 0 && (
        <div className="term-list">
          {terms.map((item) => (
            <article className="term-card" key={item.id}>
              <div>
                <h3>{item.term}</h3>
                <p>{item.definition}</p>
              </div>
              <code>{item.id}</code>
            </article>
          ))}
        </div>
      )}

      {formOpen && (
        <div className="overlay">
          <div className="editor compact" role="dialog" aria-modal="true" aria-label="Add terminology">
            <form onSubmit={saveTerm} className="project-create-form">
              <div className="editor-head">
                <div>
                  <div className="eyebrow">GLOSSARY</div>
                  <h2>Add terminology</h2>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  onClick={closeForm}
                  disabled={saving}
                  aria-label="Close terminology form"
                >
                  ×
                </button>
              </div>
              <div className="editor-body">
                {saveError && (
                  <div className="error-banner" role="alert">
                    {saveError}
                  </div>
                )}
                <label>
                  Term
                  <input
                    value={term}
                    onChange={(event) => setTerm(event.target.value)}
                    disabled={saving}
                    autoFocus
                  />
                </label>
                <label>
                  Definition
                  <textarea
                    rows={5}
                    value={definition}
                    onChange={(event) => setDefinition(event.target.value)}
                    disabled={saving}
                  />
                </label>
              </div>
              <div className="editor-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={closeForm}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary"
                  disabled={!term.trim() || !definition.trim() || saving}
                >
                  {saving ? 'Saving…' : 'Save term'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

/** Bundled frontend contribution for the Terminology module. */
export const terminologyContribution: FrontendContribution = {
  id: 'terminology',
  name: 'Terminology',
  description: 'Maintain a searchable glossary of project-specific terms.',
  nav: { label: 'Terminology', icon: Tags },
  Page: TerminologyPage,
};
