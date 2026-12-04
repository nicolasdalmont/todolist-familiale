"use client";

import { useEffect, useRef, type ReactNode } from "react";

// Popup de détail : feuille en bas d'écran sur téléphone, fenêtre centrée
// ailleurs. z-[95] : sous l'overlay d'attente, les toasts et ConfirmDialog.
export function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    // Bloque le défilement de la page (et, de ce fait, PullToRefresh).
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      // Une boîte de confirmation ouverte par-dessus garde la touche Échap.
      if (e.key === "Escape" && document.querySelectorAll('[role="dialog"]').length === 1) closeRef.current();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previous?.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-ink/25 sm:items-center sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="max-h-[88dvh] w-full max-w-[560px] overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl outline-none sm:rounded-2xl"
      >
        {children}
      </div>
    </div>
  );
}
