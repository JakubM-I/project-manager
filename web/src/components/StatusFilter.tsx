import { useCallback, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import type { ProjectStatus, ProjectView } from '../api';
import { STATUS_LABELS } from '../format';

/**
 * One filter value: the neutral "Wszystkie" or one of the four stored statuses,
 * in the order S-002 fixes for the row.
 */
export type StatusFilterValue = 'all' | ProjectStatus;

export const STATUS_FILTER_VALUES: readonly StatusFilterValue[] = [
  'all',
  'active',
  'planned',
  'paused',
  'done',
];

export function statusFilterLabel(value: StatusFilterValue): string {
  return value === 'all' ? 'Wszystkie' : STATUS_LABELS[value];
}

/**
 * Polish count of projects: 1 projekt, 2–4 projekty, 5+ projektów, and the teens
 * 12–14 take the genitive plural like the numbers above four.
 */
export function formatProjectCount(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (count === 1) {
    return '1 projekt';
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} projekty`;
  }
  return `${count} projektów`;
}

/**
 * Counts every loaded project once, over the whole registry, so a number never
 * depends on the current query or filter and needs no further read.
 */
export function countByStatusFilter(
  projects: readonly ProjectView[],
): Record<StatusFilterValue, number> {
  const counts: Record<StatusFilterValue, number> = {
    all: projects.length,
    active: 0,
    planned: 0,
    paused: 0,
    done: 0,
  };
  for (const project of projects) {
    counts[project.status] += 1;
  }
  return counts;
}

interface StatusFilterProps {
  readonly value: StatusFilterValue;
  readonly counts: Record<StatusFilterValue, number>;
  readonly onChange: (value: StatusFilterValue) => void;
  /**
   * A new number asks the group to bring the selected option back into view even
   * when the selection itself did not change: clearing the criteria resets the
   * filter to "Wszystkie", but the owner may have scrolled the row by hand while
   * that option was already selected.
   */
  readonly revealToken: number;
}

/**
 * The S-002 status filter as one single-choice group: `Tab` reaches only the
 * selected option, the arrow keys move selection and focus together (wrapping at
 * both ends), and the selected option is kept inside the horizontally scrolling
 * phone row.
 *
 * Each radio is named by its visible label plus the counted projects it covers,
 * so the number is part of the choice instead of an unlabelled trailing digit.
 */
export function StatusFilter({ value, counts, onChange, revealToken }: StatusFilterProps) {
  const group = useRef<HTMLDivElement>(null);
  const options = useRef(new Map<StatusFilterValue, HTMLButtonElement>());

  /**
   * Brings one option fully inside the row's content box by moving only the row's
   * own scroll offset. `scrollIntoView` is deliberately avoided: it can scroll the
   * page as well, and the owner must not be moved away from the search field.
   *
   * The chip is aligned to the content box, not to the scrollport edge, so the
   * 5 px padding keeps the outward focus ring inside the clipping box.
   */
  const reveal = useCallback((option: StatusFilterValue): void => {
    const row = group.current;
    const chip = options.current.get(option);
    if (row === null || chip === undefined) {
      return;
    }
    const box = row.getBoundingClientRect();
    const style = window.getComputedStyle(row);
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const padRight = Number.parseFloat(style.paddingRight) || 0;
    const left = box.left + padLeft;
    const right = box.right - padRight;
    const chipBox = chip.getBoundingClientRect();
    if (chipBox.left < left) {
      row.scrollLeft -= left - chipBox.left;
    } else if (chipBox.right > right) {
      row.scrollLeft += chipBox.right - right;
    }
  }, []);

  // Arrow keys and clearing both end here before paint, so the row moves once.
  useLayoutEffect(() => {
    reveal(value);
  }, [value, revealToken, reveal]);

  const select = (next: StatusFilterValue): void => {
    onChange(next);
    options.current.get(next)?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = STATUS_FILTER_VALUES.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = index === last ? 0 : index + 1;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = index === 0 ? last : index - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextValue = STATUS_FILTER_VALUES[next];
    if (nextValue !== undefined) {
      select(nextValue);
    }
  };

  return (
    <div ref={group} className="pm-filter" role="radiogroup" aria-label="Filtr statusu">
      {STATUS_FILTER_VALUES.map((option, index) => {
        const checked = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={`${statusFilterLabel(option)}: ${formatProjectCount(counts[option])}`}
            tabIndex={checked ? 0 : -1}
            className="pm-filter__option pm-press pm-focus"
            ref={(element) => {
              if (element === null) {
                options.current.delete(option);
              } else {
                options.current.set(option, element);
              }
            }}
            onClick={() => select(option)}
            onFocus={() => reveal(option)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {statusFilterLabel(option)}
            <span className="pm-filter__count" aria-hidden="true">
              {counts[option]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
