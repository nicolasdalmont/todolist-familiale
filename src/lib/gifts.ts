import type { GiftEventRole, GiftProgress, GiftRecurrence, GiftStatus } from "./types";

// Constantes de l'onglet Cadeaux, partagées entre serveur et client (aucun
// import de db.ts ici).

export const GIFT_STATUSES: GiftStatus[] = [
  "idea",
  "to_buy",
  "to_order",
  "ordered",
  "bought",
  "received",
  "abandoned",
];

export const GIFT_STATUS_LABELS: Record<GiftStatus, string> = {
  idea: "Idée",
  to_buy: "À acheter",
  to_order: "À commander",
  ordered: "Commandé",
  bought: "Acheté",
  received: "Reçu",
  abandoned: "Abandonné",
};

export const GIFT_STATUS_STYLES: Record<GiftStatus, string> = {
  idea: "border-zinc-400/50 text-ink-muted",
  to_buy: "border-amber-500/50 text-amber-700",
  to_order: "border-amber-500/50 text-amber-700",
  ordered: "border-blue-500/50 text-blue-700",
  bought: "border-emerald-600/40 text-emerald-700",
  received: "border-emerald-600/40 text-emerald-700",
  abandoned: "border-zinc-400/50 text-ink-muted line-through",
};

export const GIFT_RECURRENCES: GiftRecurrence[] = ["none", "monthly", "yearly"];

export const GIFT_RECURRENCE_LABELS: Record<GiftRecurrence, string> = {
  none: "Aucune",
  monthly: "Tous les mois",
  yearly: "Tous les ans",
};

export const GIFT_ROLE_LABELS: Record<GiftEventRole, string> = {
  owner: "Créateur",
  collab: "Collab",
  viewer: "Partage",
};

// `n` permet de passer des comptages déjà regroupés par statut.
export function giftProgress(gifts: Array<{ status: GiftStatus; n?: number }>): GiftProgress {
  const progress: GiftProgress = { total: 0, bought: 0, ordered: 0, toGet: 0 };
  for (const { status, n = 1 } of gifts) {
    if (status === "abandoned") continue;
    progress.total += n;
    if (status === "bought" || status === "received") progress.bought += n;
    else if (status === "ordered") progress.ordered += n;
    else if (status === "to_buy" || status === "to_order") progress.toGet += n;
  }
  return progress;
}

// Échéance proposée pour la tâche d'achat : 14 jours avant l'événement,
// vide si ce jour est déjà passé.
export function suggestedGiftDueDate(eventDate: string, today: string): string {
  const [y, m, d] = eventDate.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d - 14)).toISOString().slice(0, 10);
  return day >= today ? day : "";
}
