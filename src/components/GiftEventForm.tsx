"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { GiftEvent, GiftMemberRole, GiftPerson, GiftRecurrence } from "@/lib/types";
import { createGiftEventAction, deleteGiftEventAction, updateGiftEventAction } from "@/lib/gift-actions";
import { GIFT_RECURRENCES, GIFT_RECURRENCE_LABELS } from "@/lib/gifts";
import { useToast } from "@/components/Toast";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Avatar } from "@/components/Avatar";
import { TagPicker } from "@/components/TagPicker";

const ROLE_OPTIONS: { value: GiftMemberRole | ""; label: string }[] = [
  { value: "", label: "Non" },
  { value: "viewer", label: "Partage" },
  { value: "collab", label: "Collab" },
];

// Création (sans `event`) ou modification d'un événement par son créateur :
// nom, date, récurrence, tags et niveau de partage de chaque membre de la famille.
export function GiftEventForm({
  event,
  others,
  allTags,
  onClose,
}: {
  event?: GiftEvent;
  allTags: string[];
  others: GiftPerson[]; // toute la famille sauf le créateur de l'événement
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(event?.name ?? "");
  const [date, setDate] = useState(event?.eventDate ?? "");
  const [recurrence, setRecurrence] = useState<GiftRecurrence>(event?.recurrence ?? "none");
  const [tags, setTags] = useState<string[]>(event?.tags ?? []);
  const [roles, setRoles] = useState<Record<string, GiftMemberRole | "">>(() =>
    Object.fromEntries((event?.members ?? []).map((m) => [m.id, m.role]))
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const removesMember = (event?.members ?? []).some((m) => !roles[m.id]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const fd = new FormData();
    fd.set("name", name);
    fd.set("eventDate", date);
    fd.set("recurrence", recurrence);
    tags.forEach((t) => fd.append("tags", t));
    for (const [id, role] of Object.entries(roles)) if (role) fd.set(`role-${id}`, role);
    startTransition(async () => {
      const res = event ? await updateGiftEventAction(event.id, fd) : await createGiftEventAction(fd);
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.show({ message: event ? "Événement enregistré" : "Événement créé", tone: "success" });
      onClose();
      if (res.id) router.push(`/cadeaux/${res.id}`);
      else router.refresh();
    });
  }

  function handleDelete() {
    setConfirmDelete(false);
    if (!event) return;
    startTransition(async () => {
      const res = await deleteGiftEventAction(event.id);
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.show({ message: "Événement supprimé", tone: "success" });
      router.push("/cadeaux");
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-sm">
      <label className="flex flex-col gap-1.5 text-[12.5px] font-bold">
        Nom
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Noël, anniversaire de…"
          maxLength={120}
          className="w-full rounded-xl border border-line px-3 py-2.5 text-[14px] font-normal outline-none focus:border-brand"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[12.5px] font-bold">
        Date
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-[14px] font-normal outline-none focus:border-brand"
        />
      </label>

      {event?.renewed ? (
        <p className="text-[12px] text-ink-muted">
          L&apos;occurrence suivante existe déjà : la récurrence se règle sur celle-ci.
        </p>
      ) : (
        <label className="flex flex-col gap-1.5 text-[12.5px] font-bold">
          Récurrence
          <select
            value={recurrence}
            onChange={(e) => setRecurrence(e.target.value as GiftRecurrence)}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-[14px] font-normal"
          >
            {GIFT_RECURRENCES.map((r) => (
              <option key={r} value={r}>
                {GIFT_RECURRENCE_LABELS[r]}
              </option>
            ))}
          </select>
          {recurrence !== "none" ? (
            <span className="text-[12px] font-normal text-ink-muted">
              Une fois la date passée, l&apos;événement suivant est créé avec les mêmes partages et entrées, sans les
              cadeaux ni les commentaires.
            </span>
          ) : null}
        </label>
      )}

      <fieldset>
        <legend className="mb-1 text-[12.5px] font-bold">Tags</legend>
        <p className="mb-2 text-[12px] text-ink-muted">
          Ajoutés aux tâches d&apos;achat de cet événement. La liste des tags est visible par toute la famille.
        </p>
        <TagPicker allTags={allTags} defaultSelected={event?.tags ?? []} onChange={setTags} />
      </fieldset>

      {others.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[12.5px] font-bold">Partager avec</legend>
          <p className="text-[12px] text-ink-muted">
            Partage : consulte et commente. Collab : gère aussi les entrées et les cadeaux.
          </p>
          {others.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-semibold">
                <Avatar profile={p} size="sm" />
                <span className="truncate">{p.name}</span>
              </span>
              <div className="flex shrink-0 overflow-hidden rounded-lg border border-line text-[12px] font-semibold">
                {ROLE_OPTIONS.map((opt, i) => {
                  const active = (roles[p.id] ?? "") === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRoles((r) => ({ ...r, [p.id]: opt.value }))}
                      className={`px-2.5 py-1.5 ${i > 0 ? "border-l border-line" : ""} ${
                        active ? "bg-brand text-white" : "bg-surface text-ink-muted"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </fieldset>
      ) : null}

      {removesMember ? (
        <p className="rounded-xl bg-sand px-3 py-2 text-[12px] text-ink-muted">
          Les entrées créées par une personne retirée te reviennent ; celles qui te sont masquées seront
          supprimées.
        </p>
      ) : null}
      {error ? <p className="text-[12.5px] font-semibold text-red-600">{error}</p> : null}

      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 rounded-xl border border-line bg-surface py-2.5 text-[13.5px] font-bold text-ink-muted"
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={isPending || !name.trim() || !date}
          className="flex-1 rounded-xl bg-brand py-2.5 text-[13.5px] font-bold text-white disabled:opacity-50"
        >
          {event ? "Enregistrer" : "Créer"}
        </button>
      </div>
      {event ? (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          disabled={isPending}
          className="rounded-xl bg-red-50 py-2.5 text-[13.5px] font-bold text-red-600"
        >
          Supprimer l&apos;événement
        </button>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        title="Supprimer cet événement ?"
        body={
          event && event.recurrence !== "none" && !event.renewed
            ? "L'événement et tout son contenu seront définitivement supprimés. La série s'arrêtera là."
            : "L'événement et tout son contenu seront définitivement supprimés."
        }
        confirmLabel="Supprimer"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
      />
    </form>
  );
}
