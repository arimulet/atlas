import type { ReactNode } from "react";
import { CircleDashed } from "lucide-react";
import { PlayerLink } from "@/components/PlayerLink";
import { PositionBadge } from "@/components/PositionBadge";
import { ClubFitBadge, ProspectBadge } from "./YouthDecisionSections";
import {
  mapYouthFitReason,
  type YouthDecisionMessage,
  type YouthDecisionViewModel
} from "./youth-decision-view-model";
import { capitalize, formatSokkerSeasonWeek, formatRank, formatWeeks } from "@/app/formatters";

interface YouthDecisionCardProps {
  model: YouthDecisionViewModel;
  onSelectPlayer: (playerId: string) => void;
}

export function YouthDecisionCard({ model, onSelectPlayer }: YouthDecisionCardProps) {
  const supportingReasons = model.candidate.opportunity.reasons.map(mapYouthFitReason);
  const showLowSportingConfidenceWarning =
    model.sportingConfidence === "low" && model.decision !== "hold" && model.decision !== "unknown";
  const profileChanged = model.development.changedProfile;

  return (
    <article className={`atlas-youth-decision-card is-${model.decision}`}>
      <header className="atlas-youth-decision-card__header">
        <div>
          <h3 className="atlas-youth-decision-card__player">
            <PositionBadge position={model.profileLabel} size="md" />
            <PlayerLink countryName={model.countryName} playerId={model.playerId} onSelectPlayer={onSelectPlayer}>
              {model.playerName}
            </PlayerLink>
            <span className="atlas-youth-decision-card__age">{model.age === null ? "Age unknown" : `· ${model.age}`}</span>
          </h3>
        </div>
        <div className="atlas-youth-decision-card__decision" aria-label="ATLAS recommendation">
          <span className="atlas-youth-decision-card__meta">
            {model.priorityLabel} · Sporting: {model.sportingConfidenceLabel}
          </span>
          <span className={`atlas-youth-decision-badge is-${model.decision}`}>
            {model.decisionLabel}
          </span>
        </div>
      </header>

      {model.advancedTraining.isTrial ? (
        <p className="atlas-youth-decision-card__trial-advanced">
          <CircleDashed size={14} className="inline-block align-middle" /> Trial advanced training: this provisional slot requires validation with real senior
          training weeks.
        </p>
      ) : null}

      {showLowSportingConfidenceWarning ? (
        <p className="atlas-youth-decision-card__confidence-warning">
          Sporting recommendation may change as more evidence becomes available.
        </p>
      ) : null}

      <div className="atlas-youth-decision-card__signals">
        <div className="atlas-youth-decision-card__why">
          <h4>Why</h4>
          <MessageList
            messages={model.primaryReasons.slice(0, 4)}
            emptyMessage="No decisive signals recorded."
          />
        </div>
        {model.risks.length > 0 ? (
          <div className="atlas-youth-decision-card__risks">
            <h4>Risks</h4>
            <MessageList messages={model.risks.slice(0, 3)} />
          </div>
        ) : null}
      </div>

      <details className="atlas-youth-decision-card__details">
        <summary>Assessment details</summary>
        <div className="atlas-youth-decision-details">
          <DetailSection title="Prospect">
            <MetricRow label="Quality" value={<ProspectBadge label={model.prospectQualityLabel} />} />
            <MetricRow label="Development potential" value={<ProspectBadge label={model.developmentPotentialLabel} />} />
            <MetricRow label="Profile fit" value={<ProspectBadge label={model.profileCoherenceLabel} />} />
            <MessageGroup title="Strengths" messages={model.strengths} />
            <MessageGroup title="Weaknesses" messages={model.weaknesses} />
          </DetailSection>

          <DetailSection title="Club Fit">
            <MetricRow label="Club fit" value={<ClubFitBadge label={model.clubFitLabel} />} />
            <MetricRow label="Future squad need" value={<ClubFitBadge label={model.squadNeedLabel} />} />
            <MetricRow label="Succession fit" value={<ClubFitBadge label={model.successionLabel} />} />
            <MetricRow label="Resource competition" value={<ResourceCompetitionBadge label={model.resourceCompetitionLabel} />} />
            <MessageGroup title="Squad signals" messages={supportingReasons} />
          </DetailSection>

          <DetailSection title="Development">
            <MetricRow label="Opportunity" value={model.developmentOpportunityLabel} />
            {profileChanged ? (
              <MetricRow
                label="Original profile"
                value={model.initialProfile ? <PositionBadge position={model.profileLabel} /> : "Unknown"}
              />
            ) : null}
            <MetricRow
              label="Projection status"
              value={
                <span className="atlas-youth-projection-badges">
                  <span className={`atlas-youth-projection-badge is-${model.development.forecastStatusLabel.toLowerCase()}`}>
                    {model.development.forecastStatusLabel}
                  </span>
                  <ConfidenceBadge
                    level={model.candidate.developmentProjection?.confidence ?? null}
                    label={model.development.forecastConfidenceLabel}
                  />
                </span>
              }
            />
            <MetricRow label="Next planned skill-up" value={model.development.nextSkillUpLabel} />
            <MetricRow
              label="Target completion"
              value={formatWeeks(model.development.targetCompletionWeeks, { fallback: "Unknown", unit: "long" })}
            />
            <MessageGroup title="Projection notes" messages={model.development.forecastWarnings} />
            <MetricRow
              label="Advanced training"
              value={`${capitalize(model.development.advancedOpportunity)}${model.development.advancedRank ? ` · #${model.development.advancedRank}` : ""}`}
            />
            {model.advancedTraining.isTrial ? (
              <MetricRow label="Advanced slot status" value="Trial advanced" />
            ) : null}
            {model.advancedTraining.profileViability === "below_minimum" ? (
              <MetricRow
                label="Trial profile"
                value="Below the minimum quality for an advanced-training trial"
              />
            ) : null}
            {model.decision === "train" ? (
              <MetricRow label="Training priority" value={model.priorityLabel} />
            ) : null}
          </DetailSection>

          {model.succession ? (
            <DetailSection title="Succession">
              <MetricRow label="Outgoing players" value={String(model.succession.outgoingCount)} />
              <MetricRow
                label="Needed"
                value={formatSokkerSeasonWeek(model.succession.requiredReadyGameWeek)}
              />
              <MetricRow
                label="Projected ready"
                value={formatSokkerSeasonWeek(model.succession.projectedReadyGameWeek)}
              />
              <MetricRow
                label="Timing"
                value={
                  <span className={`atlas-youth-timing-badge is-${model.succession.timingLabel.toLowerCase().replace(/\s+/g, "-")}`}>
                    {model.succession.timingLabel}
                  </span>
                }
              />
            </DetailSection>
          ) : null}

          {model.market ? (
            <DetailSection title="Market">
              <MetricRow
                label="Estimated current value"
                value={<span className="atlas-youth-card__market-value">{model.market.currentValueLabel}</span>}
              />
              <MetricRow
                label="Projected development value"
                value={model.market.projectedValueLabel}
              />
              <MetricRow
                label="Training value efficiency"
                value={`${model.market.trainingValuePerWeekLabel}/week`}
              />
              {model.decision === "sell" &&
              model.market.trainingValuePerWeek !== null &&
              model.market.trainingValuePerWeek > 0 ? (
                <p className="atlas-youth-decision-additional-signal">
                  Additional signal: a short training period may significantly increase market
                  value.
                </p>
              ) : null}
              <MetricRow
                label="Economic confidence"
                value={<ConfidenceBadge level={model.economicConfidence} label={capitalize(model.economicConfidence)} />}
              />
              <MetricRow
                label="Current market estimate confidence"
                value={<ConfidenceBadge level={model.market.confidence} label={model.market.confidence ? capitalize(model.market.confidence) : "Unknown"} />}
              />
              {model.market.comparableSales !== null ? (
                <MetricRow label="Comparable sales" value={String(model.market.comparableSales)} />
              ) : null}
            </DetailSection>
          ) : null}

          {model.resourceCompetition ? (
            <DetailSection title="Development resources">
              <MetricRow
                label="Advanced candidate"
                value={model.resourceCompetition.advancedOpportunity}
              />
              <MetricRow
                label="Projected rank"
                value={formatRank(model.resourceCompetition.advancedRank)}
              />
              {model.resourceCompetition.candidates !== null &&
              model.resourceCompetition.futureSlots !== null ? (
                <MetricRow
                  label="Pipeline capacity"
                  value={`${model.resourceCompetition.candidates} candidates · ${model.resourceCompetition.futureSlots} future slots`}
                />
              ) : null}
            </DetailSection>
          ) : null}
        </div>
      </details>
    </article>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="atlas-youth-decision-detail-section">
      <h5>{title}</h5>
      {children}
    </section>
  );
}

function ConfidenceBadge({ level, label }: { level: "high" | "medium" | "low" | null; label: string }) {
  return <span className={`atlas-youth-confidence-badge is-${level ?? "unknown"}`}>{label}</span>;
}

function ResourceCompetitionBadge({ label }: { label: string }) {
  return <span className={`atlas-youth-resource-badge is-${label.toLowerCase()}`}>{label}</span>;
}

function MetricRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="atlas-youth-decision-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MessageGroup({ title, messages }: { title: string; messages: YouthDecisionMessage[] }) {
  if (messages.length === 0) return null;
  return (
    <div className="atlas-youth-decision-message-group">
      <h6>{title}</h6>
      <MessageList messages={messages.slice(0, 3)} />
    </div>
  );
}

function MessageList({
  messages,
  emptyMessage
}: {
  messages: YouthDecisionMessage[];
  emptyMessage?: string;
}) {
  if (messages.length === 0 && emptyMessage)
    return <p className="atlas-youth-decision-empty">{emptyMessage}</p>;
  if (messages.length === 0) return null;
  return (
    <ul className="atlas-youth-decision-message-list">
      {messages.map((message, index) => (
        <li key={`${message.title}-${index}`}>
          <strong>{message.title}</strong>
          <span>{message.description}</span>
        </li>
      ))}
    </ul>
  );
}
