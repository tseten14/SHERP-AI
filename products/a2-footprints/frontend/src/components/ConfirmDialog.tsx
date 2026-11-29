/**
 * ConfirmDialog — the "are you sure" step for actions that cannot be undone.
 *
 * WHAT
 * A modal with a title, a plain-language body, and two buttons. It traps focus,
 * closes on Escape or backdrop click, and returns focus to whatever opened it.
 *
 * WHY
 * "Reject all" and "Delete" sit two pixels from buttons a reviewer presses
 * hundreds of times an hour, and both write straight to the shared database. A
 * confirm step is the cheapest protection against a mis-tap on a tablet in the
 * field. It is deliberately *not* used for single accept/reject: a dialog on a
 * routine action trains people to dismiss dialogs without reading them.
 *
 * The focus trap is what makes this usable without a mouse. Without it, Tab from
 * the last button lands on the map behind the dialog, and a keyboard or screen
 * reader user is answering a question they can no longer see.
 *
 * Non-technical: the small "are you sure?" box, with the keyboard kept inside it.
 */

import { useCallback, useEffect, useRef } from "react";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** One or two sentences saying exactly what will change. */
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Style the confirm button as destructive. */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnFocusTo.current = document.activeElement as HTMLElement | null;
    // Cancel, not confirm, gets initial focus: a stray Enter should do nothing.
    panelRef.current?.querySelector<HTMLButtonElement>("[data-autofocus]")?.focus();
    return () => returnFocusTo.current?.focus?.();
  }, [open]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key !== "Tab") return;
      const items = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onCancel]
  );

  if (!open) return null;

  return (
    <div className="dialog-backdrop" onMouseDown={onCancel}>
      <div
        ref={panelRef}
        className="dialog-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-body"
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-dialog-title" className="dialog-title">
          {title}
        </h2>
        <p id="confirm-dialog-body" className="dialog-body">
          {body}
        </p>
        <div className="dialog-actions">
          <button type="button" className="btn btn-reset" data-autofocus onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${destructive ? "btn-reject" : "btn-confirm"}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
