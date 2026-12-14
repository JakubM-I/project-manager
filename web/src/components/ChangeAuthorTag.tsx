import { User } from 'lucide-react';
import type { ProjectChangeAuthor } from '../api';
import { HistoryAuthorTag } from './HistorySection';
import { OwnerTag } from './OwnerTag';

/**
 * The marker for the author of one confirmed change.
 *
 * It shows exactly the identity the record keeps: the owner's marker for an owner
 * write, the agent's marker with the recorded client name for an agent, and a
 * neutral marker carrying the stored id for a record that names a principal whose
 * kind the schema does not keep. Nothing here guesses an identity the stored row
 * does not evidence.
 */
export function ChangeAuthorTag({
  author,
  compact = false,
}: {
  author: ProjectChangeAuthor | null;
  compact?: boolean;
}) {
  if (author === null) {
    return null;
  }
  if (author.type === 'owner') {
    return <OwnerTag compact={compact} authorId={author.id} />;
  }
  if (author.type === 'agent') {
    return (
      <HistoryAuthorTag
        author={{ type: 'agent', id: author.id, name: author.name }}
        compact={compact}
      />
    );
  }
  return (
    <span className="pm-author" title={author.id}>
      <span className="pm-author__mark" aria-hidden="true">
        <User size={12} strokeWidth={2} />
      </span>
      {compact ? <span className="pm-sr-only">Autor</span> : 'Autor'}
      <span className="pm-sr-only"> (autor: {author.id})</span>
    </span>
  );
}
