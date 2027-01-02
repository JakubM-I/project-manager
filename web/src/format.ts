import type { ProjectStatus } from './api';

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  planned: 'Planowany',
  active: 'W realizacji',
  paused: 'Wstrzymany',
  done: 'Zakończony',
};

/**
 * The card's dates, in Polish and in the owner's zone.
 *
 * The server stores UTC and the architecture names Europe/Warsaw as the owner's
 * default, so every date the card and the summaries show — the creation date, each
 * field's last write and the time of the newest change — is formatted in that zone
 * rather than the browser's own.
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

/** The creation date on the card and in the summaries, in the owner's zone. */
export function formatCardDate(value: string | null): string | null {
  const date = parseDate(value);
  return date === null ? null : CARD_DATE_FORMAT.format(date);
}

/** One field's last write time, or `null` when the field was never written. */
export function formatUpdatedAt(value: string | null): string | null {
  const date = parseDate(value);
  return date === null ? null : CARD_DATE_TIME_FORMAT.format(date);
}

/**
 * The time of a confirmed change, as the dashboard and the list read it.
 *
 * The mock-up speaks in relative terms ("12 min temu", "2 godz. temu",
 * "wczoraj", "3 dni temu", "2 tyg. temu"), so a change within the last five weeks is described relative to the
 * given moment and anything older keeps its date. A value the browser cannot parse
 * and a missing value answer `null`, so no time is invented.
 */
export function formatRelativeTime(value: string | null, nowMs: number): string | null {
  const date = parseDate(value);
  if (date === null) {
    return null;
  }
  const minutes = Math.floor((nowMs - date.getTime()) / 60_000);
  // A stored time slightly ahead of this browser's clock is still "now" rather
  // than a negative age.
  if (minutes < 1) {
    return 'teraz';
  }
  if (minutes < 60) {
    return `${minutes} min temu`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} godz. temu`;
  }
  const days = Math.floor(hours / 24);
  if (days === 1) {
    return 'wczoraj';
  }
  if (days < 7) {
    return `${days} dni temu`;
  }
  const weeks = Math.floor(days / 7);
  if (weeks < 5) {
    return `${weeks} tyg. temu`;
  }
  return CARD_DATE_FORMAT.format(date);
}

/** The full stored time, for the title of a relative label. */
export function formatChangeTime(value: string | null): string | null {
  return formatUpdatedAt(value);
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
