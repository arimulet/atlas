import { Component, type ReactNode } from "react";
import { ArrowLeft, ArrowUp, ArrowDown, Ban, CircleDashed, Sparkles, ExternalLink } from "lucide-react";
import type { PlayerDetailProps } from "./types";
import { ProjectionPanel } from "./ProjectionPanel";
import { formatNumber } from "@/app/formatters";
import { sokkerPlayerUrl } from "@/app/sokker-links";
import { BrowserTitle } from "@/components/BrowserTitle";
import { CountryNameFlag } from "@/components/CountryNameFlag";
import { recommendationLabel } from "@/components/Training/training-intelligence-view-model";
import { TrainingRecommendationIndicator } from "@/components/Training/TrainingPlayerTables";
import { DiagnosticNotifications } from "@/components/Header/DiagnosticNotifications";
import {
  createPlayerDetailViewModel,
  type PlayerDetailViewModel
} from "@/app/view-models/player-detail-view-model";
import { PlayerDevelopmentPlan } from "./PlayerDevelopmentPlan";
import { usePlayerDevelopmentPlan } from "./usePlayerDevelopmentPlan";
import { PlayerPersonalInfoPanel } from "./PlayerPersonalInfoPanel";
import type { PlayerMarketValueViewModel } from "@/app/view-models/market-value-view-model";

export function PlayerDetail({
  clubId,
  development,
  onBack,
  playerId,
  training,
  trainingDiagnostic,
  trainingStatus,
  squadPlanning,
  isPlanningLoading = false,
  isHistoryLoading = false,
  playerRole,
  trainingRecommendation,
  potential,
  currency,
  onBackToSquad,
  onTargetUpdated
}: PlayerDetailProps) {
  const viewModel = createPlayerDetailViewModel({
    playerId,
    training,
    development,
    trainingDiagnostic,
    trainingStatus,
    squadPlanning,
    currency,
    useTrainingHistoryForProjection: potential === undefined
  });

  if (viewModel && playerRole !== undefined) {
    viewModel.planningRole = playerRole?.role ?? null;
    viewModel.lifecycle = playerRole?.lifecycle ?? null;
  }

  if (!viewModel) {
    const isLoading = trainingStatus === "loading";

    return (
      <div className="atlas-player-detail">
        <button
          className="atlas-player-detail__back"
          type="button"
          onClick={isLoading ? onBack : onBackToSquad}
        >
          <ArrowLeft size={14} /> {isLoading ? "Back" : "Back to Squad"}
        </button>
        <section className="atlas-player-detail-panel">
          <p className="atlas-player-detail__message">
            {isLoading ? "Loading player..." : "Player not found."}
          </p>
        </section>
      </div>
    );
  }

  return (
    <PlayerDetailContent
      clubId={clubId ?? null}
      player={viewModel}
      isPlanningLoading={isPlanningLoading}
      isHistoryLoading={isHistoryLoading}
      potential={potential}
      training={training}
      trainingRecommendation={trainingRecommendation}
      onBack={onBack}
      onTargetUpdated={onTargetUpdated}
    />
  );
}

interface PlayerDetailContentProps {
  potential?: PlayerDetailProps["potential"];
  isHistoryLoading: boolean;
  isPlanningLoading: boolean;
  clubId: string | null;
  player: PlayerDetailViewModel;
  training: PlayerDetailProps["training"];
  trainingRecommendation?: PlayerDetailProps["trainingRecommendation"];
  onBack: PlayerDetailProps["onBack"];
  onTargetUpdated?: PlayerDetailProps["onTargetUpdated"];
}

function PlayerDetailContent({
  isPlanningLoading,
  isHistoryLoading,
  potential,
  clubId,
  player: viewModel,
  training,
  trainingRecommendation,
  onBack,
  onTargetUpdated
}: PlayerDetailContentProps) {
  // The squad table uses the current assignment, which can differ from the last training report.
  const isAdvancedTraining =
    training?.players.find((item) => String(item.playerId) === viewModel.training.playerId)
      ?.training.advanced ?? false;

  return (
    <div className="atlas-player-detail">
      <BrowserTitle pageName={viewModel.player.name} />
      <PlayerHeader
        diagnostics={viewModel.diagnostics}
        player={viewModel.player}
        isAdvancedTraining={isAdvancedTraining}
        trainingRecommendation={trainingRecommendation}
        onBack={onBack}
      />
      <PlayerPersonalInfoPanel player={viewModel.player} training={viewModel.training} planningRole={viewModel.planningRole} lifecycle={viewModel.lifecycle} />
      <div className="atlas-player-detail__summary-grid">
        <SkillsPanel skills={viewModel.skills} />
        {potential === null ? (
          <section className="atlas-player-detail-panel" aria-labelledby="player-detail-projection-title">
            <h2 className="atlas-player-detail-panel__title" id="player-detail-projection-title">Potential Projection</h2>
            <p className="atlas-player-detail__message" role="status">
              {isPlanningLoading ? "Loading projection..." : "Projection unavailable."}
            </p>
          </section>
        ) : (
          <ProjectionPanel
            projection={potential?.projection ?? viewModel.projection}
            talent={potential?.talent ?? viewModel.talent}
            training={potential?.training ?? viewModel.training}
          />
        )}
      </div>
      <DevelopmentPlanBoundary key={viewModel.player.id}>
        <DevelopmentPlanSection
          isPlanningLoading={isPlanningLoading}
          clubId={clubId}
          player={viewModel}
          trainingRecommendation={trainingRecommendation ?? null}
          marketValue={viewModel.marketValue ?? null}
          onTargetUpdated={onTargetUpdated}
        />
      </DevelopmentPlanBoundary>
      <TrainingHistoryPanel rows={viewModel.trainingHistory} isLoading={isHistoryLoading} />
    </div>
  );
}

interface DevelopmentPlanSectionProps {
  isPlanningLoading: boolean;
  clubId: string | null;
  player: PlayerDetailViewModel;
  trainingRecommendation: NonNullable<PlayerDetailProps["trainingRecommendation"]> | null;
  marketValue: PlayerMarketValueViewModel | null;
  onTargetUpdated?: PlayerDetailProps["onTargetUpdated"];
}

function DevelopmentPlanSection({
  clubId,
  player,
  trainingRecommendation,
  marketValue,
  onTargetUpdated,
  isPlanningLoading
}: DevelopmentPlanSectionProps) {
  const developmentPlan = usePlayerDevelopmentPlan({
    clubId,
    player,
    trainingRecommendation,
    onTargetUpdated
  });
  const currentSkills = Object.fromEntries(
    player.skills
      .filter((skill): skill is typeof skill & { value: number } => skill.value !== null)
      .map((skill) => [skill.key, skill.value])
  );

  return (
    <PlayerDevelopmentPlan
      currentAge={player.player.age}
      plan={developmentPlan.plan}
      marketValue={marketValue}
      currentSkills={currentSkills}
      isLoading={isPlanningLoading || developmentPlan.isLoading}
      isSaving={developmentPlan.isSaving}
      error={developmentPlan.error}
      onUpdateTarget={developmentPlan.updateTarget}
      onResetToAutomatic={developmentPlan.resetToAutomatic}
    />
  );
}

interface DevelopmentPlanBoundaryProps {
  children: ReactNode;
}

interface DevelopmentPlanBoundaryState {
  hasError: boolean;
}

class DevelopmentPlanBoundary extends Component<
  DevelopmentPlanBoundaryProps,
  DevelopmentPlanBoundaryState
> {
  public state: DevelopmentPlanBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): DevelopmentPlanBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(): void {
    // Development Plan failures remain local to this section.
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <section
          className="atlas-player-detail-panel"
          aria-labelledby="player-development-error-title"
        >
          <h2 className="atlas-player-detail-panel__title" id="player-development-error-title">
            Development Plan
          </h2>
          <p className="atlas-player-detail__message">
            Development Plan is temporarily unavailable. Other player details remain available.
          </p>
        </section>
      );
    }

    return this.props.children;
  }
}

interface PlayerHeaderProps {
  diagnostics: PlayerDetailViewModel["diagnostics"];
  player: PlayerDetailViewModel["player"];
  isAdvancedTraining: boolean;
  trainingRecommendation?: PlayerDetailProps["trainingRecommendation"];
  onBack: () => void;
}

function PlayerHeader({
  diagnostics,
  onBack,
  player,
  isAdvancedTraining,
  trainingRecommendation
}: PlayerHeaderProps) {
  const externalUrl = sokkerPlayerUrl(player.id);

  return (
    <header className="atlas-player-detail__header">
      <div className="atlas-player-detail__header-actions">
        <button className="atlas-player-detail__back" type="button" onClick={onBack}>
          <ArrowLeft size={14} /> Back
        </button>
        <DiagnosticNotifications diagnostics={diagnostics} showAll />
      </div>
      <h1>
        {player.countryName ? <CountryNameFlag countryName={player.countryName} /> : null}
        <span>{player.name}</span>
        <TrainingRecommendationIndicator
          kind={isAdvancedTraining ? "advanced" : "formation"}
          recommendation={
            trainingRecommendation ? recommendationLabel(trainingRecommendation) : undefined
          }
        />
        <a
          className="atlas-player-header__external-link"
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Ver en Sokker.org"
          aria-label={`Ver ${player.name} en Sokker.org`}
        >
          <ExternalLink size={16} />
        </a>
      </h1>
    </header>
  );
}
interface SkillsPanelProps {
  skills: PlayerDetailViewModel["skills"];
}

function SkillsPanel({ skills }: SkillsPanelProps) {
  return (
    <section className="atlas-player-detail-panel" aria-labelledby="player-detail-skills-title">
      <PanelTitle id="player-detail-skills-title" title="Skills" />
      <dl className="atlas-player-detail__skills-grid">
        {skills.map((skill) => (
          <div className={skill.isImportant ? "is-important" : undefined} key={skill.key}>
            <dt>{skill.label}</dt>
            <dd>
              <span
                className={
                  skill.lastWeekChange
                    ? `atlas-player-detail__skill-value is-${skill.lastWeekChange.direction}`
                    : "atlas-player-detail__skill-value"
                }
                title={
                  skill.levelLabel && skill.value !== null
                    ? `${skill.levelLabel} [${formatNumber(skill.value)}]`
                    : skill.levelLabel ?? undefined
                }
              >
                {skill.levelLabel ? (
                  <span className="atlas-player-detail__skill-name">{skill.levelLabel}</span>
                ) : null}
                <span className="atlas-player-detail__skill-level">
                  {skill.value !== null ? `[${formatNumber(skill.value)}]` : "—"}
                </span>
              </span>
              {skill.lastWeekChange ? (
                <span
                  aria-label={formatLastWeekSkillChange(skill.lastWeekChange)}
                  className={`atlas-player-detail__skill-change is-${skill.lastWeekChange.direction}`}
                >
                  {formatSkillChangeDelta(skill.lastWeekChange)}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function formatLastWeekSkillChange(change: {
  direction: "up" | "down";
  levelDelta: number;
}): string {
  const direction = change.direction === "up" ? "gained" : "lost";
  const noun = change.levelDelta === 1 ? "level" : "levels";

  return `Last week: ${direction} ${change.levelDelta} skill ${noun}`;
}

function formatSkillChangeDelta(change: { direction: "up" | "down"; levelDelta: number }): string {
  const sign = change.direction === "up" ? "+" : "−";

  return `${sign}${change.levelDelta}`;
}

interface TrainingHistoryPanelProps {
  rows: PlayerDetailViewModel["trainingHistory"];
  isLoading: boolean;
}

function TrainingHistoryPanel({ rows, isLoading }: TrainingHistoryPanelProps) {
  const skills = rows[0]?.skills ?? [];
  return (
    <section className="atlas-player-detail-panel" aria-labelledby="player-detail-history-title">
      <PanelTitle id="player-detail-history-title" title="Training History" />
      {isLoading ? (
        <p className="atlas-player-detail__message" role="status">Loading training history...</p>
      ) : rows.length === 0 ? (
        <p className="atlas-player-detail__message">No training history available.</p>
      ) : (
        <div className="atlas-player-detail__table-wrap">
          <table className="atlas-player-detail__table atlas-player-detail__history-table">
            <thead>
              <tr>
                <th scope="col">Season / Week</th>
                <th scope="col">Training</th>
                {skills.map((skill) => (
                  <th key={skill.key} scope="col" title={skill.label}>
                    {skill.shortLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  className={
                    index > 0 && row.season !== rows[index - 1]?.season
                      ? "is-season-start"
                      : undefined
                  }
                  key={row.id}
                >
                  <th className="atlas-player-detail__history-period" scope="row">
                    S{row.season ?? "—"} · W{row.seasonWeek}
                  </th>
                  <td className="atlas-player-detail__history-training">
                    <TrainingHistoryKind kind={row.kind} />
                    {row.intensity > 0 ? <strong>{row.intensity}%</strong> : null}
                  </td>
                  {row.skills.map((skill) => (
                    <td
                      className={`atlas-player-detail__history-skill${skill.isTrained ? " is-trained" : ""}${skill.change ? ` is-${skill.change.direction}` : ""}`}
                      key={skill.key}
                      title={trainingHistorySkillTitle(skill)}
                    >
                      <span>{formatNumber(skill.value)}</span>
                      {skill.change ? (
                        <span
                          aria-hidden="true"
                          className="atlas-player-detail__history-skill-change"
                        >
                          {skill.change.direction === "up" ? (
                            <ArrowUp size={10} />
                          ) : (
                            <ArrowDown size={10} />
                          )}
                          {skill.change.levelDelta}
                        </span>
                      ) : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function TrainingHistoryKind({
  kind
}: {
  kind: PlayerDetailViewModel["trainingHistory"][number]["kind"];
}) {
  const presentation =
    kind === "advanced"
      ? { icon: <Sparkles size={12} />, label: "Advanced training" }
      : kind === "formation"
        ? { icon: <CircleDashed size={12} />, label: "Formation training" }
        : { icon: <Ban size={12} />, label: "No training recorded" };

  return (
    <span
      aria-label={presentation.label}
      className={`atlas-player-detail__history-kind is-${kind}`}
      title={presentation.label}
    >
      {presentation.icon}
    </span>
  );
}

function trainingHistorySkillTitle(
  skill: PlayerDetailViewModel["trainingHistory"][number]["skills"][number]
): string {
  const level =
    skill.value === null
      ? "—"
      : `${skill.value}${skill.levelLabel ? ` (${skill.levelLabel})` : ""}`;
  const change =
    skill.change === null
      ? ""
      : ` · ${skill.change.direction === "up" ? "+" : "−"}${skill.change.levelDelta}`;

  return `${skill.label}: ${level}${change}`;
}

interface PanelTitleProps {
  id?: string;
  title: string;
}

function PanelTitle({ id, title }: PanelTitleProps) {
  return (
    <h2 className="atlas-player-detail-panel__title atlas-section-title" id={id}>
      {title}
    </h2>
  );
}
