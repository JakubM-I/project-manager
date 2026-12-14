import { User } from 'lucide-react';

/**
 * The marker for a record written by the panel owner.
 *
 * Every project the local API stores today was written by the single owner
 * account, so this label is accurate whenever `createdBy` is present. Agent
 * authors arrive with the MCP milestone and take their own variant then. The raw
 * author id from the API stays available to assistive technology, because the
 * panel never invents an identity for a missing value.
 */
export function OwnerTag({ compact = false, authorId }: { compact?: boolean; authorId?: string }) {
  return (
    <span className="pm-author" title={compact ? 'Ty' : undefined}>
      <span className="pm-author__mark" aria-hidden="true">
        <User size={12} strokeWidth={2} />
      </span>
      {compact ? <span className="pm-sr-only">Ty</span> : 'Ty'}
      {authorId !== undefined && <span className="pm-sr-only"> (autor: {authorId})</span>}
    </span>
  );
}
