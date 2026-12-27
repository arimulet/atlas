import {
  MongoClubRepository,
  MongoSnapshotRepository,
  MongoPlayerRepository,
  MongoTrainingWeekRepository,
  type PersistedClub,
  type PersistedPlayer,
  type PersistedSnapshot,
  type PersistedPlayerSnapshot,
  type PersistedPlayerDevelopmentOverride,
  type PersistedPlayerTrainingWeek,
  type PersistedSquadRoleAssignment,
  type SaveSquadRoleAssignmentInput,
  findFinalMarketTransfersUpToDate,
  MongoCountryRepository
} from "@atlas/database";
import { invalidateYouthDecisionPlanningCache } from "../youthDecisionEngine/index.js";
import { invalidateTrainingCache } from "../training/cache.js";
import {
  assessSquad,
  assessSquadRole,
  analyzeSquadDepth,
  generateSquadPlanningRecommendations,
  generatePlayerTrainingPath,
  PlayerDevelopmentPlanner,
  projectDevelopment,
  buildWeeklyTrainingReport,
  estimateTalentFromTrainingHistory,
  estimateHistoricalSkillProgress,
  calculateProjectedWeeklyTrainingPoints,
  calculateRequiredTrainingPoints,
  calculateGameWeek,
  getSokkerSeason,
  meetsCoreSkillStandard,
  NEUTRAL_HISTORICAL_TALENT,
  resolveProjectionTalent,
  normalizeSeasonWeek,
  resolveTransferGameWeek,
  type DevelopmentCurrentSkillProgress,
  type DevelopmentTrainingCalendar,
  type DevelopmentPlayer,
  type PlayerDevelopmentTargetOverride,
  type SquadPlayerContext,
  type SquadRoleAssignment,
  type SquadDepthAnalysis,
  type SquadDepthPlayer,
  type SquadPlanningRecommendations,
  type TrainingHistory
} from "@atlas/domain";
import {
  calibratePlayerMarketValue,
  compareAdvancedAndFormationMarketValue,
  PLAYER_MARKET_VALUE_COMPARISON_HORIZON_WEEKS,
  projectPlayerMarketValue,
  type PlayerMarketValuePlayerInput
} from "@atlas/domain";
import { createTrainingWeek, type PlayerSkills, type PlayerSkillsChange } from "@atlas/domain";
import type { ClubId } from "../types.js";
import { invalidateFinancialAssessmentCache } from "../financialStrategy/cache-version.js";
import {
  measureActionQueue,
  measureActionQueueSync,
  recordActionQueueCache,
  recordActionQueueCount
} from "../action-queue-timing.js";
import {
  formationForTrainingPosition,
  planSquadSharedTraining,
  type PlayerSharedTraining
} from "./shared-training.js";
import type { SquadAssessmentData } from "./types.js";

export type {
  PlayerLifecycleStage,
  ProfileDepthAssessment,
  ProfileDepthSnapshot,
  ProfileDependencyRisk,
  ProfileSuccessionAssessment,
  ProfileDepthStatus,
  SquadDepthAnalysisConfig,
  SquadDepthAnalysisInput,
  SquadDepthAnalysisOptions,
  SquadDepthReason,
  SquadPlanningHorizon,
  SquadPlanningCandidate,
  SquadPlanningConflict,
  SquadPlanningReason,
  SquadPlanningRecommendation,
  SquadPlanningRecommendationConfig,
  SquadPlanningRecommendationPriority,
  SquadPlanningRecommendationType,
  SquadPlanningRecommendationsInput,
  SquadNeed,
  SquadProfileRequirement,
  SuccessionCandidate,
  SuccessionCoverageStatus,
  SuccessionReadiness,
  SquadAssessment,
  SquadContributionMetrics,
  SquadPlayerAssessment,
  SquadPlayerContext,
  SquadPlanningConfig,
  SquadRole,
  SquadRoleAssignment,
  SquadRoleReason
} from "@atlas/domain";
export type { SquadDepthAnalysis } from "@atlas/domain";
export type { SquadPlanningRecommendations } from "@atlas/domain";

const clubRepository = new MongoClubRepository();
const snapshotRepository = new MongoSnapshotRepository();
const trainingWeekRepository = new MongoTrainingWeekRepository();
const playerRepository = new MongoPlayerRepository();

export interface SquadAssessmentOptions {
  club?: PersistedClub;
  snapshots?: PersistedSnapshot[];
  trainingWeeks?: PersistedPlayerTrainingWeek[];
  persistedPlayers?: PersistedPlayer[];
  playerId?: number;
  includeMarketValues?: boolean;
  marketPlayerMaxAge?: number;
  includeMarketComparisons?: boolean;
  trainingHistories?: Map<number, TrainingHistory>;
}

const inFlightSquadAssessments = new Map<string, Promise<SquadAssessmentData>>();
const squadAssessmentCache = new Map<string, { data: SquadAssessmentData; timestamp: number }>();
const SQUAD_ASSESSMENT_CACHE_TTL_MS = 60 * 1000;

export async function getPlayerPlanningRole(clubId: ClubId, playerId: number) {
  const club = await clubRepository.findById(clubId.toString());
  if (!club) throw new Error(`Club not found: ${clubId}`);
  const [snapshot, weeks, developmentOverrides, assignment] = await Promise.all([
    snapshotRepository.findLatestByClub(club.clubId),
    trainingWeekRepository.listByClub(club.clubId),
    playerRepository.listDevelopmentOverrides(club.clubId),
    playerRepository.findSquadRole({ clubId: club.clubId, playerId })
  ]);
  const player = snapshot?.players.find((item) => item.playerId === playerId);
  if (!snapshot || !player) return null;
  const histories = buildTrainingHistories(weeks);
  const overrides = new Map(developmentOverrides.map((item) => [item.playerId, item]));
  const snapshotGameWeek = resolveEffectiveSnapshotGameWeek(snapshot);
  const sharedTraining = planSquadSharedTraining({
    players: snapshot.players,
    histories,
    overrides,
    snapshotGameWeek
  });
  return assessSquadRole(
    buildPlayerContext(
      player,
      histories.get(playerId) ?? null,
      overrides.get(playerId) ?? null,
      assignment,
      snapshotGameWeek,
      snapshot.snapshotDate,
      sharedTraining.get(playerId) ?? null
    )
  );
}

export function invalidateSquadAssessmentCache(clubId?: ClubId): void {
  invalidateFinancialAssessmentCache(clubId);
  if (clubId !== undefined) {
    squadAssessmentCache.delete(String(clubId));
  }
  squadAssessmentCache.clear();
  inFlightSquadAssessments.clear();
}

export async function getSquadAssessment(
  clubId: ClubId,
  options?: SquadAssessmentOptions
): Promise<SquadAssessmentData> {
  const includeMarketValues = options?.includeMarketValues !== false;
  const baseCacheKey =
    options?.playerId === undefined ? String(clubId) : `${clubId}:${options.playerId}`;
  const cacheKey = includeMarketValues ? baseCacheKey : `${baseCacheKey}:no-market`;
  const now = Date.now();
  const hasCustomOptions = Boolean(
    options?.snapshots ||
    options?.trainingWeeks ||
    options?.trainingHistories ||
    options?.persistedPlayers ||
    options?.marketPlayerMaxAge !== undefined ||
    options?.includeMarketComparisons === false
  );

  if (!hasCustomOptions) {
    const cached = squadAssessmentCache.get(cacheKey);
    if (cached && now - cached.timestamp < SQUAD_ASSESSMENT_CACHE_TTL_MS) {
      recordActionQueueCache("squad", "hit");
      return cached.data;
    }

    const inFlight = inFlightSquadAssessments.get(cacheKey);
    if (inFlight) {
      recordActionQueueCache("squad", "inflight");
      return inFlight;
    }
  }

  recordActionQueueCache("squad", "miss");
  const computePromise = measureActionQueue("squad_compute", () =>
    computeSquadAssessment(clubId, options)
  )
    .then((result) => {
      if (!hasCustomOptions && inFlightSquadAssessments.get(cacheKey) === computePromise) {
        squadAssessmentCache.set(cacheKey, { data: result, timestamp: Date.now() });
      }
      return result;
    })
    .finally(() => {
      if (!hasCustomOptions && inFlightSquadAssessments.get(cacheKey) === computePromise) {
        inFlightSquadAssessments.delete(cacheKey);
      }
    });

  if (!hasCustomOptions) {
    inFlightSquadAssessments.set(cacheKey, computePromise);
  }

  return computePromise;
}

async function computeSquadAssessment(
  clubId: ClubId,
  options?: SquadAssessmentOptions
): Promise<SquadAssessmentData> {
  const club =
    options?.club ??
    (await measureActionQueue("squad_club", () => clubRepository.findById(clubId.toString())));
  if (!club) throw new Error(`Club not found: ${clubId}`);

  const countryRepo = new MongoCountryRepository();

  const [latestSnapshot, trainingWeeks, assignments, rawOverrides, allCountries, rawTransfers] =
    await Promise.all([
      options?.snapshots
        ? Promise.resolve(options.snapshots.at(-1) ?? null)
        : options?.playerId === undefined
          ? measureActionQueue("squad_snapshot", () =>
              snapshotRepository.findLatestByClub(club.clubId)
            )
          : // One player also needs the squad that shares its training blocks.
            snapshotRepository.findLatestByClub(club.clubId),
      options?.trainingWeeks ??
        measureActionQueue("training_weeks", () => trainingWeekRepository.listByClub(club.clubId)),
      options?.persistedPlayers
        ? Promise.resolve(
            options.persistedPlayers
              .filter(
                (player): player is PersistedPlayer & { role: NonNullable<PersistedPlayer["role"]> } =>
                  Boolean(player.role) &&
                  (options.playerId === undefined || player.playerId === options.playerId)
              )
              .map((player) => ({
                id: player.id,
                playerId: player.playerId,
                clubId: player.clubId,
                role: player.role,
                source: "manual" as const
              }))
          )
        : options?.playerId === undefined
          ? playerRepository.listSquadRoles(club.clubId)
          : playerRepository
              .findSquadRole({ clubId: club.clubId, playerId: options.playerId })
              .then((role) => (role ? [role] : [])),
      options?.persistedPlayers
        ? Promise.resolve(
            options.persistedPlayers
              .filter(
                (
                  player
                ): player is PersistedPlayer & {
                  development: NonNullable<PersistedPlayer["development"]>;
                } =>
                  Boolean(player.development)
              )
              .map((player) => ({
                id: player.id,
                playerId: player.playerId,
                clubId: player.clubId,
                profile: player.development.profile,
                objective: player.development.objective ?? "sportive",
                targetLevels: player.development.targetLevels
              }))
          )
        : playerRepository.listDevelopmentOverrides(club.clubId),
      options?.includeMarketValues === false ? Promise.resolve([]) : countryRepo.getAll(),
      options?.includeMarketValues === false
        ? Promise.resolve([])
        : measureActionQueue("market_transfers", () => findFinalMarketTransfersUpToDate(new Date()))
    ]);
  recordActionQueueCount("trainingWeeks", trainingWeeks.length);
  recordActionQueueCount("transfers", rawTransfers.length);
  const latest = latestSnapshot;
  recordActionQueueCount("players", latest?.players.length ?? 0);
  if (!latest) {
    return {
      players: [],
      summary: { core: 0, developing: 0, prospect: 0, rotation: 0, depth: 0, transition: 0 },
      manualAssignments: assignments.map(mapAssignment),
      currentGameWeek: null,
      depthPlayers: []
    };
  }

  const histories = options?.trainingHistories ?? buildTrainingHistories(trainingWeeks);
  const assignmentsByPlayer = new Map(
    assignments.map((assignment) => [assignment.playerId, assignment])
  );
  const overrides = new Map(rawOverrides.map((override) => [override.playerId, override]));
  const effectiveGameWeek = resolveEffectiveSnapshotGameWeek(latest);
  const sharedTraining = planSquadSharedTraining({
    players: latest.players,
    histories,
    overrides,
    snapshotGameWeek: effectiveGameWeek
  });
  const contexts = latest.players
    .filter((player) => options?.playerId === undefined || player.playerId === options.playerId)
    .map((player) =>
      buildPlayerContext(
        player,
        histories.get(player.playerId) ?? null,
        overrides.get(player.playerId) ?? null,
        assignmentsByPlayer.get(player.playerId) ?? null,
        effectiveGameWeek,
        latest.snapshotDate,
        sharedTraining.get(player.playerId) ?? null
      )
    );

  const clubCountry = allCountries.find(
    (c) => c.currencyName === club.currency || c.countryId === club.country
  );
  const currencyRate = clubCountry?.currencyRate ?? 1;
  const currencyName = clubCountry?.currencyName ?? club.currency;

  const mappedTransfers = rawTransfers.map((t) =>
    mapMarketTransferToRecord(t, currencyName, currencyRate)
  );

  const assessment = assessSquad(contexts);
  const contextByPlayer = new Map(contexts.map((context) => [context.playerId, context]));
  const marketPlayerMaxAge = options?.marketPlayerMaxAge;
  const marketContexts =
    options?.includeMarketValues === false
      ? []
      : marketPlayerMaxAge === undefined
        ? contexts
        : contexts.filter((context) => context.age !== null && context.age <= marketPlayerMaxAge);
  const marketValues = measureActionQueueSync("market_values", () =>
    createMarketValues(
      marketContexts,
      mappedTransfers,
      effectiveGameWeek,
      options?.includeMarketComparisons !== false
    )
  );
  const depthPlayers: SquadDepthPlayer[] = assessment.players.map((playerAssessment) => {
    const context = contextByPlayer.get(playerAssessment.playerId);
    const marketValue = marketValues.get(playerAssessment.playerId);
    return {
      ...playerAssessment,
      skills: context?.skills ?? {},
      playerName: context?.playerName ?? `Player ${playerAssessment.playerId}`,
      countryName: context?.countryName ?? null,
      age: context?.age ?? null,
      sokkerValue: context?.sokkerValue ?? null,
      developmentPlan: context?.developmentPlan ?? null,
      configuredDevelopmentObjective: overrides.has(playerAssessment.playerId)
        ? (overrides.get(playerAssessment.playerId)?.objective ?? "sportive")
        : null,
      trainingPath: context?.trainingPath ?? null,
      developmentTarget: context?.developmentTarget ?? null,
      projection: context?.projection ?? null,
      formation: context?.formation ?? null,
      marketValue: marketValue?.current ?? null,
      marketProjection: marketValue?.projection ?? null,
      marketFormationContinuation: marketValue?.formationContinuation ?? null,
      marketTrainingComparison: marketValue?.trainingComparison
        ? { difference: marketValue.trainingComparison.difference }
        : null,
      training: context?.training ?? null,
      trainingHistory: null
    };
  });

  return {
    ...assessment,
    manualAssignments: assignments.map(mapAssignment),
    currentGameWeek: effectiveGameWeek,
    depthPlayers
  };
}

export function resolveEffectiveSnapshotGameWeek(snapshot: {
  gameWeek: number | null;
  week?: number | null;
}): number | null {
  if (snapshot.gameWeek === null) return null;
  if (typeof snapshot.week !== "number") return snapshot.gameWeek;

  try {
    const baseSeason = getSokkerSeason(snapshot.gameWeek);
    const baseWeek = normalizeSeasonWeek(snapshot.gameWeek);
    if (baseWeek === snapshot.week) return snapshot.gameWeek;

    if (snapshot.week < baseWeek) {
      const seasonDelta = 1 + Math.floor((baseWeek - snapshot.week) / 13);
      return calculateGameWeek(baseSeason + seasonDelta, snapshot.week);
    }

    return calculateGameWeek(baseSeason, snapshot.week);
  } catch {
    return snapshot.gameWeek;
  }
}

export async function getSquadDepthAnalysis(clubId: ClubId): Promise<SquadDepthAnalysis> {
  const assessment = await getSquadAssessment(clubId);
  return analyzeSquadDepth(assessment.depthPlayers, {
    currentGameWeek: assessment.currentGameWeek
  });
}

export interface SquadPlanningBundleData {
  assessment: SquadAssessmentData;
  depth: SquadDepthAnalysis;
  recommendations: SquadPlanningRecommendations;
}

export async function getSquadPlanningBundle(clubId: ClubId): Promise<SquadPlanningBundleData> {
  const assessment = await getSquadAssessment(clubId);
  const depth = measureActionQueueSync("squad_depth", () =>
    analyzeSquadDepth(assessment.depthPlayers, {
      currentGameWeek: assessment.currentGameWeek
    })
  );
  const recommendations = measureActionQueueSync("squad_recommendations", () =>
    generateSquadPlanningRecommendations({
      depthAnalysis: depth,
      players: assessment.depthPlayers
    })
  );
  return { assessment, depth, recommendations };
}

export async function getSquadPlanningRecommendations(
  clubId: ClubId
): Promise<SquadPlanningRecommendations> {
  const assessment = await getSquadAssessment(clubId);
  const depthAnalysis = analyzeSquadDepth(assessment.depthPlayers, {
    currentGameWeek: assessment.currentGameWeek
  });
  return generateSquadPlanningRecommendations({
    depthAnalysis,
    players: assessment.depthPlayers
  });
}

export async function getSquadRoleAssignment(input: {
  playerId: number;
  clubId: ClubId;
}): Promise<PersistedSquadRoleAssignment | null> {
  return playerRepository.findSquadRole({
    ...input,
    clubId: await resolveNumericClubId(input.clubId)
  });
}

export async function saveSquadRoleAssignment(
  input: Omit<SaveSquadRoleAssignmentInput, "clubId"> & { clubId: ClubId }
): Promise<PersistedSquadRoleAssignment> {
  const numericClubId = await resolveNumericClubId(input.clubId);
  invalidateSquadAssessmentCache(input.clubId);
  invalidateYouthDecisionPlanningCache(input.clubId);
  invalidateTrainingCache(input.clubId);
  invalidateTrainingCache(numericClubId);
  const result = await playerRepository.saveSquadRole({
    ...input,
    clubId: numericClubId
  });
  invalidateTrainingCache();
  return result;
}

export async function resetSquadRoleAssignment(input: {
  playerId: number;
  clubId: ClubId;
}): Promise<void> {
  const numericClubId = await resolveNumericClubId(input.clubId);
  invalidateSquadAssessmentCache(input.clubId);
  invalidateYouthDecisionPlanningCache(input.clubId);
  invalidateTrainingCache(input.clubId);
  invalidateTrainingCache(numericClubId);
  await playerRepository.deleteSquadRole({
    ...input,
    clubId: numericClubId
  });
  invalidateTrainingCache();
}

async function resolveNumericClubId(clubId: ClubId): Promise<number> {
  const numericClubId = Number(clubId);
  if (Number.isInteger(numericClubId) && numericClubId > 0) {
    return numericClubId;
  }

  const club = await clubRepository.findById(String(clubId));
  if (!club) {
    throw new Error(`Club not found: ${clubId}`);
  }

  return club.clubId;
}

function buildPlayerContext(
  player: PersistedPlayerSnapshot,
  history: TrainingHistory | null,
  developmentOverride: PersistedPlayerDevelopmentOverride | null,
  assignment: PersistedSquadRoleAssignment | null,
  currentGameWeek: number | null,
  currentDate: Date,
  playerSharedTraining: PlayerSharedTraining | null
): SquadPlayerContext {
  const developmentPlayer: DevelopmentPlayer = {
    playerId: player.playerId,
    skills: player.skills,
    age: player.age,
    formation: formationForTrainingPosition(player.training.position),
    observedPosition: player.observedPosition
  };
  const override: PlayerDevelopmentTargetOverride = {
    profile: developmentOverride?.profile,
    objective: developmentOverride?.objective,
    targetLevels:
      developmentOverride?.targetLevels && Object.keys(developmentOverride.targetLevels).length > 0
        ? developmentOverride.targetLevels
        : undefined
  };
  const plan = buildPlan(developmentPlayer, override);
  const talent = history ? estimateTalentFromTrainingHistory(history) : null;
  // Points use the neutral session. Talent only changes the cost, otherwise both effects cancel.
  const projectionTalent = resolveProjectionTalent(talent);
  const validLatestTraining = history?.weeks
    .slice()
    .reverse()
    .find(
      (w) =>
        (currentGameWeek === null || w.week <= currentGameWeek) &&
        w.kind !== "missing" &&
        typeof w.intensity === "number" &&
        w.intensity > 0
    );
  const latestTraining = validLatestTraining ?? history?.weeks.at(-1);
  const currentTrainingProgress = estimateCurrentTrainingProgress(
    history,
    player.age,
    projectionTalent,
    currentGameWeek
  );
  const intensity =
    latestTraining?.intensity && latestTraining.intensity > 0 ? latestTraining.intensity : 100;
  const referenceWeeklyPoints = calculateProjectedWeeklyTrainingPoints({
    talent: NEUTRAL_HISTORICAL_TALENT,
    intensity,
    trainingKind: "advanced"
  });
  const historicalProgress =
    currentGameWeek === null
      ? {}
      : estimateHistoricalSkillProgress({
          history,
          currentGameWeek,
          allowKeeperResidual: developmentPlayer.formation === "GK",
          weeklyDirectPoints: (week) =>
            calculateProjectedWeeklyTrainingPoints({
              talent: NEUTRAL_HISTORICAL_TALENT,
              intensity: week.intensity,
              trainingKind: week.kind === "advanced" ? "advanced" : "formation"
            }),
          weeklyReferencePoints: (week) =>
            calculateProjectedWeeklyTrainingPoints({
              talent: NEUTRAL_HISTORICAL_TALENT,
              intensity: week.intensity,
              trainingKind: "advanced"
            })
        });
  const sharedTraining: SquadPlayerContext["sharedTraining"] =
    playerSharedTraining && playerSharedTraining.sessions.length > 0
      ? {
          sharedSessions: playerSharedTraining.sessions,
          calendar: playerSharedTraining.calendar,
          ...(playerSharedTraining.formationFromAge === null
            ? {}
            : {
                formationFromAge: {
                  age: playerSharedTraining.formationFromAge,
                  weeklyPoints: calculateProjectedWeeklyTrainingPoints({
                    talent: NEUTRAL_HISTORICAL_TALENT,
                    intensity,
                    trainingKind: "formation"
                  })
                }
              })
        }
      : undefined;
  const trainingPath = generatePlayerTrainingPath({
    player: { ...developmentPlayer, age: player.age ?? 16 },
    target: plan.target,
    developmentGap: plan.gap,
    talent: projectionTalent,
    trainingHistory: history ? [history] : undefined,
    expectedWeeklyTrainingPoints: calculateProjectedWeeklyTrainingPoints({
      talent: NEUTRAL_HISTORICAL_TALENT,
      intensity,
      trainingKind: player.training.advanced ? "advanced" : "formation"
    }),
    residualTraining: { referenceWeeklyPoints, progress: historicalProgress },
    ...sharedTraining
  });
  const projection = buildProjection({
    player,
    developmentPlayer,
    target: plan.target,
    trainingPath,
    talent: projectionTalent,
    latestTraining,
    isAdvancedTraining: player.training.advanced,
    currentTrainingProgress,
    currentGameWeek,
    currentDate,
    sharedTrainingCalendar: sharedTraining?.calendar
  });

  return {
    ...developmentPlayer,
    playerName: player.name,
    countryName: player.countryName ?? null,
    age: player.age,
    sokkerValue: player.value,
    profile: plan.target.profile,
    developmentPlan: plan,
    developmentTarget: plan.target,
    developmentGap: plan.gap,
    trainingPath,
    projection,
    sharedTraining,
    hasDevelopmentPlan: developmentOverride !== null,
    talent,
    trainingHistory: history,
    training: {
      kind: player.training.advanced ? "advanced" : (latestTraining?.kind ?? "formation"),
      intensity: latestTraining?.intensity ?? null,
      skill: mapTrainingSkill(latestTraining?.skill ?? null)
    },
    historyWeeks: history?.weeks.length ?? 0,
    manualRole: assignment ? mapAssignment(assignment) : null
  };
}

function createMarketValues(
  contexts: readonly SquadPlayerContext[],
  transfers: import("@atlas/domain").PlayerTransferRecord[],
  currentGameWeek: number | null = null,
  includeComparisons = true
): Map<number, MarketValueEntry> {
  const values = new Map<number, MarketValueEntry>();

  for (const context of contexts) {
    const player = toMarketValuePlayer(context, currentGameWeek);
    const marketContext = {
      player,
      developmentProfile: context.profile ?? null,
      developmentPlan: context.developmentPlan ?? null,
      talent: context.talent ?? null
    };

    const current = createCurrentMarketValue(marketContext, transfers);
    if (current === null) {
      continue;
    }

    let projection: ReturnType<typeof projectPlayerMarketValue> | null = null;
    try {
      projection =
        context.developmentPlan && context.trainingPath && context.projection
          ? projectPlayerMarketValue({
              player,
              developmentPlan: context.developmentPlan,
              path: context.trainingPath,
              projection: context.projection,
              currentMarketValue: current,
              talent: context.talent ?? null,
              transfers
            })
          : null;
    } catch {
      // A partial market projection must not hide the current player valuation.
    }

    let trainingComparison: ReturnType<typeof compareAdvancedAndFormationMarketValue> | null = null;
    try {
      trainingComparison =
        includeComparisons && context.developmentPlan && context.trainingPath
          ? createMarketTrainingComparison(context, player, current, projection, transfers)
          : null;
    } catch {
      // A comparison is supplementary and must not hide the base valuation or projection.
    }

    let formationContinuation: MarketValueEntry["formationContinuation"] = null;
    if (
      includeComparisons &&
      projection &&
      context.projection?.assumptions.trainingKind === "advanced"
    ) {
      try {
        formationContinuation = createMarketFormationContinuation(
          context,
          player,
          projection,
          current,
          transfers
        );
      } catch {
        // The comparison is optional and must not hide the main trajectory.
      }
    }
    values.set(context.playerId, {
      current,
      projection,
      trainingComparison,
      formationContinuation
    });
  }

  return values;
}

function createCurrentMarketValue(
  context: Parameters<typeof calibratePlayerMarketValue>[0],
  transfers: import("@atlas/domain").PlayerTransferRecord[]
): ReturnType<typeof calibratePlayerMarketValue> | null {
  try {
    return calibratePlayerMarketValue(context, transfers);
  } catch {
    try {
      return calibratePlayerMarketValue(context, []);
    } catch {
      return null;
    }
  }
}

interface MarketValueEntry {
  current: ReturnType<typeof calibratePlayerMarketValue>;
  projection: ReturnType<typeof projectPlayerMarketValue> | null;
  trainingComparison: ReturnType<typeof compareAdvancedAndFormationMarketValue> | null;
  formationContinuation: NonNullable<SquadDepthPlayer["marketFormationContinuation"]> | null;
}

function createMarketFormationContinuation(
  context: SquadPlayerContext,
  player: PlayerMarketValuePlayerInput,
  advanced: NonNullable<MarketValueEntry["projection"]>,
  current: NonNullable<MarketValueEntry["current"]>,
  transfers: import("@atlas/domain").PlayerTransferRecord[]
): MarketValueEntry["formationContinuation"] {
  const plan = context.developmentPlan;
  const projection = context.projection;
  if (!plan || !projection || context.age === null || !context.trainingPath?.residualTraining)
    return null;

  const afterStep = findFormationSwitchStep({
    currentAge: context.age,
    meetsCoreNow: meetsCoreSkillStandard(context, plan.target.profile),
    points: advanced.points.map((point) => ({
      step: point.step,
      age:
        point.gameWeek === null
          ? point.estimatedAge
          : context.age! +
            getSokkerSeason(point.gameWeek) -
            getSokkerSeason(projection.generatedAtGameWeek),
      meetsCore: meetsCoreSkillStandard({ ...context, skills: point.skills }, plan.target.profile)
    }))
  });
  if (afterStep === null) return null;
  const anchor = advanced.points.find((point) => point.step === afterStep);
  const anchorWeeks = afterStep === 0 ? 0 : anchor?.cumulativeTrainingWeeks;
  const anchorValue =
    afterStep === 0 ? current.calibratedValue.expected : anchor?.marketValue?.expected;
  if (anchorWeeks == null || anchorValue == null) return { afterStep, points: [] };
  const switchPoint = { step: afterStep, value: anchorValue };
  const scenario = createScenarioProjection(context, "formation", afterStep);
  if (!scenario) return { afterStep, points: [switchPoint] };
  const simulatedAnchor = scenario.projection.steps.find((step) => step.order === afterStep);
  if (afterStep > 0 && simulatedAnchor?.cumulativeWeeks !== anchorWeeks) {
    return { afterStep, points: [switchPoint] };
  }
  const branch = projectPlayerMarketValue({
    player,
    developmentPlan: plan,
    path: scenario.path,
    projection: scenario.projection,
    currentMarketValue: current,
    talent: context.talent ?? null,
    transfers
  });
  const continuation = branch.points.flatMap((point) =>
    point.step > afterStep && point.cumulativeTrainingWeeks !== null && point.marketValue
      ? [{ step: point.step, value: point.marketValue.expected }]
      : []
  );
  return {
    afterStep,
    points: [switchPoint, ...continuation]
  };
}

export function findFormationSwitchStep(input: {
  currentAge: number;
  meetsCoreNow: boolean;
  points: readonly { step: number; age: number | null; meetsCore: boolean }[];
}): number | null {
  if (input.meetsCoreNow || input.currentAge >= 25) return 0;

  let previousStep = 0;
  for (const point of input.points) {
    if (point.age !== null && point.age > 25) return previousStep;
    if (point.meetsCore || point.age === 25) return point.step;
    previousStep = point.step;
  }
  return null;
}

function createMarketTrainingComparison(
  context: SquadPlayerContext,
  player: PlayerMarketValuePlayerInput,
  current: ReturnType<typeof calibratePlayerMarketValue>,
  baseMarketProjection: ReturnType<typeof projectPlayerMarketValue> | null,
  transfers: import("@atlas/domain").PlayerTransferRecord[]
): ReturnType<typeof compareAdvancedAndFormationMarketValue> | null {
  if (
    !context.developmentPlan ||
    !context.trainingPath ||
    !context.projection ||
    context.projection.steps.length === 0
  ) {
    return null;
  }

  const currentKind = context.projection.assumptions.trainingKind;

  let advancedInput:
    | ReturnType<typeof projectPlayerMarketValue>
    | Parameters<typeof compareAdvancedAndFormationMarketValue>[0]["advanced"];
  let formationInput:
    | ReturnType<typeof projectPlayerMarketValue>
    | Parameters<typeof compareAdvancedAndFormationMarketValue>[0]["formation"];

  if (currentKind === "advanced" && baseMarketProjection) {
    advancedInput = baseMarketProjection;
    const formationProjection = createScenarioProjection(context, "formation");
    if (!formationProjection) return null;
    formationInput = {
      player,
      developmentPlan: context.developmentPlan,
      path: formationProjection.path,
      projection: formationProjection.projection,
      currentMarketValue: current,
      talent: context.talent ?? null,
      transfers
    };
  } else if (currentKind === "formation" && baseMarketProjection) {
    formationInput = baseMarketProjection;
    const advancedProjection = createScenarioProjection(context, "advanced");
    if (!advancedProjection) return null;
    advancedInput = {
      player,
      developmentPlan: context.developmentPlan,
      path: advancedProjection.path,
      projection: advancedProjection.projection,
      currentMarketValue: current,
      talent: context.talent ?? null,
      transfers
    };
  } else {
    const advancedProjection = createScenarioProjection(context, "advanced");
    const formationProjection = createScenarioProjection(context, "formation");
    if (!advancedProjection || !formationProjection) return null;
    advancedInput = {
      player,
      developmentPlan: context.developmentPlan,
      path: advancedProjection.path,
      projection: advancedProjection.projection,
      currentMarketValue: current,
      talent: context.talent ?? null,
      transfers
    };
    formationInput = {
      player,
      developmentPlan: context.developmentPlan,
      path: formationProjection.path,
      projection: formationProjection.projection,
      currentMarketValue: current,
      talent: context.talent ?? null,
      transfers
    };
  }

  try {
    return compareAdvancedAndFormationMarketValue({
      advanced: advancedInput,
      formation: formationInput,
      fixedHorizonWeeks: PLAYER_MARKET_VALUE_COMPARISON_HORIZON_WEEKS
    });
  } catch (error) {
    console.error("MarketValue error for player:", context.playerId, error);
    return null;
  }
}

function createScenarioProjection(
  context: SquadPlayerContext,
  trainingKind: "advanced" | "formation",
  formationAfterStep?: number
): {
  path: ReturnType<typeof generatePlayerTrainingPath>;
  projection: ReturnType<typeof projectDevelopment>;
} | null {
  if (
    !context.developmentPlan ||
    !context.trainingPath ||
    !context.projection ||
    context.age === null
  )
    return null;
  try {
    const player = {
      playerId: context.playerId,
      age: context.age,
      skills: context.skills,
      formation: context.formation ?? null,
      observedPosition: context.observedPosition ?? null
    };
    const intensity = context.projection.assumptions.expectedIntensity;
    const talent = resolveProjectionTalent(context.talent ?? null);
    const expectedWeeklyTrainingPoints = calculateProjectedWeeklyTrainingPoints({
      talent: NEUTRAL_HISTORICAL_TALENT,
      intensity,
      trainingKind
    });
    const path = generatePlayerTrainingPath({
      player,
      target: context.developmentPlan.target,
      talent,
      expectedWeeklyTrainingPoints:
        formationAfterStep === undefined
          ? expectedWeeklyTrainingPoints
          : context.trainingPath.residualTraining?.referenceWeeklyPoints,
      residualTraining: context.trainingPath.residualTraining,
      formationContinuation:
        formationAfterStep === undefined
          ? undefined
          : { afterStep: formationAfterStep, weeklyPoints: expectedWeeklyTrainingPoints },
      ...context.sharedTraining
    });
    const projection = projectDevelopment({
      player,
      target: context.developmentPlan.target,
      path,
      currentGameWeek: context.projection.generatedAtGameWeek,
      currentDate: context.projection.generatedAtDate,
      sharedTrainingCalendar: context.sharedTraining?.calendar,
      talent,
      expectedWeeklyTrainingPoints,
      trainingAssumptions: {
        trainingKind,
        expectedIntensity: context.projection.assumptions.expectedIntensity,
        assumeContinuousTraining: context.projection.assumptions.assumeContinuousTraining
      }
    });
    return { path, projection };
  } catch (error) {
    console.error("MarketValue error for player:", context.playerId, error);
    return null;
  }
}

function toMarketValuePlayer(
  context: SquadPlayerContext,
  currentGameWeek: number | null = null
): PlayerMarketValuePlayerInput {
  return {
    playerId: context.playerId,
    age: context.age,
    gameWeek: currentGameWeek ?? context.projection?.generatedAtGameWeek ?? null,
    skills: context.skills,
    formation: context.formation ?? null,
    position: context.position ?? null,
    observedPosition: context.observedPosition ?? null,
    profile: context.profile ?? null,
    sokkerValue: context.sokkerValue ?? null
  };
}

export function estimateCurrentTrainingProgress(
  history: TrainingHistory | null,
  playerAge: number | null,
  talent: ReturnType<typeof estimateTalentFromTrainingHistory> | null,
  currentGameWeek: number | null
): DevelopmentCurrentSkillProgress | undefined {
  if (!history || currentGameWeek === null) return undefined;

  try {
    const latestProcessedWeek = [...history.weeks]
      .filter(
        (week) => week.week <= currentGameWeek && week.kind !== "missing" && week.intensity > 0
      )
      .sort((left, right) => left.week - right.week)
      .at(-1);
    if (!latestProcessedWeek) return undefined;

    const report = buildWeeklyTrainingReport({
      players: [{ history, talent: talent?.value }],
      gameWeek: latestProcessedWeek.week
    }).players[0];

    const currentSkill = report?.training.skill;
    if (!currentSkill) return undefined;

    const isMatchingSkill = (changeSkill: string, targetSkill: string): boolean => {
      if (changeSkill === targetSkill) return true;
      if (changeSkill === "striker" && targetSkill === "scoring") return true;
      if (changeSkill === "defender" && targetSkill === "defending") return true;
      if (changeSkill === "playmaker" && targetSkill === "playmaking") return true;
      return false;
    };

    const weeks = [...history.weeks].sort((a, b) => a.week - b.week);
    const lastPopWeek =
      [...weeks]
        .reverse()
        .find((w) =>
          w.skillChanges?.some(
            (c) => c.direction === "up" && isMatchingSkill(c.skill, currentSkill)
          )
        )?.week ?? 0;
    const progressTalent = resolveProjectionTalent(talent);
    const accumulatedPoints = weeks
      .filter(
        (week) =>
          week.week > lastPopWeek &&
          week.week <= latestProcessedWeek.week &&
          week.kind !== "missing" &&
          week.intensity > 0 &&
          week.skill === currentSkill
      )
      .reduce(
        (sum, week) =>
          sum +
          calculateProjectedWeeklyTrainingPoints({
            talent: NEUTRAL_HISTORICAL_TALENT,
            intensity: week.intensity,
            trainingKind: week.kind === "advanced" ? "advanced" : "formation"
          }),
        0
      );

    let remainingToNextLevel: number | null = null;
    let estimatedProgress: number | null = null;

    if (playerAge !== null) {
      const currentLevel = latestProcessedWeek.skillLevelAfter;
      try {
        const required = calculateRequiredTrainingPoints({
          talent: progressTalent.value ?? NEUTRAL_HISTORICAL_TALENT,
          age: playerAge,
          skill: currentSkill,
          targetSkillLevel: currentLevel + 1
        }).requiredTrainingPoints;
        remainingToNextLevel = Math.max(0, required - accumulatedPoints);
        estimatedProgress = Math.min(1, Math.max(0, accumulatedPoints / required));
      } catch {
        // fallback
      }
    }

    remainingToNextLevel ??= report?.trainingPoints.remainingToNextLevel ?? null;
    estimatedProgress ??= report?.trainingPoints.estimatedProgress ?? null;

    return {
      skill: currentSkill,
      estimatedProgress,
      remainingToNextLevel,
      accumulatedPoints,
      confidence:
        talent?.confidence === "high" ? "high" : talent?.confidence === "medium" ? "medium" : "low"
    };
  } catch {
    return undefined;
  }
}

function buildProjection(input: {
  player: PersistedPlayerSnapshot;
  developmentPlayer: DevelopmentPlayer;
  target: ReturnType<PlayerDevelopmentPlanner["createPlan"]>["target"];
  trainingPath: ReturnType<typeof generatePlayerTrainingPath>;
  talent: ReturnType<typeof estimateTalentFromTrainingHistory> | null;
  latestTraining: TrainingHistory["weeks"][number] | undefined;
  isAdvancedTraining: boolean;
  currentTrainingProgress: DevelopmentCurrentSkillProgress | undefined;
  sharedTrainingCalendar?: DevelopmentTrainingCalendar;
  currentGameWeek: number | null;
  currentDate: Date;
}) {
  if (input.currentGameWeek === null || input.player.age === null) {
    return null;
  }

  const trainingKind = input.isAdvancedTraining ? "advanced" : "formation";
  const expectedIntensity =
    input.latestTraining?.intensity && input.latestTraining.intensity > 0
      ? input.latestTraining.intensity
      : 100;
  const expectedWeeklyTrainingPoints = calculateProjectedWeeklyTrainingPoints({
    talent: NEUTRAL_HISTORICAL_TALENT,
    intensity: expectedIntensity,
    trainingKind
  });

  try {
    return projectDevelopment({
      player: { ...input.developmentPlayer, age: input.player.age },
      target: input.target,
      path: input.trainingPath,
      currentGameWeek: input.currentGameWeek,
      currentDate: input.currentDate,
      talent: input.talent,
      currentTrainingProgress: input.currentTrainingProgress,
      sharedTrainingCalendar: input.sharedTrainingCalendar,
      expectedWeeklyTrainingPoints,
      trainingAssumptions: {
        trainingKind,
        expectedIntensity,
        assumeContinuousTraining: true
      }
    });
  } catch {
    return null;
  }
}

function buildPlan(player: DevelopmentPlayer, override: PlayerDevelopmentTargetOverride) {
  return new PlayerDevelopmentPlanner().createPlan(player, override);
}

export function buildTrainingHistories(
  reports: readonly PersistedPlayerTrainingWeek[]
): Map<number, TrainingHistory> {
  const byPlayer = new Map<number, PersistedPlayerTrainingWeek[]>();
  for (const report of reports) {
    let list = byPlayer.get(report.playerId);
    if (!list) {
      list = [];
      byPlayer.set(report.playerId, list);
    }
    list.push(report);
  }
  return new Map(
    [...byPlayer.entries()].map(([playerId, playerReports]) => [
      playerId,
      {
        playerId,
        weeks: playerReports
          .sort((left, right) => left.gameWeek - right.gameWeek)
          .map((report) =>
            createTrainingWeek({
              playerId: report.playerId,
              gameWeek: report.gameWeek,
              season: report.season ?? undefined,
              seasonWeek: report.seasonWeek,
              date: new Date(report.date),
              type: report.type,
              kind: report.kind,
              intensity: report.intensity,
              age: report.age,
              skills: toDomainSkills(report.skills),
              skillsChange: toDomainSkillsChange(report.skillsChange)
            })
          )
      }
    ])
  );
}

function toDomainSkills(skills: PersistedPlayerTrainingWeek["skills"]): PlayerSkills {
  return {
    stamina: skills.stamina,
    pace: skills.pace,
    technique: skills.technique,
    passing: skills.passing,
    keeper: skills.keeper,
    playmaking: skills.playmaking,
    defending: skills.defending,
    striker: skills.striker
  };
}

function toDomainSkillsChange(
  change: PersistedPlayerTrainingWeek["skillsChange"]
): PlayerSkillsChange {
  return {
    stamina: change.stamina,
    pace: change.pace,
    technique: change.technique,
    passing: change.passing,
    keeper: change.keeper,
    playmaking: change.playmaking,
    defending: change.defending,
    striker: change.striker,
    up: change.up,
    down: change.down
  };
}

function mapTrainingSkill(
  skill: PersistedPlayerTrainingWeek["type"] | "scoring" | null
):
  | "stamina"
  | "pace"
  | "technique"
  | "passing"
  | "keeper"
  | "defender"
  | "playmaker"
  | "striker"
  | null {
  if (skill === null) return null;
  if (skill === "defending") return "defender";
  if (skill === "playmaking") return "playmaker";
  if (skill === "striker" || skill === "scoring") return "striker";
  if (skill === "general") return null;
  return skill;
}

function mapAssignment(assignment: PersistedSquadRoleAssignment): SquadRoleAssignment {
  return {
    playerId: assignment.playerId,
    role: assignment.role,
    source: "manual"
  };
}
function mapMarketTransferToRecord(
  transfer: import("@atlas/database").PersistedMarketTransfer,
  currencyName: string,
  currencyRate: number
): import("@atlas/domain").PlayerTransferRecord {
  const transferRate = currencyRate > 1 ? currencyRate : 4;
  return {
    playerName: transfer.name,
    transferId: transfer.transferKey,
    playerId: transfer.playerId,
    transferDate: transfer.transferDate,
    gameWeek: resolveTransferGameWeek(transfer.gameWeek, transfer.transferDate),
    salePrice: Math.round(transfer.salePrice / transferRate),
    currency: "USD",
    age: transfer.age,
    skills: {
      stamina: transfer.skills.stamina ?? null,
      pace: transfer.skills.pace ?? null,
      technique: transfer.skills.technique ?? null,
      passing: transfer.skills.passing ?? null,
      keeper: transfer.skills.keeper ?? null,
      defender: transfer.skills.defending ?? transfer.skills.defender ?? null,
      playmaker: transfer.skills.playmaking ?? transfer.skills.playmaker ?? null,
      striker: transfer.skills.striker ?? null
    },
    source: "imported",
    salePriceType: "final_sale",
    developmentProfile: (transfer.profile as import("@atlas/domain").DevelopmentProfile) ?? null
  };
}
