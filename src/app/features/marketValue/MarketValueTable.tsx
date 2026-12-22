import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { SquadDepthPlayer } from "@atlas/domain";
import type { TrainingPageData } from "@/app/types";
import type { PlayerMarketValueViewModel } from "@/app/view-models/market-value-view-model";
import { PlayerLink } from "@/components/PlayerLink";
import { Comparables, ValueRange } from "./MarketValueDetails";

interface MarketValueEntry {
  player: SquadDepthPlayer;
  value: PlayerMarketValueViewModel | null;
}
interface MarketValueTableProps {
  players: TrainingPageData["players"];
  entries: MarketValueEntry[];
  currency: string | null;
  onSelectPlayer: (playerId: string) => void;
}

export function MarketValueTable({
  players,
  entries,
  currency,
  onSelectPlayer
}: MarketValueTableProps) {
  return (
    <div className="atlas-training-table-wrap">
      <table className="atlas-training-table atlas-market-value__table">
        <colgroup>
          <col className="is-player" />
          <col className="is-age" />
          <col className="is-valuation" />
          <col className="is-age" />
          <col className="is-valuation" />
        </colgroup>
        <thead>
          <tr className="atlas-training-table__columns-row">
            <th scope="col">Player</th>
            <th scope="col" className="atlas-market-value__group">
              Age
            </th>
            <th scope="col">Current market value</th>
            <th scope="col" className="atlas-market-value__group">
              Age
            </th>
            <th scope="col">Projected peak market value</th>
          </tr>
        </thead>
        <tbody>
          {players.length ? (
            players.map((source) => (
              <MarketValuePlayerRow
                key={source.playerId}
                source={source}
                entry={entries.find(
                  (entry) =>
                    String(entry.player.playerId) === String(source.playerId) ||
                    String(entry.player.playerId) === source.id
                )}
                currency={currency}
                onSelectPlayer={onSelectPlayer}
              />
            ))
          ) : (
            <tr>
              <td className="atlas-training-table__empty" colSpan={5}>
                No players assigned.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

interface MarketValuePlayerRowProps {
  source: TrainingPageData["players"][number];
  entry?: MarketValueEntry;
  currency: string | null;
  onSelectPlayer: (playerId: string) => void;
}

function MarketValuePlayerRow({
  source,
  entry,
  currency,
  onSelectPlayer
}: MarketValuePlayerRowProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const player = entry?.player;
  const peak = entry?.value?.projection?.peak;
  const isPeakEqualToCurrent =
    peak !== null &&
    peak !== undefined &&
    peak.value.value === entry?.value?.current.expected.value;
  const peakComparables =
    peak?.step === 0
      ? player?.marketValue?.comparableEstimate?.comparables
      : player?.marketProjection?.points.find((point) => point.step === peak?.step)?.comparables;
  const detailsId = `market-comparables-${source.playerId}`;
  return (
    <>
      <tr>
        <th scope="row" className="atlas-training-table__player-th">
          <div className="atlas-training-table__player-cell">
            <button
              type="button"
              className="atlas-training-player-detail__toggle"
              aria-expanded={isExpanded}
              aria-controls={isExpanded ? detailsId : undefined}
              aria-label={`${isExpanded ? "Hide" : "View"} comparables for ${source.name}`}
              onClick={() => setIsExpanded((current) => !current)}
            >
              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            <PlayerLink
              playerId={String(source.playerId)}
              countryName={source.countryName}
              onSelectPlayer={onSelectPlayer}
            >
              {source.name}
            </PlayerLink>
          </div>
        </th>
        <td className="atlas-training-table__numeric atlas-market-value__group">{source.age}</td>
        <td className="atlas-training-table__numeric">
          <ValueRange range={player?.marketValue?.calibratedValue} currency={currency} />
        </td>
        <td className="atlas-training-table__numeric atlas-market-value__group">
          {isPeakEqualToCurrent ? null : (peak?.age ?? "—")}
        </td>
        <td className="atlas-training-table__numeric">
          {isPeakEqualToCurrent ? (
            <span className="atlas-market-value__range">-</span>
          ) : (
            <ValueRange
              range={
                peak?.step === 0
                  ? player?.marketValue?.calibratedValue
                  : peak?.range
                    ? {
                        low: peak.range.low.value,
                        expected: peak.value.value,
                        high: peak.range.high.value
                      }
                    : null
              }
              currency={currency}
            />
          )}
        </td>
      </tr>
      {isExpanded ? (
        <tr className="atlas-training-player-detail-row">
          <td colSpan={5}>
            <div
              id={detailsId}
              className="atlas-training-player-detail__content atlas-market-value__comparables"
            >
              <Comparables
                title="Current market value"
                comparables={player?.marketValue?.comparableEstimate?.comparables ?? []}
                currency={currency}
              />
              {peak ? (
                <Comparables
                  title="Projected peak"
                  comparables={peakComparables ?? []}
                  currency={currency}
                />
              ) : (
                <p>Projected peak unavailable.</p>
              )}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
