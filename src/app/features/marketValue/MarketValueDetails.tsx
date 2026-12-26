import type { MarketComparable, MarketValueRange } from "@atlas/domain";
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

export function ValuationConfidence({
  confidence,
  isFormulaOnly
}: {
  confidence: ConfidenceViewModel;
  isFormulaOnly: boolean;
}) {
  const explanation = isFormulaOnly
    ? "No comparable sales: estimated from age and skills only"
    : "Backed by comparable sales";

  return (
    <span
      className={`atlas-market-value__confidence is-${confidence.level}`}
      title={`${confidence.label}. ${explanation}.`}
    >
      {confidence.label.replace(" confidence", "")}
      {isFormulaOnly ? " · no sales" : null}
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

function ComparablePlayer({ transfer }: { transfer: MarketComparable["transfer"] }) {
  const name = transfer.playerName ?? `Player ${transfer.playerId ?? "—"}`;
  // The formatter marks weeks as approximate, but a sale week is exact.
  const saleWeek = formatSokkerSeasonWeek(transfer.gameWeek).replace(/^~/, "");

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
