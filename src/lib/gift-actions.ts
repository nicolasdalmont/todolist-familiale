"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { getSessionUserId } from "@/lib/auth";
import { actorName, notifyUser } from "@/lib/notifications";
import { canManageGifts } from "@/lib/gift-access";
import { GIFT_RECURRENCES, GIFT_STATUSES } from "@/lib/gifts";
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
    if (result.ok) revalidatePath("/cadeaux", "layout");
    return result;
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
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
    select en.event_id, en.created_by from gift_entries en
    where en.id = ${entryId}
      and not exists (select 1 from gift_entry_hidden h where h.entry_id = en.id and h.user_id = ${userId})
  `;
  const entry = rows[0] as { event_id: string; created_by: string } | undefined;
  if (!entry) return null;
  const role = await getEventRole(entry.event_id, userId);
  return role ? { role, createdBy: entry.created_by } : null;
}

async function getGiftAccess(giftId: string, userId: string) {
  if (!UUID.test(giftId)) return null;
  const rows = await sql`select entry_id from gift_ideas where id = ${giftId}`;
  const gift = rows[0] as { entry_id: string } | undefined;
  return gift ? getEntryAccess(gift.entry_id, userId) : null;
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
    await sql.transaction([
      sql`insert into gift_events (id, name, event_date, created_by, recurrence)
          values (${eventId}, ${event.name}, ${event.date}, ${userId}, ${event.recurrence})`,
      insertMembers(eventId, ids, roles),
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
    ]);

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
      await sql.transaction([
        sql`update gift_entries set label = ${entry.label}, linked_user_id = ${entry.linkedUserId}
            where id = ${entryId}`,
        sql`delete from gift_entry_hidden where entry_id = ${entryId}`,
        insertHidden(entryId, userId, entry.hiddenIds),
      ]);
    }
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

export async function updateGiftAction(giftId: string, rawTitle: string, rawNote: string): Promise<Result> {
  const userId = await requireUserId();
  const title = rawTitle.trim();
  const note = rawNote.trim();
  if (!title) return { error: "Décris le cadeau." };
  if (title.length > 200 || note.length > 2000) return { error: "Ce texte est trop long." };

  return attempt(async () => {
    const access = await getGiftAccess(giftId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;
    await sql`update gift_ideas set title = ${title}, note = ${note} where id = ${giftId}`;
    return { ok: true };
  });
}

export async function setGiftStatusAction(giftId: string, status: GiftStatus): Promise<Result> {
  const userId = await requireUserId();
  if (!GIFT_STATUSES.includes(status)) return { error: "Statut invalide." };

  return attempt(async () => {
    const access = await getGiftAccess(giftId, userId);
    if (!access) return NOT_FOUND;
    if (!canManageGifts(access.role)) return FORBIDDEN;
    await sql`update gift_ideas set status = ${status} where id = ${giftId}`;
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
