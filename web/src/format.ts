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
 * The card's dates, in Polish and in the owner's zone.
 *
 * The server stores UTC and the architecture names Europe/Warsaw as the owner's
 * default, so every date the card shows — the creation date and each field's last
 * write — is formatted in that zone rather than the browser's own.
 */
const CARD_DATE_FORMAT = new Intl.DateTimeFormat('pl-PL', {
  timeZone: 'Europe/Warsaw',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const CARD_DATE_TIME_FORMAT = new Intl.DateTimeFormat('pl-PL', {
  timeZone: 'Europe/Warsaw',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * The creation date as the list reads it.
 *
 * A stored value the browser cannot parse and a missing value both answer
 * `null`, so the list shows no date instead of an invented one.
 */
export function formatCreatedAt(value: string | null): string | null {
  const date = parseDate(value);
  return date === null ? null : CREATED_AT_FORMAT.format(date);
}

/** The creation date on the card, in the owner's documented zone. */
export function formatCardDate(value: string | null): string | null {
  const date = parseDate(value);
  return date === null ? null : CARD_DATE_FORMAT.format(date);
}

/** One field's last write time, or `null` when the field was never written. */
export function formatUpdatedAt(value: string | null): string | null {
  const date = parseDate(value);
  return date === null ? null : CARD_DATE_TIME_FORMAT.format(date);
}

function parseDate(value: string | null): Date | null {
  if (value === null || value.length === 0) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Trims one optional field exactly as the create contract normalizes it. */
export function normalizeOptionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/** Counts Unicode code points the way the server's limits do. */
export function countCharacters(value: string): number {
  return [...value].length;
}

/**
 * Whether the text may be stored as a project link address.
 *
 * Only absolute `http:` and `https:` addresses pass, matching the server, so an
 * editor rejects the same input instead of waiting for the write to fail.
 */
export function isLinkAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!URL.canParse(trimmed)) {
    return false;
  }
  const url = new URL(trimmed);
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
}

/** The host a link address points at, for the row's trailing domain label. */
export function linkHost(value: string): string {
  try {
    return new URL(value).hostname;
  } catch {
    return '';
  }
}
