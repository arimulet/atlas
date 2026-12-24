import type { FinancialStrategyState } from "@/app/features/financialStrategy/useFinancialStrategy";
import { formatMoney } from "@/app/formatters";
import { useState } from "react";
import { DevelopmentTargetSkills } from "./DevelopmentTargetSkills";
import { ProjectedSkillsTooltip } from "./ProjectedSkillsTooltip";
import { buildProjectedSkillSnapshots } from "./projected-skills";
import { getMilestoneSeasonWeek } from "./milestone-calendar";
import {
  ACQUISITION_POSITION_PROFILES,
  type AcquisitionPosition
} from "../../domain/financialStrategy/acquisition-targets";

type Result = NonNullable<FinancialStrategyState["acquisitionResult"]>;

function formatAmount(amount: number | null, currency: string | null): string {
  return amount === null ? "—" : formatMoney({ amount, currency, isComplete: true });
}

function MetricGrid({ metrics }: { metrics: Array<[string, string, string]> }) {
  return (
    <div className="atlas-finances-metric-grid">
      {metrics.map(([label, value, meta]) => (
        <div className="atlas-finances-metric" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
          <small>{meta}</small>
        </div>
      ))}
    </div>
  );
}

function MarginAmount({ amount, currency }: { amount: number | null; currency: string | null }) {
  const className =
    amount === null || amount === 0 ? undefined : amount > 0 ? "is-profit" : "is-loss";
  const sign = amount === null || amount === 0 ? "" : amount > 0 ? "+" : "−";
  return (
    <span className={className}>
      {sign}
      {formatAmount(amount === null ? null : Math.abs(amount), currency)}
    </span>
  );
}

export function DevelopmentResults({
  result,
  currentGameWeek,
  onRecalculateTargets,
  isRecalculating
}: {
  result: Result;
  currentGameWeek: number | null;
  onRecalculateTargets: FinancialStrategyState["recalculateAcquisitionTargets"];
  isRecalculating: boolean;
}) {
  const [talentScenario, setTalentScenario] = useState<"high" | "normal" | "low">("normal");
  const money = (amount: number | null) => formatAmount(amount, result.currency);
  const { development: plan, roi } = result.talentScenarios[talentScenario];
  const skillSnapshots = buildProjectedSkillSnapshots(result.input.skills, plan?.steps ?? []);
  const hasComparablePrice = result.financial.marketPriceSource === "market_comparables";
  const coreCost = !hasComparablePrice
    ? null
    : plan?.coreWeek === null || plan?.coreWeek === undefined
      ? null
      : result.financial.amount + result.financial.weeklyWage * plan.coreWeek;
  return (
    <>
      <div className="atlas-finances-simulator-fit-grid">
        {result.financial.marketPriceSource === "market_comparables" ? (
          <div className="atlas-finances-simulator-result-card is-financial">
            <div className="atlas-finances-simulator-result-header">
              <h3>Financial Feasibility</h3>
              <span className={`atlas-finances-simulator-chip is-${result.financial.safety}`}>
                {result.financial.safetyFormatted}
              </span>
            </div>
            <MetricGrid
              metrics={[
                [
                  "Estimated Transfer Fee",
                  result.financial.amountFormatted,
                  result.financial.marketPriceSource === "market_comparables"
                    ? `Derived from ${result.financial.comparableCount} market transfers`
                    : result.financial.marketPriceSource === "market_calibration"
                      ? "Calibrated against market transfers"
                      : result.financial.marketPriceSource === "user_specified"
                        ? "Specified investment fee"
                        : "Fundamental market valuation"
                ],
                [
                  "Projected Weekly Payroll",
                  result.financial.projectedWeeklyPayrollFormatted,
                  result.financial.weeklyWageFormatted
                    ? `+${result.financial.weeklyWageFormatted}/wk added (${result.financial.isWageEstimated ? "est." : "known"})`
                    : "No wage increase"
                ],
                [
                  "Post-deal cash",
                  result.financial.postInvestmentCashFormatted,
                  result.financial.postInvestmentCash !== null &&
                  result.financial.postInvestmentCash < 0
                    ? "Shortfall: the fee exceeds current cash"
                    : "Remaining treasury"
                ],
                ["Investment safety", result.financial.safetyFormatted, "Risk classification"]
              ]}
            />
          </div>
        ) : (
          <div className="atlas-finances-simulator-result-card is-financial">
            <div className="atlas-finances-simulator-result-header">
              <h3>Financial Feasibility</h3>
            </div>
            <p className="atlas-finances-panel__note">
              Financial impact unavailable without comparable transfer prices.
            </p>
          </div>
        )}

        <div className="atlas-finances-simulator-result-card is-squad">
          <div className="atlas-finances-simulator-result-header">
            <h3>Squad Fit & Depth</h3>
            <span className={`atlas-squad-planning-badge is-${result.squadFit.projectedHierarchy}`}>
              {result.squadFit.projectedHierarchy === "starter"
                ? "Projected Starter"
                : result.squadFit.projectedHierarchy === "rotation"
                  ? "Rotation"
                  : "Reserve / Depth"}
            </span>
          </div>
          <div className="atlas-finances-simulator-fit-body">
            <strong className="atlas-finances-simulator-fit-title">
              {result.squadFit.headline}
            </strong>
            <p>{result.squadFit.description}</p>
          </div>
        </div>
      </div>
      <div
        className={`atlas-finances-simulator-fit-grid${hasComparablePrice && roi ? "" : " is-single"}`}
      >
        <div className="atlas-finances-simulator-result-card is-overview">
          <div className="atlas-finances-simulator-result-header">
            <h3>Decision overview</h3>
          </div>
          <div className="atlas-finances-metric-grid">
            <div className="atlas-finances-metric">
              <span>Path to Core</span>
              <strong>
                {plan?.coreWeek != null
                  ? `${plan.coreWeek} weeks`
                  : plan
                    ? "Not determined in projection"
                    : "Unavailable"}
              </strong>
              <small>
                {plan?.coreAge != null
                  ? `Estimated age: ${plan.coreAge} · assumes sufficient stamina`
                  : "Incomplete or uncertain"}
              </small>
            </div>
            <div className="atlas-finances-metric">
              <span>Path to Elite</span>
              <strong>
                {plan?.eliteWeek != null
                  ? `${plan.eliteWeek} weeks`
                  : plan
                    ? "Not reached in projection"
                    : "Unavailable"}
              </strong>
              <small>
                {plan?.eliteAge != null
                  ? `Estimated age: ${plan.eliteAge}`
                  : "Main skills and complements"}
              </small>
            </div>
            <div className="atlas-finances-metric">
              <span>Cost to Core</span>
              <strong>{money(coreCost)}</strong>
              <small>Purchase and estimated wages</small>
            </div>
          </div>
        </div>
        {hasComparablePrice && roi && (
          <div className="atlas-finances-simulator-result-card is-resale">
            <div className="atlas-finances-simulator-result-header">
              <h3>Resale after 2 seasons</h3>
            </div>
            <div className="atlas-acquisition-resale-grid">
              <div className="atlas-finances-metric atlas-acquisition-resale-option">
                <span>Current training</span>
                <strong>{money(roi.projectedValueSeason2)}</strong>
                <small>Estimated value</small>
                <div className="atlas-acquisition-resale-margin">
                  <small>Margin after purchase and wages</small>
                  <MarginAmount amount={roi.netMarginSeason2} currency={result.currency} />
                </div>
              </div>
              <div className="atlas-finances-metric atlas-acquisition-resale-option">
                <span>Proposed Elite plan</span>
                <strong>{money(roi.proposedValueSeason2)}</strong>
                <small>Estimated value</small>
                <div className="atlas-acquisition-resale-margin">
                  <small>Margin after purchase and wages</small>
                  <MarginAmount
                    currency={result.currency}
                    amount={
                      roi.proposedValueSeason2 === null || roi.totalCostSeason2 === null
                        ? null
                        : roi.proposedValueSeason2 - roi.totalCostSeason2
                    }
                  />
                </div>
              </div>
            </div>
            <p className="atlas-finances-panel__note">
              Estimates exclude transaction fees and assume constant wages.
            </p>
          </div>
        )}
      </div>
      <div className="atlas-finances-simulator-result-card is-development">
        <div className="atlas-finances-simulator-result-header">
          <h3>Development plan towards Core and Elite</h3>
          <span className="atlas-finances-simulator-chip is-break_even">
            Conditional projection
          </span>
        </div>
        {plan ? (
          <>
            <p className="atlas-finances-panel__note">
              Current Squad Planning role: {plan.currentRole}. Core classification also depends on
              contribution and lifecycle.
            </p>
            <DevelopmentTargetSkills
              skills={result.talentScenarios.normal.development?.gaps ?? plan.gaps}
              playerSkills={result.input.skills}
              appliedPosition={
                (Object.entries(ACQUISITION_POSITION_PROFILES).find(
                  ([, profile]) => profile === result.squadFit.targetProfile
                )?.[0] ?? "MID") as AcquisitionPosition
              }
              onRecalculate={onRecalculateTargets}
              isRecalculating={isRecalculating}
            />
            <h4>Proposed training milestones</h4>
            <div className="atlas-acquisition-talent-selector">
              <div className="atlas-acquisition-talent-selector__heading">
                <span>Assumed talent</span>
                <small>
                  Hypothetical scenarios, not a measurement of the player&apos;s talent.
                </small>
              </div>
              <div
                className="atlas-acquisition-talent-selector__group"
                role="group"
                aria-label="Assumed talent"
              >
                {(["high", "normal", "low"] as const).map((scenario) => (
                  <button
                    key={scenario}
                    type="button"
                    className={`atlas-acquisition-talent-selector__button is-${scenario}`}
                    aria-pressed={talentScenario === scenario}
                    onClick={() => setTalentScenario(scenario)}
                  >
                    <span className="atlas-acquisition-talent-selector__dot" aria-hidden="true" />
                    {scenario === "high" ? "High" : scenario === "normal" ? "Normal" : "Low"}
                  </button>
                ))}
              </div>
            </div>
            {plan.steps.length ? (
              <div className="atlas-acquisition-table-wrap">
                <table className="atlas-acquisition-table">
                  <thead>
                    <tr>
                      <th scope="col">Age / season week</th>
                      <th scope="col">Skill</th>
                      <th scope="col">General</th>
                      <th scope="col">Projected Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.steps.map((step, index) => {
                      const seasonWeek = getMilestoneSeasonWeek(
                        step.seasonWeek,
                        step.week,
                        currentGameWeek
                      );
                      const calendarLabel = seasonWeek === null ? undefined : `week ${seasonWeek}`;
                      const value = step.projectedTransferValue;
                      const previous = plan.steps[index - 1]?.projectedTransferValue;
                      const difference = value && previous ? value.expected - previous.expected : null;
                      return (
                        <tr key={`${step.skill}-${step.level}-${index}`}>
                          <td>
                            <span className="atlas-acquisition-milestone-date">
                              <span>{step.age ?? "—"} y/o · {calendarLabel ?? "season week unavailable"}</span>
                              <ProjectedSkillsTooltip
                                skills={skillSnapshots[index] ?? {}}
                                previousSkills={skillSnapshots[index - 1] ?? result.input.skills}
                                week={step.week}
                                calendarLabel={calendarLabel}
                              />
                            </span>
                          </td>
                          <th scope="row">
                            {step.skill} =&gt; {step.level}
                          </th>
                          <td>
                            {step.residualChanges.length > 0 ? (
                              <span className="atlas-finances-panel__note">
                                {step.residualChanges
                                  .map((change) => `${change.skill} ${change.level}`)
                                  .join(", ")}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td>
                            <div className="atlas-acquisition-milestone-value">
                              <div className="atlas-acquisition-milestone-price">
                                <strong>{money(value?.expected ?? null)}</strong>
                                {difference !== null && (
                                  <small aria-label="Change from prior step">
                                    <MarginAmount amount={difference} currency={result.currency} />
                                  </small>
                                )}
                              </div>
                              {value && (
                                <small>Min {money(value.low)} · Max {money(value.high)}</small>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="atlas-finances-panel__note">
                No skill changes are projected within the available horizon.
              </p>
            )}
            <p className="atlas-finances-panel__note">
              Current club training: {result.training.trainedSkillName ?? "not configured"}.{" "}
              {plan.currentTrainingSteps.length
                ? `${plan.currentTrainingSteps.filter((step) => step.week <= 26).length} skill increases projected in 26 weeks.`
                : "No progress projected."}{" "}
              Advanced slots: {result.training.activeAdvancedSlotsCount}/10 occupied.
            </p>
            <p className="atlas-finances-panel__note">{plan.assumptions}</p>
          </>
        ) : (
          <p className="atlas-finances-panel__note">
            Development projection unavailable: age and relevant skill levels are required.
          </p>
        )}
      </div>
    </>
  );
}
