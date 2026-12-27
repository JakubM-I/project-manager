import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Maximize2, Pencil, X } from 'lucide-react';
import { FieldBody, FieldMetaLine, type FieldMeta } from './CardField';
import { CardValue } from './CardValue';
import type { FieldController } from './useCardEditing';

/**
 * The description next to the current state, with the whole text in a dialog.
 *
 * The panel never sets the height of its row: the current state does, and a
 * longer description is cut there. The dialog reads, edits, compares and retries
 * through the same field controller every other section uses.
 */
export function DescriptionPanel({
  controller,
  savedValue,
  meta,
  announcement,
}: {
  controller: FieldController;
  savedValue: string;
  meta: FieldMeta;
  /** The card's live message, repeated here because the page behind is inert. */
  announcement: string;
}): ReactElement {
  const [reading, setReading] = useState(false);
  const [cut, setCut] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const clipRef = useRef<HTMLDivElement | null>(null);
  const footRef = useRef<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const pencilRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  /** Whether the press that ends in a click also started on the backdrop. */
  const pressedBackdrop = useRef(false);

  const phase = controller.draft?.phase.kind ?? null;
  const editing = phase !== null;
  const open = reading || editing;
  const hasValue = savedValue.length > 0;

  /**
   * Offers the whole text only when the panel cannot show it.
   *
   * The button takes a line from the text itself, so the text is measured with
   * the button out of the way. Otherwise a text that just fits would be cut by
   * the button that offers to uncut it.
   */
  const measure = useCallback((): void => {
    const clip = clipRef.current;
    const foot = footRef.current;
    if (clip === null || foot === null) {
      setCut(false);
      return;
    }
    foot.hidden = true;
    const overflows = clip.scrollHeight > clip.clientHeight + 1;
    foot.hidden = !overflows;
    setCut(overflows);
  }, []);

  useLayoutEffect(measure, [measure, savedValue]);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel === null) {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    let mounted = true;
    void document.fonts.ready.then(() => {
      if (mounted) {
        measure();
      }
    });
    return () => {
      mounted = false;
      observer.disconnect();
    };
  }, [measure]);

  // Before paint, so the page is already reachable again when the result of a
  // save is announced from it.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Focus follows what the dialog shows. A conflict and its decisions move focus
  // inside `FieldBody`. After closing it returns to the control that is still
  // there: "Czytaj całość" disappears once a shortened text fits.
  const previous = useRef({ open: false, editing: false });
  /** Whether the dialog was opened by its reading button. */
  const openedToRead = useRef(false);
  useEffect(() => {
    const before = previous.current;
    previous.current = { open, editing };
    if (open && (!before.open || before.editing !== editing)) {
      if (editing) {
        dialogRef.current?.querySelector<HTMLElement>('textarea')?.focus();
      } else {
        titleRef.current?.focus();
      }
    } else if (!open && before.open) {
      const more = footRef.current?.hidden === false ? moreRef.current : null;
      (openedToRead.current && more !== null ? more : pencilRef.current)?.focus();
    }
  }, [open, editing]);

  const dismiss = (): void => {
    if (!editing) {
      setReading(false);
    } else if (phase === 'editing' || phase === 'failed') {
      controller.cancel();
    }
    // A comparison is decided by its own actions and a save by its answer.
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      dismiss();
    }
  };

  const title =
    phase === null ? 'Opis projektu' : phase === 'conflict' ? 'Opis projektu: konflikt zapisu' : 'Edycja opisu';

  return (
    <section ref={panelRef} className="pm-card pm-panel pm-desc" aria-labelledby="desc-h">
      <div className="pm-desc__inner">
        <div className="pm-panel__head">
          <h2 id="desc-h" className="pm-panel__label">
            Opis
          </h2>
          <button
            ref={pencilRef}
            type="button"
            className="pm-icon-btn pm-focus pm-press"
            aria-label="Edytuj: Opis"
            aria-haspopup="dialog"
            onClick={() => {
              openedToRead.current = false;
              controller.open();
            }}
          >
            <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        {hasValue ? (
          <>
            <div ref={clipRef} className={cut ? 'pm-desc__clip pm-desc__clip--cut' : 'pm-desc__clip'}>
              <CardValue field="description" value={savedValue} />
            </div>
            <div ref={footRef} className="pm-desc__foot" hidden={!cut}>
              <button
                ref={moreRef}
                type="button"
                className="pm-btn pm-btn--ghost pm-focus pm-press pm-desc__more"
                aria-haspopup="dialog"
                onClick={() => {
                  openedToRead.current = true;
                  setReading(true);
                }}
              >
                <Maximize2 size={16} strokeWidth={1.5} aria-hidden="true" />
                Czytaj całość
              </button>
            </div>
          </>
        ) : (
          <p className="pm-panel__empty">Brak opisu.</p>
        )}
        <FieldMetaLine {...meta} />
      </div>

      <dialog
        ref={dialogRef}
        className="pm-dialog"
        aria-labelledby="desc-dialog-h"
        onKeyDown={onKeyDown}
        onCancel={(event) => {
          event.preventDefault();
          dismiss();
        }}
        onClose={() => {
          // The browser may close a dialog without asking, for example with the
          // back gesture of a phone. An unsaved draft must survive that.
          if (editing) {
            dialogRef.current?.showModal();
          } else {
            setReading(false);
          }
        }}
        onPointerDown={(event) => {
          pressedBackdrop.current = event.target === event.currentTarget;
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && pressedBackdrop.current && !editing) {
            setReading(false);
          }
        }}
      >
        {open && (
          <>
            <div className="pm-dialog__head">
              <h2 ref={titleRef} id="desc-dialog-h" tabIndex={-1}>
                {title}
              </h2>
              {!editing && (
                <div className="pm-dialog__tools">
                  <button
                    type="button"
                    className="pm-icon-btn pm-focus pm-press"
                    aria-label="Edytuj opis projektu"
                    onClick={controller.open}
                  >
                    <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="pm-icon-btn pm-focus pm-press"
                    aria-label="Zamknij"
                    onClick={() => setReading(false)}
                  >
                    <X size={16} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
            {editing ? (
              <div className="pm-dialog__body">
                <FieldBody controller={controller} />
              </div>
            ) : (
              <div className="pm-dialog__body" tabIndex={0} role="region" aria-labelledby="desc-dialog-h">
                <CardValue field="description" value={savedValue} emptyText />
                <FieldMetaLine {...meta} />
              </div>
            )}
            <p className="pm-sr-only" role="status">
              {announcement}
            </p>
          </>
        )}
      </dialog>
    </section>
  );
}
