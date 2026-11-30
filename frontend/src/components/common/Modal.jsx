import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/*
 * The overlay is portalled to <body> rather than rendered where it was mounted.
 * `position: fixed` resolves against the nearest transformed, filtered or
 * contained ancestor — not the viewport — and `z-index` only competes inside the
 * stacking context it is born in. Every page that mounts a dialog has an
 * animation or an overflow rule somewhere above it, so in-tree rendering means a
 * dialog that is off-centre, clipped, or under the sticky topbar, and the only
 * way to fix that per page is to patch each ancestor one at a time.
 */

const Modal = ({ open, title, onClose, children, footer }) => {
  const dialogRef = useRef(null);
  const previouslyFocused = useRef(null);

  useEffect(() => {
    if (!open) return;

    const onKey = (e) => {
      if (e.key === "Escape") {
        onClose?.();
        return;
      }

      if (e.key !== "Tab" || !dialogRef.current) return;

      const focusable = Array.from(dialogRef.current.querySelectorAll(FOCUSABLE)).filter(
        (el) => !el.hasAttribute("disabled")
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      previouslyFocused.current = document.activeElement;
      const firstFocusable = dialogRef.current?.querySelector(FOCUSABLE);
      (firstFocusable || dialogRef.current)?.focus();
    } else if (previouslyFocused.current) {
      previouslyFocused.current.focus?.();
      previouslyFocused.current = null;
    }
  }, [open]);

  /*
   * Without this the page behind scrolls: the overlay is full-bleed and opaque
   * enough that the citizen scrolls and finds the dialog has slid off the
   * buttons they were reading. Nested dialogs are safe — each one saves the
   * value it found, so the inner restore leaves the outer lock in place.
   */
  useEffect(() => {
    if (!open) return undefined;

    const { body, documentElement: html } = document;
    const prev = {
      body: body.style.overflow,
      html: html.style.overflow,
      pad: body.style.paddingRight,
    };
    // Overflow on the root hides the scrollbar and would shift centred content,
    // so its width is given back as body padding.
    const gutter = window.innerWidth - html.clientWidth;

    body.style.overflow = "hidden";
    html.style.overflow = "hidden";
    if (gutter > 0) body.style.paddingRight = `${gutter}px`;

    return () => {
      body.style.overflow = prev.body;
      html.style.overflow = prev.html;
      body.style.paddingRight = prev.pad;
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>{title}</span>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
};

export default Modal;