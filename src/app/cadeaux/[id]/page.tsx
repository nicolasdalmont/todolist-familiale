import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getAppSettings, getProfiles, getTags } from "@/lib/queries";
import { getGiftEvent } from "@/lib/gift-queries";
import { isAgendaEnabled } from "@/lib/agendas";
import { dateKeyFromDate, formatDateOnly } from "@/lib/format";
import { GIFT_RECURRENCE_LABELS, countdownLabel } from "@/lib/gifts";
import { Topbar } from "@/components/Topbar";
import { HelpButton } from "@/components/HelpButton";
import { GiftEventScreen } from "@/components/GiftEventScreen";
import { IconArrowLeft } from "@/components/Icons";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CadeauxEventPage({ params }: { params: { id: string } }) {
  const profile = await requireUser();
  if (!isAgendaEnabled(await getAppSettings(), "cadeaux") || !UUID.test(params.id)) notFound();
  // Un événement non partagé se comporte comme un événement inexistant.
  const event = await getGiftEvent(params.id, profile.id);
  if (!event) notFound();
  const family = (await getProfiles()).map(({ id, name, color }) => ({ id, name, color }));

  const tags = (await getTags()).map((t) => t.name);
  const countdown = countdownLabel(event.eventDate, dateKeyFromDate(new Date()));

  return (
    <div className="min-h-dvh bg-paper">
      <Topbar user={profile} />
      <main className="mx-auto max-w-[720px] px-4 pb-24 pt-1 sm:pb-16">
        <div className="mb-4 mt-1.5 flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/cadeaux"
              aria-label="Retour aux événements"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface"
            >
              <IconArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-extrabold">{event.name}</h2>
              <p className="text-[12.5px] text-ink-muted">
                {formatDateOnly(event.eventDate)}
                {countdown ? ` · ${countdown}` : ""}
                {event.recurrence !== "none" && !event.renewed ? ` · ${GIFT_RECURRENCE_LABELS[event.recurrence]}` : ""}
              </p>
            </div>
          </div>
          <HelpButton title="Événement cadeaux">
            <ul>
              <li>Une entrée désigne une personne, un cadeau commun… et regroupe ses idées de cadeau. Touche-la pour voir le détail.</li>
              <li>La barre montre les cadeaux achetés (vert), commandés (bleu) et à acheter ou commander (orange).</li>
              <li>
                <strong>Masquer à</strong> : les personnes choisies ne voient rien de l&apos;entrée. Seul son
                créateur règle ce masquage.
              </li>
              <li>Statuts : idée, à acheter ou à commander, commandé, acheté, reçu (colis arrivé), abandonné.</li>
              <li>
                « À acheter » ou « à commander » crée une tâche avec un porteur ; la terminer marque le cadeau acheté
                ou commandé.
              </li>
              <li>Le crayon d&apos;un cadeau permet d&apos;ajouter un lien web et un prix ; les totaux se calculent seuls.</li>
              <li>Les tags de l&apos;événement sont ajoutés à ses tâches d&apos;achat.</li>
              <li>Toute personne qui voit une entrée peut la commenter.</li>
            </ul>
          </HelpButton>
        </div>

        <GiftEventScreen event={event} family={family} currentUserId={profile.id} allTags={tags} />
      </main>
    </div>
  );
}
