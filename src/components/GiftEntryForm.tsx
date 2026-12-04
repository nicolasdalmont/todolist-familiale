"use client";

import { useState, type FormEvent } from "react";
import type { GiftEntry, GiftPerson } from "@/lib/types";
import { Avatar } from "@/components/Avatar";
import { IconLock } from "@/components/Icons";

// Saisie d'une entrée. `canMask` est faux quand un collab modifie l'entrée
// de quelqu'un d'autre : le lien et le masquage restent à son créateur.
export function GiftEntryForm({
  entry,
  others,
  participantIds,
  canMask,
  isPending,
  onSubmit,
  onCancel,
}: {
  entry?: GiftEntry;
  others: GiftPerson[]; // toute la famille sauf le créateur de l'entrée
  participantIds: Set<string>;
  canMask: boolean;
  isPending: boolean;
  onSubmit: (formData: FormData) => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState(entry?.label ?? "");
  const [linked, setLinked] = useState(entry?.linkedUserId ?? "");
  const [hidden, setHidden] = useState<Set<string>>(new Set(entry?.hiddenFrom ?? []));

  // Lier une entrée à un membre la lui masque par défaut (décochable).
  function handleLink(id: string) {
    setLinked(id);
    const person = others.find((p) => p.id === id);
    if (!person) return;
    setHidden((h) => new Set(h).add(id));
    if (!label.trim()) setLabel(person.name);
  }

  function toggle(id: string) {
    setHidden((h) => {
      const next = new Set(h);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.set("label", label);
    fd.set("linkedUserId", linked);
    hidden.forEach((id) => fd.append("hidden", id));
    onSubmit(fd);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-sm">
      {canMask && others.length > 0 ? (
        <label className="flex flex-col gap-1.5 text-[12.5px] font-bold">
          Membre concerné (facultatif)
          <select
            value={linked}
            onChange={(e) => handleLink(e.target.value)}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-[14px] font-normal"
          >
            <option value="">Aucun</option>
            {/* Le créateur de l'entrée peut se l'être liée à lui-même hors
                de cette liste : on conserve alors la valeur. */}
            {linked && !others.some((p) => p.id === linked) ? <option value={linked}>Moi</option> : null}
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="flex flex-col gap-1.5 text-[12.5px] font-bold">
        Nom de l&apos;entrée
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Une personne, un cadeau commun…"
          maxLength={120}
          className="w-full rounded-xl border border-line px-3 py-2.5 text-[14px] font-normal outline-none focus:border-brand"
        />
      </label>

      {canMask && others.length > 0 ? (
        <fieldset>
          <legend className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-bold">
            <IconLock className="h-3.5 w-3.5" /> Masquer à
          </legend>
          <div className="flex flex-wrap gap-2">
            {others.map((p) => {
              const active = hidden.has(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggle(p.id)}
                  className={`flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-[12.5px] font-semibold ${
                    active ? "border-brand bg-brand text-white" : "border-line bg-surface text-ink-muted"
                  }`}
                >
                  <Avatar profile={p} size="sm" />
                  {p.name}
                  {participantIds.has(p.id) ? "" : " (non invité)"}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-xl border border-line bg-surface py-2.5 text-[13.5px] font-bold text-ink-muted"
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={isPending || !label.trim()}
          className="flex-1 rounded-xl bg-brand py-2.5 text-[13.5px] font-bold text-white disabled:opacity-50"
        >
          {entry ? "Enregistrer" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}
