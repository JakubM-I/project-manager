import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from 'react';
import { AlertTriangle, Check, Pencil } from 'lucide-react';
import type { ProjectFieldValue, ProjectStatus } from '../api';
import { PROJECT_STATUSES } from '../api';
import { formatUpdatedAt } from '../format';
import { StoredAuthorTag } from './StoredAuthorTag';
import { StatusBadge } from './StatusBadge';
import { CardValue, FIELD_LABELS } from './CardValue';
import { Counter } from './Counter';
import { DetailsEditor } from './DetailsEditor';
import { PlanView } from './PlanView';
import {
  NAME_MAX_CHARACTERS,
  TEXT_MAX_CHARACTERS,
  type DetailsDraft,
  type DraftValue,
  type EditableField,
} from './cardEditing';
import type { FieldController, StatusController } from './useCardEditing';

/**
 * The card's editable sections.
 *
 * Every field shows its saved value with the author and time of the last write
 * and keeps the pencil icon of S-003 in its own header. Opening the editor moves
 * focus into the field; cancelling, saving or accepting the newer version puts
 * focus back on the pencil, so a keyboard never loses its place. `Esc` cancels
 * and `⌘/Ctrl+Enter` saves.
 */

/** Who last wrote a field and when, as its section shows it. */
export interface FieldMeta {
  /** The author of the last write to this field, or `null` when never written. */
  readonly author: string | null;
  readonly authorType?: 'owner' | 'agent' | null;
  readonly authorName?: string | null;
  /** The time of the last write, or `null` when never written. */
  readonly updatedAt: string | null;
}

interface FieldSurfaceProps extends FieldMeta {
  readonly controller: FieldController;
  /** The saved value, rendered when no draft is open. */
  readonly savedValue: DraftValue | ProjectFieldValue;
}

/**
 * Moves focus into an opened editor and back to the trigger once it closes.
 *
 * The trigger itself always stays in the header, so restoring focus never
 * depends on a component that was unmounted with the editor.
 */
function useEditorFocus(
  controller: FieldController,
  triggerRef: RefObject<HTMLButtonElement | null>,
): RefObject<HTMLDivElement | null> {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const wasOpen = useRef(false);
  const open = controller.draft !== null;

  useEffect(() => {
    if (open && !wasOpen.current) {
      wasOpen.current = true;
      const target = bodyRef.current?.querySelector<HTMLElement>('input, textarea');
      target?.focus();
      if (target instanceof HTMLInputElement) {
        target.select();
      }
    } else if (!open && wasOpen.current) {
      wasOpen.current = false;
      triggerRef.current?.focus();
    }
  }, [open, triggerRef]);

  return bodyRef;
}

/**
 * The author and time of the last write to one field.
 *
 * A field no command has written yet has neither, and the line is omitted rather
 * than filled with an invented identity or date.
 */
export function FieldMetaLine({ author, authorType, authorName, updatedAt }: FieldMeta): ReactElement | null {
  const time = formatUpdatedAt(updatedAt);
  if (author === null || time === null) {
    return null;
  }
  return (
    <p className="pm-field-meta">
      <StoredAuthorTag compact id={author} type={authorType} name={authorName} />
      <span aria-hidden="true">·</span>
      <time dateTime={updatedAt ?? undefined}>{time}</time>
    </p>
  );
}

/** The pencil in a section's header; it stays mounted, so focus can return to it. */
function EditTrigger({
  controller,
  label,
  triggerRef,
}: {
  controller: FieldController;
  label: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const open = controller.draft !== null;
  return (
    <button
      ref={triggerRef}
      type="button"
      className="pm-icon-btn pm-focus pm-press"
      aria-label={open ? `Edytujesz: ${label}` : `Edytuj: ${label}`}
      aria-expanded={open}
      aria-disabled={controller.draft?.phase.kind === 'saving'}
      onClick={open ? () => undefined : controller.open}
    >
      <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
    </button>
  );
}

/**
 * The editor or the conflict comparison of one field, without its own header.
 *
 * The editor keeps the S-003 order — value, validation, actions — and turns into
 * the conflict comparison when the server holds a newer version of that field.
 */
export function FieldBody({ controller }: { controller: FieldController }): ReactElement | null {
  const draft = controller.draft;
  /**
   * The container is the same element in every phase.
   *
   * It must not be the comparison itself: leaving a conflict unmounts that
   * element, so the ref would already be null when the effect tries to move the
   * caret into the editor that replaced it. One stable wrapper keeps the lookup
   * valid across the phase change.
   */
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Focus follows the phase: a conflict takes it to the comparison's first
  // decision, and either decision that leaves the comparison lands it in the
  // editor, on its first field.
  const phaseKind = draft?.phase.kind ?? null;
  const previousPhase = useRef<string | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      previousPhase.current = phaseKind;
      return;
    }

    if (phaseKind === 'conflict') {
      container.querySelector<HTMLElement>('.pm-conflict__actions button')?.focus();
    } else if (previousPhase.current === 'conflict' && phaseKind === 'editing') {
      // "Edytuj na bazie nowszej" opens the editor on the newer value. The first
      // field in document order is the one the owner came to edit.
      const field = container.querySelector<HTMLElement>('input, textarea');
      field?.focus();
      if (field instanceof HTMLInputElement) {
        field.select();
      }
    } else if (previousPhase.current === 'conflict' && phaseKind === 'saving') {
      // "Zapisz moją wersję" sends at once; the confirmation button stays on
      // screen and takes focus so the result is announced from there.
      container.querySelector<HTMLElement>('.pm-editor__actions .pm-btn--primary')?.focus();
    }
    previousPhase.current = phaseKind;
  }, [phaseKind]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      controller.cancel();
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      controller.submit();
    }
  };

  if (draft === null) {
    return null;
  }

  const saving = draft.phase.kind === 'saving';
  const inConflict = draft.phase.kind === 'conflict';

  // One wrapper for both phases, so the container the focus effect looks in is
  // the same element before and after a conflict is resolved.
  return (
    <div
      ref={containerRef}
      onKeyDown={(event) => {
        if (inConflict) {
          // A comparison is decided only by one of its three actions: `Esc` is
          // swallowed here so a stray key never discards the unsaved draft.
          if (event.key === 'Escape') {
            event.preventDefault();
          }
          return;
        }
        onKeyDown(event);
      }}
    >
      {inConflict ? (
        <ConflictCompare
          field={controller.field}
          serverValue={draft.phase.server.value}
          serverAuthor={draft.phase.server.version.updatedBy}
          serverAuthorType={draft.phase.server.version.updatedByType}
          serverAuthorName={draft.phase.server.version.updatedByName}
          serverTime={draft.phase.server.version.updatedAt}
          draftValue={draft.value}
          onKeepServer={controller.keepServer}
          onSaveMine={controller.saveMine}
          onEditOnNewer={controller.editOnNewer}
        />
      ) : (
        <div className="pm-editor">
          {controller.field === 'details' ? (
            <DetailsEditor
              value={draft.value as DetailsDraft}
              disabled={saving}
              onChange={controller.change}
              invalid={controller.error !== null}
              errorId={controller.error !== null ? `${controller.field}-error` : undefined}
            />
          ) : (
            <TextEditor
              field={controller.field}
              value={draft.value as string}
              disabled={saving}
              onChange={controller.change}
              invalid={controller.error !== null}
              errorId={controller.error !== null ? `${controller.field}-error` : undefined}
            />
          )}

          {controller.error !== null && (
            <p className="pm-field__error" id={`${controller.field}-error`} role="alert">
              {controller.error}
            </p>
          )}

          {draft.phase.kind === 'failed' && (
            <div role="alert" className="pm-save-error">
              <span className="pm-save-error__icon">
                <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <span className="pm-save-error__text">{draft.phase.message}</span>
              {draft.phase.retryable && (
                <button
                  type="button"
                  className="pm-btn pm-btn--secondary pm-focus pm-press"
                  onClick={controller.retry}
                >
                  Ponów
                </button>
              )}
            </div>
          )}

          {draft.reference !== null && (
            <div className="pm-editor__reference">
              <p className="pm-editor__reference-label">
                Wersja przed porównaniem (zachowana jako odniesienie)
              </p>
              <CardValue field={controller.field} value={draft.reference} />
            </div>
          )}

          <div className="pm-editor__actions">
            <button
              type="button"
              className="pm-btn pm-btn--secondary pm-focus pm-press"
              aria-disabled={saving}
              onClick={saving ? undefined : controller.cancel}
            >
              Anuluj
            </button>
            <button
              type="button"
              className="pm-btn pm-btn--primary pm-focus pm-press"
              aria-disabled={saving}
              onClick={() => {
                if (!saving) {
                  controller.submit();
                }
              }}
            >
              <Check size={16} strokeWidth={2} aria-hidden="true" />
              {saving ? 'Zapisywanie…' : 'Zapisz'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** What the owner needs to know about one text while writing it. */
const TEXT_HINTS: Partial<Record<EditableField, string>> = {
  description: 'Akapity oddziel pustą linią. ⌘/Ctrl+Enter zapisuje, Esc anuluje.',
  plan: 'Nazwa pozycji w pierwszej linii, opis pod nią. Pozycje oddziel pustą linią, numery dodamy sami.',
};

function TextEditor({
  field,
  value,
  disabled,
  onChange,
  invalid,
  errorId,
}: {
  field: EditableField;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  invalid: boolean;
  errorId: string | undefined;
}): ReactElement {
  const label = FIELD_LABELS[field];

  if (field === 'name') {
    return (
      <div className="pm-field">
        <label htmlFor="card-field-name">{label}</label>
        <input
          id="card-field-name"
          className="pm-input"
          value={value}
          readOnly={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={invalid}
          aria-describedby={errorId ?? 'card-field-name-hint'}
        />
        <div className="pm-editor__hint">
          <span className="pm-field__hint" id="card-field-name-hint">
            Pusta nazwa nie zostanie zapisana.
          </span>
          <Counter value={value} max={NAME_MAX_CHARACTERS} />
        </div>
      </div>
    );
  }

  return (
    <div className="pm-field">
      <label htmlFor={`card-field-${field}`}>{label}</label>
      <textarea
        id={`card-field-${field}`}
        className="pm-input pm-editor__textarea"
        rows={5}
        value={value}
        readOnly={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid}
        aria-describedby={errorId ?? `card-field-${field}-hint`}
      />
      <div className="pm-editor__hint">
        <span className="pm-field__hint" id={`card-field-${field}-hint`}>
          {TEXT_HINTS[field] ?? 'Wyczyszczenie pola usuwa jego wartość.'}
        </span>
        <Counter value={value} max={TEXT_MAX_CHARACTERS} />
      </div>
    </div>
  );
}

/** One side of a comparison; a description scrolls, so both sides and the actions fit. */
function ComparedValue({
  field,
  value,
  label,
}: {
  field: EditableField;
  value: DraftValue | ProjectFieldValue;
  label: string;
}): ReactElement {
  if (field !== 'description') {
    return <CardValue field={field} value={value} emptyText />;
  }
  return (
    <div className="pm-conflict__scroll pm-focus" tabIndex={0} role="region" aria-label={label}>
      <CardValue field={field} value={value} emptyText />
    </div>
  );
}

/**
 * Side-by-side comparison for one field: the server's newer value first, the
 * owner's unsaved draft second, then the three decisions S-003 defines.
 */
function ConflictCompare({
  field,
  serverValue,
  serverAuthor,
  serverAuthorType,
  serverAuthorName,
  serverTime,
  draftValue,
  onKeepServer,
  onSaveMine,
  onEditOnNewer,
}: {
  field: EditableField;
  serverValue: ProjectFieldValue;
  serverAuthor: string | null;
  serverAuthorType?: 'owner' | 'agent' | null;
  serverAuthorName?: string | null;
  serverTime: string | null;
  draftValue: DraftValue;
  onKeepServer: () => void;
  onSaveMine: () => void;
  onEditOnNewer: () => void;
}): ReactElement {
  const time = formatUpdatedAt(serverTime);
  return (
    <div className="pm-conflict" role="alert">
      <div className="pm-conflict__notice">
        <span className="pm-conflict__icon">
          <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <span>
          {field === 'name' ? 'Nazwa' : 'Ta sekcja'} zmieniła się po rozpoczęciu Twojej edycji. Twoja wersja
          nie została zapisana. Porównaj i wybierz.
        </span>
      </div>
      <div className="pm-conflict__compare">
        <div className="pm-conflict__card">
          <p className="pm-conflict__label">
            <span>Nowsza wersja</span>
            <span className="pm-conflict__meta">
              {serverAuthor !== null && (
                <StoredAuthorTag compact id={serverAuthor} type={serverAuthorType} name={serverAuthorName} />
              )}
              {time !== null && <time dateTime={serverTime ?? undefined}>{time}</time>}
            </span>
          </p>
          <ComparedValue field={field} value={serverValue} label="Nowsza wersja opisu" />
        </div>
        <div className="pm-conflict__card pm-conflict__card--mine">
          <p className="pm-conflict__label pm-conflict__label--accent">Twoja wersja (niezapisana)</p>
          <ComparedValue field={field} value={draftValue} label="Twoja wersja opisu" />
        </div>
      </div>
      <div className="pm-conflict__actions">
        <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={onKeepServer}>
          Zachowaj nowszą
        </button>
        <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={onSaveMine}>
          Zapisz moją wersję
        </button>
        <button type="button" className="pm-btn pm-btn--primary pm-focus pm-press" onClick={onEditOnNewer}>
          Edytuj na bazie nowszej
        </button>
      </div>
    </div>
  );
}

/** The full-width section with the technologies, the free text and the links. */
export function DetailsPanel({ controller, savedValue, ...meta }: FieldSurfaceProps): ReactElement {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const bodyRef = useEditorFocus(controller, triggerRef);
  const label = FIELD_LABELS.details;

  return (
    <section className="pm-card pm-panel pm-tech" aria-labelledby="details-h">
      <div className="pm-panel__head">
        <h2 id="details-h" className="pm-panel__label">
          {label}
        </h2>
        <EditTrigger controller={controller} label={label} triggerRef={triggerRef} />
      </div>
      <div ref={bodyRef}>
        <FieldBody controller={controller} />
      </div>
      {controller.draft === null && (
        <>
          <CardValue field="details" value={savedValue} emptyText />
          <FieldMetaLine {...meta} />
        </>
      )}
    </section>
  );
}

/** The plan next to the steps, under the same kind of heading. */
export function PlanSection({ controller, savedValue, ...meta }: FieldSurfaceProps): ReactElement {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const bodyRef = useEditorFocus(controller, triggerRef);

  return (
    <section className="pm-work__plan" aria-labelledby="plan-h">
      <div className="pm-work__head">
        <h2 id="plan-h" className="pm-section__title">
          {FIELD_LABELS.plan}
        </h2>
        <EditTrigger controller={controller} label={FIELD_LABELS.plan} triggerRef={triggerRef} />
      </div>
      <div className="pm-card pm-plan">
        <div ref={bodyRef}>
          <FieldBody controller={controller} />
        </div>
        {controller.draft === null && (
          <>
            <PlanView plan={savedValue as string} />
            <FieldMetaLine {...meta} />
          </>
        )}
      </div>
    </section>
  );
}

/** The current-state panel of the card's first row, with its own value and editor. */
export function StatePanel({
  controller,
  savedValue,
  author,
  authorType,
  authorName,
  updatedAt,
}: FieldSurfaceProps): ReactElement {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const bodyRef = useEditorFocus(controller, triggerRef);
  const open = controller.draft !== null;
  const saving = controller.draft?.phase.kind === 'saving';
  const hasValue = typeof savedValue === 'string' && savedValue.length > 0;

  return (
    <section className="pm-card pm-panel" aria-labelledby="state-h">
      <div className="pm-panel__head">
        <h2 id="state-h" className="pm-panel__label">
          Bieżący stan
        </h2>
        <button
          ref={triggerRef}
          type="button"
          className="pm-icon-btn pm-focus pm-press"
          aria-label={open ? 'Edytujesz: Bieżący stan' : 'Edytuj bieżący stan'}
          aria-expanded={open}
          aria-disabled={saving}
          onClick={open ? () => undefined : controller.open}
        >
          <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div ref={bodyRef}>
        <FieldBody controller={controller} />
      </div>
      {!open && (
        <>
          {hasValue ? (
            <p className="pm-state-text">{savedValue as string}</p>
          ) : (
            <>
              <p className="pm-panel__empty">Nie opisano jeszcze, gdzie jest projekt.</p>
              <button
                type="button"
                className="pm-btn pm-btn--secondary pm-focus pm-press pm-panel__action"
                onClick={controller.open}
              >
                <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
                Opisz bieżący stan
              </button>
            </>
          )}
          <FieldMetaLine
            author={author}
            authorType={authorType}
            authorName={authorName}
            updatedAt={updatedAt}
          />
        </>
      )}
    </section>
  );
}

/**
 * The project title with the pencil that edits the name in place.
 *
 * The heading keeps the saved name while the editor is open below it, so the
 * page always has its `h1` and the owner still sees the name being replaced. The
 * heading returns to the single line once the write is confirmed or cancelled.
 */
export function ProjectTitle({
  controller,
  name,
}: {
  controller: FieldController;
  name: string;
}): ReactElement {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const bodyRef = useEditorFocus(controller, triggerRef);
  const open = controller.draft !== null;
  const saving = controller.draft?.phase.kind === 'saving';

  return (
    <div className="pm-detail-title-row">
      <h1 className="pm-detail-title">{name}</h1>
      <button
        ref={triggerRef}
        type="button"
        className="pm-icon-btn pm-focus pm-press"
        aria-label={open ? 'Edytujesz nazwę projektu' : 'Zmień nazwę projektu'}
        aria-expanded={open}
        aria-disabled={saving}
        onClick={open ? () => undefined : controller.open}
      >
        <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {open && (
        <div ref={bodyRef} className="pm-title-editor">
          <FieldBody controller={controller} />
        </div>
      )}
    </div>
  );
}

/**
 * The status badge as a menu trigger.
 *
 * The menu holds the four stored statuses, keeps one item in the tab order,
 * moves with the arrow keys, closes on `Esc` and returns focus to the badge. A
 * stale change closes the menu, refreshes the badge to the server's status and
 * leaves the next decision to the owner.
 */
export function StatusMenu({
  card,
  status,
}: {
  card: { readonly status: ProjectStatus };
  status: StatusController;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const badgeRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) {
      badgeRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    const current = Array.prototype.findIndex.call(
      items ?? [],
      (item: HTMLButtonElement) => item.dataset['status'] === card.status,
    );
    items?.[current >= 0 ? current : 0]?.focus();
  }, [open, card.status]);

  // A click anywhere else closes the menu without moving focus, because the
  // click itself already decided where the owner is looking.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target) === true) {
        return;
      }
      if (target instanceof Node && badgeRef.current?.contains(target) === true) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  /** Moves focus and selection by one item, wrapping at both ends. */
  const move = (delta: number): void => {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    if (items === undefined || items.length === 0) {
      return;
    }
    const focused = Array.prototype.findIndex.call(items, (item: HTMLButtonElement) => item === document.activeElement);
    const next = (Math.max(focused, 0) + delta + items.length) % items.length;
    items[next]?.focus();
  };

  const choose = (value: ProjectStatus): void => {
    close(true);
    if (value !== card.status) {
      status.choose(value);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        return;
      case 'Home':
        event.preventDefault();
        items?.[0]?.focus();
        return;
      case 'End':
        event.preventDefault();
        if (items !== undefined && items.length > 0) {
          items[items.length - 1]?.focus();
        }
        return;
      case 'Escape':
        event.preventDefault();
        close(true);
        return;
      case 'Tab':
        // The focused item disappears with the menu, so focus returns to the badge
        // first and the default Tab then continues from there.
        close(true);
        return;
      default:
    }
  };

  return (
    <div className="pm-status-menu">
      <button
        ref={badgeRef}
        type="button"
        className="pm-status-trigger pm-focus pm-press"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-disabled={status.saving}
        onClick={() => {
          if (!status.saving) {
            setOpen((value) => !value);
          }
        }}
      >
        {/*
         * The accessible name is built from the contents, never from an
         * `aria-label` that rewrites them: the visible status comes first and the
         * hidden phrase names the action. `Label in Name` (WCAG 2.5.3) then holds
         * for all four statuses, and a name that merely contains the label in the
         * middle no longer trips axe's label-content-name check.
         */}
        <StatusBadge status={card.status} />
        <span className="pm-sr-only"> — zmień status projektu</span>
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Zmień status projektu"
          className="pm-card pm-status-menu__list"
          onKeyDown={onKeyDown}
        >
          {PROJECT_STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={value === card.status}
              data-status={value}
              className="pm-status-menu__item pm-focus pm-press"
              onClick={() => choose(value)}
            >
              <StatusBadge status={value} />
              {value === card.status && <Check size={15} strokeWidth={2} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
      {status.saving && (
        <span className="pm-status-note" role="status">
          Zapisywanie statusu…
        </span>
      )}
      {status.failure !== null && (
        <span className="pm-status-note pm-status-note--error" role="alert">
          {status.failure}
          {status.pendingStatus !== null && (
            <button
              type="button"
              className="pm-btn pm-btn--secondary pm-focus pm-press pm-status-note__retry"
              onClick={status.retry}
            >
              Ponów
            </button>
          )}
        </span>
      )}
      {status.conflict !== null && status.failure === null && (
        <span className="pm-status-note pm-status-note--warning" role="alert">
          Status zmienił się w międzyczasie. Pokazujemy aktualny — wybierz ponownie, jeśli chcesz go zmienić.
        </span>
      )}
    </div>
  );
}
