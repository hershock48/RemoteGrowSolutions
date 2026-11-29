import { TIERS, usd } from "@/lib/pricing";

/**
 * The four tiers as cards: price, and the rooms and lights each covers. The
 * home page shows them at every width. /pricing shows them on a phone in
 * place of its table, which would push the price off the screen there.
 */
export default function TierCards({ className = "" }: { className?: string }) {
  return (
    <ul className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-4 ${className}`}>
      {TIERS.map((t, i) => (
        <li key={t.slug} className={`card p-6 ${i === 1 ? "border-ember/60" : ""}`}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t.name}</p>
          <p className="mt-2 font-display text-3xl font-bold text-bone">
            {usd(t.monthly)}
            {t.open ? "+" : ""}
            <span className="text-sm font-semibold text-muted">/mo</span>
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted">{t.summary}</p>
        </li>
      ))}
    </ul>
  );
}
