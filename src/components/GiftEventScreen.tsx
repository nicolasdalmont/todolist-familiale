"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { GiftEntry, GiftEventDetail, GiftIdea, GiftPerson, GiftStatus } from "@/lib/types";
import {
  addGiftCommentAction,
  createGiftAction,
  createGiftEntryAction,
  deleteGiftAction,
  deleteGiftCommentAction,
  deleteGiftEntryAction,
  setGiftStatusAction,
  updateGiftAction,
  updateGiftEntryAction,
} from "@/lib/gift-actions";
import { canManageGifts } from "@/lib/gift-access";
import { GIFT_ROLE_LABELS, GIFT_STATUSES, GIFT_STATUS_LABELS, GIFT_STATUS_STYLES } from "@/lib/gifts";
import { useToast } from "@/components/Toast";
import { Avatar } from "@/components/Avatar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { Time } from "@/components/Time";
import { GiftEventForm } from "@/components/GiftEventForm";
import { GiftEntryForm } from "@/components/GiftEntryForm";
import { IconChat, IconLock, IconPencil, IconPlus, IconTrash, IconX } from "@/components/Icons";

type ActionResult = { error?: string };
// Exécute une action serveur, affiche l'erreur éventuelle, rafraîchit.
type Run = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void;

const iconButton = "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sand hover:text-ink";
const field = "w-full rounded-xl border border-line px-3 py-2 text-[13.5px] outline-none focus:border-brand";
const smallButton = "shrink-0 rounded-xl bg-brand px-3.5 py-2 text-[13px] font-bold text-white disabled:opacity-50";

function GiftRow({ gift, canManage, run, isPending }: { gift: GiftIdea; canManage: boolean; run: Run; isPending: boolean }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(gift.title);
  const [note, setNote] = useState(gift.note);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function startEditing() {
    setTitle(gift.title);
    setNote(gift.note);
    setEditing(true);
  }

  function save(e: FormEvent) {
    e.preventDefault();
    run(
      () => updateGiftAction(gift.id, title, note),
      () => setEditing(false)
    );
  }

  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-col gap-2 rounded-xl border border-brand/40 p-2.5">
        <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Cadeau" maxLength={200} className={field} />
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-label="Note de suivi"
          placeholder="Note de suivi (magasin, taille, livraison…)"
          rows={2}
          maxLength={2000}
          className={`${field} resize-y`}
        />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label="Supprimer ce cadeau"
            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
          >
            <IconTrash className="h-4 w-4" />
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(false)} className="rounded-xl border border-line px-3.5 py-2 text-[13px] font-bold text-ink-muted">
              Annuler
            </button>
            <button type="submit" disabled={isPending || !title.trim()} className={smallButton}>
              Enregistrer
            </button>
          </div>
        </div>
        <ConfirmDialog
          open={confirmDelete}
          title="Supprimer ce cadeau ?"
          body="Cette action est définitive."
          confirmLabel="Supprimer"
          destructive
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            run(() => deleteGiftAction(gift.id));
          }}
        />
      </form>
    );
  }

  return (
    <div className="rounded-xl border border-line px-3 py-2">
      <div className="flex items-center gap-2">
        <p className={`min-w-0 flex-1 break-words text-[13.5px] font-semibold ${gift.status === "abandoned" ? "text-ink-muted line-through" : "text-ink"}`}>
          {gift.title}
        </p>
        {canManage ? (
          <>
            <select
              value={gift.status}
              disabled={isPending}
              aria-label={`Statut de ${gift.title}`}
              onChange={(e) => run(() => setGiftStatusAction(gift.id, e.target.value as GiftStatus))}
              className={`shrink-0 rounded-lg border bg-transparent px-1.5 py-1 text-[12px] font-semibold outline-none ${GIFT_STATUS_STYLES[gift.status]}`}
            >
              {GIFT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {GIFT_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <button type="button" onClick={startEditing} aria-label={`Modifier ${gift.title}`} className={iconButton}>
              <IconPencil className="h-3.5 w-3.5" />
            </button>
          </>
        ) : (
          <span className={`shrink-0 rounded-lg border px-2 py-1 text-[12px] font-semibold ${GIFT_STATUS_STYLES[gift.status]}`}>
            {GIFT_STATUS_LABELS[gift.status]}
          </span>
        )}
      </div>
      {gift.note ? <p className="mt-1 whitespace-pre-wrap break-words text-[12.5px] text-ink-muted">{gift.note}</p> : null}
    </div>
  );
}

// Champ d'ajout sur une ligne (cadeau ou commentaire) : vidé après succès.
function QuickAdd({
  placeholder,
  submitLabel,
  isPending,
  onAdd,
}: {
  placeholder: string;
  submitLabel: string;
  isPending: boolean;
  onAdd: (value: string, reset: () => void) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onAdd(value, () => setValue(""));
      }}
      className="flex gap-2"
    >
      <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={field} />
      <button type="submit" disabled={isPending || !value.trim()} className={smallButton}>
        {submitLabel}
      </button>
    </form>
  );
}

function EntryCard({
  entry,
  event,
  family,
  currentUserId,
  run,
  isPending,
}: {
  entry: GiftEntry;
  event: GiftEventDetail;
  family: GiftPerson[];
  currentUserId: string;
  run: Run;
  isPending: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canManage = canManageGifts(event.myRole);
  const isCreator = entry.createdBy === currentUserId;
  const linked = family.find((p) => p.id === entry.linkedUserId);
  const hidden = family.filter((p) => entry.hiddenFrom.includes(p.id));
  const participantIds = new Set([event.owner.id, ...event.members.map((m) => m.id)]);

  if (editing) {
    return (
      <div className="flex flex-col gap-2">
        <GiftEntryForm
          entry={entry}
          others={family.filter((p) => p.id !== entry.createdBy)}
          participantIds={participantIds}
          canMask={isCreator}
          isPending={isPending}
          onCancel={() => setEditing(false)}
          onSubmit={(fd) =>
            run(
              () => updateGiftEntryAction(entry.id, fd),
              () => setEditing(false)
            )
          }
        />
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="rounded-xl bg-red-50 py-2.5 text-[13.5px] font-bold text-red-600"
        >
          Supprimer l&apos;entrée
        </button>
        <ConfirmDialog
          open={confirmDelete}
          title={`Supprimer « ${entry.label} » ?`}
          body="L'entrée, ses cadeaux et ses commentaires seront définitivement supprimés."
          confirmLabel="Supprimer"
          destructive
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            run(() => deleteGiftEntryAction(entry.id));
          }}
        />
      </div>
    );
  }

  return (
    <article className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5 shadow-sm">
      <div className="flex items-center gap-2">
        {linked ? <Avatar profile={linked} size="sm" /> : null}
        <h3 className="min-w-0 flex-1 break-words text-[14.5px] font-extrabold">{entry.label}</h3>
        {canManage ? (
          <button type="button" onClick={() => setEditing(true)} aria-label={`Modifier ${entry.label}`} className={iconButton}>
            <IconPencil className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      {hidden.length > 0 ? (
        <p className="flex items-center gap-1.5 text-[12px] text-ink-muted">
          <IconLock className="h-3.5 w-3.5" /> Masquée à {hidden.map((p) => p.name).join(", ")}
        </p>
      ) : null}

      {entry.gifts.map((g) => (
        <GiftRow key={g.id} gift={g} canManage={canManage} run={run} isPending={isPending} />
      ))}
      {entry.gifts.length === 0 && !canManage ? <p className="text-[12.5px] text-ink-muted">Aucun cadeau pour l&apos;instant.</p> : null}
      {canManage ? (
        <QuickAdd
          placeholder="Nouvelle idée de cadeau"
          submitLabel="Ajouter"
          isPending={isPending}
          onAdd={(value, reset) => run(() => createGiftAction(entry.id, value), reset)}
        />
      ) : null}

      <div className="flex flex-col gap-2 border-t border-line-soft pt-2.5">
        <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink-muted">
          <IconChat className="h-3.5 w-3.5" /> Commentaires
        </p>
        {entry.comments.map((c) => (
          <div key={c.id} className="flex items-start gap-2">
            <Avatar profile={c.author} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-bold">
                {c.author.name}
                <Time iso={c.createdAt} relative className="ml-1.5 font-normal text-ink-muted" />
              </p>
              <p className="whitespace-pre-wrap break-words text-[13px]">{c.body}</p>
            </div>
            {c.author.id === currentUserId || isCreator ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => run(() => deleteGiftCommentAction(c.id))}
                aria-label="Supprimer ce commentaire"
                className={iconButton}
              >
                <IconX className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ))}
        <QuickAdd
          placeholder="Écrire un commentaire"
          submitLabel="Envoyer"
          isPending={isPending}
          onAdd={(value, reset) => run(() => addGiftCommentAction(entry.id, value), reset)}
        />
      </div>
    </article>
  );
}

export function GiftEventScreen({
  event,
  family,
  currentUserId,
}: {
  event: GiftEventDetail;
  family: GiftPerson[];
  currentUserId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [editingEvent, setEditingEvent] = useState(false);
  const [addingEntry, setAddingEntry] = useState(false);
  const canManage = canManageGifts(event.myRole);
  const participantIds = new Set([event.owner.id, ...event.members.map((m) => m.id)]);

  const run: Run = (action, onSuccess) => {
    startTransition(async () => {
      const res = await action();
      if (res.error) {
        toast.show({ message: res.error, tone: "error" });
        return;
      }
      onSuccess?.();
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {editingEvent ? (
        <GiftEventForm
          event={event}
          others={family.filter((p) => p.id !== event.owner.id)}
          onClose={() => setEditingEvent(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {[{ ...event.owner, role: "owner" as const }, ...event.members].map((p) => (
            <span key={p.id} className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
              <Avatar profile={p} size="sm" />
              {p.name} · {GIFT_ROLE_LABELS[p.role]}
            </span>
          ))}
          {event.myRole === "owner" ? (
            <button type="button" onClick={() => setEditingEvent(true)} className="text-[12.5px] font-bold text-brand underline">
              Modifier
            </button>
          ) : null}
        </div>
      )}

      {canManage ? (
        addingEntry ? (
          <GiftEntryForm
            others={family.filter((p) => p.id !== currentUserId)}
            participantIds={participantIds}
            canMask
            isPending={isPending}
            onCancel={() => setAddingEntry(false)}
            onSubmit={(fd) =>
              run(
                () => createGiftEntryAction(event.id, fd),
                () => setAddingEntry(false)
              )
            }
          />
        ) : (
          <button
            type="button"
            onClick={() => setAddingEntry(true)}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-[13.5px] font-bold text-white"
          >
            <IconPlus className="h-3.5 w-3.5" /> Nouvelle entrée
          </button>
        )
      ) : null}

      {event.entries.length === 0 ? (
        <EmptyState>Aucune entrée pour l&apos;instant.</EmptyState>
      ) : (
        event.entries.map((entry) => (
          <EntryCard
            key={entry.id}
            entry={entry}
            event={event}
            family={family}
            currentUserId={currentUserId}
            run={run}
            isPending={isPending}
          />
        ))
      )}
    </div>
  );
}
