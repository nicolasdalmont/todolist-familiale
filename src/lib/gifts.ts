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

// `n` permet de passer des comptages déjà regroupés par statut ; `price` est
// alors la somme des prix du groupe.
export function giftProgress(gifts: Array<{ status: GiftStatus; n?: number; price?: number | null }>): GiftProgress {
  const progress: GiftProgress = { total: 0, bought: 0, ordered: 0, toGet: 0, amount: 0, spent: 0 };
  for (const { status, n = 1, price } of gifts) {
    if (status === "abandoned") continue;
    progress.total += n;
    progress.amount += price ?? 0;
    if (status === "ordered" || status === "bought" || status === "received") progress.spent += price ?? 0;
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

export function formatPrice(euros: number): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(euros);
}

// « J-12 » jusqu'à l'événement, « Jour J » le jour même, null une fois passé.
// Les deux dates sont des "YYYY-MM-DD".
export function countdownLabel(eventDate: string, today: string): string | null {
  const days = Math.round((Date.parse(eventDate) - Date.parse(today)) / 86_400_000);
  if (days < 0) return null;
  return days === 0 ? "Jour J" : `J-${days}`;
}
