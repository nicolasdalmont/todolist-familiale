import { sql } from "./db";
import { dateKeyFromDate } from "./format";

// Crée l'occurrence suivante des événements récurrents dont la date est
// passée. Reprend les tags, les partages, les entrées et leur masquage — ni les
// cadeaux ni les commentaires, qui restent dans l'historique. Les dates
// manquées sont sautées. Une seule requête, donc atomique : « renewed_at »
// réserve chaque événement, deux visites simultanées ne le dupliquent pas.
export async function renewGiftEvents(): Promise<void> {
  const today = dateKeyFromDate(new Date());
  await sql`
    with due as (
      update gift_events set renewed_at = now()
      where renewed_at is null and recurrence <> 'none' and event_date < ${today}::date
      returning id, name, event_date, created_by, recurrence, coalesce(recurrence_anchor, event_date) as anchor
    ),
    next_events as materialized (
      select d.id as old_id, gen_random_uuid() as new_id, d.name, d.created_by, d.recurrence, d.anchor,
             (select min(s.day) from (
                select (d.anchor + make_interval(months => k * case d.recurrence when 'yearly' then 12 else 1 end))::date as day
                from generate_series(1, 1200) as k
              ) s
              where s.day >= ${today}::date and s.day > d.event_date) as next_date
      from due d
    ),
    new_events as (
      insert into gift_events (id, name, event_date, created_by, recurrence, recurrence_anchor)
      select new_id, name, next_date, created_by, recurrence, anchor from next_events
    ),
    new_tags as (
      insert into gift_event_tags (event_id, tag_id)
      select n.new_id, t.tag_id
      from next_events n join gift_event_tags t on t.event_id = n.old_id
    ),
    new_members as (
      insert into gift_event_members (event_id, user_id, role)
      select n.new_id, m.user_id, m.role
      from next_events n join gift_event_members m on m.event_id = n.old_id
    ),
    entry_map as materialized (
      select en.id as old_id, gen_random_uuid() as new_id, n.new_id as event_id,
             en.label, en.linked_user_id, en.created_by, en.created_at
      from next_events n join gift_entries en on en.event_id = n.old_id
    ),
    new_entries as (
      insert into gift_entries (id, event_id, label, linked_user_id, created_by, created_at)
      select new_id, event_id, label, linked_user_id, created_by, created_at from entry_map
    )
    insert into gift_entry_hidden (entry_id, user_id)
    select m.new_id, h.user_id
    from entry_map m join gift_entry_hidden h on h.entry_id = m.old_id
  `;
}
