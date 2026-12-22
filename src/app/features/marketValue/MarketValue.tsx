import { MarketValueTable } from "./MarketValueTable";

import type { DashboardStatus, SquadPlanningBundle, TrainingPageData } from "@/app/types";
import {
  createPlayerMarketValueViewModel,
  formatMarketMoney
} from "@/app/view-models/market-value-view-model";
import { TRAINING_POSITIONS } from "@/app/view-models/training-view-model";
import { PositionBadge } from "@/components/PositionBadge";
import "./market-value.scss";

interface MarketValueProps {
  players: TrainingPageData["players"];
  planning: Pick<SquadPlanningBundle, "assessment"> | null;
  status: DashboardStatus;
  currency: string | null;
  onSelectPlayer: (playerId: string) => void;
}

export function MarketValue({
  players,
  planning,
  status,
  currency,
  onSelectPlayer
}: MarketValueProps) {
  const entries = (planning?.assessment.depthPlayers ?? []).map((player) => ({
    player,
    value: createPlayerMarketValueViewModel(player, currency)
  }));
  const valued = entries.filter((entry) => entry.value !== null);
  const projected = valued.filter((entry) => entry.value?.projection?.peak);
  const currentTotal = valued.reduce(
    (sum, entry) => sum + (entry.value?.current.expected.value ?? 0),
    0
  );
  const peakTotal = projected.reduce(
    (sum, entry) => sum + (entry.value?.projection?.peak?.value.value ?? 0),
    0
  );
  const gain =
    peakTotal -
    projected.reduce((sum, entry) => sum + (entry.value?.current.expected.value ?? 0), 0);
  return (
    <div className="atlas-squad atlas-market-value">
      <header className="atlas-squad__header">
        <h1>Market Value</h1>
      </header>
      {status === "error" ? (
        <p role="alert">Unable to load market values.</p>
      ) : status !== "ready" ? (
        <p role="status">Calculating market values…</p>
      ) : (
        <>
          <section
            className="atlas-squad-panel atlas-squad-market-summary"
            aria-label="Squad asset overview"
          >
            <h2 className="atlas-squad-panel__title atlas-section-title">Squad asset overview</h2>
            <div className="atlas-squad-market-summary__metrics">
              <Metric
                label="Current squad value"
                value={formatMarketMoney(valued.length ? currentTotal : null, currency)}
              />
              <Metric
                label="Projected at peak"
                value={formatMarketMoney(projected.length ? peakTotal : null, currency)}
              />
              <Metric
                label="Potential value creation"
                value={formatMarketMoney(projected.length ? gain : null, currency)}
              />
              <Metric
                label="Comparable-backed"
                value={`${valued.filter((entry) => !entry.value?.current.basedOnFundamentalOnly).length} players`}
              />
            </div>
          </section>
          {TRAINING_POSITIONS.map((position) => {
            const group = players.filter(
              (player) => player.training.position === position.trainingPosition
            );
            return (
              <section className="atlas-training-position-section" key={position.code}>
                <div className="atlas-training-position-section__header">
                  <h2>
                    <PositionBadge position={position.code} size="md" />{" "}
                    <span>
                      {
                        { GK: "Goalkeeper", DEF: "Defender", MID: "Midfielder", ATT: "Attacker" }[
                          position.code
                        ]
                      }
                    </span>
                  </h2>
                  <span>{group.length} players</span>
                </div>
                <MarketValueTable
                  players={group}
                  entries={entries}
                  currency={currency}
                  onSelectPlayer={onSelectPlayer}
                />
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="atlas-squad-market-summary__metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
