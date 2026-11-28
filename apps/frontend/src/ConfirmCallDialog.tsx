import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import type { Listing } from "./api";
import { formatINR } from "./format";
import { categoryMeta } from "./category";
import { PhoneCallIcon } from "./icons";
import { btn, btnPrimary, card, iconBox, label } from "./ui";
import { EASE } from "./motion";

/**
 * Asks the buyer to confirm before a call starts. The call (and its
 * experiment exposure) only begins on "Call seller"; Cancel, Esc or a click
 * on the backdrop closes it with nothing started. Rendered in a portal so no
 * transformed ancestor can affect its fixed positioning.
 */
export function ConfirmCallDialog({
  listing,
  onConfirm,
  onCancel,
}: {
  listing: Listing | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return createPortal(
    <AnimatePresence>
      {listing && (
        <Dialog
          key={listing.id}
          listing={listing}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
    </AnimatePresence>,
    document.body,
  );
}

function Dialog({
  listing,
  onConfirm,
  onCancel,
}: {
  listing: Listing;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const meta = categoryMeta(listing.category);

  // Focus "Call seller" on open; give focus back to the trigger on close.
  // Lock page scroll while open.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    confirmRef.current?.focus();
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = prevOverflow;
      previous?.focus?.();
    };
  }, []);

  // Esc cancels; Tab stays inside the dialog.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
      return;
    }
    if (e.key !== "Tab") return;
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>("button");
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" onKeyDown={onKeyDown}>
      {/* Backdrop: click to cancel. */}
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-text/40"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        onClick={onCancel}
      />

      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className={`${card} relative w-full max-w-sm p-5`}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 6, scale: 0.99 }}
        transition={{ duration: 0.22, ease: EASE }}
      >
        <p className={label}>Confirm call</p>
        <h2 id={titleId} className="mt-1 text-base font-medium tracking-[-0.01em]">
          Call the seller?
        </h2>

        <div className="mt-4 flex items-center gap-3 rounded-sm border border-divider p-3">
          <span className={`${iconBox} size-9`}>{meta.icon(20)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{listing.title}</p>
            <p className="font-mono text-xs text-text-2 tabular-nums">
              {formatINR(listing.list_price)} asking
            </p>
          </div>
        </div>

        <p id={descId} className="mt-4 text-center text-xs/5 text-text-2">
          You'll talk to the seller by voice. Your browser may ask to use your
          microphone.
        </p>

        {/* Centred, compact buttons. The ! makes the smaller size win over the
            shared button size (h-10, px-4, text-sm). */}
        <div className="mt-5 flex items-center justify-center gap-2">
          <button className={`${btn} h-8! px-3! text-xs!`} onClick={onCancel}>
            Cancel
          </button>
          <button
            ref={confirmRef}
            className={`${btnPrimary} h-8! gap-1.5! px-3! text-xs!`}
            onClick={onConfirm}
          >
            <PhoneCallIcon size={13} />
            Call seller
          </button>
        </div>
      </motion.div>
    </div>
  );
}
