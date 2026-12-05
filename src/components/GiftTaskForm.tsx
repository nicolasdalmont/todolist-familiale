"use client";

import { useState, type FormEvent } from "react";
import type { GiftPerson } from "@/lib/types";

// Porteur et échéance de la tâche « Acheter / Commander » d'un cadeau.
export function GiftTaskForm({
  porters,
  initialPorterId,
  initialDueDate,
  submitLabel,
  isPending,
  onSubmit,
  onCancel,
}: {
  porters: GiftPerson[]; // créateur de l'événement et collabs non masqués
  initialPorterId: string;
  initialDueDate: string;
  submitLabel: string;
  isPending: boolean;
  onSubmit: (plan: { porterId: string; dueDate: string }) => void;
  onCancel: () => void;
}) {
  const [porterId, setPorterId] = useState(
    porters.some((p) => p.id === initialPorterId) ? initialPorterId : (porters[0]?.id ?? "")
  );
  const [dueDate, setDueDate] = useState(initialDueDate);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({ porterId, dueDate });
  }

  const input = "w-full rounded-xl border border-line bg-surface px-3 py-2 text-[13.5px] font-normal";

  return (
    <form onSubmit={submit} className="mt-2 flex flex-col gap-2 rounded-xl bg-sand p-2.5">
      <label className="flex flex-col gap-1 text-[12px] font-bold">
        Porteur
        <select value={porterId} onChange={(e) => setPorterId(e.target.value)} className={input}>
          {porters.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-bold">
        Échéance (facultative)
        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={input} />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-bold text-ink-muted">
          Annuler
        </button>
        <button type="submit" disabled={isPending || !porterId} className="rounded-xl bg-brand px-3.5 py-2 text-[13px] font-bold text-white disabled:opacity-50">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
