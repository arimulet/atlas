"use client";

import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { CheckCircle2, Info, Search, Sliders } from "lucide-react";
import { formatMoney } from "@/app/formatters";
import { formatSokkerSkill, skillLevelLabelEn } from "@/app/view-models/skill-level-label";
import { DevelopmentResults } from "./DevelopmentResults";
import { PositionPresets } from "./PositionPresets";
import { PositionBadge } from "@/components/PositionBadge";
import { inferPositionFromSkills, type SkillKey } from "@atlas/domain";
import { MAX_SKILL_LEVEL } from "../../domain/training/constants";
import type { FinancialStrategyState } from "@/app/features/financialStrategy/useFinancialStrategy";

const SOKKER_SKILL_COLUMNS = [
  [
    { key: "stamina", label: "stamina" },
    { key: "pace", label: "pace" },
    { key: "technique", label: "technique" },
    { key: "passing", label: "passing" }
  ],
  [
    { key: "keeper", label: "keeper" },
    { key: "defender", label: "defender" },
    { key: "playmaker", label: "playmaker" },
    { key: "striker", label: "striker" }
  ]
] as const;

const MANUAL_SKILL_COLUMNS = [
  [
    { label: "Pace", key: "pace" },
    { label: "Technique", key: "technique" },
    { label: "Passing", key: "passing" }
  ],
  [
    { label: "Keeper", key: "keeper" },
    { label: "Defending", key: "defender" },
    { label: "Playmaking", key: "playmaker" },
    { label: "Scoring", key: "striker" }
  ]
] as const;

const POSITION_SKILLS: readonly SkillKey[] = ["keeper", "defender", "playmaker", "striker"];

function Section({
  title,
  children,
  className = ""
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const id = `${title.toLowerCase().replaceAll(" ", "-")}-title`;
  return (
    <section className={`atlas-finances-panel ${className}`} aria-labelledby={id}>
      <h2 className="atlas-finances-panel__title atlas-section-title" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function InvestmentSimulator({
  financialStrategy,
  currency
}: {
  financialStrategy: FinancialStrategyState;
  currency: string | null;
}) {
  const [tab, setTab] = useState<"id" | "manual">("id");
  const [playerIdInput, setPlayerIdInput] = useState("");
  const [isSearchingPlayer, setIsSearchingPlayer] = useState(false);
  const [loadedPlayer, setLoadedPlayer] = useState<{
    playerId: number;
    name: string;
    countryName: string | null;
    age: number | null;
    position: string | null;
    skills: Record<string, number>;
    wage: number | null;
    wageCurrency: string | null;
    marketValue: number | null;
    marketValueCurrency: string | null;
  } | null>(null);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);

  const [simulationError, setSimulationError] = useState<string | null>(null);
  const inputRevision = useRef(0);

  const discardSimulation = () => {
    inputRevision.current += 1;
    setSimulationError(null);
    financialStrategy.clearAcquisitionResult();
  };

  const handleTabChange = (nextTab: "id" | "manual") => {
    if (nextTab === tab) return;
    discardSimulation();
    setTab(nextTab);
  };

  // Manual Form fields
  const [age, setAge] = useState("18");
  const [skills, setSkills] = useState<Record<string, number>>({
    pace: 8,
    technique: 8,
    passing: 8,
    keeper: 1,
    defender: 8,
    playmaker: 8,
    striker: 8
  });

  const [excludedSkills, setExcludedSkills] = useState<readonly SkillKey[]>([]);

  const calculatedPosition = inferPositionFromSkills(skills, excludedSkills);
  const hasPositionSkill = POSITION_SKILLS.some((skill) => !excludedSkills.includes(skill));

  const handleSearchPlayer = async () => {
    const id = Number(playerIdInput);
    if (!Number.isInteger(id) || id <= 0) return;
    discardSimulation();
    setIsSearchingPlayer(true);
    setLookupMessage(null);
    try {
      const res = await financialStrategy.lookupPlayer(id);
      if (res.found && res.player) {
        setLoadedPlayer(res.player);
        setLookupMessage(`Player loaded from Sokker: ${res.player.name}`);
      } else {
        setLoadedPlayer(null);
        setLookupMessage(res.message || "Player not found in Sokker.");
      }
    } catch (error) {
      setLoadedPlayer(null);
      setLookupMessage(error instanceof Error ? error.message : "Error querying Sokker.");
    } finally {
      setIsSearchingPlayer(false);
    }
  };

  const handleSkillChange = (key: string, value: string) => {
    const num = Math.max(0, Math.min(MAX_SKILL_LEVEL, Number(value) || 0));
    discardSimulation();
    setSkills((prev) => ({ ...prev, [key]: num }));
  };

  const handleSkillToggle = (key: SkillKey) => {
    discardSimulation();
    setExcludedSkills((prev) =>
      prev.includes(key) ? prev.filter((skill) => skill !== key) : [...prev, key]
    );
  };

  const handlePresetChange = (nextExcludedSkills: readonly SkillKey[]) => {
    discardSimulation();
    setExcludedSkills(nextExcludedSkills);
  };

  const runSimulation = async (
    input: Parameters<FinancialStrategyState["simulateAcquisition"]>[0]
  ) => {
    discardSimulation();
    const revision = inputRevision.current;
    try {
      await financialStrategy.simulateAcquisition(input);
    } catch {
      if (revision === inputRevision.current) {
        setSimulationError("Unable to run the simulation. Please try again.");
      }
    }
  };

  const handleSimulate = async () => {
    if (tab === "id") {
      const id = Number(playerIdInput);
      if (!Number.isFinite(id) || id <= 0) return;

      const player = loadedPlayer;
      if (!player || player.playerId !== id) return;

      await runSimulation({
        playerId: id,
        name: player?.name,
        age: player?.age ?? null,
        position: player?.position ?? null,
        skills: player?.skills ?? {},
        weeklyWage: player?.wage ?? null,
        weeklyWageCurrency: player?.wageCurrency ?? null
      });
    } else {
      await runSimulation({
        position: calculatedPosition,
        age: Number(age) || 18,
        skills,
        excludedSkills
      });
    }
  };

  const result = financialStrategy.acquisitionResult;

  return (
    <Section
      title="Acquisition & Investment Simulator"
      className="atlas-finances-simulator-section"
    >
      <div className="atlas-finances-simulator-tabs">
        <button
          type="button"
          className={`atlas-finances-simulator-tab${tab === "id" ? " is-active" : ""}`}
          onClick={() => handleTabChange("id")}
        >
          <Search size={14} /> Search by Player ID
        </button>
        <button
          type="button"
          className={`atlas-finances-simulator-tab${tab === "manual" ? " is-active" : ""}`}
          onClick={() => handleTabChange("manual")}
        >
          <Sliders size={14} /> Manual Skill Entry
        </button>
      </div>

      <div className="atlas-finances-simulator-card">
        {tab === "id" ? (
          <div className="atlas-finances-simulator-id-mode">
            <div className="atlas-finances-simulator-row">
              <label>
                <span>Player ID (Sokker)</span>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 345678"
                    value={playerIdInput}
                    onChange={(e) => { discardSimulation(); setPlayerIdInput(e.target.value); setLoadedPlayer(null); setLookupMessage(null); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSearchPlayer();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleSearchPlayer}
                    disabled={isSearchingPlayer || !playerIdInput}
                  >
                    {isSearchingPlayer ? "Searching..." : "Lookup"}
                  </button>
                </div>
              </label>
            </div>


            {lookupMessage ? (
              <p
                className={`atlas-finances-simulator-lookup-msg${
                  loadedPlayer ? " is-success" : " is-note"
                }`}
              >
                {loadedPlayer ? <CheckCircle2 size={14} /> : <Info size={14} />} {lookupMessage}
              </p>
            ) : null}

            {loadedPlayer ? (
              <div className="atlas-finances-simulator-loaded-card">
                <div className="atlas-finances-simulator-loaded-header">
                  <div className="atlas-finances-simulator-loaded-identity">
                    <strong className="atlas-finances-simulator-loaded-name">
                      {loadedPlayer.name}
                    </strong>
                    <span className="atlas-finances-simulator-loaded-age">
                      {loadedPlayer.age ? `${loadedPlayer.age} y/o` : "Age n/a"}
                    </span>
                    {loadedPlayer.position ? (
                      <PositionBadge position={loadedPlayer.position} size="sm" />
                    ) : null}
                  </div>
                  <div className="atlas-finances-simulator-loaded-meta">
                    <span>
                        Wage:{" "}
                        {formatMoney(loadedPlayer.wage === null ? null : {
                          amount: loadedPlayer.wage,
                          currency: loadedPlayer.wageCurrency || currency,
                          isComplete: true
                        })}
                        {loadedPlayer.wage === null ? "" : "/wk"}
                      </span>
                      <span>
                        Value:{" "}
                        {formatMoney(loadedPlayer.marketValue === null ? null : {
                          amount: loadedPlayer.marketValue,
                          currency: loadedPlayer.marketValueCurrency || currency,
                          isComplete: true
                        })}
                      </span>
                  </div>
                </div>

                <div className="atlas-finances-simulator-sokker-grid">
                  {SOKKER_SKILL_COLUMNS.map((col, colIdx) => (
                    <div className="atlas-finances-simulator-sokker-col" key={colIdx}>
                      {col.map((s) => {
                        const val = loadedPlayer.skills[s.key] ?? 0;
                        return (
                          <div className="atlas-finances-simulator-sokker-row" key={s.key}>
                            <span className="atlas-finances-simulator-sokker-label">
                              {s.label}:
                            </span>
                            <span className="atlas-finances-simulator-sokker-val">
                              {formatSokkerSkill(val)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="atlas-finances-simulator-submit-row">
              <button
                type="button"
                className="atlas-finances-simulator-submit-btn"
                onClick={handleSimulate}
                disabled={financialStrategy.isSimulatingAcquisition || !loadedPlayer || loadedPlayer.playerId !== Number(playerIdInput)}
              >
                {financialStrategy.isSimulatingAcquisition
                  ? "Simulating impact..."
                  : "Simulate Acquisition & Impact"}
              </button>
            </div>
          </div>
        ) : (
          <div className="atlas-finances-simulator-manual-mode">
            <div className="atlas-finances-simulator-manual-skills-col">
              <PositionPresets excludedSkills={excludedSkills} onChange={handlePresetChange} />
              <span className="atlas-finances-simulator-skills-title">Skills (0 to 18). Uncheck a skill to leave it out of the comparison.</span>
              <div className="atlas-finances-simulator-skills-columns">
                {MANUAL_SKILL_COLUMNS.map((col, colIdx) => (
                  <dl key={colIdx} className="atlas-finances-simulator-skills-list">
                    {colIdx === 0 ? (
                      <div className="atlas-finances-simulator-skill-row">
                        <dt className="atlas-finances-simulator-skill-name">
                          <label htmlFor="simulator-manual-age">Age</label>
                        </dt>
                        <dd className="atlas-finances-simulator-skill-control">
                          <input
                            id="simulator-manual-age"
                            type="number"
                            min="15"
                            max="40"
                            value={age}
                            onChange={(e) => {
                              discardSimulation();
                              setAge(e.target.value);
                            }}
                            placeholder="18"
                            className="atlas-finances-simulator-skill-number-input"
                          />
                          <span className="atlas-finances-simulator-skill-level-label">years</span>
                        </dd>
                      </div>
                    ) : null}
                    {col.map(({ label, key }) => {
                      const val = skills[key] ?? 0;
                      const levelLabel = skillLevelLabelEn(val) ?? "tragic";
                      const isExcluded = excludedSkills.includes(key);
                      return (
                        <div
                          key={key}
                          className={`atlas-finances-simulator-skill-row${isExcluded ? " is-excluded" : ""}`}
                        >
                          <dt className="atlas-finances-simulator-skill-name">
                            <label>
                              <input
                                type="checkbox"
                                checked={!isExcluded}
                                onChange={() => handleSkillToggle(key)}
                              />
                              {label}
                            </label>
                          </dt>
                          <dd className="atlas-finances-simulator-skill-control">
                            <input
                              type="number"
                              aria-label={`${label} level`}
                              disabled={isExcluded}
                              min="0"
                              max={MAX_SKILL_LEVEL}
                              value={val}
                              onChange={(e) => handleSkillChange(key, e.target.value)}
                              className="atlas-finances-simulator-skill-number-input"
                            />
                            <span className="atlas-finances-simulator-skill-level-label">
                              ({levelLabel})
                            </span>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                ))}
              </div>
            </div>

            {hasPositionSkill ? null : (
              <p className="atlas-finances-simulator-lookup-msg is-note" role="alert">
                <Info size={14} /> Keep at least one of keeper, defending, playmaking or scoring
                checked.
              </p>
            )}

            <div className="atlas-finances-simulator-submit-row">
              <button
                type="button"
                className="atlas-finances-simulator-submit-btn"
                onClick={handleSimulate}
                disabled={financialStrategy.isSimulatingAcquisition || !hasPositionSkill}
              >
                {financialStrategy.isSimulatingAcquisition
                  ? "Simulating impact..."
                  : "Simulate Acquisition & Impact"}
              </button>
            </div>
          </div>
        )}
      </div>

      {simulationError ? (
        <p className="atlas-finances-panel__message is-error" role="alert">
          {simulationError}
        </p>
      ) : null}

      {result ? (
        <div className="atlas-finances-simulator-results">
          <DevelopmentResults
            result={result}
            countryName={tab === "id" ? (loadedPlayer?.countryName ?? null) : null}
            currentGameWeek={financialStrategy.currentGameWeek}
            onRecalculateTargets={financialStrategy.recalculateAcquisitionTargets}
            isRecalculating={financialStrategy.isSimulatingAcquisition}
          />
        </div>
      ) : (
        <p className="atlas-finances-panel__note">
          Multidimensional acquisition simulation: evaluates cash reserves, weekly payroll, squad
          depth deficits, training slots, and future resale value without modifying real club data.
        </p>
      )}
    </Section>
  );
}
