import { sql } from "./db";
import { giftProgress } from "./gifts";
import type { GiftComment, GiftEntry, GiftEvent, GiftEventDetail, GiftIdea, GiftPerson, GiftStatus } from "./types";

// Lectures de l'onglet Cadeaux (migration 013). Confidentialité : un
// événement n'est renvoyé qu'à son créateur et à ses membres, et toute
// entrée masquée à userId est écartée **dans la requête** — y compris des
// compteurs. Toute nouvelle requête sur gift_entries doit reprendre la
// clause "not exists (... gift_entry_hidden ...)".

export async function getGiftEvents(userId: string): Promise<GiftEvent[]> {
  const rows = (await sql`
    select e.id, e.name, to_char(e.event_date, 'YYYY-MM-DD') as event_date,
           e.recurrence, e.renewed_at is not null as renewed,
           o.id as owner_id, o.name as owner_name, o.color as owner_color,
           case when e.created_by = ${userId} then 'owner' else m.role end as my_role,
           (select count(*)::int from gift_entries en
             where en.event_id = e.id
               and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})
           ) as entry_count
    from gift_events e
    join users o on o.id = e.created_by
    left join gift_event_members m on m.event_id = e.id and m.user_id = ${userId}
    where e.created_by = ${userId} or m.user_id is not null
    order by e.event_date, e.created_at
  `) as Array<{
    id: string;
    name: string;
    event_date: string;
    recurrence: GiftEvent["recurrence"];
    renewed: boolean;
    owner_id: string;
    owner_name: string;
    owner_color: string;
    my_role: GiftEvent["myRole"];
    entry_count: number;
  }>;
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const memberRows = (await sql`
    select m.event_id, m.role, u.id, u.name, u.color
    from gift_event_members m
    join users u on u.id = m.user_id
    where m.event_id = any(${ids}::uuid[])
    order by u.name
  `) as Array<{ event_id: string; role: "viewer" | "collab" } & GiftPerson>;

  // Cadeaux par événement et statut, hors entrées masquées à userId.
  const statusRows = (await sql`
    select en.event_id, g.status, count(*)::int as n, coalesce(sum(g.price), 0)::float8 as price
    from gift_ideas g
    join gift_entries en on en.id = g.entry_id
    where en.event_id = any(${ids}::uuid[])
      and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})
    group by en.event_id, g.status
  `) as Array<{ event_id: string; status: GiftStatus; n: number; price: number }>;

  const tagRows = (await sql`
    select et.event_id, t.name
    from gift_event_tags et
    join tags t on t.id = et.tag_id
    where et.event_id = any(${ids}::uuid[])
    order by t.name
  `) as Array<{ event_id: string; name: string }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    eventDate: r.event_date,
    recurrence: r.recurrence,
    renewed: r.renewed,
    owner: { id: r.owner_id, name: r.owner_name, color: r.owner_color },
    myRole: r.my_role,
    members: memberRows
      .filter((m) => m.event_id === r.id)
      .map((m) => ({ id: m.id, name: m.name, color: m.color, role: m.role })),
    entryCount: r.entry_count,
    tags: tagRows.filter((t) => t.event_id === r.id).map((t) => t.name),
    giftCount: statusRows.filter((s) => s.event_id === r.id).reduce((sum, s) => sum + s.n, 0),
    progress: giftProgress(statusRows.filter((s) => s.event_id === r.id)),
  }));
}

// null si l'événement n'existe pas ou n'est pas partagé avec userId.
export async function getGiftEvent(eventId: string, userId: string): Promise<GiftEventDetail | null> {
  const event = (await getGiftEvents(userId)).find((e) => e.id === eventId);
  if (!event) return null;

  const entryRows = (await sql`
    select en.id, en.label, en.linked_user_id, en.created_by
    from gift_entries en
    where en.event_id = ${eventId}
      and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})
    order by en.created_at
  `) as Array<{ id: string; label: string; linked_user_id: string | null; created_by: string }>;
  if (entryRows.length === 0) return { ...event, entries: [] };

  const ids = entryRows.map((r) => r.id);
  const [hiddenRows, giftRows, commentRows, taskRows] = await Promise.all([
    sql`select entry_id, user_id from gift_entry_hidden where entry_id = any(${ids}::uuid[])`,
    sql`
      select id, entry_id, title, status, note, url, price::float8 as price from gift_ideas
      where entry_id = any(${ids}::uuid[])
      order by created_at
    `,
    sql`
      select c.id, c.entry_id, c.body, c.created_at, u.id as author_id, u.name as author_name, u.color as author_color
      from gift_entry_comments c
      join users u on u.id = c.author_id
      where c.entry_id = any(${ids}::uuid[])
      order by c.created_at
    `,
    sql`
      select t.id, t.due_at, t.gift_idea_id, g.porter_id
      from tasks t
      join gift_ideas g on g.id = t.gift_idea_id
      where g.entry_id = any(${ids}::uuid[]) and t.status <> 'done'
    `,
  ]);
  const openTasks = new Map(
    (taskRows as Array<{ id: string; due_at: string | null; gift_idea_id: string; porter_id: string | null }>).map((t) => [
      t.gift_idea_id,
      { id: t.id, dueAt: t.due_at ? new Date(t.due_at).toISOString() : null, porterId: t.porter_id },
    ])
  );

  const entries: GiftEntry[] = entryRows.map((r) => ({
    id: r.id,
    label: r.label,
    linkedUserId: r.linked_user_id,
    createdBy: r.created_by,
    hiddenFrom: (hiddenRows as { entry_id: string; user_id: string }[])
      .filter((h) => h.entry_id === r.id)
      .map((h) => h.user_id),
    gifts: (giftRows as Array<GiftIdea & { entry_id: string }>)
      .filter((g) => g.entry_id === r.id)
      .map((g) => ({ id: g.id, title: g.title, status: g.status, note: g.note, url: g.url, price: g.price, task: openTasks.get(g.id) ?? null })),
    comments: (
      commentRows as Array<{
        id: string;
        entry_id: string;
        body: string;
        created_at: string;
        author_id: string;
        author_name: string;
        author_color: string;
      }>
    )
      .filter((c) => c.entry_id === r.id)
      .map(
        (c): GiftComment => ({
          id: c.id,
          body: c.body,
          createdAt: new Date(c.created_at).toISOString(),
          author: { id: c.author_id, name: c.author_name, color: c.author_color },
        })
      ),
  }));

  return { ...event, entries };
}

// Emplacement du cadeau d'une tâche générée, pour le lien « Voir dans
// Cadeaux ». null si l'entrée n'est pas visible par userId.
export async function getGiftLocation(giftId: string, userId: string): Promise<{ eventId: string; entryId: string } | null> {
  const rows = await sql`
    select en.id as entry_id, en.event_id
    from gift_ideas g
    join gift_entries en on en.id = g.entry_id
    join gift_events e on e.id = en.event_id
    where g.id = ${giftId}
      and (e.created_by = ${userId}
           or exists (select 1 from gift_event_members m where m.event_id = e.id and m.user_id = ${userId}))
      and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})
  `;
  const row = rows[0] as { entry_id: string; event_id: string } | undefined;
  return row ? { eventId: row.event_id, entryId: row.entry_id } : null;
}
