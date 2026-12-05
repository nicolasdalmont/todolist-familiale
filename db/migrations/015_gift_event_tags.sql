-- Migration 015 — tags d'un événement de l'onglet Cadeaux, reportés sur ses
-- tâches d'achat.
--
-- Additive. À exécuter à la main sur le projet Neon (SQL Editor du
-- dashboard, ou psql "$NEON_DIRECT_URL" -f db/migrations/015_gift_event_tags.sql),
-- AVANT de déployer le code correspondant.

create table if not exists public.gift_event_tags (
  event_id uuid not null references public.gift_events(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  primary key (event_id, tag_id)
);
