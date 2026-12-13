import type { ProjectStatus } from '../api';
import { STATUS_LABELS } from '../format';

/**
 * Status as a dot plus a visible label, so the meaning never rests on colour
 * alone. `sm` is the list/dense variant, `md` the card header variant.
 */
export function StatusBadge({ status, size = 'md' }: { status: ProjectStatus; size?: 'sm' | 'md' }) {
  const className = size === 'sm' ? 'pm-status pm-status--sm' : 'pm-status';
  return (
    <span className={`${className} pm-status--${status}`}>
      <span className="pm-status__dot" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}
