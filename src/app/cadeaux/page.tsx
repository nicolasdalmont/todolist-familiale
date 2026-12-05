import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getAppSettings, getProfiles, getTags } from "@/lib/queries";
import { getGiftEvents } from "@/lib/gift-queries";
import { renewGiftEvents } from "@/lib/gift-renewal";
import { isAgendaEnabled } from "@/lib/agendas";
import { Topbar } from "@/components/Topbar";
import { HelpButton } from "@/components/HelpButton";
import { GiftEventList } from "@/components/GiftEventList";
import { IconArrowLeft, IconGift } from "@/components/Icons";

export const dynamic = "force-dynamic";

// Onglet Cadeaux (migration 013, docs/conception-cadeaux.md), rangé sous
// « Agendas ». Contrairement aux autres agendas, chacun n'y voit que les
// événements qu'il a créés ou qu'on lui a partagés.
export default async function CadeauxPage() {
  const profile = await requireUser();
  if (!isAgendaEnabled(await getAppSettings(), "cadeaux")) notFound();
  // Pas de tâche planifiée : les occurrences se créent à l'ouverture.
  await renewGiftEvents();
  const [events, profiles, tags] = await Promise.all([getGiftEvents(profile.id), getProfiles(), getTags()]);
  const others = profiles.filter((p) => p.id !== profile.id).map(({ id, name, color }) => ({ id, name, color }));

  return (
    <div className="min-h-dvh bg-paper">
      <Topbar user={profile} />
      <main className="mx-auto max-w-[720px] px-4 pb-24 pt-1 sm:pb-16">
        <div className="mb-4 mt-1.5 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <Link
              href="/agendas"
              aria-label="Retour aux agendas"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface"
            >
              <IconArrowLeft className="h-4 w-4" />
            </Link>
            <IconGift className="h-5 w-5 text-brand" />
            <h2 className="text-lg font-extrabold">Cadeaux</h2>
          </div>
          <HelpButton title="Cadeaux">
            <p>Crée un événement (Noël, un anniversaire…) puis suis les idées de cadeau jusqu&apos;à l&apos;achat.</p>
            <ul>
              <li>
                <strong>Partage</strong> : la personne consulte et commente.
              </li>
              <li>
                <strong>Collab</strong> : elle gère aussi les entrées et les cadeaux.
              </li>
              <li>Dans un événement, chaque entrée peut être masquée à certaines personnes.</li>
              <li>
                <strong>Récurrence</strong> : après la date, l&apos;événement suivant est créé avec les mêmes partages et
                entrées ; l&apos;ancien reste dans « Passés ».
              </li>
            </ul>
          </HelpButton>
        </div>

        <GiftEventList events={events} others={others} allTags={tags.map((t) => t.name)} />
      </main>
    </div>
  );
}
