import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, ChevronLeft, Copy, RefreshCw } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { getProjectCard, isUnauthorized, type ProjectCardView } from '../api';
import { CardSection, ProjectTitle, StatePanel, StatusMenu } from '../components/CardField';
import { Notice } from '../components/Notice';
import { OwnerTag } from '../components/OwnerTag';
import { useCardEditing } from '../components/useCardEditing';
import { formatCardDate, formatUpdatedAt } from '../format';
import { useCurrentPath, useSession } from '../session';

type CardState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly card: ProjectCardView }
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
 * The card reads the fields together with their versions, so every editor opens
 * on the version it was shown. Steps and history keep their approved empty
 * states until M-003-TASK-003 and M-003-TASK-004.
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
        const card = await getProjectCard(projectId);
        setState(card === null ? { kind: 'missing' } : { kind: 'ready', card });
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

      {state.kind === 'ready' && (
        <ProjectCard
          card={state.card}
          projectId={projectId}
          updateCard={(updater) =>
            setState((current) =>
              current.kind === 'ready' ? { kind: 'ready', card: updater(current.card) } : current,
            )
          }
        />
      )}
    </>
  );
}

function ProjectCard({
  card,
  projectId,
  updateCard,
}: {
  card: ProjectCardView;
  projectId: string | undefined;
  updateCard: (updater: (current: ProjectCardView) => ProjectCardView) => void;
}) {
  const editing = useCardEditing(card, updateCard, projectId);
  const createdAt = formatCardDate(card.createdAt);
  const nameChangedAt = formatUpdatedAt(card.versions.name.updatedAt);

  return (
    <>
      <header className="pm-detail-header">
        <div className="pm-detail-title-row">
          <ProjectTitle controller={editing.fields.name} name={card.name} />
          <StatusMenu card={card} status={editing.status} />
        </div>
        <div className="pm-detail-meta">
          <CopyIdButton id={card.id} />
          {createdAt !== null && (
            <span className="pm-detail-created">
              Utworzony <time dateTime={card.createdAt ?? undefined}>{createdAt}</time>
            </span>
          )}
          {card.createdBy !== null && (
            <span className="pm-detail-created">
              <OwnerTag authorId={card.createdBy} />
            </span>
          )}
          {nameChangedAt !== null && (
            <span className="pm-detail-created">
              Nazwa zmieniona{' '}
              <time dateTime={card.versions.name.updatedAt ?? undefined}>{nameChangedAt}</time>
              {card.versions.name.updatedBy !== null && (
                <OwnerTag compact authorId={card.versions.name.updatedBy} />
              )}
            </span>
          )}
        </div>
      </header>

      {/* Every save, rejection and conflict is announced from one live region. */}
      <p className="pm-sr-only" role="status" aria-live="polite">
        {editing.announcement}
      </p>

      {editing.saveFailure !== null && (
        <div role="alert" className="pm-save-banner">
          <span className="pm-save-banner__icon">
            <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="pm-save-banner__text">
            <strong>Nie potwierdzono zapisu.</strong> Zmiana czeka na ponowienie — nic nie zostało
            nadpisane, a wpisana treść jest zachowana.
          </span>
          {editing.saveFailure.retryable && (
            <button
              type="button"
              className="pm-btn pm-btn--primary pm-focus pm-press"
              onClick={editing.retrySaveFailure}
            >
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              Ponów
            </button>
          )}
          <button
            type="button"
            className="pm-btn pm-btn--ghost pm-focus pm-press"
            onClick={editing.dismissSaveFailure}
          >
            Ukryj
          </button>
        </div>
      )}

      <div className="pm-resume-band">
        <StatePanel
          controller={editing.fields.currentState}
          savedValue={card.currentState ?? ''}
          author={card.versions.currentState.updatedBy}
          updatedAt={card.versions.currentState.updatedAt}
        />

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
          <CardSection
            controller={editing.fields.description}
            headingId="desc-h"
            savedValue={card.description ?? ''}
            author={card.versions.description.updatedBy}
            updatedAt={card.versions.description.updatedAt}
            emptyText
          />
          <CardSection
            controller={editing.fields.plan}
            headingId="plan-h"
            savedValue={card.plan ?? ''}
            author={card.versions.plan.updatedBy}
            updatedAt={card.versions.plan.updatedAt}
            emptyText
          />
          <CardSection
            controller={editing.fields.details}
            headingId="links-h"
            savedValue={card.details}
            author={card.versions.details.updatedBy}
            updatedAt={card.versions.details.updatedAt}
            emptyText
          />
        </aside>
      </div>
    </>
  );
}
