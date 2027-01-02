import {
  findLowConfidenceReason,
  type LowConfidenceReason,
  type MarketComparable,
  type MarketValueRange
} from "@atlas/domain";
import { formatSokkerSeasonWeek } from "@/app/formatters";
import {
  formatMarketMoney,
  type ConfidenceViewModel
} from "@/app/view-models/market-value-view-model";
import { SkillsTooltip } from "@/components/SkillsTooltip";

export function ValueRange({
  range,
  currency
}: {
  range?: MarketValueRange | null;
  currency: string | null;
}) {
  if (!range) return <>—</>;
  return (
    <div className="atlas-market-value__range">
      <small aria-label="Minimum">{formatMarketMoney(range.low, currency)}</small>
      <strong>{formatMarketMoney(range.expected, currency)}</strong>
      <small aria-label="Maximum">{formatMarketMoney(range.high, currency)}</small>
    </div>
  );
}

const LOW_CONFIDENCE_LABELS: Record<LowConfidenceReason, { label: string; explanation: string }> = {
  no_sales: {
    label: "no sales",
    explanation: "No comparable sales: estimated from age and skills only"
  },
  few_sales: {
    label: "few sales",
    explanation: "Fewer than 3 comparable sales"
  },
  dispersed_prices: {
    label: "dispersed prices",
    explanation:
      "Similar players sold at very different prices. The range covers the middle half of those sales"
  }
};

export function ValuationConfidence({
  confidence,
  comparables
}: {
  confidence: ConfidenceViewModel;
  comparables: readonly MarketComparable[];
}) {
  const reason = confidence.level === "low" ? findLowConfidenceReason(comparables) : null;
  const explanation = reason
    ? LOW_CONFIDENCE_LABELS[reason].explanation
    : "Backed by comparable sales";

  return (
    <span
      className={`atlas-market-value__confidence is-${confidence.level}`}
      title={`${confidence.label}. ${explanation}.`}
    >
      {confidence.label.replace(" confidence", "")}
      {reason ? ` · ${LOW_CONFIDENCE_LABELS[reason].label}` : null}
    </span>
  );
}

export function Comparables({
  title,
  comparables,
  currency
}: {
  title: string;
  comparables: MarketComparable[];
  currency: string | null;
}) {
  return (
    <section>
      <h3>{title}</h3>
      {comparables.length ? (
        <table className="atlas-market-value__table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Age</th>
              <th>Transfer value</th>
              <th>Match</th>
            </tr>
          </thead>
          <tbody>
            {comparables.map((comparable, index) => (
              <tr key={comparable.transfer.transferId ?? index}>
                <td>
                  <ComparablePlayer transfer={comparable.transfer} />
                </td>
                <td>{comparable.transfer.age}</td>
                <td>{formatMarketMoney(comparable.normalizedSalePrice, currency)}</td>
                <td>{Math.round(comparable.similarityScore * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No direct market comparables available.</p>
      )}
    </section>
  );
}

export function formatSaleWeek(gameWeek: number | null | undefined): string {
  // The formatter marks weeks as approximate, but a sale week is exact.
  return formatSokkerSeasonWeek(gameWeek).replace(/^~/, "");
}

export function ComparablePlayer({ transfer }: { transfer: MarketComparable["transfer"] }) {
  const name = transfer.playerName ?? `Player ${transfer.playerId ?? "—"}`;
  const saleWeek = formatSaleWeek(transfer.gameWeek);

  return (
    <span className="atlas-market-value__comparable-player">
      {name}
      <SkillsTooltip
        skills={{ ...transfer.skills }}
        title={`${name} · ${saleWeek}`}
        triggerLabel={`Show skills of ${name} at the time of transfer`}
      />
    </span>
  );
}
