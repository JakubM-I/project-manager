import { AlertTriangle, List, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type NoticeTone = 'empty' | 'error';

/**
 * The shared shape for "nothing here" and "could not read" answers: an icon,
 * a short title, one line of explanation and at most one action.
 *
 * An error notice carries `role="alert"` so the message is announced as soon as
 * it replaces the loading state.
 */
export function Notice({
  tone,
  title,
  children,
  action,
}: {
  tone: NoticeTone;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Icon: LucideIcon = tone === 'error' ? AlertTriangle : List;
  return (
    <div className={`pm-notice pm-notice--${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={22} strokeWidth={1.5} aria-hidden="true" />
      <div className="pm-notice__body">
        <p className="pm-notice__title">{title}</p>
        {children !== undefined && <p className="pm-notice__text">{children}</p>}
      </div>
      {action}
    </div>
  );
}
