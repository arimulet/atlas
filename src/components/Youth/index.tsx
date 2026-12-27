import React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, ArrowUp, ArrowDown } from "lucide-react";
import type { DashboardStatus, RealYouthAcademyPlanning } from "@atlas/web/app/types";
import {
  createYouthPlayerRows,
  type YouthPlayerRow
} from "@atlas/web/app/view-models/youth-view-model";
import type { YouthProps } from "./types";
import { AttentionIcon } from "@/components/AttentionIcon";
import { CountryNameFlag } from "@/components/CountryNameFlag";
import { formatTalent } from "@/app/formatters";
import { skillLevelLabel } from "@/app/view-models/skill-level-label";
import { YouthSummary } from "./YouthDecisionSections";
import { YouthPlayerSkillChart } from "./YouthPlayerSkillChart";

export function Youth({ youthAcademy, youthStatus }: YouthProps) {
  const rows = createYouthPlayerRows(youthAcademy);
  const schoolRows = rows.filter((row) => row.status !== "Promoted");

  return (
    <div className="atlas-youth">
      <header className="atlas-youth__header">
        <h1>Youth</h1>
      </header>
      <YouthSummary summary={{ academyPlayers: schoolRows.length }} />
      <YouthPlayers rows={schoolRows} status={youthStatus} planning={youthAcademy} />
    </div>
  );
}

interface YouthPlayersProps {
  planning: RealYouthAcademyPlanning | null;
  rows: YouthPlayerRow[];
  status: DashboardStatus;
}

function YouthPlayers({ planning, rows, status }: YouthPlayersProps) {
  const [expandedPlayerId, setExpandedPlayerId] = React.useState<string | null>(null);

  return (
    <section
      className="atlas-youth-panel atlas-youth-panel--players"
      aria-labelledby="youth-players-title"
    >
      <h2 id="youth-players-title" className="atlas-youth-panel__title atlas-section-title">
        Youth School
      </h2>
      <div className="atlas-youth-table-wrap">
        <table className="atlas-youth-table">
          <colgroup>
            <col className="atlas-youth-table__player-column" />
            <col className="atlas-youth-table__age-column" />
            <col className="atlas-youth-table__level-column" />
            <col className="atlas-youth-table__weeks-column" />
            <col className="atlas-youth-table__expected-level-column" />
            <col className="atlas-youth-table__expected-age-column" />
            <col className="atlas-youth-table__initial-weeks-column" />
            <col className="atlas-youth-table__pops-column" />
            <col className="atlas-youth-table__talent-column" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">Age</th>
              <th scope="col">Current Level</th>
              <th scope="col">Weeks Left</th>
              <th scope="col" title="Projected level at promotion, based on observed talent.">
                Expected Level
              </th>
              <th scope="col" title="Age projected at promotion.">
                Expected Age
              </th>
              <th scope="col">Initial Weeks</th>
              <th scope="col">Level Pops</th>
              <th scope="col" title="Average academy weeks per level pop. Lower is better.">
                Talent
              </th>
            </tr>
          </thead>
          <tbody>
            {status === "loading" ? <YouthTableMessage message="Loading youth players..." /> : null}
            {status === "error" ? (
              <YouthTableMessage message="Unable to load youth players." />
            ) : null}
            {status === "idle" ? <YouthTableMessage message="No youth players available." /> : null}
            {status === "ready" && planning?.snapshotId === null ? (
              <YouthTableMessage message="No youth players available." />
            ) : null}
            {status === "ready" && planning?.snapshotId !== null && rows.length === 0 ? (
              <YouthTableMessage message="No youth players available." />
            ) : null}
            {status === "ready" && planning?.snapshotId !== null
              ? rows.map((row) => (
                  <YouthPlayerRows 
                    key={row.id} 
                    row={row} 
                    isExpanded={expandedPlayerId === row.id}
                    onToggle={() => setExpandedPlayerId(current => current === row.id ? null : row.id)}
                  />
                ))
              : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function YouthTableMessage({ message }: { message: string }) {
  return (
    <tr>
      <td className="atlas-youth-table__empty" colSpan={9}>
        {message}
      </td>
    </tr>
  );
}

function YouthPlayerRows({ 
  row, 
  isExpanded, 
  onToggle 
}: { 
  row: YouthPlayerRow; 
  isExpanded: boolean; 
  onToggle: () => void; 
}) {
  const skillChangeClass = changeClass(row.level?.change ?? null);
  const [tooltipPosition, setTooltipPosition] = React.useState<{ top: number; left: number } | null>(null);

  React.useEffect(() => {
    if (!tooltipPosition) return;
    const handleDismiss = () => setTooltipPosition(null);
    window.addEventListener("scroll", handleDismiss, true);
    window.addEventListener("resize", handleDismiss);
    return () => {
      window.removeEventListener("scroll", handleDismiss, true);
      window.removeEventListener("resize", handleDismiss);
    };
  }, [tooltipPosition]);

  const handleShowTooltip = (element: HTMLElement) => {
    const bounds = element.getBoundingClientRect();
    const top = bounds.bottom + 120 > window.innerHeight ? Math.max(8, bounds.top - 120) : bounds.bottom + 8;
    setTooltipPosition({ top, left: Math.max(8, Math.min(bounds.right - 224, window.innerWidth - 232)) });
  };

  return (
    <>
      <tr>
        <th scope="row">
          <span className="atlas-youth-table__player-name">
            <button
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? "Hide" : "View"} details for ${row.name}`}
              className="atlas-training-player-detail__toggle"
              onClick={onToggle}
              type="button"
              style={{ marginRight: '8px', cursor: 'pointer', background: 'none', border: 'none', color: 'inherit', fontWeight: 'bold' }}
            >
              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {row.countryName ? <CountryNameFlag countryName={row.countryName} /> : null}
            <span className={`atlas-youth-table__player-name-value${skillChangeClass}`}>
              {row.name}
            </span>
            {row.isNew ? (
              <span className="atlas-youth-player-indicator is-new" title="Joined the academy this week">
                New
              </span>
            ) : null}
            {row.attentions.map((attention) => (
              <span
                aria-label={attention.message}
                className="atlas-youth-player-attention"
                key={attention.id}
                role="img"
                title={attention.message}
              >
                <AttentionIcon severity={attention.severity} />
              </span>
            ))}
            {row.status !== null && row.status !== "In academy" && row.status !== "Attention" ? (
              <span className={`atlas-youth-player-indicator is-${statusClass(row.status)}`}>
                {row.status}
              </span>
            ) : null}
          </span>
        </th>
        <td className="atlas-youth-table__center">{row.age}</td>
        <td>
          <span
            className="atlas-youth-skill-level"
            title={row.level ? (skillLevelLabel(row.level.value) ?? undefined) : undefined}
          >
            <span className={`atlas-youth-skill-level__value${skillChangeClass}`}>
              {formatLevel(row.level)}
            </span>
            <SkillChangeIndicator change={row.level?.change ?? null} />
          </span>
        </td>
        <td className="atlas-youth-table__center">{row.weeksLeft ?? "—"}</td>
        <td className={row.isExpectedLevelEstimated ? "atlas-youth-table__estimated-level" : undefined} title={row.isExpectedLevelEstimated ? "Estimated using assumed talent of 4 weeks per level." : row.expectedLevel !== null ? (skillLevelLabel(row.expectedLevel) ?? undefined) : undefined}>
          {formatLevelValue(row.expectedLevel)}
        </td>
        <td className="atlas-youth-table__center">
          <span className="atlas-youth-promotion-age">
            <span className="atlas-youth-promotion-age__value">{row.expectedAge ?? "—"}</span>
            {row.expectedWeek !== null ? <span className="atlas-youth-promotion-age__week">W{row.expectedWeek}</span> : null}
            {row.promotionAssessment !== "unknown" ? <span
              className={`atlas-youth-promotion-age__indicator is-${row.promotionAssessment}`}
              tabIndex={0}
              aria-label={promotionAssessmentDescription(row)}
              onMouseEnter={(event) => handleShowTooltip(event.currentTarget)}
              onMouseLeave={() => setTooltipPosition(null)}
              onFocus={(event) => handleShowTooltip(event.currentTarget)}
              onBlur={() => setTooltipPosition(null)}
            >
              {tooltipPosition && createPortal(<span className="atlas-youth-promotion-age__tooltip" style={tooltipPosition} aria-hidden="true">
                <span className="atlas-youth-promotion-age__tooltip-heading">
                  <span className={`atlas-youth-promotion-age__tooltip-dot is-${row.promotionAssessment}`} />
                  {promotionAssessmentLabel(row.promotionAssessment)}
                </span>
                <span className="atlas-youth-promotion-age__tooltip-details">
                    <span>Promotion <strong>{row.expectedAge} years · W{row.expectedWeek}</strong></span>
                    <span>Expected level <strong>{formatLevelValue(row.expectedLevel)}</strong></span>
                    {row.isExpectedLevelEstimated ? <span>Estimated with talent 4 weeks per level</span> : null}
                </span>
              </span>, document.body)}
            </span> : null}
          </span>
        </td>
        <td className="atlas-youth-table__center">{row.initialWeeks ?? "—"}</td>
        <td className="atlas-youth-table__center">{formatLevelPops(row.levelPops)}</td>
        <td className="atlas-youth-table__center">{formatYouthTalent(row.talent)}</td>
      </tr>
      {isExpanded ? (
        <tr className="atlas-youth-player-detail-row">
          <td colSpan={9}>
            <div className="atlas-youth-player-detail__content" style={{ padding: "16px", backgroundColor: "rgba(0,0,0,0.15)" }}>
              <h3 style={{ fontSize: "14px", margin: "0 0 8px 0", color: "#ccc" }}>Skill level chart</h3>
              <YouthPlayerSkillChart history={row.history} />
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function formatLevel(level: YouthPlayerRow["level"]): string {
  return level === null ? "—" : formatLevelValue(level.value);
}

function promotionAssessmentLabel(assessment: YouthPlayerRow["promotionAssessment"]): string {
  const labels = { excellent: "Excellent", acceptable: "Acceptable", late: "Late", "very-late": "Very late", unknown: "Insufficient data" };
  return labels[assessment];
}

function promotionAssessmentDescription(row: YouthPlayerRow): string {
  const label = promotionAssessmentLabel(row.promotionAssessment);
  if (row.promotionAssessment === "unknown") return `${label}. Age, week and expected level are required.`;
  const estimate = row.isExpectedLevelEstimated ? " Estimated using assumed talent of 4 weeks per level." : "";
  return `${label}. Projected promotion: age ${row.expectedAge}, week ${row.expectedWeek}. Expected level: ${formatLevelValue(row.expectedLevel)}.${estimate}`;
}

function formatLevelValue(level: number | null): string {
  return level === null ? "—" : `${skillLevelLabel(level)} [${level}]`;
}

function formatLevelPops(levelPops: number | null): string {
  return levelPops === null ? "—" : `+${levelPops}`;
}

function formatYouthTalent(talent: number | null): string {
  return formatTalent(talent);
}

function changeClass(change: number | null): string {
  if (change === null || change === 0) {
    return "";
  }

  return ` is-${change > 0 ? "up" : "down"}`;
}

function SkillChangeIndicator({ change }: { change: number | null }) {
  if (change === null || change === 0) {
    return null;
  }

  const isIncrease = change > 0;

  return (
    <span className={`atlas-youth-skill-change is-${isIncrease ? "up" : "down"}`}>
      {isIncrease ? <ArrowUp size={12} className="inline-block align-middle" /> : <ArrowDown size={12} className="inline-block align-middle" />}{" "}
      {isIncrease ? "+" : ""}
      {change}
    </span>
  );
}

function statusClass(status: NonNullable<YouthPlayerRow["status"]>): string {
  return status.toLowerCase().replaceAll(" ", "-");
}
