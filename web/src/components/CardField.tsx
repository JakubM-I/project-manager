import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from 'react';
import { AlertTriangle, Check, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import type { ProjectDetails, ProjectFieldValue, ProjectStatus } from '../api';
import { PROJECT_STATUSES } from '../api';
import { formatUpdatedAt } from '../format';
import { StoredAuthorTag } from './StoredAuthorTag';
import { StatusBadge } from './StatusBadge';
import { CardValue, FIELD_LABELS } from './CardValue';
import {
  NAME_MAX_CHARACTERS,
  TEXT_MAX_CHARACTERS,
  countCharacters,
  type DetailsDraft,
  type DraftValue,
  type EditableField,
  type LinkDraft,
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

interface FieldSurfaceProps {
  readonly controller: FieldController;
  /** The saved value, rendered when no draft is open. */
  readonly savedValue: DraftValue | ProjectFieldValue;
  /** The author of the last write to this field, or `null` when never written. */
  readonly author: string | null;
  readonly authorType?: 'owner' | 'agent' | null;
  readonly authorName?: string | null;
  /** The time of the last write, or `null` when never written. */
  readonly updatedAt: string | null;
  /** Whether the saved value may show the section's approved empty sentence. */
  readonly emptyText?: boolean;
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

function Counter({ value, max }: { value: string; max: number }): ReactElement {
  const used = countCharacters(value.trim());
  return (
    <span className={used > max ? 'pm-counter pm-counter--over' : 'pm-counter'} aria-hidden="true">
      {used}/{max}
    </span>
  );
}

/**
 * The author and time of the last write to one field.
 *
 * A field no command has written yet has neither, and the line is omitted rather
 * than filled with an invented identity or date.
 */
function FieldMetaLine({
  author,
  authorType,
  authorName,
  updatedAt,
}: {
  author: string | null;
  authorType?: 'owner' | 'agent' | null;
  authorName?: string | null;
  updatedAt: string | null;
}): ReactElement | null {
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

/**
 * The editor or the conflict comparison of one field, without its own header.
 *
 * The editor keeps the S-003 order — value, validation, actions — and turns into
 * the conflict comparison when the server holds a newer version of that field.
 */
export function FieldBody({
  controller,
  label,
}: {
  controller: FieldController;
  label: string;
}): ReactElement | null {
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
  // editor — the field for the text fields, the section's text area for details.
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
      // field in document order is the one the owner came to edit: the name
      // input, or the details section's text area.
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
          label={label}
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
          Wyczyszczenie pola usuwa jego wartość.
        </span>
        <Counter value={value} max={TEXT_MAX_CHARACTERS} />
      </div>
    </div>
  );
}

function DetailsEditor({
  value,
  disabled,
  onChange,
  invalid,
  errorId,
}: {
  value: DetailsDraft;
  disabled: boolean;
  onChange: (value: DetailsDraft) => void;
  invalid: boolean;
  errorId: string | undefined;
}): ReactElement {
  const setLink = (index: number, change: LinkDraft): void => {
    onChange({
      ...value,
      links: value.links.map((link, position) => (position === index ? change : link)),
    });
  };

  return (
    <div className="pm-details-editor">
      <div className="pm-field">
        <label htmlFor="card-field-details">Tekst</label>
        <textarea
          id="card-field-details"
          className="pm-input pm-editor__textarea"
          rows={4}
          value={value.text}
          readOnly={disabled}
          onChange={(event) => onChange({ ...value, text: event.target.value })}
          aria-invalid={invalid}
          aria-describedby={errorId ?? 'card-field-details-hint'}
        />
        <div className="pm-editor__hint">
          <span className="pm-field__hint" id="card-field-details-hint">
            Wyczyszczenie usuwa tekst sekcji.
          </span>
          <Counter value={value.text} max={TEXT_MAX_CHARACTERS} />
        </div>
      </div>

      <fieldset className="pm-link-editor">
        <legend className="pm-link-editor__legend">Linki</legend>
        {value.links.length === 0 && (
          <p className="pm-field__hint">Brak linków. Dodaj link z etykietą i pełnym adresem.</p>
        )}
        {value.links.map((link, index) => (
          <div className="pm-link-editor__row" key={index}>
            <span className="pm-link-editor__icon" aria-hidden="true">
              <Link2 size={15} strokeWidth={1.5} />
            </span>
            <div className="pm-field">
              <label htmlFor={`card-link-label-${index}`}>
                Etykieta <span className="pm-field__hint">np. Repozytorium</span>
              </label>
              <input
                id={`card-link-label-${index}`}
                className="pm-input"
                value={link.label}
                readOnly={disabled}
                onChange={(event) => setLink(index, { ...link, label: event.target.value })}
              />
            </div>
            <div className="pm-field">
              <label htmlFor={`card-link-url-${index}`}>
                Adres <span className="pm-field__hint">http:// lub https://</span>
              </label>
              <input
                id={`card-link-url-${index}`}
                className="pm-input"
                inputMode="url"
                value={link.url}
                readOnly={disabled}
                onChange={(event) => setLink(index, { ...link, url: event.target.value })}
              />
            </div>
            <button
              type="button"
              className="pm-icon-btn pm-focus pm-press pm-link-editor__remove"
              aria-label={`Usuń link: ${link.label.trim().length > 0 ? link.label.trim() : 'bez etykiety'}`}
              aria-disabled={disabled}
              onClick={
                disabled
                  ? undefined
                  : () => onChange({ ...value, links: value.links.filter((_, position) => position !== index) })
              }
            >
              <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="pm-btn pm-btn--secondary pm-focus pm-press"
            aria-disabled={disabled}
            onClick={
              disabled
                ? undefined
                : () => onChange({ ...value, links: [...value.links, { label: '', url: '' }] })
            }
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            Dodaj link
          </button>
        </div>
      </fieldset>
    </div>
  );
}

/**
 * Side-by-side comparison for one field: the server's newer value first, the
 * owner's unsaved draft second, then the three decisions S-003 defines.
 */
function ConflictCompare({
  field,
  label,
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
  label: string;
  serverValue: ProjectFieldValue | ProjectDetails;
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
          {label} zmieniło się po rozpoczęciu Twojej edycji. Twoja wersja nie została zapisana — porównaj
          i wybierz.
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
          <CardValue field={field} value={serverValue} />
        </div>
        <div className="pm-conflict__card pm-conflict__card--mine">
          <p className="pm-conflict__label pm-conflict__label--accent">Twoja wersja (niezapisana)</p>
          <CardValue field={field} value={draftValue} />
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

/** One editable section of the context column: header, pencil, value or editor. */
export function CardSection({
  controller,
  headingId,
  savedValue,
  author,
  authorType,
  authorName,
  updatedAt,
  emptyText = false,
}: FieldSurfaceProps & { readonly headingId: string }): ReactElement {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const bodyRef = useEditorFocus(controller, triggerRef);
  const label = FIELD_LABELS[controller.field];
  const open = controller.draft !== null;
  const saving = controller.draft?.phase.kind === 'saving';

  return (
    <section className="pm-card pm-section__card" aria-labelledby={headingId}>
      <div className="pm-section__head">
        <h2 id={headingId} className="pm-section__label">
          {label}
        </h2>
        <button
          ref={triggerRef}
          type="button"
          className="pm-icon-btn pm-focus pm-press"
          aria-label={open ? `Edytujesz: ${label}` : `Edytuj: ${label}`}
          aria-expanded={open}
          aria-disabled={saving}
          onClick={open ? () => undefined : controller.open}
        >
          <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div ref={bodyRef}>
        <FieldBody controller={controller} label={label} />
      </div>
      {!open && (
        <>
          <CardValue field={controller.field} value={savedValue} emptyText={emptyText} />
          <FieldMetaLine author={author} authorType={authorType} authorName={authorName} updatedAt={updatedAt} />
        </>
      )}
    </section>
  );
}

/** The current-state panel of the resume band, with its own value and editor. */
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
        <FieldBody controller={controller} label="Bieżący stan" />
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
          <FieldBody controller={controller} label="Nazwa projektu" />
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
