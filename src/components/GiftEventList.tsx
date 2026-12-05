"use client";

import { useState } from "react";
import Link from "next/link";
import type { GiftEvent, GiftPerson } from "@/lib/types";
import { GIFT_RECURRENCE_LABELS, GIFT_ROLE_LABELS } from "@/lib/gifts";
import { dateKeyFromDate, formatDateOnly } from "@/lib/format";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { GiftEventForm } from "@/components/GiftEventForm";
import { GiftProgressBar } from "@/components/GiftProgressBar";
import { IconPlus } from "@/components/Icons";

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? (word.endsWith("u") ? "x" : "s") : ""}`;
}

function EventCard({ event }: { event: GiftEvent }) {
  return (
    <Link
      href={`/cadeaux/${event.id}`}
      className="block rounded-2xl border border-line bg-surface p-3.5 shadow-sm hover:border-brand/50"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[14.5px] font-bold text-ink">{event.name}</p>
        <span className="shrink-0 text-[12px] font-semibold text-ink-muted">{formatDateOnly(event.eventDate)}</span>
      </div>
      <GiftProgressBar progress={event.progress} className="mt-2.5" />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-ink-muted">
          {plural(event.entryCount, "entrée")} · {plural(event.giftCount, "cadeau")} · {GIFT_ROLE_LABELS[event.myRole]}
          {event.recurrence !== "none" && !event.renewed ? ` · ${GIFT_RECURRENCE_LABELS[event.recurrence]}` : ""}
        </p>
        <div className="flex -space-x-1.5">
          {[event.owner, ...event.members].map((p) => (
            <Avatar key={p.id} profile={p} size="sm" className="ring-2 ring-surface" />
          ))}
        </div>
      </div>
    </Link>
  );
}

export function GiftEventList({ events, others }: { events: GiftEvent[]; others: GiftPerson[] }) {
  const [creating, setCreating] = useState(false);
  const today = dateKeyFromDate(new Date());
  const upcoming = events.filter((e) => e.eventDate >= today);
  const past = events.filter((e) => e.eventDate < today).reverse();

  return (
    <div className="flex flex-col gap-4">
      {creating ? (
        <GiftEventForm others={others} onClose={() => setCreating(false)} />
      ) : (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-[13.5px] font-bold text-white"
        >
          <IconPlus className="h-3.5 w-3.5" /> Nouvel événement
        </button>
      )}

      <section className="flex flex-col gap-2.5">
        <h3 className="text-[13.5px] font-bold text-ink-muted">À venir</h3>
        {upcoming.length === 0 ? (
          <EmptyState>Aucun événement à venir.</EmptyState>
        ) : (
          upcoming.map((e) => <EventCard key={e.id} event={e} />)
        )}
      </section>

      {past.length > 0 ? (
        <section className="flex flex-col gap-2.5">
          <h3 className="text-[13.5px] font-bold text-ink-muted">Passés</h3>
          {past.map((e) => (
            <EventCard key={e.id} event={e} />
          ))}
        </section>
      ) : null}
    </div>
  );
}
