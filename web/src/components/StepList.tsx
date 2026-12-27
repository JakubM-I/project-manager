import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, Check, GripVertical, MoreHorizontal, Plus } from 'lucide-react';
import type { ProjectCardView, ProjectStepView } from '../api';
import { formatUpdatedAt } from '../format';
import { StoredAuthorTag } from './StoredAuthorTag';
import { foldedStepCount, moveNeedsUnfolding } from './stepCollapse';
import { STEP_TEXT_MAX_CHARACTERS, countCharacters } from './stepEditing';
import type { StepEditing, StepEditPhase } from './useStepEditing';

/**
 * The "Kroki" section of S-003.
 *
 * Rows keep the approved order: grip, checkbox, number, text, the "Następny"
 * marker, the author of a done step and the "…" menu. Dragging is an alternative
 * to the menu's "Przenieś wyżej/niżej", never the only way to reorder. A longer
 * run of completed steps before the next one folds into a single row.
 */

/** The drag state one row publishes to the list while a drag is in progress. */
interface DragState {
  readonly stepId: string;
  readonly overIndex: number | null;
}

function StepCheckbox({
  step,
  checked,
  disabled,
  onToggle,
}: {
  step: ProjectStepView;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={step.text}
      aria-disabled={disabled}
      className="pm-step__checkbox pm-focus pm-press"
      onClick={disabled ? undefined : onToggle}
    >
      <span className={checked ? 'pm-step__box pm-step__box--done' : 'pm-step__box'}>
        {checked && <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
      </span>
    </button>
  );
}

/** One row's "…" menu: edit, move up, move down, and reopening a done step. */
function StepMenu({
  step,
  canUp,
  canDown,
  busy,
  onEdit,
  onMoveUp,
  onMoveDown,
  onReopen,
}: {
  step: ProjectStepView;
  canUp: boolean;
  canDown: boolean;
  busy: boolean;
  onEdit: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onReopen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open]);

  // A click anywhere else closes the menu without moving focus, because the click
  // itself already decided where the owner is looking.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target) === true) {
        return;
      }
      if (target instanceof Node && triggerRef.current?.contains(target) === true) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const items = (): HTMLButtonElement[] =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  const move = (delta: number): void => {
    const all = items();
    if (all.length === 0) {
      return;
    }
    const focused = all.findIndex((item) => item === document.activeElement);
    let next = (Math.max(focused, 0) + delta + all.length) % all.length;
    // A disabled item is skipped, so the arrow keys only stop on what is usable.
    let guard = 0;
    while (all[next]?.disabled === true && guard < all.length) {
      next = (next + delta + all.length) % all.length;
      guard += 1;
    }
    all[next]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const all = items();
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
        all.find((item) => !item.disabled)?.focus();
        return;
      case 'End':
        event.preventDefault();
        [...all].reverse().find((item) => !item.disabled)?.focus();
        return;
      case 'Escape':
        event.preventDefault();
        close(true);
        return;
      case 'Tab':
        // The focused item disappears with the menu, so focus returns to the
        // trigger first and the default Tab then continues from there.
        close(true);
        return;
      default:
    }
  };

  const run = (action: () => void): void => {
    close(true);
    action();
  };

  return (
    <div className="pm-step__menu-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="pm-icon-btn pm-focus pm-press pm-step__menu-trigger"
        aria-label={`Działania dla kroku: ${step.text}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-disabled={busy}
        onClick={() => {
          if (!busy) {
            setOpen((value) => !value);
          }
        }}
      >
        <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Działania dla kroku: ${step.text}`}
          className="pm-card pm-step__menu"
          onKeyDown={onKeyDown}
        >
          <button
            type="button"
            role="menuitem"
            className="pm-step__menu-item pm-focus pm-press"
            onClick={() => run(onEdit)}
          >
            Edytuj treść
          </button>
          <button
            type="button"
            role="menuitem"
            className="pm-step__menu-item pm-focus pm-press"
            disabled={!canUp}
            onClick={() => run(onMoveUp)}
          >
            Przenieś wyżej
          </button>
          <button
            type="button"
            role="menuitem"
            className="pm-step__menu-item pm-focus pm-press"
            disabled={!canDown}
            onClick={() => run(onMoveDown)}
          >
            Przenieś niżej
          </button>
          {step.state === 'done' && (
            <button
              type="button"
              role="menuitem"
              className="pm-step__menu-item pm-focus pm-press"
              onClick={() => run(onReopen)}
            >
              Otwórz ponownie
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The editor of one row, or its conflict comparison, in the same row. */
function StepRowEditor({
  step,
  editing,
  index,
  onCancel,
  onSubmit,
  onKeepServer,
  onSaveMine,
  onEditOnNewer,
}: {
  step: ProjectStepView;
  editing: StepEditing;
  index: number;
  onCancel: () => void;
  onSubmit: () => void;
  onKeepServer: () => void;
  onSaveMine: () => void;
  onEditOnNewer: () => void;
}) {
  const edit = editing.edit;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const conflictRef = useRef<HTMLDivElement | null>(null);
  const phase: StepEditPhase | null = edit?.phase ?? null;

  useEffect(() => {
    if (edit === null) {
      return;
    }
    const target = inputRef.current;
    target?.focus();
    target?.select();
  }, [edit?.stepId]);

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
      const target = inputRef.current;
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
    const serverTime = formatUpdatedAt(step.updatedAt);
    return (
      <div ref={conflictRef} className="pm-step__conflict" role="alert">
        <p className="pm-step__conflict-text">
          Treść kroku zmieniła się po rozpoczęciu Twojej edycji. Twoja wersja nie została zapisana —
          porównaj i wybierz.
        </p>
        <div className="pm-step__conflict-compare">
          <div className="pm-step__conflict-card">
            <p className="pm-step__conflict-label">
              <span>Nowsza wersja</span>
              {step.updatedBy !== null && (
                <StoredAuthorTag
                  compact
                  id={step.updatedBy}
                  type={step.updatedByType}
                  name={step.updatedByName}
                />
              )}
              {serverTime !== null && (
                <time dateTime={step.updatedAt ?? undefined}>{serverTime}</time>
              )}
            </p>
            <p>{phase.server.text}</p>
          </div>
          <div className="pm-step__conflict-card pm-step__conflict-card--mine">
            <p className="pm-step__conflict-label pm-step__conflict-label--accent">
              Twoja wersja (niezapisana)
            </p>
            <p>{edit.text}</p>
          </div>
        </div>
        <div className="pm-step__conflict-actions">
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

  return (
    <form
      className="pm-step__editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="pm-step__editor-field">
        <span className="pm-sr-only">
          {`Treść kroku ${index + 1}`}
        </span>
        <input
          ref={inputRef}
          className="pm-input"
          value={edit.text}
          readOnly={saving}
          onChange={(event) => editing.editChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onCancel();
            }
          }}
          aria-invalid={edit.error !== null}
          aria-describedby={edit.error !== null ? `step-edit-error-${step.id}` : undefined}
        />
      </label>
      {edit.reference !== null && (
        <p className="pm-step__editor-reference">
          <span>Wersja przed porównaniem (zachowana jako odniesienie): </span>
          {edit.reference}
        </p>
      )}
      {edit.error !== null && (
        <p className="pm-field__error" id={`step-edit-error-${step.id}`} role="alert">
          {edit.error}
        </p>
      )}
      {phase?.kind === 'failed' && (
        <p className="pm-step__editor-error" role="alert">
          {phase.message}
        </p>
      )}
      <div className="pm-step__editor-actions">
        <span className="pm-counter" aria-hidden="true">
          {countCharacters(edit.text.trim())}/{STEP_TEXT_MAX_CHARACTERS}
        </span>
        <button
          type="button"
          className="pm-btn pm-btn--secondary pm-focus pm-press"
          aria-disabled={saving}
          onClick={saving ? undefined : onCancel}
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
          {saving ? 'Zapisywanie…' : 'Zapisz'}
        </button>
      </div>
    </form>
  );
}

export interface StepListProps {
  readonly card: ProjectCardView;
  readonly editing: StepEditing;
}

/**
 * The step list, its add field and the notices the step commands leave behind.
 *
 * The displayed order is the card's own unless a reorder is in flight, in which
 * case the requested order is shown until the answer replaces it. Every row keeps
 * a keyboard path: the checkbox, the menu's move items and the drag handle's
 * menu alternative all reach the same command.
 */
export function StepList({ card, editing }: StepListProps) {
  const [drag, setDrag] = useState<DragState | null>(null);
  /** Each row's element, so an editor returns focus to the row it belonged to. */
  const rows = useRef(new Map<string, HTMLLIElement>());
  const openEditorStep = editing.edit?.stepId ?? null;
  const previouslyOpen = useRef<string | null>(null);
  /** Whether the owner unfolded the completed steps; it lasts as long as the card. */
  const [unfolded, setUnfolded] = useState(false);
  const foldRef = useRef<HTMLButtonElement | null>(null);
  /** The row the owner last worked in, so focus survives that row folding away. */
  const activeRow = useRef<string | null>(null);

  useEffect(() => {
    const previous = previouslyOpen.current;
    previouslyOpen.current = openEditorStep;
    // Closing an editor puts focus back on the row it belonged to — the checkbox,
    // which every row always has — so a keyboard never drops to the top of the
    // document after saving or cancelling.
    if (previous !== null && openEditorStep === null) {
      // The row of a completed step may have folded away together with the editor.
      const row = rows.current.get(previous);
      (row?.querySelector<HTMLButtonElement>('.pm-step__checkbox') ?? foldRef.current)?.focus();
    }
  }, [openEditorStep]);

  const order = editing.displayOrder ?? card.stepList.map((step) => step.id);
  const byId = new Map(card.stepList.map((step) => [step.id, step]));
  const steps: ProjectStepView[] = [];
  for (const id of order) {
    const step = byId.get(id);
    if (step !== undefined) {
      steps.push(step);
    }
  }
  // A step the in-flight order does not list yet (an append from another session)
  // keeps its place at the end instead of disappearing from the card.
  for (const step of card.stepList) {
    if (!order.includes(step.id)) {
      steps.push(step);
    }
  }

  const nextId = card.steps.nextStep?.id ?? null;
  const done = card.steps.done;
  const allDone = card.steps.total > 0 && done === card.steps.total;

  const folded = foldedStepCount(steps);
  // A row with an open editor or an unread notice stays, or its content would
  // vanish without the owner deciding anything about it.
  const isHidden = (step: ProjectStepView, index: number): boolean =>
    index < folded &&
    !unfolded &&
    editing.edit?.stepId !== step.id &&
    (editing.rowNotices[step.id] ?? null) === null;
  const hiddenKey = steps
    .filter(isHidden)
    .map((step) => step.id)
    .join(' ');

  // Completing a step can fold its own row. Focus then goes to the next open
  // step, or to the folded row when nothing is open, but only when it was really
  // lost: an owner who already moved on keeps their place.
  useEffect(() => {
    const active = activeRow.current;
    if (active === null || !hiddenKey.split(' ').includes(active)) {
      return;
    }
    activeRow.current = null;
    if (document.activeElement !== null && document.activeElement !== document.body) {
      return;
    }
    const next = nextId === null ? undefined : rows.current.get(nextId);
    (next?.querySelector<HTMLButtonElement>('.pm-step__checkbox') ?? foldRef.current)?.focus();
  }, [hiddenKey, nextId]);

  /** Unfolds first when the moved step would otherwise disappear from view. */
  const beforeMove = (stepId: string, to: number): void => {
    if (moveNeedsUnfolding(steps, steps.findIndex((step) => step.id === stepId), to)) {
      setUnfolded(true);
    }
  };

  return (
    <div className="pm-steps">
      <div className="pm-work__head">
        <h2 id="steps-h" className="pm-section__title">
          Kroki
          {card.steps.total > 0 && (
            <span className="pm-num pm-steps__count">
              {done}/{card.steps.total}
            </span>
          )}
          {allDone && <span className="pm-steps__all-done"> · wszystkie wykonane</span>}
        </h2>
      </div>

      {editing.orderNotice !== null && (
        <div
          role="alert"
          className={
            editing.orderNotice.kind === 'error'
              ? 'pm-steps__notice pm-steps__notice--error'
              : 'pm-steps__notice pm-steps__notice--conflict'
          }
        >
          <span className="pm-step__notice-icon">
            <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="pm-step__notice-text">{editing.orderNotice.message}</span>
          <button
            type="button"
            className="pm-btn pm-btn--ghost pm-focus pm-press"
            onClick={editing.dismissOrderNotice}
          >
            Ukryj
          </button>
        </div>
      )}

      <div className={card.steps.total > 0 ? 'pm-card pm-steps__box' : 'pm-card pm-steps__box pm-steps__box--empty'}>
        {folded > 0 && (
          <button
            ref={foldRef}
            type="button"
            className="pm-steps__fold pm-focus"
            aria-expanded={unfolded}
            onClick={() => setUnfolded((value) => !value)}
            onDragOver={() => {
              // A dragged step can only be dropped on a row that is on screen.
              if (drag !== null) {
                setUnfolded(true);
              }
            }}
          >
            <span className="pm-steps__fold-icon" aria-hidden="true">
              <Check size={16} strokeWidth={2.5} />
            </span>
            <span className="pm-steps__fold-label">Wykonane kroki: {folded}</span>
            <span className="pm-steps__fold-action">{unfolded ? 'Ukryj' : 'Pokaż'}</span>
          </button>
        )}
        {card.steps.total > 0 && (
          <ol className="pm-steps__list">
            {steps.map((step, index) => {
              if (isHidden(step, index)) {
                return null;
              }
              const isNext = step.id === nextId;
              const busy = editing.isSaving(step.id);
              const notice = editing.rowNotices[step.id] ?? null;
              const isEditing = editing.edit?.stepId === step.id;
              return (
                <li
                  key={step.id}
                  ref={(element) => {
                    if (element === null) {
                      rows.current.delete(step.id);
                    } else {
                      rows.current.set(step.id, element);
                    }
                  }}
                  className={[
                    'pm-step',
                    isNext ? 'pm-step--next' : '',
                    step.state === 'done' ? 'pm-step--done' : '',
                    drag?.stepId === step.id ? 'pm-step--dragging' : '',
                    drag !== null && drag.overIndex === index && drag.stepId !== step.id
                      ? 'pm-step--drop-target'
                      : '',
                  ]
                    .filter((name) => name.length > 0)
                    .join(' ')}
                  onFocus={() => {
                    activeRow.current = step.id;
                  }}
                  onDragOver={(event) => {
                    if (drag === null) {
                      return;
                    }
                    // Cancelled on every drag-over, not just the first, because the
                    // browser only allows a drop when the latest one was handled.
                    event.preventDefault();
                    if (drag.overIndex !== index) {
                      setDrag({ ...drag, overIndex: index });
                    }
                  }}
                  onDrop={(event) => {
                    if (drag === null) {
                      return;
                    }
                    event.preventDefault();
                    beforeMove(drag.stepId, index);
                    editing.dropStep(drag.stepId, index);
                    setDrag(null);
                  }}
                >
                  <div className="pm-step__row">
                    <span
                      className="pm-step__grip"
                      aria-hidden="true"
                      draggable={!busy && !isEditing}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', step.id);
                        setDrag({ stepId: step.id, overIndex: index });
                      }}
                      onDragEnd={() => setDrag(null)}
                    >
                      <GripVertical size={16} strokeWidth={1.5} />
                    </span>
                    <StepCheckbox
                      step={step}
                      checked={step.state === 'done'}
                      disabled={busy}
                      onToggle={() => {
                        // Not every browser focuses a clicked button.
                        activeRow.current = step.id;
                        editing.toggleState(step);
                      }}
                    />
                    {!isEditing && <span className="pm-step__index pm-num">{index + 1}.</span>}
                    {isEditing ? (
                      <StepRowEditor
                        step={step}
                        editing={editing}
                        index={index}
                        onCancel={editing.editCancel}
                        onSubmit={editing.editSubmit}
                        onKeepServer={editing.keepServer}
                        onSaveMine={editing.saveMine}
                        onEditOnNewer={editing.editOnNewer}
                      />
                    ) : (
                      <span className="pm-step__text">{step.text}</span>
                    )}
                    {isNext && !isEditing && <span className="pm-step__badge">Następny</span>}
                    {step.state === 'done' && step.doneBy !== null && !isEditing && (
                      <span className="pm-step__author">
                        <StoredAuthorTag
                          compact
                          id={step.doneBy}
                          type={step.doneByType}
                          name={step.doneByName}
                        />
                      </span>
                    )}
                    {!isEditing && (
                      <StepMenu
                        step={step}
                        canUp={editing.canMoveStep(step.id, -1)}
                        canDown={editing.canMoveStep(step.id, 1)}
                        busy={busy}
                        onEdit={() => editing.beginEdit(step)}
                        onMoveUp={() => {
                          beforeMove(step.id, index - 1);
                          editing.moveStep(step.id, -1);
                        }}
                        onMoveDown={() => editing.moveStep(step.id, 1)}
                        onReopen={() => editing.toggleState(step)}
                      />
                    )}
                  </div>
                  {notice !== null && (
                    <p
                      role="alert"
                      className={
                        notice.kind === 'error'
                          ? 'pm-step__notice pm-step__notice--error'
                          : 'pm-step__notice pm-step__notice--conflict'
                      }
                    >
                      <span className="pm-step__notice-icon">
                        <AlertTriangle size={15} strokeWidth={1.5} aria-hidden="true" />
                      </span>
                      <span className="pm-step__notice-text">{notice.message}</span>
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}

        <form
          className="pm-steps__add pm-focus-within"
          onSubmit={(event) => {
            event.preventDefault();
            editing.addSubmit();
          }}
        >
          <span className="pm-steps__add-icon" aria-hidden="true">
            <Plus size={16} strokeWidth={2} />
          </span>
          <label className="pm-steps__add-field">
            <span className="pm-sr-only">
              {card.steps.total > 0 ? 'Nowy krok' : 'Pierwszy krok'}
            </span>
            <input
              className="pm-steps__add-input"
              placeholder={card.steps.total > 0 ? 'Dodaj krok…' : 'Dodaj pierwszy krok…'}
              value={editing.addText}
              readOnly={editing.adding}
              onChange={(event) => editing.addChange(event.target.value)}
              aria-invalid={editing.addError !== null}
              aria-describedby={editing.addError !== null ? 'step-add-error' : 'step-add-hint'}
            />
          </label>
          {/* The field submits with Enter, which is also the phone keyboard's
              "go" key; the count keeps the limit visible while typing. */}
          {editing.adding ? (
            <span className="pm-counter">Dodawanie…</span>
          ) : (
            editing.addText.length > 0 && (
              <span className="pm-counter" aria-hidden="true">
                {countCharacters(editing.addText.trim())}/{STEP_TEXT_MAX_CHARACTERS}
              </span>
            )
          )}
        </form>

        <p className="pm-sr-only" id="step-add-hint">
          Wpisz treść kroku i naciśnij Enter, żeby go dodać.
        </p>

        {editing.addError !== null && (
          <p className="pm-field__error pm-steps__add-error" id="step-add-error" role="alert">
            {editing.addError}
          </p>
        )}
      </div>
    </div>
  );
}
