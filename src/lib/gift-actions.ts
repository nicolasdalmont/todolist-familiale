"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { getSessionUserId } from "@/lib/auth";
import { actorName, notifyUser } from "@/lib/notifications";
import { canManageGifts } from "@/lib/gift-access";
import { upsertTagIds } from "@/lib/queries";
import { GIFT_RECURRENCES, GIFT_STATUSES } from "@/lib/gifts";
import {
  applyEventTagChanges,
  completeOpenGiftTask,
  createGiftTask,
  deleteOpenGiftTask,
  getOpenGiftTask,
  isEligiblePorter,
  retitleGiftTasks,
  syncGiftTaskAccess,
  updateGiftTask,
  type GiftTaskPlan,
} from "@/lib/gift-tasks";
import type { GiftEventRole, GiftRecurrence, GiftStatus } from "@/lib/types";

// Écritures de l'onglet Cadeaux (migration 013). Chaque action revérifie les
// droits. Une entrée masquée à l'appelant est traitée exactement comme une
// entrée inexistante (même message), pour ne rien révéler. Rien n'est écrit
// dans activity_log.

type Result = { error?: string; ok?: boolean; id?: string };

const NOT_FOUND: Result = { error: "Élément introuvable." };
const FORBIDDEN: Result = { error: "Tu n'as pas le droit de faire cette modification." };
const FAILED: Result = { error: "Impossible d'enregistrer. Réessaie." };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireUserId(): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) redirect("/login");
  return userId;
}

async function attempt(work: () => Promise<Result>): Promise<Result> {
  try {
    const result = await work();
    if (result.ok) {
      // Les tâches générées changent avec les cadeaux : accueil et tâches.
      revalidatePath("/", "layout");
    }
    return result;
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    if (code === "42P01" && String((e as Error).message).includes("gift_event_tags")) {
      return { error: "Applique d'abord la migration 015_gift_event_tags.sql sur Neon." };
    }
    if (code === "42P01") return { error: "Applique d'abord la migration 013_gifts.sql sur Neon." };
    if (code === "42703") return { error: "Applique d'abord la migration 014_gift_event_recurrence.sql sur Neon." };
    console.error("gift-actions:", e instanceof Error ? e.message : e);
    return FAILED;
  }
}

async function getEventRole(eventId: string, userId: string): Promise<GiftEventRole | null> {
  if (!UUID.test(eventId)) return null;
  const rows = await sql`
    select case when e.created_by = ${userId} then 'owner' else m.role end as role
    from gift_events e
    left join gift_event_members m on m.event_id = e.id and m.user_id = ${userId}
    where e.id = ${eventId}
  `;
  return (rows[0] as { role: GiftEventRole | null } | undefined)?.role ?? null;
}

// null si l'entrée n'existe pas, si l'événement n'est pas partagé avec
// userId, ou si elle lui est masquée.
async function getEntryAccess(entryId: string, userId: string) {
  if (!UUID.test(entryId)) return null;
  const rows = await sql`
    select en.event_id, en.created_by, en.label from gift_entries en
    where en.id = ${entryId}
      and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})
  `;
  const entry = rows[0] as { event_id: string; created_by: string; label: string } | undefined;
  if (!entry) return null;
  const role = await getEventRole(entry.event_id, userId);
  return role ? { role, createdBy: entry.created_by, eventId: entry.event_id, label: entry.label } : null;
}

async function getGiftAccess(giftId: string, userId: string) {
  if (!UUID.test(giftId)) return null;
  const rows = await sql`select entry_id, title, status from gift_ideas where id = ${giftId}`;
  const gift = rows[0] as { entry_id: string; title: string; status: GiftStatus } | undefined;
  if (!gift) return null;
  const access = await getEntryAccess(gift.entry_id, userId);
  return access ? { ...access, entryId: gift.entry_id, title: gift.title, status: gift.status } : null;
}

// Message de refus si une des lignes (titre du cadeau, nom du porteur)
// signale une tâche ouverte que le changement priverait de porteur.
async function porterBlock(query: PromiseLike<unknown>): Promise<Result | null> {
  const row = ((await query) as { title: string; name: string }[])[0];
  return row
    ? { error: `${row.name} porte la tâche de « ${row.title} » : choisis d'abord un autre porteur.` }
    : null;
}

// --- Événements -----------------------------------------------------------

function parseEvent(formData: FormData): { name: string; date: string; recurrence: GiftRecurrence } | { error: string } {
  const name = String(formData.get("name") || "").trim();
  const date = String(formData.get("eventDate") || "");
  if (!name) return { error: "Donne un nom à l'événement." };
  if (name.length > 120) return { error: "Ce nom est trop long." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choisis une date." };
  const raw = String(formData.get("recurrence") || "none") as GiftRecurrence;
  return { name, date, recurrence: GIFT_RECURRENCES.includes(raw) ? raw : "none" };
}

// Champs "role-<userId>" du formulaire (GiftEventForm.tsx).
function parseMembers(formData: FormData, ownerId: string) {
  const ids: string[] = [];
  const roles: string[] = [];
  for (const [key, value] of formData.entries()) {
    const id = key.startsWith("role-") ? key.slice(5) : "";
    if (!UUID.test(id) || id === ownerId) continue;
    if (value !== "viewer" && value !== "collab") continue;
    ids.push(id);
    roles.push(value);
  }
  return { ids, roles };
}

function insertEventTags(eventId: string, tagIds: string[]) {
  return sql`insert into gift_event_tags (event_id, tag_id) select ${eventId}, unnest(${tagIds}::uuid[])`;
}

function insertMembers(eventId: string, ids: string[], roles: string[]) {
  return sql`
    insert into gift_event_members (event_id, user_id, role)
    select ${eventId}, u, r from unnest(${ids}::uuid[], ${roles}::text[]) as t(u, r)
  `;
}

async function notifyShared(eventId: string, actorId: string, eventName: string, userIds: string[]) {
  if (userIds.length === 0) return;
  const who = await actorName(actorId);
  await Promise.all(
    userIds.map((id) =>
      notifyUser({
        userId: id,
        type: "gift_event_shared",
        giftEventId: eventId,
        title: `${who} t'a partagé l'événement « ${eventName} »`,
      })
    )
  );
}

export async function createGiftEventAction(formData: FormData): Promise<Result> {
  const userId = await requireUserId();
  const event = parseEvent(formData);
  if ("error" in event) return event;
  const { ids, roles } = parseMembers(formData, userId);
  const eventId = crypto.randomUUID();

  return attempt(async () => {
    const tagIds = await upsertTagIds(formData.getAll("tags").map(String));
    await sql.transaction([
      sql`insert into gift_events (id, name, event_date, created_by, recurrence)
          values (${eventId}, ${event.name}, ${event.date}, ${userId}, ${event.recurrence})`,
      insertMembers(eventId, ids, roles),
      insertEventTags(eventId, tagIds),
    ]);
    await notifyShared(eventId, userId, event.name, ids);
    return { ok: true, id: eventId };
  });
}

export async function updateGiftEventAction(eventId: string, formData: FormData): Promise<Result> {
  const userId = await requireUserId();
  const event = parseEvent(formData);
  if ("error" in event) return event;
  const { ids, roles } = parseMembers(formData, userId);

  return attempt(async () => {
    const role = await getEventRole(eventId, userId);
    if (!role) return NOT_FOUND;
    if (role !== "owner") return FORBIDDEN;

    const previousRows = await sql`select user_id from gift_event_members where event_id = ${eventId}`;
    const previous = (previousRows as { user_id: string }[]).map((r) => r.user_id);
    const removed = previous.filter((id) => !ids.includes(id));

    // Un porteur ne peut pas être retiré ni repassé en « Partage » tant que
    // sa tâche est ouverte. Les entrées masquées au créateur sont ignorées
    // ici (les citer les dévoilerait) : syncGiftTaskAccess() les réattribue.
    const losing = previous.filter((id) => !ids.some((x, i) => x === id && roles[i] === "collab"));
    const blocked = await porterBlock(
      sql`select g.title, u.name
          from gift_ideas g
          join gift_entries en on en.id = g.entry_id
          join users u on u.id = g.porter_id
          join tasks t on t.gift_idea_id = g.id and t.status <> 'done'
          where en.event_id = ${eventId} and g.porter_id = any(${losing}::uuid[])
            and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})`
    );
    if (blocked) return blocked;
    const nameRows = await sql`select name from gift_events where id = ${eventId}`;
    const renamed = (nameRows[0] as { name: string }).name !== event.name;
    const tagIds = await upsertTagIds(formData.getAll("tags").map(String));
    const tagRows = await sql`select tag_id from gift_event_tags where event_id = ${eventId}`;
    const previousTags = (tagRows as { tag_id: string }[]).map((r) => r.tag_id);

    await sql.transaction([
      // Changer la date fait repartir la série de la nouvelle date. Une
      // occurrence déjà renouvelée ne porte plus la série : récurrence figée.
      sql`update gift_events set name = ${event.name}, event_date = ${event.date},
            recurrence_anchor = case when event_date = ${event.date}::date then recurrence_anchor end,
            recurrence = case when renewed_at is null then ${event.recurrence} else recurrence end
          where id = ${eventId}`,
      sql`delete from gift_event_members where event_id = ${eventId}`,
      insertMembers(eventId, ids, roles),
      // Entrées créées par un membre retiré : celles masquées au créateur de
      // l'événement sont supprimées (les lui transférer les dévoilerait),
      // les autres lui reviennent. L'ordre des deux requêtes compte.
      sql`delete from gift_entries en
          where en.event_id = ${eventId} and en.created_by = any(${removed}::uuid[])
            and exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})`,
      sql`update gift_entries set created_by = ${userId}
          where event_id = ${eventId} and created_by = any(${removed}::uuid[])`,
      sql`delete from notifications where gift_event_id = ${eventId} and user_id = any(${removed}::uuid[])`,
      sql`delete from gift_event_tags where event_id = ${eventId}`,
      insertEventTags(eventId, tagIds),
    ]);
    await applyEventTagChanges(
      eventId,
      tagIds.filter((id) => !previousTags.includes(id)),
      previousTags.filter((id) => !tagIds.includes(id))
    );

    await syncGiftTaskAccess(eventId);
    if (renamed) await retitleGiftTasks({ eventId });
    await notifyShared(eventId, userId, event.name, ids.filter((id) => !previous.includes(id)));
    return { ok: true };
  });
}

export async function deleteGiftEventAction(eventId: string): Promise<Result> {
  const userId = await requireUserId();
  return attempt(async () => {
    const role = await getEventRole(eventId, userId);
    if (!role) return NOT_FOUND;
    if (role !== "owner") return FORBIDDEN;
    await sql`delete from gift_events where id = ${eventId}`;
    return { ok: true };
  });
}

// --- Entrées --------------------------------------------------------------

function parseEntry(formData: FormData) {
  const label = String(formData.get("label") || "").trim();
  const linked = String(formData.get("linkedUserId") || "");
  return {
    label,
    linkedUserId: UUID.test(linked) ? linked : null,
    hiddenIds: formData.getAll("hidden").map(String).filter((id) => UUID.test(id)),
  };
}

// On ne se masque jamais une entrée à soi-même (creatorId exclu).
function insertHidden(entryId: string, creatorId: string, userIds: string[]) {
  return sql`
    insert into gift_entry_hidden (entry_id, user_id)
    select ${entryId}, u.id from users u
    where u.id = any(${userIds}::uuid[]) and u.id <> ${creatorId}
  `;
}

function checkLabel(label: string): Result | null {
  if (!label) return { error: "Donne un nom à cette entrée." };
  if (label.length > 120) return { error: "Ce nom est trop long." };
  return null;
}

export async function createGiftEntryAction(eventId: string, formData: FormData): Promise<Result> {
  const userId = await requireUserId();
  const entry = parseEntry(formData);
  const invalid = checkLabel(entry.label);
  if (invalid) return invalid;
  const entryId = crypto.randomUUID();

  return attempt(async () => {
    const role = await getEventRole(eventId, userId);
    if (!role) return NOT_FOUND;
    if (!canManageGifts(role)) return FORBIDDEN;
    // Une seule transaction : l'entrée n'existe jamais sans son masquage.
    await sql.transaction([
      sql`insert into gift_entries (id, event_id, label, linked_user_id, created_by)
          values (${entryId}, ${eventId}, ${entry.label}, ${entry.linkedUserId}, ${userId})`,
      insertHidden(entryId, userId, entry.hiddenIds),
    ]);
    return { ok: true, id: entryId };
  });
}

// Le lien avec un membre et le masquage ne sont modifiables que par le
// créateur de l'entrée ; un autre collab ne change que son nom.
export async function updateGiftEntryAction(entryId: string, formData: FormData): Promise<Result> {
  const userId = await requireUserId();
  const entry = parseEntry(formData);
  const invalid = checkLabel(entry.label);
  if (invalid) return invalid;

  return attempt(async () => {
    const access = await getEntryAccess(entryId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;

    if (access.createdBy !== userId) {
      await sql`update gift_entries set label = ${entry.label} where id = ${entryId}`;
    } else {
      const masked = entry.hiddenIds.filter((id) => id !== userId);
      const blocked = await porterBlock(
        sql`select g.title, u.name
            from gift_ideas g
            join users u on u.id = g.porter_id
            join tasks t on t.gift_idea_id = g.id and t.status <> 'done'
            where g.entry_id = ${entryId} and g.porter_id = any(${masked}::uuid[])`
      );
      if (blocked) return blocked;
      await sql.transaction([
        sql`update gift_entries set label = ${entry.label}, linked_user_id = ${entry.linkedUserId}
            where id = ${entryId}`,
        sql`delete from gift_entry_hidden where entry_id = ${entryId}`,
        insertHidden(entryId, userId, entry.hiddenIds),
      ]);
      await syncGiftTaskAccess(access.eventId);
    }
    if (access.label !== entry.label) await retitleGiftTasks({ entryId });
    return { ok: true };
  });
}

export async function deleteGiftEntryAction(entryId: string): Promise<Result> {
  const userId = await requireUserId();
  return attempt(async () => {
    const access = await getEntryAccess(entryId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;
    await sql`delete from gift_entries where id = ${entryId}`;
    return { ok: true };
  });
}

// --- Cadeaux --------------------------------------------------------------

export async function createGiftAction(entryId: string, rawTitle: string): Promise<Result> {
  const userId = await requireUserId();
  const title = rawTitle.trim();
  if (!title) return { error: "Décris le cadeau." };
  if (title.length > 200) return { error: "Ce titre est trop long." };

  return attempt(async () => {
    const access = await getEntryAccess(entryId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;
    await sql`insert into gift_ideas (entry_id, title, created_by) values (${entryId}, ${title}, ${userId})`;
    return { ok: true };
  });
}

// Lien vers l'article : http(s) uniquement (un lien « javascript: » serait
// exécuté au clic) ; « https:// » est ajouté s'il manque.
function parseLink(raw: string): string | null | undefined {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    return (url.protocol === "http:" || url.protocol === "https:") && url.href.length <= 2000 ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function parsePrice(raw: string): number | null | undefined {
  const value = raw.replace(/[\s€]/g, "").replace(",", ".");
  if (!value) return null;
  return /^\d{1,7}(\.\d{1,2})?$/.test(value) ? Number(value) : undefined;
}

export async function updateGiftAction(
  giftId: string,
  input: { title: string; note: string; url: string; price: string }
): Promise<Result> {
  const userId = await requireUserId();
  const title = input.title.trim();
  const note = input.note.trim();
  if (!title) return { error: "Décris le cadeau." };
  if (title.length > 200 || note.length > 2000) return { error: "Ce texte est trop long." };
  const url = parseLink(input.url);
  if (url === undefined) return { error: "Ce lien n'est pas une adresse web valide." };
  const price = parsePrice(input.price);
  if (price === undefined) return { error: "Ce prix n'est pas valide (ex. 24,90)." };

  return attempt(async () => {
    const access = await getGiftAccess(giftId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;
    await sql`update gift_ideas set title = ${title}, note = ${note}, url = ${url}, price = ${price} where id = ${giftId}`;
    if (access.title !== title) await retitleGiftTasks({ giftId });
    return { ok: true };
  });
}

// `plan` (porteur, échéance) : exigé pour passer à « à acheter » ou « à
// commander » sans tâche ouverte ; facultatif ensuite pour les modifier.
export async function setGiftStatusAction(giftId: string, status: GiftStatus, plan?: GiftTaskPlan): Promise<Result> {
  const userId = await requireUserId();
  if (!GIFT_STATUSES.includes(status)) return { error: "Statut invalide." };
  if (plan && plan.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(plan.dueDate)) return { error: "Échéance invalide." };

  return attempt(async () => {
    const access = await getGiftAccess(giftId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;

    if (status === "to_buy" || status === "to_order") {
      if (plan && !(UUID.test(plan.porterId) && (await isEligiblePorter(access.entryId, plan.porterId)))) {
        return { error: "Cette personne ne peut pas porter la tâche." };
      }
      const params = { eventId: access.eventId, giftId, status, actorId: userId };
      if (await getOpenGiftTask(giftId)) await updateGiftTask({ ...params, plan });
      else if (plan) await createGiftTask({ ...params, plan });
      else return { error: "Choisis un porteur pour la tâche." };
      return { ok: true };
    }

    await sql`update gift_ideas set status = ${status} where id = ${giftId}`;
    if (status === "idea" || status === "abandoned") await deleteOpenGiftTask(giftId);
    else await completeOpenGiftTask(giftId, userId);
    return { ok: true };
  });
}

export async function deleteGiftAction(giftId: string): Promise<Result> {
  const userId = await requireUserId();
  return attempt(async () => {
    const access = await getGiftAccess(giftId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;
    await sql`delete from gift_ideas where id = ${giftId}`;
    return { ok: true };
  });
}

// --- Commentaires d'une entrée ---------------------------------------------

export async function addGiftCommentAction(entryId: string, rawBody: string): Promise<Result> {
  const userId = await requireUserId();
  const body = rawBody.trim();
  if (!body) return { error: "Écris un commentaire." };
  if (body.length > 2000) return { error: "Ce commentaire est trop long." };

  return attempt(async () => {
    // Tout membre qui voit l'entrée peut commenter, niveau Partage compris.
    if (!(await getEntryAccess(entryId, userId))) return NOT_FOUND;
    await sql`insert into gift_entry_comments (entry_id, author_id, body) values (${entryId}, ${userId}, ${body})`;
    return { ok: true };
  });
}

// Suppression par l'auteur du commentaire ou le créateur de l'entrée.
export async function deleteGiftCommentAction(commentId: string): Promise<Result> {
  const userId = await requireUserId();
  return attempt(async () => {
    if (!UUID.test(commentId)) return NOT_FOUND;
    const rows = await sql`select entry_id, author_id from gift_entry_comments where id = ${commentId}`;
    const comment = rows[0] as { entry_id: string; author_id: string } | undefined;
    if (!comment) return NOT_FOUND;
    const access = await getEntryAccess(comment.entry_id, userId);
    if (!access) return NOT_FOUND;
    if (comment.author_id !== userId && access.createdBy !== userId) return FORBIDDEN;
    await sql`delete from gift_entry_comments where id = ${commentId}`;
    return { ok: true };
  });
}
