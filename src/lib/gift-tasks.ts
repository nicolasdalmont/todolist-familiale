import { sql } from "./db";
import { actorName, notifyUser } from "./notifications";
import { computeVisibility } from "./access";
import { dateKeyFromIso } from "./format";
import { parisWallTimeToUtcIso } from "./timezone";

// Tâches générées par un cadeau « à acheter » ou « à commander »
// (docs/conception-cadeaux.md §2-3). Module serveur ordinaire, pas
// "use server" : rien ici n'est appelable depuis le navigateur, les droits
// sont vérifiés par les Server Actions appelantes (gift-actions.ts,
// actions.ts).
//
// Partage d'une tâche générée : le porteur et la personne qui l'a créée la
// modifient ; les autres participants de l'événement à qui l'entrée n'est
// pas masquée la voient et la commentent.

export type GiftTaskPlan = { porterId: string; dueDate: string }; // dueDate "YYYY-MM-DD" ou ""

// Heure posée sur l'échéance : la fin de journée, pour qu'une tâche du jour
// ne soit pas en retard dès le matin.
const dueAtFor = (dueDate: string) => (dueDate ? parisWallTimeToUtcIso(`${dueDate}T18:00`) : null);

// Porteurs possibles : créateur de l'événement et collabs, non masqués.
export async function isEligiblePorter(entryId: string, userId: string): Promise<boolean> {
  const rows = await sql`
    select 1
    from gift_entries en
    join gift_events e on e.id = en.event_id
    where en.id = ${entryId}
      and (e.created_by = ${userId} or exists (
        select 1 from gift_event_members m
        where m.event_id = e.id and m.user_id = ${userId} and m.role = 'collab'
      ))
      and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})
  `;
  return rows.length > 0;
}

export async function getOpenGiftTask(giftId: string) {
  const rows = await sql`select id, due_at from tasks where gift_idea_id = ${giftId} and status <> 'done'`;
  const task = rows[0] as { id: string; due_at: string | Date | null } | undefined;
  if (!task) return null;
  return { id: task.id, dueAt: task.due_at ? new Date(task.due_at).toISOString() : null };
}

// Remet le titre des tâches ouvertes en accord avec le cadeau, l'entrée et
// l'événement. À n'appeler que sur un vrai changement de l'un d'eux, pour ne
// pas écraser sans raison un titre retouché à la main.
export async function retitleGiftTasks(scope: { giftId?: string; entryId?: string; eventId?: string }) {
  const { giftId = null, entryId = null, eventId = null } = scope;
  await sql`
    update tasks t
    set title = case g.status when 'to_order' then 'Commander : ' else 'Acheter : ' end
                || g.title || ' (' || en.label || ', ' || e.name || ')'
    from gift_ideas g
    join gift_entries en on en.id = g.entry_id
    join gift_events e on e.id = en.event_id
    where t.gift_idea_id = g.id and t.status <> 'done' and g.status in ('to_buy', 'to_order')
      and (${giftId}::uuid is null or g.id = ${giftId}::uuid)
      and (${entryId}::uuid is null or en.id = ${entryId}::uuid)
      and (${eventId}::uuid is null or e.id = ${eventId}::uuid)
  `;
}

// Reporte sur toutes les tâches d'un événement les tags qu'on vient de lui
// ajouter ou retirer. Les tags posés à la main sur une tâche sont conservés.
export async function applyEventTagChanges(eventId: string, added: string[], removed: string[]) {
  if (removed.length) {
    await sql`
      delete from task_tags
      where tag_id = any(${removed}::uuid[]) and task_id in (
        select t.id from tasks t
        join gift_ideas g on g.id = t.gift_idea_id
        join gift_entries en on en.id = g.entry_id
        where en.event_id = ${eventId}
      )
    `;
  }
  if (added.length) {
    await sql`
      insert into task_tags (task_id, tag_id)
      select t.id, a.tag_id
      from tasks t
      join gift_ideas g on g.id = t.gift_idea_id
      join gift_entries en on en.id = g.entry_id
      cross join unnest(${added}::uuid[]) as a(tag_id)
      where en.event_id = ${eventId}
      on conflict (task_id, tag_id) do nothing
    `;
  }
}

// Recalcule créateur, porteur et partage de toutes les tâches (ouvertes et
// terminées) d'un événement. Idempotent : à rejouer après tout changement
// de membres ou de masquage. Les personnes sans accès perdent aussi les
// notifications liées.
export async function syncGiftTaskAccess(eventId: string) {
  const rows = (await sql`
    select t.id as task_id, t.created_by, t.status, g.id as gift_id, g.porter_id,
           en.created_by as entry_creator, e.created_by as owner_id,
           array(select m.user_id::text from gift_event_members m where m.event_id = e.id) as members,
           array(select h.user_id::text from gift_entry_hidden h where h.entry_id = en.id) as hidden
    from tasks t
    join gift_ideas g on g.id = t.gift_idea_id
    join gift_entries en on en.id = g.entry_id
    join gift_events e on e.id = en.event_id
    where e.id = ${eventId}
  `) as Array<{
    task_id: string;
    created_by: string;
    status: string;
    gift_id: string;
    porter_id: string | null;
    entry_creator: string;
    owner_id: string;
    members: string[];
    hidden: string[];
  }>;

  for (const row of rows) {
    const allowed = new Set([row.owner_id, ...row.members].filter((id) => !row.hidden.includes(id)));
    allowed.add(row.entry_creator);
    // tasks.created_by donne toujours accès : il doit rester autorisé.
    const creator = allowed.has(row.created_by) ? row.created_by : row.entry_creator;
    let porter = row.porter_id;
    if (porter && !allowed.has(porter)) {
      porter = row.entry_creator;
      if (row.status !== "done") await sql`update gift_ideas set porter_id = ${porter} where id = ${row.gift_id}`;
    }
    const ids = [...allowed];
    const roles = ids.map((id) => (id === creator || id === porter ? "editor" : "viewer"));

    await sql.transaction([
      sql`update tasks set created_by = ${creator}, visibility = ${computeVisibility(creator, ids)}
          where id = ${row.task_id}`,
      sql`delete from task_assignees where task_id = ${row.task_id}`,
      sql`insert into task_assignees (task_id, user_id, role)
          select ${row.task_id}, u, r from unnest(${ids}::uuid[], ${roles}::text[]) as x(u, r)`,
      sql`delete from notifications where task_id = ${row.task_id} and not (user_id = any(${ids}::uuid[]))`,
    ]);
  }
}

// Seul le porteur est notifié.
async function notifyPorter(taskId: string, porterId: string, actorId: string) {
  if (porterId === actorId) return;
  const rows = await sql`select title from tasks where id = ${taskId}`;
  const title = (rows[0] as { title: string } | undefined)?.title;
  if (!title) return;
  const who = await actorName(actorId);
  await notifyUser({ userId: porterId, type: "task_shared", taskId, title: `${who} t'a confié « ${title} »` });
}

// Passe le cadeau à « à acheter » / « à commander » et crée sa tâche.
export async function createGiftTask(params: {
  eventId: string;
  giftId: string;
  status: "to_buy" | "to_order";
  plan: GiftTaskPlan;
  actorId: string;
}) {
  const { eventId, giftId, status, plan, actorId } = params;
  const taskId = crypto.randomUUID();
  await sql.transaction([
    sql`update gift_ideas set status = ${status}, porter_id = ${plan.porterId} where id = ${giftId}`,
    // Catégorie « Cadeaux », ou « Autre » si l'admin l'a supprimée. Le titre
    // provisoire est remplacé juste après par retitleGiftTasks().
    sql`insert into tasks (id, title, description, due_at, visibility, recurrence, category, created_by, status, gift_idea_id)
        values (${taskId}, 'Cadeau', '', ${dueAtFor(plan.dueDate)}, 'private', '{"type":"none","interval":1}',
                coalesce((select slug from categories where slug = 'cadeaux'), 'autre'),
                ${actorId}, 'todo', ${giftId})`,
    // La tâche reprend les tags de l'événement.
    sql`insert into task_tags (task_id, tag_id)
        select ${taskId}, tag_id from gift_event_tags where event_id = ${eventId}`,
  ]);
  await retitleGiftTasks({ giftId });
  await syncGiftTaskAccess(eventId);
  await notifyPorter(taskId, plan.porterId, actorId);
}

// Tâche déjà ouverte : bascule acheter ↔ commander et, si `plan` est fourni,
// change de porteur ou d'échéance.
export async function updateGiftTask(params: {
  eventId: string;
  giftId: string;
  status: "to_buy" | "to_order";
  plan?: GiftTaskPlan;
  actorId: string;
}) {
  const { eventId, giftId, status, plan, actorId } = params;
  const task = await getOpenGiftTask(giftId);
  if (!task) return;
  const rows = await sql`select status, porter_id from gift_ideas where id = ${giftId}`;
  const previous = rows[0] as { status: string; porter_id: string | null };

  await sql`update gift_ideas set status = ${status} where id = ${giftId}`;
  if (previous.status !== status) await retitleGiftTasks({ giftId });
  if (!plan) return;

  // L'heure éventuellement retouchée dans la tâche est conservée tant que le
  // jour ne change pas.
  if (plan.dueDate !== (task.dueAt ? dateKeyFromIso(task.dueAt) : "")) {
    await sql`update tasks set due_at = ${dueAtFor(plan.dueDate)} where id = ${task.id}`;
  }
  if (plan.porterId !== previous.porter_id) {
    await sql`update gift_ideas set porter_id = ${plan.porterId} where id = ${giftId}`;
    await syncGiftTaskAccess(eventId);
    await notifyPorter(task.id, plan.porterId, actorId);
  }
}

// Cadeau avancé à la main (commandé, acheté, reçu) : sa tâche est terminée.
export async function completeOpenGiftTask(giftId: string, actorId: string) {
  const rows = await sql`
    update tasks set status = 'done', completed_at = now()
    where gift_idea_id = ${giftId} and status <> 'done'
    returning id
  `;
  if (rows.length) await sql`insert into user_activity_log (user_id) values (${actorId})`;
}

// Cadeau revenu à « idée » ou abandonné : la tâche ouverte n'a plus d'objet.
export async function deleteOpenGiftTask(giftId: string) {
  await sql`delete from tasks where gift_idea_id = ${giftId} and status <> 'done'`;
}

// Tâche terminée → cadeau acheté ou commandé.
export async function onGiftTaskCompleted(giftId: string) {
  await sql`
    update gift_ideas set status = case status when 'to_buy' then 'bought' else 'ordered' end
    where id = ${giftId} and status in ('to_buy', 'to_order')
  `;
}

// Tâche rouverte → le cadeau revient en arrière, sauf s'il a avancé depuis.
export async function onGiftTaskReopened(giftId: string) {
  await sql`
    update gift_ideas set status = case status when 'bought' then 'to_buy' else 'to_order' end
    where id = ${giftId} and status in ('bought', 'ordered')
  `;
}

// Une seule tâche ouverte par cadeau : une ancienne tâche ne peut pas être
// rouverte si une autre est en cours.
export async function hasOtherOpenGiftTask(giftId: string, taskId: string): Promise<boolean> {
  const rows = await sql`
    select 1 from tasks where gift_idea_id = ${giftId} and status <> 'done' and id <> ${taskId}
  `;
  return rows.length > 0;
}
