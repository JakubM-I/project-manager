import { Plus } from 'lucide-react';
import { Notice } from './Notice';

/** The answer of the dashboard and the list when no project exists yet. */
export function EmptyRegistry({ onAdd }: { onAdd: () => void }) {
  return (
    <Notice
      tone="empty"
      title="Nie masz jeszcze projektów"
      action={
        <button type="button" className="pm-btn pm-btn--primary pm-focus pm-press" onClick={onAdd}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          Dodaj pierwszy projekt
        </button>
      }
    >
      Wystarczy nazwa. Opis, stan i kroki dodasz później albo poprosisz agenta, żeby dodał prowadzony
      projekt.
    </Notice>
  );
}
