"use client";

import { useState } from "react";
import type { MarketComparable, SkillKey } from "@atlas/domain";
import {
  ComparablePlayer,
  formatSaleWeek,
  ValuationConfidence
} from "@/app/features/marketValue/MarketValueDetails";
import { confidenceLabel, formatMarketMoney } from "@/app/view-models/market-value-view-model";

const INITIAL_VISIBLE_COMPARABLES = 5;

const SKILL_LABELS: Record<SkillKey, string> = {
  stamina: "Stamina",
  keeper: "Keeper",
  defender: "Defending",
  playmaker: "Playmaking",
  striker: "Scoring",
  pace: "Pace",
  technique: "Technique",
  passing: "Passing"
};

interface ComparableTransfersProps {
  player: { name: string | null; age: number | null; skills: Record<string, number> };
  estimatedFee: number;
  comparables: readonly MarketComparable[];
  comparedSkills: readonly SkillKey[];
  confidence: "low" | "medium" | "high";
  currency: string | null;
}

export function ComparableTransfers({
  player,
  estimatedFee,
  comparables,
  comparedSkills,
  confidence,
  currency
}: ComparableTransfersProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  if (comparables.length === 0) return null;

  const prices = comparables.map((comparable) => comparable.normalizedSalePrice);
  const lowestPrice = formatMarketMoney(Math.min(...prices), currency);
  const highestPrice = formatMarketMoney(Math.max(...prices), currency);
  const visibleComparables = isExpanded
    ? comparables
    : comparables.slice(0, INITIAL_VISIBLE_COMPARABLES);
  const hiddenCount = comparables.length - INITIAL_VISIBLE_COMPARABLES;

  return (
    <div className="atlas-finances-simulator-result-card is-comparables">
      <div className="atlas-finances-simulator-result-header">
        <h3>Comparable transfers</h3>
        <span className="atlas-finances-simulator-comparables__confidence">
          Confidence
          <ValuationConfidence
            confidence={{ level: confidence, label: confidenceLabel(confidence) }}
            comparables={comparables}
          />
        </span>
      </div>
      <p className="atlas-finances-panel__note">
        {comparables.length === 1
          ? `1 sale, at ${lowestPrice}.`
          : `${comparables.length} sales, from ${lowestPrice} to ${highestPrice}.`}{" "}
        Small numbers show the difference from the simulated player.
      </p>
      <div className="atlas-acquisition-table-wrap">
        <table className="atlas-acquisition-table atlas-finances-simulator-comparables__table">
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col" className="is-number">Price</th>
              <th scope="col" className="is-number">Match</th>
              <th scope="col" className="is-number">Age</th>
              {comparedSkills.map((skill) => (
                <th scope="col" className="is-number is-skill" key={skill}>
                  {SKILL_LABELS[skill]}
                  <small aria-hidden="true" />
                </th>
              ))}
              <th scope="col">Sold</th>
            </tr>
          </thead>
          <tbody>
            <tr className="is-target">
              <th scope="row">{player.name ?? "Simulated player"}</th>
              <td className="is-number">{formatMarketMoney(estimatedFee, currency)} est.</td>
              <td className="is-number">—</td>
              <td className="is-number">{player.age ?? "—"}</td>
              {comparedSkills.map((skill) => (
                <SkillCell key={skill} level={player.skills[skill]} />
              ))}
              <td>—</td>
            </tr>
            {visibleComparables.map(({ transfer, normalizedSalePrice, similarityScore }, index) => (
              <tr key={transfer.transferId ?? index}>
                <td>
                  <ComparablePlayer transfer={transfer} />
                </td>
                <td className="is-number">
                  <strong>{formatMarketMoney(normalizedSalePrice, currency)}</strong>
                </td>
                <td className="is-number">{Math.round(similarityScore * 100)}%</td>
                <td className="is-number">{transfer.age}</td>
                {comparedSkills.map((skill) => (
                  <SkillCell
                    key={skill}
                    level={transfer.skills[skill]}
                    targetLevel={player.skills[skill]}
                  />
                ))}
                <td>{formatSaleWeek(transfer.gameWeek)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hiddenCount > 0 ? (
        <button
          type="button"
          className="atlas-finances-simulator-comparables__toggle"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((current) => !current)}
        >
          {isExpanded ? "Show fewer" : `Show ${hiddenCount} more`}
        </button>
      ) : null}
    </div>
  );
}

function SkillCell({
  level,
  targetLevel
}: {
  level: number | null | undefined;
  targetLevel?: number | null;
}) {
  const difference = level == null || targetLevel == null ? 0 : level - targetLevel;
  const sign = difference > 0 ? "+" : "−";

  return (
    <td className="is-number is-skill">
      {level ?? "—"}
      <small>{difference === 0 ? null : ` ${sign}${Math.abs(difference)}`}</small>
    </td>
  );
}
