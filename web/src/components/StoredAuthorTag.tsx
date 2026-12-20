import type { ProjectChangeAuthor } from '../api';
import { ChangeAuthorTag } from './ChangeAuthorTag';

/**
 * The marker for a field or step write.
 *
 * The stored type decides the variant. An older row that kept only the owner id
 * still reads as the owner; a row whose kind was never stored stays unknown
 * instead of being shown as the owner.
 */
export function storedAuthor(
  id: string | null,
  type?: 'owner' | 'agent' | null,
  name?: string | null,
): ProjectChangeAuthor | null {
  if (id === null) {
    return null;
  }
  if (type === 'owner' || type === 'agent') {
    return { type, id, name: name ?? null };
  }
  return { type: id === 'owner' ? 'owner' : null, id, name: null };
}

export function StoredAuthorTag({
  id,
  type,
  name,
  compact = false,
}: {
  id: string | null;
  type?: 'owner' | 'agent' | null;
  name?: string | null;
  compact?: boolean;
}) {
  return <ChangeAuthorTag author={storedAuthor(id, type, name)} compact={compact} />;
}
