import type { MarketComparable, MarketValueRange } from "@atlas/domain";
import { formatMarketMoney } from "@/app/view-models/market-value-view-model";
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
                  {comparable.transfer.playerName ??
                    `Player ${comparable.transfer.playerId ?? "—"}`}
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
