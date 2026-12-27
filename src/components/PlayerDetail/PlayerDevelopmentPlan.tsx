import React, { useState, type ReactNode } from "react";
import {
  ArrowRight,
  Award,
  TrendingUp,
  Clock,
  Target,
  ArrowUpRight,
  Star,
  Trophy,
  DollarSign,
  User,
  Sparkles,
  CircleDashed,
  HelpCircle,
  AlertTriangle,
  Calculator
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { normalizeSeasonWeek, type PlayerDevelopmentTargetOverride } from "@atlas/domain";
import { formatEta, formatSeasonDuration } from "@/app/formatters";
import { formatSokkerSkill, skillLevelLabel } from "@/app/view-models/skill-level-label";
import {
  type DevelopmentPlanPathRow,
  type DevelopmentPlanTargetRow,
  type DevelopmentPlanViewModel
} from "./development-plan-view-model";
import { EditDevelopmentTargetModal } from "./EditDevelopmentTargetModal";
import {
  createMarketProjectionChartData,
  type MarketProjectionChartDatum
} from "./market-projection-chart-data";
import { ProjectedSkillsTooltip } from "@/components/InvestmentSimulator/ProjectedSkillsTooltip";
import {
  hasHiddenDevelopmentPathSteps,
  INITIAL_VISIBLE_DEVELOPMENT_PATH_STEPS,
  visibleDevelopmentPath
} from "./development-path-visibility";

interface PlayerDevelopmentPlanProps {
  currentAge: number | null;
  plan: DevelopmentPlanViewModel | null;
  marketValue:
    import("@/app/view-models/market-value-view-model").PlayerMarketValueViewModel | null;
  currentSkills?: Record<string, number> | null;
  isLoading: boolean;
  isSaving: boolean;
  error: Error | null;
  onUpdateTarget: (override: PlayerDevelopmentTargetOverride) => Promise<void>;
  onResetToAutomatic: () => Promise<void>;
}

export function PlayerDevelopmentPlan({
  currentAge,
  plan,
  marketValue,
  currentSkills,
  isLoading,
  isSaving,
  error,
  onUpdateTarget,
  onResetToAutomatic
}: PlayerDevelopmentPlanProps) {
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  if (isLoading) {
    return (
      <section className="atlas-player-detail-panel">
        <PanelTitle title="Development Plan" />
        <p className="atlas-player-detail__message" role="status">Loading development plan...</p>
      </section>
    );
  }

  if (plan === null) {
    return (
      <section className="atlas-player-detail-panel">
        <PanelTitle title="Development Plan" />
        <p className="atlas-player-detail__message">No development target defined.</p>
      </section>
    );
  }

  const handleSave = async (override: PlayerDevelopmentTargetOverride) => {
    await onUpdateTarget(override);
    setIsEditorOpen(false);
  };

  return (
    <section
      className="atlas-player-detail-panel atlas-player-development-plan"
      aria-labelledby="player-development-plan-title"
    >
      <div className="atlas-player-development-plan__header">
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <PanelTitle id="player-development-plan-title" title="Development Plan" />
          {plan.assumptions?.trainingKind ? (
            <span
              title={
                plan.assumptions.trainingKind === "advanced"
                  ? "Advanced Training"
                  : plan.assumptions.trainingKind === "formation"
                    ? "Standard Training"
                    : "Training"
              }
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                color:
                  plan.assumptions.trainingKind === "advanced"
                    ? "var(--atlas-success, #059669)"
                    : "var(--atlas-text-muted)",
                cursor: "help"
              }}
              aria-label={
                plan.assumptions.trainingKind === "advanced"
                  ? "Advanced Training"
                  : plan.assumptions.trainingKind === "formation"
                    ? "Standard Training"
                    : "Training"
              }
            >
              {plan.assumptions.trainingKind === "advanced" ? (
                <Sparkles size={16} />
              ) : plan.assumptions.trainingKind === "formation" ? (
                <CircleDashed size={16} />
              ) : null}
            </span>
          ) : null}
        </div>
        <button
          className="atlas-player-development-plan__edit"
          type="button"
          onClick={() => setIsEditorOpen(true)}
        >
          Edit target
        </button>
      </div>
      {error ? (
        <p className="atlas-player-detail__message atlas-player-detail__message--warning">
          {error.message}
        </p>
      ) : null}
      <DevelopmentImpactDashboard plan={plan} marketValue={marketValue} />
      {marketValue?.projection?.points && marketValue.projection.points.length > 0 && (
        <MarketProjectionChart
          currentAge={currentAge}
          points={marketValue.projection.points}
          path={plan.path}
          currentMarketValue={marketValue.current}
          currentSkills={currentSkills}
          formationContinuation={marketValue.formationContinuation}
        />
      )}
      <TrainingAlignment plan={plan} />
      <Warnings plan={plan} />
      <UnifiedTrainingPath
        path={plan.path}
        completed={plan.completed}
        marketValue={marketValue}
        milestones={plan.milestones}
      />
      {!plan.completed ? (
        <SkillTargets targets={plan.targets} title="Ideal Target" />
      ) : null}
      {isEditorOpen ? (
        <EditDevelopmentTargetModal
          plan={plan}
          isSaving={isSaving}
          onClose={() => setIsEditorOpen(false)}
          onSave={handleSave}
          onReset={onResetToAutomatic}
        />
      ) : null}
    </section>
  );
}

function TrainingAlignment({ plan }: { plan: DevelopmentPlanViewModel }) {
  const alignment = plan.weeklyTrainingAlignment;

  if (alignment.status !== "mismatch") {
    return null;
  }

  return (
    <div className="atlas-player-development-plan__alignment is-mismatch" role="note">
      <strong>Training mismatch</strong>
      <span>Development Plan recommends: {skillLabel(alignment.recommendedSkill!)}</span>
      <span>Current training: {skillLabel(alignment.currentSkill!)}</span>
    </div>
  );
}

function Warnings({ plan }: { plan: DevelopmentPlanViewModel }) {
  const visibleWarnings = plan.warnings.filter(
    (warning) =>
      warning.code !== "intensity_assumed" &&
      warning.code !== "advanced_training_assumed" &&
      warning.code !== "formation_training_assumed" &&
      warning.code !== "low_talent_confidence" &&
      warning.code !== "long_term_projection" &&
      warning.code !== "unknown_current_sublevel"
  );
  return visibleWarnings.length > 0 ? (
    <div className="atlas-player-development-plan__warnings" role="note">
      {visibleWarnings.slice(0, 2).map((warning) => (
        <span key={warning.code}>{warning.label}</span>
      ))}
    </div>
  ) : null;
}

function SkillTargets({
  targets,
  title
}: {
  targets: DevelopmentPlanTargetRow[];
  title: string;
}) {
  return (
    <PlanSection title={title}>
      <div className="atlas-player-detail__table-wrap">
        <table className="atlas-player-detail__table">
          <thead>
            <tr>
              <th scope="col">Skill</th>
              <th scope="col">Current</th>
              <th scope="col">Ideal Target</th>
              <th scope="col">Status</th>
              <th scope="col">
                <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <span>Marginal Return</span>
                  <span
                    title="Efficiency index measuring expected development value gained vs. training weeks required"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      cursor: "help",
                      color: "var(--atlas-text-muted)"
                    }}
                  >
                    <HelpCircle size={13} />
                  </span>
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {targets.map((target) => {
              const currentLevelLabel = skillLevelLabel(target.currentLevel);
              const targetLevelLabel = skillLevelLabel(target.targetLevel);

              return (
                <tr key={target.skill}>
                  <th
                    scope="row"
                    style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--atlas-text)" }}
                  >
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                      <PriorityIcon priority={target.priority} />
                      <span>{skillLabel(target.skill)}</span>
                    </div>
                  </th>
                  <td
                    title={
                      currentLevelLabel
                        ? `${target.currentLevel} - ${currentLevelLabel}`
                        : undefined
                    }
                  >
                    <strong style={{ fontSize: "0.88rem" }}>{target.currentLevel}</strong>
                  </td>
                  <td
                    title={
                      targetLevelLabel
                        ? `${target.targetLevel} - ${targetLevelLabel}`
                        : undefined
                    }
                  >
                    <strong style={{ fontSize: "0.88rem" }}>{target.targetLevel}</strong>{" "}
                    <small className="atlas-text-muted">({target.remaining} left)</small>
                  </td>
                  <td>
                    <StatusBadgeForTarget status={target.status} />
                  </td>
                  <td>
                    {target.marginalReturn !== null && target.marginalReturn !== undefined ? (
                      <MarginalReturnBadge value={target.marginalReturn} />
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </PlanSection>
  );
}

function PriorityIcon({ priority }: { priority: DevelopmentPlanTargetRow["priority"] }) {
  const config = getPriorityConfig(priority);
  const Icon = config.icon;
  const tooltip = `${capitalize(priority)} priority`;

  return (
    <span
      title={tooltip}
      style={{
        display: "inline-flex",
        alignItems: "center",
        color: config.color,
        cursor: "help"
      }}
      aria-label={tooltip}
    >
      <Icon size={14} />
    </span>
  );
}

function getPriorityConfig(priority: DevelopmentPlanTargetRow["priority"]) {
  switch (priority) {
    case "primary":
      return {
        icon: Star,
        color: "var(--atlas-warning, #d97706)"
      };
    case "secondary":
      return {
        icon: TrendingUp,
        color: "var(--atlas-accent, #2563eb)"
      };
    case "supporting":
    default:
      return {
        icon: Award,
        color: "var(--atlas-text-muted, #6b7280)"
      };
  }
}

function StatusBadgeForTarget({ status }: { status: DevelopmentPlanTargetRow["status"] }) {
  const config = getTargetStatusBadgeConfig(status);
  const label = status === "complete" ? "Complete" : "In progress";

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 8px",
        borderRadius: "var(--atlas-radius-sm, 4px)",
        fontSize: "0.72rem",
        fontWeight: 600,
        backgroundColor: config.bg,
        color: config.color,
        border: `1px solid ${config.border}`
      }}
    >
      {label}
    </span>
  );
}

function getTargetStatusBadgeConfig(status: DevelopmentPlanTargetRow["status"]) {
  switch (status) {
    case "complete":
      return {
        bg: "rgba(16, 185, 129, 0.12)",
        color: "var(--atlas-success, #059669)",
        border: "rgba(16, 185, 129, 0.3)"
      };
    case "in_progress":
    default:
      return {
        bg: "rgba(217, 119, 6, 0.14)",
        color: "var(--atlas-warning, #d97706)",
        border: "rgba(217, 119, 6, 0.35)"
      };
  }
}

function MarginalReturnBadge({ value }: { value: number }) {
  const percentage = Math.round(value * 100);
  const config = getMarginalReturnBadgeConfig(percentage);

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 7px",
        borderRadius: "var(--atlas-radius-sm, 4px)",
        fontSize: "0.75rem",
        fontWeight: 700,
        backgroundColor: config.bg,
        color: config.color,
        border: `1px solid ${config.border}`
      }}
      title={`Marginal Return Efficiency: ${percentage}% (${config.label})`}
    >
      {percentage}%
    </span>
  );
}

function getMarginalReturnBadgeConfig(percentage: number) {
  if (percentage >= 60) {
    return {
      label: "High efficiency",
      bg: "rgba(16, 185, 129, 0.12)",
      color: "var(--atlas-success, #059669)",
      border: "rgba(16, 185, 129, 0.3)"
    };
  }
  if (percentage >= 30) {
    return {
      label: "Medium efficiency",
      bg: "rgba(37, 99, 235, 0.12)",
      color: "var(--atlas-accent, #2563eb)",
      border: "rgba(37, 99, 235, 0.3)"
    };
  }
  return {
    label: "Low efficiency",
    bg: "rgba(217, 119, 6, 0.12)",
    color: "var(--atlas-warning, #d97706)",
    border: "rgba(217, 119, 6, 0.3)"
  };
}

function getMilestoneConfig(
  type: import("./development-plan-view-model").DevelopmentPlanMilestoneRow["type"]
) {
  switch (type) {
    case "skill_target_completed":
      return {
        icon: Target,
        color: "var(--atlas-info, #0284c7)"
      };
    case "primary_skills_completed":
      return {
        icon: Star,
        color: "var(--atlas-warning, #d97706)"
      };
    case "development_target_completed":
      return {
        icon: Trophy,
        color: "var(--atlas-success, #059669)"
      };
    default:
      return {
        icon: Award,
        color: "var(--atlas-primary)"
      };
  }
}

function UnifiedTrainingPath({
  path,
  completed: _completed,
  marketValue,
  milestones
}: {
  path: DevelopmentPlanPathRow[];
  completed: boolean;
  marketValue:
    import("@/app/view-models/market-value-view-model").PlayerMarketValueViewModel | null;
  milestones: import("./development-plan-view-model").DevelopmentPlanMilestoneRow[];
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const hasHiddenSteps = hasHiddenDevelopmentPathSteps(path);
  const visiblePath = visibleDevelopmentPath(path, isExpanded);
  const initialMilestones = milestones.filter((m) => m.step === 0);

  return (
    <PlanSection title="Development & Financial Trajectory">
      {path.length === 0 && initialMilestones.length === 0 ? (
        <p className="atlas-player-detail__message">No pending skill-ups.</p>
      ) : (
        <div
          className="atlas-player-development-plan__path-table-wrap"
          style={{ overflowX: "auto" }}
        >
          {initialMilestones.length > 0 ? (
            <div
              style={{
                marginBottom: visiblePath.length > 0 ? "1rem" : 0,
                padding: "0.75rem",
                backgroundColor: "var(--atlas-surface-alt)",
                borderRadius: "var(--atlas-radius-md)"
              }}
            >
              {initialMilestones.map((milestone) => {
                const config = getMilestoneConfig(milestone.type);
                const Icon = config.icon;
                const isTargetComplete =
                  milestone.type === "development_target_completed" ||
                  milestone.label.toLowerCase().includes("target complete");
                return (
                  <div
                    key={milestone.type}
                    style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
                  >
                    <span
                      title={milestone.label}
                      style={{ display: "inline-flex", alignItems: "center" }}
                    >
                      <Icon size={16} style={{ color: config.color }} />
                    </span>
                    {!isTargetComplete ? (
                      <strong>GW {milestone.estimatedGameWeek}</strong>
                    ) : null}
                    <span>{milestone.label}</span>
                    {!isTargetComplete && milestone.estimatedAge !== null ? (
                      <small className="atlas-text-muted">
                        {`(Age ~${milestone.estimatedAge.toLocaleString("en-US", { maximumFractionDigits: 1 })})`}
                      </small>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {visiblePath.length > 0 ? (
            <table className="atlas-player-detail__table">
              <thead>
                <tr>
                  <th scope="col">Step</th>
                  <th scope="col">Skill Progression</th>
                  <th scope="col">Timeline</th>
                  {marketValue ? <th scope="col">Projected Value</th> : null}
                </tr>
              </thead>
              <tbody>
                {visiblePath.map((step) => {
                  const projPoint = marketValue?.projection?.points.find(
                    (p) => p.step === step.order
                  );
                  const efficiencyStep = marketValue?.training?.steps.find(
                    (s) => s.step === step.order
                  );
                  const stepMilestones = milestones.filter((m) => m.step === step.order);

                return (
                  <tr key={step.order} className={step.isCurrent ? "is-current" : ""}>
                    <th scope="row">
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                        <b>{step.order}</b>
                        <ProjectedSkillsTooltip
                          skills={step.projectedSkills ?? {}}
                          previousSkills={step.previousSkills}
                          week={step.cumulativeWeeks ?? 0}
                          calendarLabel={`step ${step.order}`}
                        />
                        {stepMilestones.map((m) => {
                          const config = getMilestoneConfig(m.type);
                          const Icon = config.icon;
                          return (
                            <span
                              key={m.type}
                              title={m.label}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                color: config.color,
                                cursor: "help"
                              }}
                              aria-label={m.label}
                            >
                              <Icon size={14} />
                            </span>
                          );
                        })}
                      </div>
                    </th>
                    <td>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                        <strong>{skillLabel(step.skill)}</strong>{" "}
                        <span title={skillLevelLabel(step.fromLevel) ?? undefined}>
                          {step.fromLevel}
                        </span>{" "}
                        <ArrowRight size={13} className="inline-block align-middle" />{" "}
                        <span title={skillLevelLabel(step.toLevel) ?? undefined}>
                          {step.toLevel}
                        </span>
                        {step.hasUnknownSublevel ? (
                          <span
                            title="Initial sublevel not recorded; conservative estimate is used"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              color: "var(--atlas-warning, #d97706)",
                              cursor: "help",
                              marginLeft: "0.2rem"
                            }}
                            aria-label="Initial sublevel conservatively estimated"
                          >
                            <HelpCircle size={13} />
                          </span>
                        ) : null}
                      </div>
                      {step.residualChanges?.length ? (
                        <div className="atlas-text-muted" style={{ fontSize: "0.7rem" }}>
                          Estimated general training: {step.residualChanges.map((change) => `${skillLabel(change.skill)} ${change.fromLevel} → ${change.toLevel}`).join(", ")}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          whiteSpace: "nowrap"
                        }}
                      >
                        <strong>
                          {step.estimatedWeeks !== null ? `+${step.estimatedWeeks} weeks` : "—"}
                        </strong>
                        {step.estimatedAge ? (
                          <>
                            <span className="atlas-text-muted">·</span>
                            <span>{Math.floor(step.estimatedAge)} yo</span>
                          </>
                        ) : null}
                        {step.estimatedGameWeek !== null ? (
                          <>
                            <span className="atlas-text-muted">·</span>
                            <span className="atlas-text-muted">
                              W{normalizeSeasonWeek(step.estimatedGameWeek)}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </td>
                    {marketValue ? (
                      <td>
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-start",
                            gap: "0.15rem",
                            whiteSpace: "nowrap"
                          }}
                        >
                          <div
                            style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}
                          >
                            <strong
                              style={{
                                fontSize: "0.88rem",
                                fontWeight: 700,
                                color: "var(--atlas-text)"
                              }}
                            >
                              {projPoint?.value.label ?? "—"}
                            </strong>
                            {projPoint?.basedOnFundamentalOnly ? (
                              <span
                                title="Fundamental model (no direct market comparables)"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  color: "var(--atlas-text-muted)",
                                  cursor: "help"
                                }}
                                aria-label="Fundamental model (no direct market comparables)"
                              >
                                <Calculator size={13} />
                              </span>
                            ) : null}
                            {efficiencyStep?.valueGain ? (
                              <span
                                style={{
                                  fontSize: "0.82rem",
                                  fontWeight: 600,
                                  color:
                                    efficiencyStep.valueGain.value > 0
                                      ? "var(--atlas-success, #059669)"
                                      : efficiencyStep.valueGain.value < 0
                                        ? "var(--atlas-danger, #dc2626)"
                                        : "var(--atlas-text-muted)"
                                }}
                              >
                                ({efficiencyStep.valueGain.label})
                              </span>
                            ) : null}
                          </div>
                          {projPoint?.range ? (
                            <small style={{ color: "var(--atlas-text-muted)", fontSize: "0.7rem" }}>
                              Min {projPoint.range.low.label} · Max {projPoint.range.high.label}
                            </small>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
          ) : null}
          {hasHiddenSteps ? (
            <button
              className="atlas-player-development-plan__show-more"
              type="button"
              aria-expanded={isExpanded}
              onClick={() => setIsExpanded((value) => !value)}
            >
              {isExpanded
                ? "Show less"
                : `Show more (${path.length - INITIAL_VISIBLE_DEVELOPMENT_PATH_STEPS} remaining)`}
            </button>
          ) : null}
        </div>
      )}
    </PlanSection>
  );
}

function PlanSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="atlas-player-development-plan__section">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

function PanelTitle({ id, title }: { id?: string; title: string }) {
  return (
    <h2 className="atlas-player-detail-panel__title atlas-section-title" id={id}>
      {title}
    </h2>
  );
}

function skillLabel(skill: DevelopmentPlanPathRow["skill"]): string {
  const labels: Record<DevelopmentPlanPathRow["skill"], string> = {
    stamina: "Stamina",
    pace: "Pace",
    technique: "Technique",
    passing: "Passing",
    keeper: "Keeper",
    defender: "Defending",
    playmaker: "Playmaking",
    striker: "Scoring"
  };
  return labels[skill];
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function DevelopmentImpactDashboard({
  plan,
  marketValue
}: {
  plan: DevelopmentPlanViewModel;
  marketValue:
    import("@/app/view-models/market-value-view-model").PlayerMarketValueViewModel | null;
}) {
  const peakStep = marketValue?.projection?.peak?.step;
  const totalGain =
    peakStep === undefined
      ? null
      : (marketValue?.projection?.points.find((point) => point.step === peakStep)
          ?.gainFromCurrent ?? null);
  const isLoss = (totalGain?.value ?? 0) < 0;

  return (
    <div
      className="atlas-player-development-plan__impact-dashboard"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
        gap: "1rem",
        marginBottom: "1.5rem",
        backgroundColor: "var(--atlas-surface-alt)",
        padding: "1rem",
        borderRadius: "var(--atlas-radius-md)"
      }}
    >
      <div style={{ display: "flex", flexDirection: "column" }}>
        <span
          style={{
            fontSize: "0.8rem",
            color: "var(--atlas-text-muted)",
            display: "flex",
            alignItems: "center",
            gap: "4px"
          }}
        >
          <User size={14} /> Profile
        </span>
        <strong style={{ fontSize: "1.1rem" }}>{plan.profile.currentLabel}</strong>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            marginTop: "2px",
            flexWrap: "wrap"
          }}
        >
          <span className="atlas-badge" style={{ fontSize: "0.68rem", padding: "1px 6px" }}>
            {plan.profile.source === "manual" ? "Manual target" : "Automatic target"}
          </span>
          <span
            className="atlas-badge"
            style={{
              fontSize: "0.68rem",
              padding: "1px 6px",
              backgroundColor:
                plan.profile.objective === "financial"
                  ? "rgba(217, 119, 6, 0.15)"
                  : "var(--atlas-surface-subtle)",
              color:
                plan.profile.objective === "financial"
                  ? "var(--atlas-warning, #d97706)"
                  : "var(--atlas-text)"
            }}
          >
            {plan.profile.objective === "financial" ? "💰 Financial" : "⚽ Sportive"}
          </span>
          {plan.profile.hasConflict && (
            <span
              style={{
                color: "var(--atlas-warning, #d97706)",
                display: "inline-flex",
                alignItems: "center",
                cursor: "help"
              }}
              title={`ATLAS suggestion: ${plan.profile.suggestedLabel}`}
              aria-label={`ATLAS suggestion: ${plan.profile.suggestedLabel}`}
            >
              <AlertTriangle size={15} />
            </span>
          )}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <span
          style={{
            fontSize: "0.8rem",
            color: "var(--atlas-text-muted)",
            display: "flex",
            alignItems: "center",
            gap: "4px"
          }}
        >
          <DollarSign size={14} /> Current Value
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
          <strong style={{ fontSize: "1.1rem" }}>
            {marketValue?.current?.expected?.label ?? "—"}
          </strong>
          {marketValue?.current?.basedOnFundamentalOnly ? (
            <span
              title="Fundamental model (no direct market comparables)"
              style={{
                display: "inline-flex",
                alignItems: "center",
                color: "var(--atlas-text-muted)",
                cursor: "help"
              }}
              aria-label="Fundamental model (no direct market comparables)"
            >
              <Calculator size={14} />
            </span>
          ) : null}
        </div>
        {marketValue?.current?.range?.label && (
          <small style={{ color: "var(--atlas-text-muted)" }}>
            {marketValue.current.range.label}
          </small>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <span
          style={{
            fontSize: "0.8rem",
            color: "var(--atlas-text-muted)",
            display: "flex",
            alignItems: "center",
            gap: "4px"
          }}
        >
          <Clock size={14} /> {plan.completion.isPartial ? "Time to Plan End" : "Time to Target"}
        </span>
        <strong
          style={{ fontSize: "1.1rem" }}
          title={
            plan.completion.estimatedWeeks !== null
              ? formatEta(plan.completion.estimatedWeeks, { unit: "long" })
              : undefined
          }
        >
          {formatSeasonDuration(plan.completion.estimatedWeeks)}
        </strong>
        {plan.completion.estimatedAge !== null && (
          <small style={{ color: "var(--atlas-text-muted)" }}>
            Age ~{plan.completion.estimatedAge}
          </small>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <span
          style={{
            fontSize: "0.8rem",
            color: "var(--atlas-text-muted)",
            display: "flex",
            alignItems: "center",
            gap: "4px"
          }}
        >
          <ArrowUpRight size={14} /> Projected Peak
        </span>
        <div style={{ display: "flex", alignItems: "baseline", gap: "6px", flexWrap: "wrap" }}>
          <strong style={{ fontSize: "1.1rem" }}>
            {marketValue?.projection?.peak?.value.label ?? "—"}
          </strong>
          {marketValue?.projection?.peak?.basedOnFundamentalOnly ? (
            <span
              title="Fundamental model (no direct market comparables)"
              style={{
                display: "inline-flex",
                alignItems: "center",
                color: "var(--atlas-text-muted)",
                cursor: "help"
              }}
              aria-label="Fundamental model (no direct market comparables)"
            >
              <Calculator size={14} />
            </span>
          ) : null}
          {totalGain?.label && (
            <span
              style={{
                color: isLoss ? "#ef4444" : "#10b981",
                fontWeight: 600,
                fontSize: "0.85rem"
              }}
            >
              ({totalGain.label})
            </span>
          )}
        </div>
        {marketValue?.projection?.peak?.range?.label && (
          <small style={{ color: "var(--atlas-text-muted)" }}>
            {marketValue.projection.peak.range.label}
          </small>
        )}
      </div>
    </div>
  );
}

const SOKKER_TOOLTIP_SKILL_COLUMNS = [
  ["stamina", "pace", "technique", "passing"],
  ["keeper", "defender", "playmaker", "striker"]
] as const;

export function MarketProjectionChartTooltip({
  active,
  payload
}: {
  active?: boolean;
  payload?: Array<{ payload?: MarketProjectionChartDatum }>;
}) {
  const data = payload?.[0]?.payload;
  if (!active || !data?.tooltipLabel) return null;

  const headerLabel = data.timelineLabel
    ? `${data.tooltipLabel} · ${data.timelineLabel}`
    : data.tooltipLabel;
  const valueLabel = data.basedOnFundamentalOnly ? `${data.valueLabel} 🧮` : data.valueLabel;
  const nameLabel = data.basedOnFundamentalOnly
    ? "Estimated value (Fundamental model)"
    : "Estimated value";

  return (
    <div className="atlas-market-value__chart-tooltip">
      <div className="atlas-market-value__chart-tooltip-header">{headerLabel}</div>
      <div className="atlas-market-value__chart-tooltip-value">
        <span>{nameLabel} : </span>
        <strong>{valueLabel}</strong>
      </div>
      {data.minimumValueLabel || data.maximumValueLabel ? (
        <div className="atlas-market-value__chart-tooltip-range">
          {data.minimumValueLabel ? (
            <span>Minimum transfer value: {data.minimumValueLabel}</span>
          ) : null}
          {data.maximumValueLabel ? (
            <span>Maximum transfer value: {data.maximumValueLabel}</span>
          ) : null}
        </div>
      ) : null}
      {data.projectedSkills ? (
        <div className="atlas-market-value__chart-tooltip-skills">
          {SOKKER_TOOLTIP_SKILL_COLUMNS.map((column) => (
            <div className="atlas-market-value__chart-tooltip-skills-col" key={column[0]}>
              {column.map((skillKey) => {
                const level = data.projectedSkills?.[skillKey];
                const isTrained = data.trainedSkill === skillKey;
                return (
                  <div
                    className={`atlas-market-value__chart-tooltip-skill-row${
                      isTrained ? " is-trained" : ""
                    }`}
                    key={skillKey}
                  >
                    <span className="atlas-market-value__chart-tooltip-skill-name">
                      {skillKey}
                    </span>
                    <span className="atlas-market-value__chart-tooltip-skill-val">
                      {formatSokkerSkill(level)}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MarketProjectionChart({
  currentAge,
  points,
  path,
  currentMarketValue,
  currentSkills,
  formationContinuation
}: {
  currentAge: number | null;
  points: import("@/app/view-models/market-value-view-model").ProjectionPointViewModel[];
  path: DevelopmentPlanPathRow[];
  currentMarketValue?: import("@/app/view-models/market-value-view-model").PlayerMarketValueViewModel["current"] | null;
  currentSkills?: Record<string, number> | null;
  formationContinuation?: import("@/app/view-models/market-value-view-model").PlayerMarketValueViewModel["formationContinuation"];
}) {
  if (points.length === 0) return null;

  const currencySymbol = marketCurrencySymbol(points);
  const formationByStep = new Map(formationContinuation?.points.map(({ step, value }) => [step, value]));
  const data = createMarketProjectionChartData({
    currentAge,
    currentMarketValue,
    currentSkills,
    formatSkill: skillLabel,
    path,
    points
  }).map((point) => ({ ...point, formationValue: formationByStep.get(point.step) ?? null }));
  const switchPoint = data.find((point) => point.step === formationContinuation?.afterStep);
  const hasFormationLine = data.filter((point) => point.formationValue !== null).length > 1;

  return (
    <div
      className="atlas-market-value__chart-wrap"
      style={{ marginBottom: "2rem" }}
    >
      {switchPoint && (
        <p className="atlas-text-muted" style={{ margin: "0 0 0.5rem", fontSize: "0.75rem" }}>
          Switch to formation after Step {formationContinuation?.afterStep}
          {hasFormationLine ? " · Dashed line: projected formation training" : ""}
        </p>
      )}
      <div
        className="atlas-market-value__chart"
        role="img"
        aria-label="Estimated market value by development milestone"
        style={{ width: "100%", height: "300px" }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--atlas-border)" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tickMargin={10}
              stroke="var(--atlas-text-muted)"
              interval="preserveStartEnd"
              minTickGap={30}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tickMargin={8}
              tickFormatter={(value) => formatCompactValue(value, currencySymbol)}
              width={58}
              stroke="var(--atlas-text-muted)"
            />
            <Tooltip content={<MarketProjectionChartTooltip />} />
            {switchPoint && (
              <ReferenceLine x={switchPoint.label} stroke="var(--atlas-text-secondary)" strokeOpacity={0.65} />
            )}
            {hasFormationLine && (
              <Line
                dataKey="formationValue"
                name="Formation after switch"
                stroke="var(--atlas-accent)"
                strokeOpacity={0.5}
                strokeDasharray="3 5"
                strokeWidth={2}
                dot={false}
                activeDot={false}
                tooltipType="none"
                isAnimationActive={false}
              />
            )}
            <Line
              type="monotone"
              dataKey="minimumValue"
              name="Minimum estimated value"
              stroke="var(--semantic-warning-text)"
              strokeDasharray="5 5"
              strokeWidth={2}
              dot={false}
              activeDot={false}
              tooltipType="none"
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="maximumValue"
              name="Maximum estimated value"
              stroke="var(--semantic-success-text)"
              strokeDasharray="5 5"
              strokeWidth={2}
              dot={false}
              activeDot={false}
              tooltipType="none"
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="value"
              name="Estimated value"
              stroke="var(--atlas-accent)"
              strokeWidth={3}
              dot={{
                fill: "var(--atlas-surface)",
                r: 4,
                stroke: "var(--atlas-accent)",
                strokeWidth: 3
              }}
              activeDot={{
                fill: "var(--atlas-surface)",
                r: 6,
                stroke: "var(--atlas-accent)",
                strokeWidth: 3
              }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function marketCurrencySymbol(
  points: import("@/app/view-models/market-value-view-model").ProjectionPointViewModel[]
): string {
  const label = points.find((point) => point.value.label !== "—")?.value.label;
  return label?.replace(/[0-9.,\s-]/g, "") ?? "";
}

function formatCompactValue(value: number, currencySymbol: string): string {
  const compactValue = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1
  }).format(value);

  return `${currencySymbol}${compactValue}`;
}
