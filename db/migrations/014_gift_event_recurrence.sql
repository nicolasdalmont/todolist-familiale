-- Migration 014 — récurrence des événements de l'onglet Cadeaux.
--
-- Additive. À exécuter à la main sur le projet Neon (SQL Editor du
-- dashboard, ou psql "$NEON_DIRECT_URL" -f db/migrations/014_gift_event_recurrence.sql),
-- AVANT de déployer le code correspondant.

alter table public.gift_events
  add column if not exists recurrence text not null default 'none'
    check (recurrence in ('none', 'monthly', 'yearly')),
  -- Date de départ de la série (évite qu'un 31 ou un 29 février dérive) ;
  -- vide = event_date.
  add column if not exists recurrence_anchor date,
  -- Renseigné quand l'occurrence suivante a été créée.
  add column if not exists renewed_at timestamptz;
