import { useMemo, useState, type ReactNode } from "react";
import { Check } from "lucide-react";

import type { Severity } from "@atlas/web/app/types";
import {
  createDiagnosticsPageViewModel,
  type DiagnosticArea,
  type DiagnosticViewModel
} from "@/app/view-models/diagnostics-view-model";
import type { DiagnosticsProps } from "./types";
import { CountryNameFlag } from "@/components/CountryNameFlag";
import { PlayerLink } from "@/components/PlayerLink";
import { registerPlayerCountries, usePlayerCountry } from "@/context/PlayerCountryContext";

type SeverityFilter = "all" | Severity;
type AreaFilter = "all" | DiagnosticArea;

const severityOrder: Severity[] = ["high", "medium", "low", "info"];
const areaOrder: DiagnosticArea[] = ["Training", "Squad", "Youth", "Player"];

export function Diagnostics({
  dashboardStatus,
  development,
  onRetry,
  onSelectPlayer,
  training,
  trainingDiagnostic,
  trainingStatus,
  youthAcademy,
  youthPipeline,
  youthPipelineStatus,
  youthStatus
}: DiagnosticsProps) {
  if (training?.players) {
    registerPlayerCountries(training.players);
  }
  if (youthAcademy?.derived.players) {
    registerPlayerCountries(youthAcademy.derived.players);
  }
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [areaFilter, setAreaFilter] = useState<AreaFilter>("all");
  const viewModel = useMemo(
    () =>
      createDiagnosticsPageViewModel({
        development,
        training,
        trainingDiagnostic,
        youthAcademy,
        youthPipeline
      }),
    [development, training, trainingDiagnostic, youthAcademy, youthPipeline]
  );
  const severityOptions = severityOrder.filter((severity) =>
    viewModel.diagnostics.some((diagnostic) => diagnostic.severity === severity)
  );
  const areaOptions = areaOrder.filter((area) =>
    viewModel.diagnostics.some((diagnostic) => diagnostic.area === area)
  );
  const filteredDiagnostics = viewModel.diagnostics.filter(
    (diagnostic) =>
      (severityFilter === "all" || diagnostic.severity === severityFilter) &&
      (areaFilter === "all" || diagnostic.area === areaFilter)
  );
  const isLoading = [dashboardStatus, trainingStatus, youthStatus, youthPipelineStatus].includes(
    "loading"
  );
  const hasSources = [dashboardStatus, trainingStatus, youthStatus, youthPipelineStatus].some(
    (status) => status !== "idle"
  );
  const failedSources = [
    { label: "squad", status: trainingStatus },
    { label: "player development", status: dashboardStatus },
    { label: "young seniors", status: youthPipelineStatus },
    { label: "youth academy", status: youthStatus }
  ].filter(({ status }) => status === "error");
  const hasFailedSources = !isLoading && failedSources.length > 0;

  return (
    <div className="atlas-diagnostics">
      <header className="atlas-diagnostics__header">
        <h1>Diagnostics</h1>
      </header>

      <section className="atlas-diagnostics__filters" aria-labelledby="diagnostics-filters-title">
        <h2 id="diagnostics-filters-title" className="atlas-diagnostics__section-label">
          Filters
        </h2>
        <div className="atlas-diagnostics-filter-group" aria-label="Severity">
          <span className="atlas-diagnostics-filter-group__label">Severity</span>
          <div className="atlas-diagnostics-filter-buttons">
            <FilterButton
              isActive={severityFilter === "all"}
              label="All"
              onClick={() => setSeverityFilter("all")}
            />
            {severityOptions.map((severity) => (
              <FilterButton
                isActive={severityFilter === severity}
                key={severity}
                label={severityLabel(severity)}
                onClick={() => setSeverityFilter(severity)}
              />
            ))}
          </div>
        </div>

        <label className="atlas-diagnostics-area-filter">
          <span>Area</span>
          <select
            aria-label="Area"
            value={areaFilter}
            onChange={(event) => setAreaFilter(event.target.value as AreaFilter)}
          >
            <option value="all">All</option>
            {areaOptions.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="atlas-diagnostics__list" aria-labelledby="all-diagnostics-title">
        <div className="atlas-diagnostics__list-header">
          <h2 id="all-diagnostics-title" className="atlas-section-title">
            All Diagnostics
          </h2>
          {viewModel.summary.total > 0 ? (
            <span>
              {filteredDiagnostics.length} of {viewModel.summary.total}
            </span>
          ) : null}
        </div>

        {isLoading ? <DiagnosticsMessage>Loading diagnostics...</DiagnosticsMessage> : null}
        {!isLoading && !hasSources ? (
          <DiagnosticsMessage>Import a club snapshot to inspect diagnostics.</DiagnosticsMessage>
        ) : null}
        {hasFailedSources ? (
          <div className="atlas-diagnostics-error" role="alert">
            <span>
              Some diagnostics could not be loaded:{" "}
              {failedSources.map(({ label }) => label).join(", ")}.
            </span>
            <button className="atlas-diagnostics-filter-button" type="button" onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : null}
        {!isLoading && !hasFailedSources && hasSources && viewModel.summary.total === 0 ? (
          <DiagnosticsMessage tone="clear">
            <Check size={14} className="inline-block align-middle" /> No issues requiring attention
          </DiagnosticsMessage>
        ) : null}
        {!isLoading && viewModel.summary.total > 0 && filteredDiagnostics.length === 0 ? (
          <DiagnosticsMessage>No diagnostics match the selected filters.</DiagnosticsMessage>
        ) : null}
        {!isLoading && filteredDiagnostics.length > 0 ? (
          <DiagnosticsTable diagnostics={filteredDiagnostics} onSelectPlayer={onSelectPlayer} />
        ) : null}
      </section>
    </div>
  );
}



interface FilterButtonProps {
  isActive: boolean;
  label: string;
  onClick: () => void;
}

function FilterButton({ isActive, label, onClick }: FilterButtonProps) {
  return (
    <button
      className={`atlas-diagnostics-filter-button${isActive ? " is-active" : ""}`}
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

interface DiagnosticsTableProps {
  diagnostics: DiagnosticViewModel[];
  onSelectPlayer: (playerId: string) => void;
}

function DiagnosticsTable({ diagnostics, onSelectPlayer }: DiagnosticsTableProps) {
  const showContext = diagnostics.some((diagnostic) => diagnostic.context);

  return (
    <div className="atlas-diagnostics-table-wrap">
      <table className="atlas-diagnostics-table">
        <thead>
          <tr>
            <th scope="col">Severity</th>
            <th scope="col">Area</th>
            <th scope="col">Subject</th>
            <th scope="col">Diagnostic</th>
            {showContext ? <th scope="col">Context</th> : null}
          </tr>
        </thead>
        <tbody>
          {diagnostics.map((diagnostic) => (
            <DiagnosticRow
              diagnostic={diagnostic}
              key={diagnostic.id}
              onSelectPlayer={onSelectPlayer}
              showContext={showContext}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface DiagnosticRowProps {
  diagnostic: DiagnosticViewModel;
  onSelectPlayer: (playerId: string) => void;
  showContext: boolean;
}

function DiagnosticRow({ diagnostic, onSelectPlayer, showContext }: DiagnosticRowProps) {
  const playerId = diagnostic.subject?.type === "player" ? diagnostic.subject.id : undefined;
  const canNavigateToPlayer = playerId !== undefined;
  const contextCountry = usePlayerCountry(diagnostic.subject?.id);
  const countryName = diagnostic.subject?.countryName ?? contextCountry;

  const hasContextItems = Boolean(diagnostic.contextItems && diagnostic.contextItems.length > 0);

  return (
    <tr>
      <td>
        <span className={`atlas-diagnostics-severity is-${diagnostic.severity}`}>
          {severityLabel(diagnostic.severity)}
        </span>
      </td>
      <td>
        <span className="atlas-diagnostics-area">{diagnostic.area}</span>
      </td>
      <td>
        {canNavigateToPlayer ? (
          <PlayerLink
            countryName={countryName}
            playerId={playerId}
            onSelectPlayer={onSelectPlayer}
          >
            {diagnostic.subject?.label ?? "\u2014"}
          </PlayerLink>
        ) : (
          <span className="atlas-diagnostics-subject">
            {countryName ? <CountryNameFlag countryName={countryName} /> : null}
            <span>{diagnostic.subject?.label ?? "—"}</span>
          </span>
        )}
      </td>
      <td className="atlas-diagnostics-message">{diagnostic.message}</td>
      {showContext ? (
        <td className="atlas-diagnostics-context">
          {hasContextItems ? (
            <div className="atlas-diagnostics-context-chips">
              {diagnostic.contextItems!.map((item, index) => (
                <span className="atlas-diagnostics-context-chip" key={index}>
                  <span className="atlas-diagnostics-context-chip__label">{item.label}:</span>
                  <span className="atlas-diagnostics-context-chip__value">{item.value}</span>
                </span>
              ))}
            </div>
          ) : (
            diagnostic.context ?? "—"
          )}
        </td>
      ) : null}
    </tr>
  );
}

interface DiagnosticsMessageProps {
  children: ReactNode;
  tone?: "clear";
}

function DiagnosticsMessage({ children, tone }: DiagnosticsMessageProps) {
  return <p className={`atlas-diagnostics-message-state${tone ? ` is-${tone}` : ""}`}>{children}</p>;
}

function severityLabel(severity: Severity): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}
