-- Migration 013 — onglet Cadeaux (docs/conception-cadeaux.md).
--
-- Additive. Les colonnes des lots 2 et 3 (tâches générées, lien, prix,
-- porteur) sont créées dès maintenant pour n'avoir qu'une migration.
--
-- À exécuter à la main sur le projet Neon (SQL Editor du dashboard, ou
--   psql "$NEON_DIRECT_URL" -f db/migrations/013_gifts.sql),
-- AVANT de déployer le code correspondant.

create table if not exists public.gift_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  event_date date not null,
  created_by uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Personnes avec qui l'événement est partagé (le créateur n'y figure pas) :
-- "viewer" = niveau Partage (consulte et commente), "collab" = cogère.
create table if not exists public.gift_event_members (
  event_id uuid not null references public.gift_events(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('viewer', 'collab')),
  primary key (event_id, user_id)
);

create table if not exists public.gift_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.gift_events(id) on delete cascade,
  label text not null,
  linked_user_id uuid references public.users(id) on delete set null,
  created_by uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Masquage d'une entrée, personne par personne. Peut viser quelqu'un qui
-- n'est pas (encore) membre de l'événement.
create table if not exists public.gift_entry_hidden (
  entry_id uuid not null references public.gift_entries(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  primary key (entry_id, user_id)
);

create table if not exists public.gift_ideas (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.gift_entries(id) on delete cascade,
  title text not null,
  status text not null default 'idea'
    check (status in ('idea', 'to_buy', 'to_order', 'ordered', 'bought', 'received', 'abandoned')),
  note text not null default '',
  url text,
  price numeric(10, 2),
  porter_id uuid references public.users(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.gift_entry_comments (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.gift_entries(id) on delete cascade,
  author_id uuid not null references public.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists gift_event_members_user_idx on public.gift_event_members(user_id);
create index if not exists gift_entries_event_idx on public.gift_entries(event_id);
create index if not exists gift_ideas_entry_idx on public.gift_ideas(entry_id);
create index if not exists gift_entry_comments_entry_idx on public.gift_entry_comments(entry_id);

alter table public.tasks
  add column if not exists gift_idea_id uuid references public.gift_ideas(id) on delete cascade;
create unique index if not exists tasks_gift_open_uidx
  on public.tasks(gift_idea_id)
  where gift_idea_id is not null and status <> 'done';

alter table public.notifications
  add column if not exists gift_event_id uuid references public.gift_events(id) on delete cascade;

alter table public.app_settings
  add column if not exists cadeaux_enabled boolean not null default true;
