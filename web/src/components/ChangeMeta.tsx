import { Sparkles, User } from 'lucide-react';
import type { ProjectChange, ProjectChangeAuthor } from '../api';
import { formatChangeTime, formatRelativeTime } from '../format';

export function authorName(author: ProjectChangeAuthor): string {
  if (author.type === 'owner') {
    return 'Ty';
  }
  return author.type === 'agent' ? (author.name ?? 'Agent') : 'Autor';
}

function authorTimeTitle(author: ProjectChangeAuthor | null, at: string | null): string | undefined {
  const known = [author === null ? null : authorName(author), formatChangeTime(at)].filter(
    (part) => part !== null,
  );
  return known.length === 0 ? undefined : known.join(', ');
}

/**
 * Who did something and when, as one short line.
 *
 * The icon is decorative and the name is always in the text, so assistive
 * technology reads the author once whether or not the name is visible. An unknown
 * author or time is left out together with its comma.
 */
export function AuthorTime({
  author,
  at,
  nowMs,
  label,
  id,
  showName = false,
  showTitle = true,
  timeFallback,
}: {
  author: ProjectChangeAuthor | null;
  at: string | null;
  nowMs: number;
  /** What happened, read before the author by assistive technology only. */
  label: string;
  id?: string;
  /** Shows the author's name where there is room for it. */
  showName?: boolean;
  /** Off where the surface around this line already has the full tooltip. */
  showTitle?: boolean;
  /** Said instead of a time the stored value does not give. */
  timeFallback?: string;
}) {
  const name = author === null ? null : authorName(author);
  const time = formatRelativeTime(at, nowMs) ?? timeFallback ?? null;
  const Icon = author?.type === 'agent' ? Sparkles : User;
  return (
    <span className="pm-change-meta" id={id} title={showTitle ? authorTimeTitle(author, at) : undefined}>
      <span className="pm-sr-only">{label}</span>
      {name !== null && (
        <span
          className={author?.type === 'agent' ? 'pm-author pm-author--agent' : 'pm-author'}
          aria-hidden="true"
        >
          <span className="pm-author__mark">
            <Icon size={12} strokeWidth={2} />
          </span>
        </span>
      )}
      <span>
        {name !== null && (
          <span className={showName ? 'pm-change-meta__name' : 'pm-sr-only'}>
            {name}
            {time !== null && ', '}
          </span>
        )}
        {time !== null && (
          <time className="pm-num" dateTime={at ?? undefined}>
            {time}
          </time>
        )}
      </span>
    </span>
  );
}

const CHANGE_LABEL = 'Ostatnia zmiana: ';

/**
 * The full author and time of a change, for the tooltip of the card or row that
 * shows it. The link covers the whole surface, so the tooltip belongs to it too.
 */
export function changeTitle(change: ProjectChange | null): string | undefined {
  const title = change === null ? undefined : authorTimeTitle(change.author, change.at);
  return title === undefined ? undefined : `${CHANGE_LABEL}${title}`;
}

/** The newest change of a project on its dashboard card or list row. */
export function ChangeMeta({
  change,
  ...rest
}: {
  change: ProjectChange | null;
  nowMs: number;
  id: string;
  showName?: boolean;
  timeFallback?: string;
}) {
  return (
    <AuthorTime
      {...rest}
      label={CHANGE_LABEL}
      author={change?.author ?? null}
      at={change?.at ?? null}
      showTitle={false}
    />
  );
}
