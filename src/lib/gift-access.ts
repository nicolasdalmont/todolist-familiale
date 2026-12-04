import type { GiftEventRole } from "./types";

// Règles d'accès de l'onglet Cadeaux — fonctions pures, importables côté
// client (voir src/lib/access.ts pour la raison). Le masquage d'une entrée,
// lui, est appliqué directement dans les requêtes (gift-queries.ts) : une
// entrée masquée n'arrive jamais jusqu'à l'interface.
//
//   - owner  : créateur de l'événement — le modifie, gère ses membres.
//   - collab : cogère les entrées et les cadeaux.
//   - viewer : niveau « Partage » — consulte et commente.

export function canManageGifts(role: GiftEventRole): boolean {
  return role === "owner" || role === "collab";
}
