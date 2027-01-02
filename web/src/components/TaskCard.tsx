import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { AlertTriangle, ArrowRight, Check, MoreHorizontal, Play, Undo2, type LucideIcon } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { ProjectStepView, TaskState, TaskView } from '../api';
import { formatRelativeTime } from '../format';
import { cardLinkState, cardPath } from '../navigation';
import { AuthorTime, authorName } from './ChangeMeta';
import { StatusBadge } from './StatusBadge';
import { storedAuthor } from './StoredAuthorTag';
import { TASK_COLUMNS, taskColumnLabel, type BoardTask } from './taskBoard';
import type { TaskMove, TaskNote } from './useTaskBoard';

function moveAction(from: TaskState, to: TaskState): { label: string; icon: LucideIcon } {
  if (to === 'planned') {
    return { label: 'Przenieś do planowanych', icon: Undo2 };
  }
  if (to === 'done') {
    return { label: 'Oznacz jako zakończone', icon: Check };
  }
  return { label: from === 'done' ? 'Wznów realizację' : 'Rozpocznij', icon: Play };
}

/** Every move of one task and its project, for the keyboard, touch and mouse alike. */
function TaskMenu({ task, busy, onMove }: { task: TaskView; busy: boolean; onMove: (to: TaskState) => void }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    menu.current?.scrollIntoView({ block: 'nearest' });
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && anchor.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const close = (): void => {
    trigger.current?.focus();
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const index = items.findIndex((item) => item === document.activeElement);
    const targets: Partial<Record<string, number>> = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    const target = targets[event.key];
    if (target !== undefined) {
      event.preventDefault();
      items[target]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      // The focused item goes away with the menu, so Tab continues from the trigger.
      close();
    }
  };

  return (
    <div ref={anchor} className="pm-task__menu-anchor">
      <button
        ref={trigger}
        type="button"
        className="pm-btn pm-btn--ghost pm-focus pm-press pm-task__menu-trigger"
        aria-label={`Działania zadania: ${task.text}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-disabled={busy}
        onClick={() => {
          if (!busy) {
            setOpen((value) => !value);
          }
        }}
      >
        <MoreHorizontal size={18} strokeWidth={2} aria-hidden="true" />
      </button>
      {open && (
        <div ref={menu} className="pm-task__menu" role="menu" aria-label="Działania zadania" onKeyDown={onKeyDown}>
          {TASK_COLUMNS.filter(({ state }) => state !== task.state).map(({ state }) => {
            const { label, icon: Icon } = moveAction(task.state, state);
            return (
              <button
                key={state}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  close();
                  onMove(state);
                }}
              >
                <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
                {label}
              </button>
            );
          })}
          <div className="pm-task__menu-line" role="separator" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => navigate(cardPath(task.projectId), { state: cardLinkState('tasks') })}
          >
            <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            Otwórz projekt
          </button>
        </div>
      )}
    </div>
  );
}

function conflictText(step: ProjectStepView, nowMs: number): string {
  const author = storedAuthor(step.updatedBy, step.updatedByType, step.updatedByName);
  const who = [
    author === null ? null : authorName(author),
    formatRelativeTime(step.updatedAt, nowMs),
  ].filter((part) => part !== null);
  const detail = who.length === 0 ? '' : ` (${who.join(', ')})`;
  return `Nie przeniesiono, bo zadanie zmieniło się w międzyczasie${detail}. Widzisz aktualny stan.`;
}

/**
 * One task: its project, its text and the one move that usually comes next.
 *
 * The card itself is not a link. The project name opens the project, and every
 * move works from the button or the menu; dragging is only a shortcut.
 */
export function TaskCard({
  item,
  nowMs,
  showNext,
  saving,
  note,
  draggable,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
  onRetry,
}: {
  item: BoardTask;
  nowMs: number;
  /** Marks the project's next step where no group heading says so. */
  showNext: boolean;
  saving: boolean;
  note: TaskNote | undefined;
  draggable: boolean;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (to: TaskState) => void;
  onRetry: (move: TaskMove) => void;
}) {
  const { task, project, isNext } = item;
  const className = [
    'pm-task',
    task.state === 'done' && 'pm-task--done',
    draggable && 'pm-task--draggable',
    (saving || dragging) && 'pm-task--busy',
  ]
    .filter(Boolean)
    .join(' ');
  const forward =
    task.state === 'planned'
      ? ({ to: 'in_progress', label: 'Rozpocznij' } as const)
      : task.state === 'in_progress'
        ? ({ to: 'done', label: 'Zakończ' } as const)
        : null;

  return (
    <li
      className={className}
      data-task-id={task.id}
      aria-busy={saving}
      draggable={draggable && !saving}
      onDragStart={(event: DragEvent<HTMLLIElement>) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', task.text);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <div className="pm-task__top">
        <Link
          to={cardPath(project.id)}
          state={cardLinkState('tasks')}
          className="pm-task__project pm-focus"
          title={project.name}
          draggable={false}
        >
          <span>
            <span className="pm-sr-only">Projekt: </span>
            {project.name}
          </span>
        </Link>
        {(project.status === 'paused' || project.status === 'done') && (
          <StatusBadge status={project.status} size="sm" />
        )}
        <TaskMenu task={task} busy={saving} onMove={onMove} />
      </div>
      <p className="pm-task__text" title={task.text}>
        {task.text}
      </p>
      {note !== undefined && (
        <div role="alert" className={`pm-step__notice pm-step__notice--${note.kind}`}>
          <AlertTriangle
            className="pm-step__notice-icon"
            size={16}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span className="pm-step__notice-text">
            {note.kind === 'conflict'
              ? conflictText(note.step, nowMs)
              : `Usługa nie potwierdziła zmiany. Zadanie zostaje w kolumnie „${taskColumnLabel(task.state)}”.`}
          </span>
          {note.kind === 'error' && (
            <button
              type="button"
              className="pm-btn pm-btn--secondary pm-focus pm-press"
              aria-label={`Ponów: ${task.text}`}
              aria-disabled={saving}
              onClick={() => onRetry(note.retry)}
            >
              Ponów
            </button>
          )}
        </div>
      )}
      <div className="pm-task__foot">
        <span className="pm-task__meta">
          {task.state === 'planned' ? (
            <>
              {showNext && isNext && <span className="pm-task__next">Następny</span>}
              <span className="pm-num">
                Krok {task.position} z {project.stepCount}
              </span>
            </>
          ) : task.state === 'in_progress' ? (
            <AuthorTime
              label="Rozpoczęto: "
              author={storedAuthor(task.startedBy, task.startedByType, task.startedByName)}
              at={task.startedAt}
              nowMs={nowMs}
            />
          ) : (
            <AuthorTime
              label="Zakończono: "
              author={storedAuthor(task.doneBy, task.doneByType, task.doneByName)}
              at={task.doneAt}
              nowMs={nowMs}
            />
          )}
        </span>
        {forward !== null && (
          <button
            type="button"
            className="pm-btn pm-btn--ghost pm-focus pm-press"
            aria-label={`${forward.label}: ${task.text}`}
            aria-disabled={saving}
            onClick={() => onMove(forward.to)}
          >
            {forward.label}
          </button>
        )}
      </div>
    </li>
  );
}
