import { Check, Plus } from 'lucide-react';
import type { ProjectCardView } from '../api';
import type { StepEditing } from './useStepEditing';

/**
 * The highlighted "Następny krok" panel of the resume band.
 *
 * It shows exactly the step the card reads as next, so its action completes that
 * one step and nothing else; with every step done it offers another step instead,
 * and with no steps at all it offers the first one. Which of the three it shows is
 * derived from the card, never from a separate local counter.
 */
export function NextStepPanel({
  card,
  editing,
  onFocusAdd,
}: {
  card: ProjectCardView;
  editing: StepEditing;
  onFocusAdd: () => void;
}) {
  // The row is read from the same list the section below shows, so the panel and
  // the row it completes are one record rather than two copies of its text.
  const next =
    card.steps.nextStep === null
      ? null
      : (card.stepList.find((step) => step.id === card.steps.nextStep?.id) ?? null);
  const allDone = card.steps.total > 0 && next === null;
  const empty = card.steps.total === 0;

  return (
    <section
      className={next === null ? 'pm-next-panel pm-next-panel--idle' : 'pm-next-panel'}
      aria-labelledby="next-h"
    >
      <h2 id="next-h" className="pm-panel__label">
        Następny krok
      </h2>
      <div aria-live="polite" className="pm-next-panel__body">
        {next !== null && (
          <>
            <p className="pm-next-title">{next.text}</p>
            <div className="pm-next-panel__actions">
              <button
                type="button"
                className="pm-btn pm-btn--primary pm-focus pm-press"
                aria-disabled={editing.isSaving(next.id)}
                onClick={editing.isSaving(next.id) ? undefined : () => editing.completeStep(next)}
              >
                <Check size={16} strokeWidth={2} aria-hidden="true" />
                Oznacz jako wykonany
              </button>
            </div>
          </>
        )}
        {allDone && (
          <>
            <p className="pm-next-title">Wszystkie kroki wykonane</p>
            <p className="pm-next-text">Dodaj kolejny krok albo zmień status projektu.</p>
            <div className="pm-next-panel__actions">
              <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={onFocusAdd}>
                <Plus size={16} strokeWidth={2} aria-hidden="true" />
                Dodaj krok
              </button>
            </div>
          </>
        )}
        {empty && (
          <>
            <p className="pm-next-title">Brak kolejnego kroku</p>
            <p className="pm-next-text">Nie musisz układać planu – wystarczy jeden krok.</p>
            <div className="pm-next-panel__actions">
              <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={onFocusAdd}>
                <Plus size={16} strokeWidth={2} aria-hidden="true" />
                Dodaj pierwszy krok
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
