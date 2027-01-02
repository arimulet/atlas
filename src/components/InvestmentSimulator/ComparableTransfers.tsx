"use client";

import { useState } from "react";
import type { MarketComparable, SkillKey } from "@atlas/domain";
import {
  ComparablePlayer,
  formatSaleWeek,
  ValuationConfidence
} from "@/app/features/marketValue/MarketValueDetails";
import { CountryNameFlag } from "@/components/CountryNameFlag";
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

type InvestmentSafety = "safe" | "acceptable" | "aggressive" | "unsafe";

const SAFETY_LABELS: Record<InvestmentSafety, string> = {
  safe: "Safe",
  acceptable: "Acceptable",
  aggressive: "Aggressive",
  unsafe: "Unsafe"
};

interface ComparableTransfersProps {
  player: {
    name: string | null;
    /** Unknown for a player entered by hand. */
    countryName: string | null;
    age: number | null;
    skills: Record<string, number>;
  };
  /** Null when no comparable sale backs a price. */
  estimatedFee: number | null;
  safety: InvestmentSafety;
  comparables: readonly MarketComparable[];
  comparedSkills: readonly SkillKey[];
  confidence: "low" | "medium" | "high";
  currency: string | null;
}

export function ComparableTransfers({
  player,
  estimatedFee,
  safety,
  comparables,
  comparedSkills,
  confidence,
  currency
}: ComparableTransfersProps) {
  const hasComparables = comparables.length > 0 && estimatedFee !== null;

  return (
    <div className="atlas-finances-simulator-result-card is-comparables">
      <div className="atlas-finances-simulator-result-header">
        <h3>Comparable transfers</h3>
        {hasComparables ? (
          <span className="atlas-finances-simulator-comparables__confidence">
            Confidence
            <ValuationConfidence
              confidence={{ level: confidence, label: confidenceLabel(confidence) }}
              comparables={comparables}
            />
          </span>
        ) : null}
      </div>
      <div className="atlas-finances-simulator-comparables__summary">
        <div className="atlas-finances-simulator-comparables__player">
          <strong>
            {player.countryName ? <CountryNameFlag countryName={player.countryName} /> : null}
            {player.name ?? "Simulated player"}
            {player.age === null ? null : <small>{player.age} y/o</small>}
          </strong>
          <dl>
            {comparedSkills.map((skill) => (
              <div key={skill}>
                <dt>{SKILL_LABELS[skill]}</dt>
                <dd>{player.skills[skill] ?? "—"}</dd>
              </div>
            ))}
          </dl>
        </div>
        {hasComparables ? (
          <>
            <div className="atlas-finances-metric atlas-finances-simulator-comparables__fee">
              <span>Estimated transfer fee</span>
              <strong>{formatMarketMoney(estimatedFee, currency)}</strong>
            </div>
            <div className="atlas-finances-metric">
              <span>Investment safety</span>
              <strong className={`atlas-finances-simulator-comparables__safety is-${safety}`}>
                {SAFETY_LABELS[safety]}
              </strong>
            </div>
          </>
        ) : null}
      </div>
      {hasComparables ? (
        <ComparableSales
          player={player}
          comparables={comparables}
          comparedSkills={comparedSkills}
          currency={currency}
        />
      ) : (
        <p className="atlas-finances-panel__note">
          No comparable sales. Transfer fee, investment safety and resale are unavailable.
        </p>
      )}
    </div>
  );
}

function ComparableSales({
  player,
  comparables,
  comparedSkills,
  currency
}: Pick<ComparableTransfersProps, "player" | "comparables" | "comparedSkills" | "currency">) {
  const [isExpanded, setIsExpanded] = useState(false);
  const prices = comparables.map((comparable) => comparable.normalizedSalePrice);
  const lowestPrice = formatMarketMoney(Math.min(...prices), currency);
  const highestPrice = formatMarketMoney(Math.max(...prices), currency);
  const visibleComparables = isExpanded
    ? comparables
    : comparables.slice(0, INITIAL_VISIBLE_COMPARABLES);
  const hiddenCount = comparables.length - INITIAL_VISIBLE_COMPARABLES;

  return (
    <>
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
    </>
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
