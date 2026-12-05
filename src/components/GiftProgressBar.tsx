import type { GiftProgress } from "@/lib/types";
import { formatPrice } from "@/lib/gifts";

// Barre d'avancement des achats d'une entrée ou d'un événement, aux
// couleurs des statuts (voir GIFT_STATUS_STYLES) ; le fond restant
// correspond aux simples idées.
export function GiftProgressBar({ progress, className = "" }: { progress: GiftProgress; className?: string }) {
  const { total, bought, ordered, toGet, amount, spent } = progress;
  const width = (n: number) => ({ width: `${total ? (n / total) * 100 : 0}%` });
  const label = total
    ? [
        `${bought}/${total} acheté${bought > 1 ? "s" : ""}`,
        ordered ? `${ordered} commandé${ordered > 1 ? "s" : ""}` : "",
        toGet ? `${toGet} à acheter ou commander` : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "Aucun cadeau à suivre";

  return (
    <span className={`flex w-full flex-col gap-1 ${className}`}>
      <span
        role="progressbar"
        aria-label="Avancement des achats"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={bought}
        aria-valuetext={label}
        className="flex h-2 w-full overflow-hidden rounded-full bg-sand"
      >
        <span className="bg-emerald-600" style={width(bought)} />
        <span className="bg-blue-500" style={width(ordered)} />
        <span className="bg-amber-400" style={width(toGet)} />
      </span>
      <span className="text-[12px] text-ink-muted">{label}</span>
      {amount > 0 ? (
        <span className="text-[12px] font-semibold text-ink-muted">
          Total {formatPrice(amount)} · {formatPrice(spent)} engagés
        </span>
      ) : null}
    </span>
  );
}
