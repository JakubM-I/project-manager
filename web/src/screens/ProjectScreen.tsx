import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, Copy, RefreshCw } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { getProject, isUnauthorized, type ProjectView } from '../api';
import { Notice } from '../components/Notice';
import { OwnerTag } from '../components/OwnerTag';
import { StatusBadge } from '../components/StatusBadge';
import { formatCreatedAt } from '../format';
import { useCurrentPath, useSession } from '../session';

type CardState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly project: ProjectView }
  | { readonly kind: 'missing' }
  | { readonly kind: 'error' };

function CardSkeleton() {
  return (
    <div aria-hidden="true">
      <div style={{ display: 'grid', gap: 10, marginBottom: 24 }}>
        <span className="pm-skeleton" style={{ width: '40%', height: 26 }} />
        <span className="pm-skeleton" style={{ width: '25%', height: 12 }} />
      </div>
      <div className="pm-resume-band">
        <div className="pm-card pm-panel">
          <span className="pm-skeleton" style={{ width: '30%', height: 11 }} />
          <span className="pm-skeleton" style={{ display: 'block', width: '85%', height: 14, marginTop: 12 }} />
          <span className="pm-skeleton" style={{ display: 'block', width: '60%', height: 14, marginTop: 8 }} />
        </div>
        <div className="pm-next-panel">
          <span className="pm-skeleton" style={{ width: '35%', height: 11 }} />
          <span className="pm-skeleton" style={{ display: 'block', width: '70%', height: 16, marginTop: 12 }} />
        </div>
      </div>
    </div>
  );
}

/**
 * Copies the project id, with the browser clipboard as the only target.
 *
 * The accessible name is built from the visible label, so it always contains the
 * `ID <value>` text the owner sees; the action is spelled out by a hidden span
 * inside the same button. The confirmation is a separate live region, so it
 * never changes the button's own name. A denied permission is not reported as a
 * copy: the owner can still select the id from the text.
 */
function CopyIdButton({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = (): void => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(id);
        setCopied(true);
      } catch {
        setCopied(false);
      }
    })();
  };

  return (
    <span className="pm-id-cluster">
      <button type="button" className="pm-id-button pm-focus" onClick={copy}>
        <span className="pm-id-button__value">ID {id}</span>
        <span className="pm-sr-only">Kopiuj identyfikator projektu</span>
        <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <span className="pm-id-button__confirm" role="status">
        {copied ? (
          <>
            <Check size={13} strokeWidth={2} aria-hidden="true" />
            Skopiowano
          </>
        ) : (
          ''
        )}
      </span>
    </span>
  );
}

/**
 * S-003 in the states this milestone uses: a new project with only a name, a
 * loading card, a read error and an unknown id.
 *
 * The resume band is present in the approved order, with the future plan, steps
 * and history sections showing their approved empty text. Controls that belong
 * to editing, steps and status changes arrive with M-003, so none is shown here.
 */
export function ProjectScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const session = useSession();
  const returnTo = useCurrentPath();
  const [state, setState] = useState<CardState>({ kind: 'loading' });

  const load = useCallback((): void => {
    if (projectId === undefined) {
      setState({ kind: 'missing' });
      return;
    }
    setState({ kind: 'loading' });
    void (async () => {
      try {
        const project = await getProject(projectId);
        setState(project === null ? { kind: 'missing' } : { kind: 'ready', project });
      } catch (error) {
        if (isUnauthorized(error)) {
          session.requireLogin(returnTo);
          return;
        }
        setState({ kind: 'error' });
      }
    })();
  }, [projectId, returnTo, session]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <Link to="/projects" className="pm-back-link pm-focus">
        <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        Wszystkie projekty
      </Link>

      {state.kind === 'loading' && (
        <>
          <p className="pm-sr-only" role="status">
            Wczytywanie karty projektu…
          </p>
          <CardSkeleton />
        </>
      )}

      {state.kind === 'error' && (
        <Notice
          tone="error"
          title="Nie udało się wczytać karty projektu"
          action={
            <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={load}>
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              Spróbuj ponownie
            </button>
          }
        >
          Karta nie została usunięta. Spróbuj ponownie za chwilę.
        </Notice>
      )}

      {state.kind === 'missing' && (
        <Notice
          tone="empty"
          title="Nie znaleziono projektu"
          action={
            <Link to="/projects" className="pm-btn pm-btn--secondary pm-focus pm-press">
              Wróć do listy
            </Link>
          }
        >
          Ten projekt nie istnieje albo jego ID jest nieprawidłowe.
        </Notice>
      )}

      {state.kind === 'ready' && <ProjectCard project={state.project} />}
    </>
  );
}

function ProjectCard({ project }: { project: ProjectView }) {
  const createdAt = formatCreatedAt(project.createdAt);
  const hasState = project.currentState !== null && project.currentState.length > 0;

  return (
    <>
      <header className="pm-detail-header">
        <div className="pm-detail-title-row">
          <h1 className="pm-detail-title">{project.name}</h1>
          <StatusBadge status={project.status} />
        </div>
        <div className="pm-detail-meta">
          <CopyIdButton id={project.id} />
          {createdAt !== null && (
            <span className="pm-detail-created">
              Utworzony <time dateTime={project.createdAt ?? undefined}>{createdAt}</time>
            </span>
          )}
          {project.createdBy !== null && (
            <span className="pm-detail-created">
              <OwnerTag authorId={project.createdBy} />
            </span>
          )}
        </div>
      </header>

      <div className="pm-resume-band">
        <section className="pm-card pm-panel" aria-labelledby="state-h">
          <h2 id="state-h" className="pm-panel__label">
            Bieżący stan
          </h2>
          {hasState ? (
            <p className="pm-state-text">{project.currentState}</p>
          ) : (
            <p className="pm-panel__empty">Nie opisano jeszcze, gdzie jest projekt.</p>
          )}
        </section>

        <section className="pm-next-panel" aria-labelledby="next-h">
          <h2 id="next-h" className="pm-panel__label">
            Następny krok
          </h2>
          <div aria-live="polite">
            <p className="pm-next-title">Brak kolejnego kroku</p>
            <p className="pm-next-text">Nie musisz układać planu – wystarczy jeden krok.</p>
          </div>
        </section>
      </div>

      <div className="pm-detail-columns">
        <div className="pm-detail-work">
          <section className="pm-section" aria-labelledby="steps-h">
            <h2 id="steps-h" className="pm-section__title">
              Kroki
            </h2>
            <div className="pm-inline-notice">
              <p className="pm-inline-notice__title">Brak kroków</p>
            </div>
          </section>

          <section className="pm-section" aria-labelledby="hist-h">
            <h2 id="hist-h" className="pm-section__title">
              Historia
            </h2>
            <div className="pm-inline-notice">
              <p className="pm-inline-notice__title">Brak zapisanych aktualizacji</p>
              <p className="pm-inline-notice__text">
                Wpisy dodane przez Ciebie lub agenta pojawią się tutaj.
              </p>
            </div>
          </section>
        </div>

        <aside className="pm-detail-aside" aria-labelledby="context-h">
          <h2 id="context-h" className="pm-sr-only">
            Kontekst projektu
          </h2>
          <section className="pm-card pm-section__card" aria-labelledby="desc-h">
            <h2 id="desc-h" className="pm-section__label">
              Opis
            </h2>
            {project.description !== null && project.description.length > 0 ? (
              <p className="pm-section__body" style={{ marginTop: 4 }}>
                {project.description}
              </p>
            ) : (
              <p className="pm-section__empty">Brak opisu.</p>
            )}
          </section>

          <section className="pm-card pm-section__card" aria-labelledby="plan-h">
            <h2 id="plan-h" className="pm-section__label">
              Plan
            </h2>
            <p className="pm-section__empty">Plan jest opcjonalny. Możesz prowadzić same kroki.</p>
          </section>

          <section className="pm-card pm-section__card" aria-labelledby="links-h">
            <h2 id="links-h" className="pm-section__label">
              Szczegóły i linki
            </h2>
            <p className="pm-section__empty">Brak szczegółów i linków.</p>
          </section>
        </aside>
      </div>
    </>
  );
}
