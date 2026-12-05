# Cadeaux — conception et plan de réalisation

Décisions validées le 04/12/2026. Lot 1 (avec progression, popup et
récurrence), lot 2 et lot 3 (avec les tags d'événement) déployés et
validés le 05/12/2026 : le plan est entièrement réalisé.

## 1. Règles fonctionnelles

### Événements
- Nom + date. Récurrence facultative (mensuelle ou annuelle, migration
  014) : une fois la date passée, l'événement suivant est créé à l'ouverture
  de `/cadeaux`, avec les mêmes partages, entrées et masquages, sans cadeaux
  ni commentaires. Supprimer la dernière occurrence arrête la série.
- Partage avec plusieurs personnes, à deux niveaux :
  - **Partage** : consulte et commente ;
  - **Collab** : cogère les entrées et les cadeaux.
- Seul le créateur modifie l'événement, gère ses membres ou le supprime.
- Après la date, l'événement passe dans « Passés » (aucune purge).

### Entrées
- Une personne, un cadeau commun, etc. ; lien facultatif avec un membre.
- Masquage personne par personne, géré par le seul créateur de l'entrée,
  possible aussi envers le créateur de l'événement.
- Une entrée liée à un membre lui est masquée par défaut.
- Une personne masquée ne voit rien : ni entrée, ni compteur, ni total.
- Un fil de commentaires par entrée.

### Cadeaux
- Titre, statut, note unique ; lien web et prix (lot 3).

| Parcours | Statuts |
|---|---|
| Magasin | idée → à acheter → acheté |
| En ligne | idée → à commander → commandé → reçu (colis arrivé) |

« Abandonné » est possible à tout moment. Les changements restent libres.

## 2. Tâches générées

Le passage à « à acheter » ou « à commander » demande un **porteur**
(créateur de l'événement ou collab, non masqué) et une **échéance**
(proposée à J-14 ; vide si cette date est passée). Titre :
« Acheter : <cadeau> (<entrée>, <événement>) », catégorie `cadeaux`.

- Modifiable par le porteur et la personne qui l'a créée ; les autres
  membres non masqués la voient et la commentent.
- Seul le porteur est notifié à la création.
- Une seule tâche ouverte par cadeau ; aucune pour la réception.

| Action | Effet |
|---|---|
| Tâche terminée | cadeau → « acheté » ou « commandé » |
| Tâche rouverte | cadeau revient en arrière s'il n'a pas avancé |
| Tâche supprimée | statut du cadeau inchangé |
| Cadeau avancé à la main | tâche terminée |
| Cadeau « abandonné » ou « idée » | tâche ouverte supprimée |
| « à acheter » ↔ « à commander » | même tâche renommée |
| Cadeau, entrée ou événement supprimé | tâches liées supprimées |

## 3. Confidentialité (à respecter dans chaque lot)

- Filtrage **à la requête** (`gift-queries.ts`), droits revérifiés dans
  chaque Server Action. Les fonctions pures vont dans `gift-access.ts`
  (sans import de `db.ts`).
- Partage, catégorie et récurrence d'une tâche générée sont verrouillés :
  formulaire en lecture seule **et** valeurs ignorées côté serveur.
- Tout changement de masquage ou de membres resynchronise les tâches liées
  (ouvertes et terminées) et supprime les notifications des personnes
  retirées. Un push déjà reçu ne peut pas être rattrapé.
- `tasks.created_by` donne toujours accès : si cette personne perd l'accès,
  la tâche est réattribuée au créateur de l'entrée.
- Masquer ou retirer le porteur d'une tâche ouverte impose d'en choisir un
  autre.
- Aucune écriture sur les cadeaux dans `activity_log` hors tâches générées.

## 4. Modèle de données (migration `013_gifts.sql`, additive)

| Table | Colonnes |
|---|---|
| `gift_events` | id, name, event_date, created_by, created_at |
| `gift_event_members` | event_id, user_id, role (`viewer`/`collab`) |
| `gift_entries` | id, event_id, label, linked_user_id, created_by, created_at |
| `gift_entry_hidden` | entry_id, user_id |
| `gift_ideas` | id, entry_id, title, status, note, url, price, porter_id, created_by, created_at |
| `gift_entry_comments` | id, entry_id, author_id, body, created_at |

Ajouts : `tasks.gift_idea_id` (cascade, index unique sur les tâches non
terminées), `notifications.gift_event_id` (cascade),
`app_settings.cadeaux_enabled`. À reporter dans `db/neon_schema.sql`.

## 5. Lots

### Lot 1 — Événements, entrées, cadeaux
- Migration 013.
- `src/lib/gifts.ts`, `gift-access.ts`, `gift-queries.ts`,
  `gift-actions.ts`.
- Écrans `/cadeaux` (à venir / passés) et `/cadeaux/[id]`, aide
  contextuelle.
- Carte dans `/agendas`, interrupteur admin (`agendas.ts`,
  `SettingsPanel.tsx`, `settings-actions.ts`, `BottomNav.tsx`).
- Notification au partage d'un événement, avec lien vers celui-ci.
- Pas de proposition « créer dans l'agenda » dans `TaskForm.tsx`.

### Lot 2 — Tâches générées
- Fenêtre porteur + échéance.
- Synchronisation statut ↔ tâche, dans `handleTaskCompleted()`, à la
  réouverture et à la suppression (`src/lib/actions.ts`).
- Verrouillage du formulaire, lien « Voir dans Cadeaux ».
- Resynchronisation du partage.
- Agenda désactivé : `getTasks()` ne masque que les tâches avec
  `gift_idea_id`, pas toute la catégorie `cadeaux`.

### Lot 3 — Confort
- Lien web (http/https), prix, total et montant engagé par événement et par
  entrée (hors abandonnés), compte à rebours « J-12 ».
- Tags d'événement (migration `015_gift_event_tags.sql`), réglés par le
  créateur et reportés sur ses tâches d'achat, existantes comprises ; les
  tags posés à la main sur une tâche sont conservés.

## 6. Vérification et mise en production

- `npx tsc --noEmit` + `npm run build` à chaque lot.
- Scénario de secret à jouer avec au moins deux comptes : la personne
  masquée contrôle liste, accueil, tâches, notifications et totaux.
- `npm run dev` écrit dans la base de production : tester de préférence sur
  une branche Neon.
- Appliquer la migration sur Neon **avant** de pousser le code.

## 7. Retrait d'un membre

Les entrées qu'il a créées et qui sont visibles du créateur de l'événement
reviennent à ce dernier ; celles qui lui sont masquées sont supprimées,
avec un avertissement sans détail ni compteur.
