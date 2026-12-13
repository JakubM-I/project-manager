import type { ProjectStatus } from './api';

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  planned: 'Planowany',
  active: 'W realizacji',
  paused: 'Wstrzymany',
  done: 'Zakończony',
};

const CREATED_AT_FORMAT = new Intl.DateTimeFormat('pl-PL', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/**
 * The creation date as the owner reads it, in the browser's own time zone.
 *
 * A stored value the browser cannot parse and a missing value both answer
 * `null`, so the card shows no date instead of an invented one.
 */
export function formatCreatedAt(value: string | null): string | null {
  if (value === null || value.length === 0) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return CREATED_AT_FORMAT.format(date);
}

/** Trims one optional field exactly as the create contract normalizes it. */
export function normalizeOptionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
