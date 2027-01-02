import { useEffect, useRef, type MutableRefObject } from 'react';
import { AlertTriangle, Check, Pencil, Sparkles, Trash2 } from 'lucide-react';
import type { HistoryAuthor, ProjectCardView, ProjectHistoryEntryView } from '../api';
import { formatUpdatedAt } from '../format';
import { OwnerTag } from './OwnerTag';
import {
  HISTORY_TEXT_MAX_CHARACTERS,
  authorLabel,
  countCharacters,
  historyEntryTime,
  isCorrected,
} from './historyEditing';
import type { HistoryEditPhase, HistoryEditing } from './useHistoryEditing';

/**
 * The "Historia" section of S-003.
 *
 * The composer sits above the list and the list keeps the approved order: newest
 * entry first, each with its author, its time, its current content and, for a
 * corrected entry, the "Skorygowano" toggle that expands the original content. The
 * correction editor opens in place of the entry's text, keeps the draft when the
 * server holds a newer version, and returns focus to the row it belonged to when
 * it closes.
 */

/**
 * The author marker for one history entry.
 *
 * The owner keeps the established marker; an agent is always the agent colour with
 * its recorded client name, so the two kinds stay distinguishable without relying
 * on colour alone. The label text is visible, and assistive technology also gets
 * the raw stored author id, because the panel never invents an identity.
 */
export function HistoryAuthorTag({
  author,
  compact = false,
}: {
  author: HistoryAuthor;
  compact?: boolean;
}) {
  if (author.type === 'owner') {
    return <OwnerTag compact={compact} authorId={author.id} />;
  }
  const label = authorLabel(author);
  return (
    <span className="pm-author pm-author--agent" title={compact ? label : undefined}>
      <span className="pm-author__mark" aria-hidden="true">
        <Sparkles size={12} strokeWidth={2} />
      </span>
      {compact ? <span className="pm-sr-only">{label}</span> : label}
      <span className="pm-sr-only"> (autor: {author.id})</span>
    </span>
  );
}

/** One entry's header: author, time and the correction marker. */
function EntryMeta({
  entry,
  expanded,
  onToggleOriginal,
}: {
  entry: ProjectHistoryEntryView;
  expanded: boolean;
  onToggleOriginal: () => void;
}) {
  // The row is dated by the event it describes; an entry without an event date
  // keeps its recording time as that moment, so the row never shows no time.
  const time = formatUpdatedAt(historyEntryTime(entry));
  return (
    <div className="pm-history__meta">
      <span
        className={
          entry.author.type === 'agent'
            ? 'pm-history__author pm-history__author--agent'
            : 'pm-history__author'
        }
      >
        {authorLabel(entry.author)}
      </span>
      {time !== null && (
        <time className="pm-history__time pm-num" dateTime={historyEntryTime(entry)}>
          {time}
        </time>
      )}
      {isCorrected(entry) && (
        <button
          type="button"
          className="pm-history__corrected pm-focus pm-press"
          aria-expanded={expanded}
          onClick={onToggleOriginal}
        >
          Skorygowano · {expanded ? 'ukryj' : 'pokaż'} pierwotną treść
        </button>
      )}
    </div>
  );
}

/** The editor of one entry, or its conflict comparison, in the same row. */
function HistoryEntryEditor({
  entry,
  editing,
}: {
  entry: ProjectHistoryEntryView;
  editing: HistoryEditing;
}) {
  const edit = editing.edit;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const conflictRef = useRef<HTMLDivElement | null>(null);
  const phase: HistoryEditPhase | null = edit?.phase ?? null;

  useEffect(() => {
    if (edit === null) {
      return;
    }
    const target = textareaRef.current;
    target?.focus();
    target?.select();
  }, [edit?.entryId]);

  // A conflict puts focus on its first decision, so a keyboard reaches the
  // comparison the moment it replaces the editor.
  const phaseKind = phase?.kind ?? null;
  const previousPhase = useRef<string | null>(null);
  useEffect(() => {
    if (phaseKind === 'conflict' && previousPhase.current !== 'conflict') {
      conflictRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }
    if (previousPhase.current === 'conflict' && phaseKind === 'editing') {
      // "Edytuj na bazie nowszej" opens the editor on the newer text.
      const target = textareaRef.current;
      target?.focus();
      target?.select();
    }
    previousPhase.current = phaseKind;
  }, [phaseKind]);

  if (edit === null) {
    return null;
  }

  const saving = phase?.kind === 'saving';

  if (phase?.kind === 'conflict') {
    // The newer content is named with the time of the correction that produced it,
    // or with the entry's own time while it has never been corrected.
    const serverTime = formatUpdatedAt(
      phase.server.lastCorrection?.createdAt ?? phase.server.createdAt,
    );
    return (
      <div ref={conflictRef} className="pm-history__conflict" role="alert">
        <p className="pm-history__conflict-text">
          Wpis zmienił się po rozpoczęciu Twojej korekty. Twoja wersja nie została zapisana —
          porównaj i wybierz.
        </p>
        <div className="pm-history__conflict-compare">
          <div className="pm-history__conflict-card">
            <p className="pm-history__conflict-label">
              <span>Nowsza wersja</span>
              {phase.server.lastCorrection !== null ? (
                <HistoryAuthorTag author={phase.server.lastCorrection.author} compact />
              ) : (
                <HistoryAuthorTag author={phase.server.author} compact />
              )}
              {serverTime !== null && (
                <time
                  dateTime={
                    phase.server.lastCorrection?.createdAt ?? phase.server.createdAt
                  }
                >
                  {serverTime}
                </time>
              )}
            </p>
            <p>{phase.server.text}</p>
          </div>
          <div className="pm-history__conflict-card pm-history__conflict-card--mine">
            <p className="pm-history__conflict-label pm-history__conflict-label--accent">
              Twoja wersja (niezapisana)
            </p>
            <p>{edit.text}</p>
          </div>
        </div>
        <div className="pm-history__conflict-actions">
          <button
            type="button"
            className="pm-btn pm-btn--secondary pm-focus pm-press"
            onClick={editing.keepServer}
          >
            Zachowaj nowszą
          </button>
          <button
            type="button"
            className="pm-btn pm-btn--secondary pm-focus pm-press"
            onClick={editing.saveMine}
          >
            Zapisz moją wersję
          </button>
          <button
            type="button"
            className="pm-btn pm-btn--primary pm-focus pm-press"
            onClick={editing.editOnNewer}
          >
            Edytuj na bazie nowszej
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="pm-history__editor"
      onSubmit={(event) => {
        event.preventDefault();
        editing.editSubmit();
      }}
    >
      <label className="pm-history__editor-field">
        <span className="pm-sr-only">Treść korekty wpisu</span>
        <textarea
          ref={textareaRef}
          className="pm-input pm-history__editor-input"
          rows={3}
          value={edit.text}
          readOnly={saving}
          onChange={(event) => editing.editChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              editing.editCancel();
            }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              editing.editSubmit();
            }
          }}
          aria-invalid={edit.error !== null}
          aria-describedby={edit.error !== null ? `history-edit-error-${entry.id}` : undefined}
        />
      </label>
      {edit.reference !== null && (
        <p className="pm-history__editor-reference">
          <span>Wersja przed porównaniem (zachowana jako odniesienie): </span>
          {edit.reference}
        </p>
      )}
      {edit.error !== null && (
        <p className="pm-field__error" id={`history-edit-error-${entry.id}`} role="alert">
          {edit.error}
        </p>
      )}
      {phase?.kind === 'failed' && (
        <p className="pm-history__editor-error" role="alert">
          {phase.message}
        </p>
      )}
      <div className="pm-history__editor-actions">
        <span className="pm-counter" aria-hidden="true">
          {countCharacters(edit.text.trim())}/{HISTORY_TEXT_MAX_CHARACTERS}
        </span>
        <button
          type="button"
          className="pm-btn pm-btn--secondary pm-focus pm-press"
          aria-disabled={saving}
          onClick={saving ? undefined : editing.editCancel}
        >
          Anuluj
        </button>
        <button
          type="submit"
          className="pm-btn pm-btn--primary pm-focus pm-press"
          aria-disabled={saving}
          onClick={(event) => {
            if (saving) {
              event.preventDefault();
            }
          }}
        >
          <Check size={16} strokeWidth={2} aria-hidden="true" />
          {saving ? 'Zapisywanie…' : 'Zapisz korektę'}
        </button>
      </div>
    </form>
  );
}

/** In-row confirmation of one deletion, using the editor's place and actions. */
function HistoryDeleteConfirm({
  editing,
}: {
  editing: HistoryEditing;
}) {
  const deletion = editing.deletion;
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, [deletion?.entryId]);

  if (deletion === null) {
    return null;
  }

  const saving = deletion.phase.kind === 'saving';
  const time = formatUpdatedAt(deletion.shownAt);
  const author = deletion.author;

  return (
    <div
      className="pm-history__editor"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          editing.deleteCancel();
        }
      }}
    >
      <p className="pm-history__text">{deletion.text}</p>
      <p className="pm-history__delete-meta">
        <HistoryAuthorTag author={author} compact />
        {time !== null && (
          <time className="pm-history__time pm-num" dateTime={deletion.shownAt}>
            {time}
          </time>
        )}
      </p>
      <p className="pm-history__delete-question">Usunąć ten wpis z historii?</p>
      {deletion.phase.kind === 'failed' && (
        <p className="pm-history__editor-error" role="alert">
          {deletion.phase.message}
        </p>
      )}
      <div className="pm-history__editor-actions">
        {deletion.phase.kind === 'failed' && deletion.phase.retryable && (
          <button
            type="button"
            className="pm-btn pm-btn--secondary pm-focus pm-press"
            onClick={editing.retryDelete}
          >
            Ponów
          </button>
        )}
        <button
          ref={cancelRef}
          type="button"
          className="pm-btn pm-btn--secondary pm-focus pm-press"
          aria-disabled={saving}
          onClick={saving ? undefined : editing.deleteCancel}
        >
          Anuluj
        </button>
        <button
          type="button"
          className="pm-btn pm-btn--danger pm-focus pm-press"
          aria-disabled={saving}
          onClick={saving ? undefined : editing.deleteSubmit}
        >
          {saving ? 'Usuwanie…' : 'Usuń wpis'}
        </button>
      </div>
    </div>
  );
}

/** The newer content shown after a deletion conflict. */
function HistoryDeleteConflict({
  current,
}: {
  current: ProjectHistoryEntryView;
}) {
  const time = formatUpdatedAt(current.lastCorrection?.createdAt ?? current.createdAt);
  const author = current.lastCorrection?.author ?? current.author;
  return (
    <div className="pm-history__conflict" role="alert">
      <p className="pm-history__conflict-text">
        Wpis zmienił się. Usunięcie nie zostało zapisane. Potwierdź usunięcie ponownie na aktualnej
        wersji.
      </p>
      <div className="pm-history__conflict-card">
        <p className="pm-history__conflict-label">
          <span>Aktualna treść</span>
          <HistoryAuthorTag author={author} compact />
          {time !== null && (
            <time dateTime={current.lastCorrection?.createdAt ?? current.createdAt}>{time}</time>
          )}
        </p>
        <p>{current.text}</p>
      </div>
    </div>
  );
}

/** One history entry: its header, its content or editor, and its row actions. */
function HistoryEntryRow({
  entry,
  editing,
  expanded,
  trashRefs,
}: {
  entry: ProjectHistoryEntryView;
  editing: HistoryEditing;
  expanded: boolean;
  trashRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const isEditing = editing.edit?.entryId === entry.id;
  const isDeleting = editing.deletion?.entryId === entry.id;
  const anyEditing = editing.edit !== null;
  const corrected = isCorrected(entry);
  const conflictNotice =
    editing.deleteNotice?.kind === 'conflict' && editing.deleteNotice.entryId === entry.id
      ? editing.deleteNotice
      : null;

  // A closed editor returns focus to the row's own "Koryguj" button, so a
  // keyboard never drops to the top of the document after saving or cancelling.
  // Opening another entry's editor is not a close: focus follows the new editor
  // instead of being pulled back to this row.
  const wasEditing = useRef(isEditing);
  useEffect(() => {
    if (wasEditing.current && !isEditing && !anyEditing && !isDeleting) {
      triggerRef.current?.focus();
    }
    wasEditing.current = isEditing;
  }, [isEditing, anyEditing, isDeleting]);

  return (
    <li className="pm-history__entry">
      {/* The mock-up's shape: the compact author marker in its own column, the
          entry beside it and the correction action at the row's top right. The
          marker is decorative here because the header names the author in text. */}
      <span className="pm-history__mark" aria-hidden="true">
        <HistoryAuthorTag author={entry.author} compact />
      </span>
      <div className="pm-history__body">
        <EntryMeta
          entry={entry}
          expanded={expanded}
          onToggleOriginal={() => editing.toggleOriginal(entry.id)}
        />

        {isEditing ? (
          <HistoryEntryEditor entry={entry} editing={editing} />
        ) : isDeleting ? (
          <HistoryDeleteConfirm editing={editing} />
        ) : (
          <>
            <p className="pm-history__text">{entry.text}</p>
            {corrected && expanded && entry.originalText !== null && (
              <p className="pm-history__original">
                <span className="pm-sr-only">Pierwotna treść: </span>
                <s>{entry.originalText}</s>
              </p>
            )}
            {conflictNotice !== null && conflictNotice.current !== null && (
              <HistoryDeleteConflict current={conflictNotice.current} />
            )}
          </>
        )}
      </div>

      {!isEditing && !isDeleting && (
        <div className="pm-history__actions">
          <button
            ref={triggerRef}
            type="button"
            className="pm-history__correct pm-focus pm-press"
            aria-label="Koryguj wpis"
            onClick={() => editing.beginEdit(entry)}
          >
            <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button
            ref={(node) => {
              if (node === null) {
                trashRefs.current.delete(entry.id);
              } else {
                trashRefs.current.set(entry.id, node);
              }
            }}
            type="button"
            className="pm-history__delete pm-focus pm-press"
            aria-label="Usuń wpis"
            title="Usuń wpis"
            onClick={() => editing.beginDelete(entry)}
          >
            <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      )}
    </li>
  );
}

export interface HistorySectionProps {
  readonly card: ProjectCardView;
  readonly editing: HistoryEditing;
}

/**
 * The history section, its composer and the notices its commands leave behind.
 *
 * The empty state is the approved one: "Brak zapisanych aktualizacji" with the
 * sentence about entries added by the owner or an agent. The composer keeps the
 * field when a write is not confirmed, so the same text can be retried.
 */
export function HistorySection({ card, editing }: HistorySectionProps) {
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const trashRefs = useRef(new Map<string, HTMLButtonElement>());
  const previousOrder = useRef<readonly string[]>([]);

  useEffect(() => {
    if (editing.deletion !== null) {
      previousOrder.current = card.history.map((entry) => entry.id);
    }
  }, [card.history, editing.deletion]);

  useEffect(() => {
    const focus = editing.deleteFocus;
    if (focus === null) {
      return;
    }
    const remaining = card.history.map((entry) => entry.id);
    if (focus.kind === 'trash') {
      trashRefs.current.get(focus.entryId)?.focus();
    } else if (focus.kind === 'add' || remaining.length === 0) {
      composerRef.current?.focus();
    } else if (focus.kind === 'next') {
      const previous = previousOrder.current;
      const index = previous.indexOf(focus.deletedId);
      const nextId = remaining[index] ?? remaining[index - 1] ?? remaining[0];
      if (nextId === undefined) {
        composerRef.current?.focus();
      } else {
        trashRefs.current.get(nextId)?.focus();
      }
    } else {
      const available = focus.remainingIds[0] ?? remaining[0];
      if (available === undefined) {
        composerRef.current?.focus();
      } else {
        trashRefs.current.get(available)?.focus();
      }
    }
    editing.consumeDeleteFocus();
  }, [card.history, editing]);

  return (
    <div className="pm-history">
      <h2 id="hist-h" className="pm-section__title">
        Historia
      </h2>

      <form
        className="pm-card pm-history__composer pm-focus-within"
        onSubmit={(event) => {
          event.preventDefault();
          editing.addSubmit();
        }}
      >
        <label className="pm-history__composer-field">
          <span className="pm-sr-only">Nowy wpis w historii</span>
          <textarea
            ref={composerRef}
            className="pm-history__composer-input"
            rows={2}
            placeholder="Co się zmieniło? Wynik, decyzja, blokada…"
            value={editing.addText}
            readOnly={editing.adding}
            onChange={(event) => editing.addChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                editing.addSubmit();
              }
            }}
            aria-invalid={editing.addError !== null}
            aria-describedby={editing.addError !== null ? 'history-add-error' : 'history-add-hint'}
          />
        </label>
        <div className="pm-history__composer-foot">
          {editing.adding ? (
            <span className="pm-counter">Dodawanie…</span>
          ) : (
            editing.addText.length > 0 && (
              <span className="pm-counter" aria-hidden="true">
                {countCharacters(editing.addText.trim())}/{HISTORY_TEXT_MAX_CHARACTERS}
              </span>
            )
          )}
          <button
            type="submit"
            className="pm-btn pm-btn--primary pm-focus pm-press"
            aria-disabled={editing.adding}
            onClick={(event) => {
              if (editing.adding) {
                event.preventDefault();
              }
            }}
          >
            Dodaj wpis
          </button>
        </div>
        <p className="pm-sr-only" id="history-add-hint">
          Wpisz treść wpisu i naciśnij Ctrl+Enter albo przycisk „Dodaj wpis”.
        </p>
        {editing.addError !== null && (
          <p className="pm-field__error pm-history__composer-error" id="history-add-error" role="alert">
            {editing.addError}
          </p>
        )}
      </form>

      {editing.deleteNotice?.kind === 'missing' && (
        <p className="pm-history__editor-error" role="alert">
          {editing.deleteNotice.message}
        </p>
      )}

      {card.history.length === 0 ? (
        <div className="pm-inline-notice">
          <p className="pm-inline-notice__title">Brak zapisanych aktualizacji</p>
          <p className="pm-inline-notice__text">
            Wpisy dodane przez Ciebie lub agenta pojawią się tutaj.
          </p>
        </div>
      ) : (
        <ol className="pm-history__list">
          {card.history.map((entry) => (
            <HistoryEntryRow
              key={entry.id}
              entry={entry}
              editing={editing}
              expanded={editing.expanded.has(entry.id)}
              trashRefs={trashRefs}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

/** The banner one unconfirmed history write leaves above the resume band. */
export function HistoryFailureBanner({ editing }: { editing: HistoryEditing }) {
  const failure = editing.failure;
  if (failure === null) {
    return null;
  }
  return (
    <div role="alert" className="pm-save-banner">
      <span className="pm-save-banner__icon">
        <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <span className="pm-save-banner__text">
        <strong>{failure.message}</strong> Zmiana czeka na ponowienie — nic nie zostało nadpisane.
      </span>
      <button
        type="button"
        className="pm-btn pm-btn--primary pm-focus pm-press"
        onClick={editing.retryFailure}
      >
        Ponów
      </button>
      <button
        type="button"
        className="pm-btn pm-btn--ghost pm-focus pm-press"
        onClick={editing.dismissFailure}
      >
        Ukryj
      </button>
    </div>
  );
}
