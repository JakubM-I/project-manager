/**
 * The optional event date one history entry carries.
 *
 * A history entry describes something that happened, and when the agent knows
 * when it happened it names that moment separately from the moment the entry was
 * recorded. This module is the one place that decides which values count as an
 * event date, so the create tool, the group append tool, their fingerprints and
 * the stored rows all agree on the same instant.
 *
 * Only two shapes are accepted: a calendar day (`YYYY-MM-DD`) and a full ISO
 * instant with an explicit zone (`Z` or `±HH:MM`). A day is read as local noon in
 * the owner's zone, which is the documented default for a known day without a
 * known hour, so the same day always answers the same UTC instant, in winter and
 * in summer alike. A value without a zone is refused instead of guessed, and a
 * day after today in the owner's zone is refused instead of stored.
 */

/** The owner's zone; the same zone the card and its dates are formatted in. */
export const OWNER_TIME_ZONE = 'Europe/Warsaw';

/** Why a presented value is not an event date. */
export type EventDateFailure = 'invalid_format' | 'invalid_calendar' | 'missing_zone' | 'future_day';

/** The result of reading one optional event date. */
export type EventDateRead =
  | { readonly ok: true; readonly occurredAt: string | null }
  | { readonly ok: false; readonly failure: EventDateFailure };

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;
const ZONELESS_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(?:\.\d{1,3})?)?$/;

/** One wall-clock reading in a zone, with whole seconds. */
interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const wallClockFormats = new Map<string, Intl.DateTimeFormat>();

function wallClockFormat(timeZone: string): Intl.DateTimeFormat {
  const existing = wallClockFormats.get(timeZone);
  if (existing !== undefined) {
    return existing;
  }
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  wallClockFormats.set(timeZone, format);
  return format;
}

/** The wall-clock reading a zone shows for one instant. */
function wallClockOf(instantMs: number, timeZone: string): WallClock {
  const parts = wallClockFormat(timeZone).formatToParts(new Date(instantMs));
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((entry) => entry.type === type);
    return part === undefined ? 0 : Number(part.value);
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

/**
 * The zone's offset at one instant, in milliseconds.
 *
 * The reading is compared with the same wall clock interpreted as UTC, so the
 * difference is exactly the offset in force at that instant — including either
 * side of a daylight-saving change.
 */
function zoneOffsetMs(instantMs: number, timeZone: string): number {
  const whole = instantMs - (instantMs % 1000);
  const wall = wallClockOf(whole, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUtc - whole;
}

/** Whether the reading names a real calendar day. */
function isRealDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
  );
}

/**
 * The instant a zone's wall clock reaches the named reading.
 *
 * The offset is applied twice, because the offset itself depends on the instant
 * being computed. A reading the zone never reaches — the hour a spring change
 * skips — answers `undefined` instead of a shifted instant, so no invented time
 * is ever stored.
 */
function instantOfWallClock(wall: WallClock, timeZone: string): number | undefined {
  const naive = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  let candidate = naive;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = naive - zoneOffsetMs(candidate, timeZone);
    if (next === candidate) {
      break;
    }
    candidate = next;
  }
  const check = wallClockOf(candidate, timeZone);
  if (
    check.year !== wall.year ||
    check.month !== wall.month ||
    check.day !== wall.day ||
    check.hour !== wall.hour ||
    check.minute !== wall.minute ||
    check.second !== wall.second
  ) {
    return undefined;
  }
  return candidate;
}

/** The day the owner's zone shows for one instant, as `YYYY-MM-DD`. */
export function ownerDayOf(instantMs: number): string {
  const wall = wallClockOf(instantMs, OWNER_TIME_ZONE);
  return `${String(wall.year).padStart(4, '0')}-${String(wall.month).padStart(2, '0')}-${String(
    wall.day,
  ).padStart(2, '0')}`;
}

/**
 * Reads one optional event date.
 *
 * An absent value is the documented absence: the entry carries no event date and
 * readers answer its recording time. A present value must be a real day or a real
 * zoned instant, and it may not name a day after today in the owner's zone.
 */
export function readEventDate(value: unknown, nowMs: number): EventDateRead {
  if (value === undefined) {
    return { ok: true, occurredAt: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, failure: 'invalid_format' };
  }

  const day = DAY_PATTERN.exec(value);
  if (day !== null) {
    const year = Number(day[1]);
    const month = Number(day[2]);
    const dayOfMonth = Number(day[3]);
    if (!isRealDay(year, month, dayOfMonth)) {
      return { ok: false, failure: 'invalid_calendar' };
    }
    if (value > ownerDayOf(nowMs)) {
      return { ok: false, failure: 'future_day' };
    }
    const noon = instantOfWallClock(
      { year, month, day: dayOfMonth, hour: 12, minute: 0, second: 0 },
      OWNER_TIME_ZONE,
    );
    if (noon === undefined) {
      return { ok: false, failure: 'invalid_calendar' };
    }
    return { ok: true, occurredAt: new Date(noon).toISOString() };
  }

  const instant = INSTANT_PATTERN.exec(value);
  if (instant === null) {
    // A time without a zone names no instant: the same text is a different
    // moment in every zone, so it is refused instead of being assumed.
    return { ok: false, failure: ZONELESS_INSTANT_PATTERN.test(value) ? 'missing_zone' : 'invalid_format' };
  }
  const year = Number(instant[1]);
  const month = Number(instant[2]);
  const dayOfMonth = Number(instant[3]);
  const hour = Number(instant[4]);
  const minute = Number(instant[5]);
  const second = Number(instant[6]);
  if (!isRealDay(year, month, dayOfMonth) || hour > 23 || minute > 59 || second > 59) {
    return { ok: false, failure: 'invalid_calendar' };
  }

  const zone = instant[8];
  let offsetMinutes = 0;
  if (zone !== 'Z') {
    const offsetHour = Number(instant[10]);
    const offsetMinute = Number(instant[11]);
    if (offsetHour > 23 || offsetMinute > 59) {
      return { ok: false, failure: 'invalid_calendar' };
    }
    const magnitude = offsetHour * 60 + offsetMinute;
    offsetMinutes = instant[9] === '-' ? -magnitude : magnitude;
  }
  const milliseconds = instant[7] === undefined ? 0 : Number(instant[7].padEnd(3, '0'));
  const utcMs =
    Date.UTC(year, month - 1, dayOfMonth, hour, minute, second, milliseconds) - offsetMinutes * 60_000;
  if (ownerDayOf(utcMs) > ownerDayOf(nowMs)) {
    return { ok: false, failure: 'future_day' };
  }
  return { ok: true, occurredAt: new Date(utcMs).toISOString() };
}

/**
 * One stored event date as the owner reads it: the day and the exact time in the
 * owner's zone, together with the UTC offset that was in force at that instant.
 *
 * The stored value is the instant in UTC, so the local reading alone cannot tell
 * two events apart when a daylight-saving change puts the same wall clock on two
 * different instants. The offset, the seconds and any non-zero milliseconds are
 * therefore always part of the text: `27 paź 2024, 02:30:00 UTC+02:00` and
 * `27 paź 2024, 02:30:00 UTC+01:00` are the two occurrences of that night, and a
 * difference of one second or one millisecond stays visible as well. `null` means
 * the value is not a date this build can read; the caller then shows its own
 * "czas zapisu" wording instead.
 */
export function formatOwnerDateTime(iso: string): string | null {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return null;
  }
  const wall = wallClockOf(parsed, OWNER_TIME_ZONE);
  const offsetMinutes = zoneOffsetMs(parsed, OWNER_TIME_ZONE) / 60_000;
  const day = new Intl.DateTimeFormat('pl-PL', {
    timeZone: OWNER_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(parsed));
  const time = `${pad2(wall.hour)}:${pad2(wall.minute)}:${pad2(wall.second)}`;
  // The milliseconds of the instant itself, not a remainder of the epoch value:
  // a negative Unix time would otherwise answer a negative remainder, which is
  // never a fraction of a second. The UTC getter always answers 0–999.
  const milliseconds = new Date(parsed).getUTCMilliseconds();
  const fraction = milliseconds === 0 ? '' : `.${String(milliseconds).padStart(3, '0')}`;
  return `${day}, ${time}${fraction} ${offsetLabel(offsetMinutes)}`;
}

/** Two digits, so every part of the clock keeps the same width. */
function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * One zone offset in the form the owner reads: `UTC+02:00`, `UTC+00:00` or
 * `UTC-03:30`.
 *
 * The sign is always written, including for a zero offset, so two readings never
 * differ only by an omitted `+00:00`.
 */
function offsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const magnitude = Math.abs(offsetMinutes);
  const hours = Math.floor(magnitude / 60);
  const minutes = magnitude % 60;
  return `UTC${sign}${pad2(hours)}:${pad2(minutes)}`;
}
