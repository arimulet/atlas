import {
  MongoClubRepository,
  MongoJuniorRepository,
  MongoPlayerRepository,
  MongoSnapshotRepository,
  MongoTrainingWeekRepository,
  type PersistedClub,
  type PersistedJunior,
  type PersistedPlayer,
  type PersistedPlayerSkills,
  type PersistedPlayerSkillsChange,
  type PersistedPlayerSnapshot,
  type PersistedSnapshot,
  type PersistedPlayerTrainingWeek
} from "@atlas/database";
import {
  assessYouthProspect,
  buildTrainingRecommendations,
  buildWeeklyTrainingCalibrationReport,
  buildWeeklyTrainingReport,
  createTrainingWeek,
  estimateTalentFromTrainingHistory,
  generatePlayerTrainingPath,
  getNextPlannedTrainingStep,
  optimizeAdvancedTrainingSlots,
  PlayerDevelopmentPlanner,
  selectTrainingCalibrationDataset,
  toTrainingDomainSkill,
  type DevelopmentPlayer,
  type PlayerDevelopmentTargetOverride,
  type PlayerSkill,
  type PlayerSkills,
  type PlayerSkillsChange,
  type SkillTrainingCostSkill,
  type SquadDepthPlayer,
  type TalentEstimate
} from "@atlas/domain";
import type {
  AdvancedTrainingCandidateContext,
  AdvancedTrainingOptimization,
  PlayerTrainingRecommendation,
  TrainingHistory,
  TrainingCalibrationPlayerContext,
  WeeklyTrainingCalibrationReport,
  WeeklyTrainingReport
} from "@atlas/domain";
import type { ClubId } from "../types.js";
import { getPlayerDevelopmentFromLoadedData } from "../playerDevelopment/index.js";
import { getSquadAssessment } from "../squadPlanning/index.js";
import type { PlayerTrainingWeekDto } from "../importer/types.js";
import type { TrainingPageData, WeeklyTrainingIntelligence } from "./types.js";
import {
  getSquadPlayersGeneration,
  inFlightSquadPlayers,
  inFlightTrainingIntelligence,
  inFlightTrainingPageData,
  invalidateTrainingCache,
  squadPlayersCache,
  TRAINING_CACHE_TTL_MS,
  trainingIntelligenceCache,
  trainingPageDataCache
} from "./cache.js";

export { invalidateTrainingCache };

export type SquadPlayerPlanningSummary = Pick<
  SquadDepthPlayer,
  | "playerId"
  | "role"
  | "automaticRole"
  | "manualRole"
  | "lifecycle"
  | "configuredDevelopmentObjective"
  | "currentContributionScore"
  | "futureContributionScore"
>;

const clubRepository = new MongoClubRepository();
const juniorRepository = new MongoJuniorRepository();
const snapshotRepository = new MongoSnapshotRepository();
const trainingWeekRepository = new MongoTrainingWeekRepository();
const playerRepository = new MongoPlayerRepository();

function resolvePlayerPosition(
  player: { position?: string | null } | null | undefined,
  snapshotPlayer?: { observedPosition?: string | null } | null
): AdvancedTrainingCandidateContext["player"]["position"] {
  const rawPosition = player?.position ?? snapshotPlayer?.observedPosition ?? null;
  if (!rawPosition) {
    return null;
  }
  const p = rawPosition.trim().toLowerCase();
  if (p === "gk" || p === "goalkeeper") return "goalkeeper";
  if (p === "def" || p === "defender") return "defender";
  if (p === "mid" || p === "midfielder") return "midfielder";
  if (p === "winger") return "winger";
  if (p === "att" || p === "striker" || p === "forward") return "striker";
  return null;
}

function trainingCodeToCostSkill(code: number | null | undefined): SkillTrainingCostSkill | null {
  if (code === null || code === undefined) return null;
  switch (code) {
    case 1:
      return "stamina";
    case 2:
      return "keeper";
    case 3:
      return "playmaking";
    case 4:
      return "passing";
    case 5:
      return "technique";
    case 6:
      return "defending";
    case 7:
      return "scoring";
    case 8:
      return "pace";
    default:
      return null;
  }
}

function resolveCurrentTrainingSkill(input: {
  persistedPlayer?: PersistedPlayer | null;
  snapshotPlayer?: PersistedPlayerSnapshot | null;
  trainingConfiguration?: TrainingPageData["configuration"] | null;
  fallbackSkill?: SkillTrainingCostSkill | null;
}): SkillTrainingCostSkill | undefined {
  if (input.trainingConfiguration) {
    let positionCode: "GK" | "DEF" | "MID" | "ATT" | null = null;
    const pos = input.persistedPlayer?.position?.trim().toUpperCase();
    if (pos === "GK" || pos === "DEF" || pos === "MID" || pos === "ATT") {
      positionCode = pos;
    } else if (pos === "GOALKEEPER") {
      positionCode = "GK";
    } else if (pos === "DEFENDER") {
      positionCode = "DEF";
    } else if (pos === "MIDFIELDER" || pos === "WINGER") {
      positionCode = "MID";
    } else if (pos === "ATT" || pos === "FORWARD" || pos === "STRIKER") {
      positionCode = "ATT";
    }

    if (!positionCode && input.snapshotPlayer?.training) {
      const snapPos = input.snapshotPlayer.training.position;
      if (snapPos === 0) positionCode = "GK";
      else if (snapPos === 1) positionCode = "DEF";
      else if (snapPos === 2) positionCode = "MID";
      else if (snapPos === 3) positionCode = "ATT";
    }

    if (positionCode) {
      const code = input.trainingConfiguration[positionCode];
      const skill = trainingCodeToCostSkill(code);
      if (skill) {
        return skill;
      }
    }
  }

  return input.fallbackSkill ?? undefined;
}

function resolvePlannedSkill(input: {
  persistedPlayer?: PersistedPlayer;
  snapshotPlayer?: PersistedPlayerSnapshot;
  currentSkills: PlayerSkills;
  playerAge: number;
  talent?: TalentEstimate | null;
  history?: TrainingHistory | null;
}): SkillTrainingCostSkill | null | undefined {
  const playerId = input.persistedPlayer?.playerId ?? input.snapshotPlayer?.playerId;
  if (!playerId) {
    return undefined;
  }

  const observedPosition = resolvePlayerPosition(input.persistedPlayer, input.snapshotPlayer);
  if (!observedPosition) {
    return undefined;
  }

  const developmentPlayer: DevelopmentPlayer = {
    playerId,
    observedPosition,
    skills: input.snapshotPlayer?.skills ?? input.currentSkills
  };

  const override: PlayerDevelopmentTargetOverride = {
    profile: input.persistedPlayer?.development?.profile ?? undefined,
    objective: input.persistedPlayer?.development?.objective ?? undefined,
    targetLevels:
      input.persistedPlayer?.development?.targetLevels &&
      Object.keys(input.persistedPlayer.development.targetLevels).length > 0
        ? input.persistedPlayer.development.targetLevels
        : undefined
  };

  try {
    const plan = new PlayerDevelopmentPlanner().createPlan(developmentPlayer, override);
    const trainingPath = generatePlayerTrainingPath({
      player: { ...developmentPlayer, age: input.playerAge },
      target: plan.target,
      developmentGap: plan.gap,
      talent: input.talent,
      trainingHistory: input.history ? [input.history] : undefined
    });
    const nextStep = getNextPlannedTrainingStep(trainingPath);
    return nextStep ? toTrainingDomainSkill(nextStep.skill) : null;
  } catch {
    return undefined;
  }
}
const DOMAIN_PLAYER_SKILLS: readonly PlayerSkill[] = [
  "stamina",
  "keeper",
  "playmaking",
  "passing",
  "technique",
  "defending",
  "striker",
  "pace"
];
const DEFAULT_TRIAL_ADVANCED_PROJECTED_INTENSITY = 100;

// Snapshots to read when looking for the values that came before the current ones.
const VALUE_CHANGE_SNAPSHOT_LOOKBACK = 4;

// Caches and invalidation are managed in ./cache.ts

/**
 * Returns the player values of the newest earlier snapshot that differs from the latest one.
 * Sokker starts a new week before it updates values, so consecutive snapshots can be identical.
 */
function findPreviousPlayerValues(snapshots: readonly PersistedSnapshot[]): Map<number, number> {
  const latestPlayers = snapshots.at(-1)?.players ?? [];

  for (const snapshot of snapshots.slice(0, -1).reverse()) {
    const values = new Map(snapshot.players.map((player) => [player.playerId, player.value]));
    const hasChanges = latestPlayers.some((player) => {
      const value = values.get(player.playerId);
      return value !== undefined && value !== player.value;
    });
    if (hasChanges) return values;
  }

  return new Map();
}

function buildTrainingPageFromLoadedData(
  club: PersistedClub, snapshots: PersistedSnapshot[], history: PersistedPlayerTrainingWeek[], persistedPlayers: PersistedPlayer[]
) {
  const latestSnapshot = snapshots.at(-1) ?? null;
  const latestByPlayer = new Map<number, (typeof history)[number]>();
  const persistedPlayerById = new Map(persistedPlayers.map((player) => [player.playerId, player]));

  for (const report of history) {
    latestByPlayer.set(report.playerId, report);
  }

  const histories = buildTrainingHistories(history);
  const talentByPlayer = new Map<number, ReturnType<typeof estimateTalentFromTrainingHistory>>();
  for (const h of histories) {
    talentByPlayer.set(h.playerId, estimateTalentFromTrainingHistory(h));
  }

  const previousPlayerValues = findPreviousPlayerValues(snapshots);

  const training: TrainingPageData = {
    snapshotId: latestSnapshot?.id ?? null,
    snapshotDate: latestSnapshot?.snapshotDate.toISOString().slice(0, 10) ?? null,
    configuration: club.training,
    players:
      latestSnapshot?.players.map((player) =>
        mapPlayer(
          player,
          previousPlayerValues.get(player.playerId) ?? null,
          latestByPlayer,
          talentByPlayer.get(player.playerId) ?? null,
          persistedPlayerById.get(player.playerId) ?? null
        )
      ) ?? [],
    history
  };

  return { training, histories, talentByPlayer };
}

export async function getTrainingPageData(clubId: ClubId): Promise<TrainingPageData> {
  const cacheKey = String(clubId);
  const cached = trainingPageDataCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < TRAINING_CACHE_TTL_MS) {
    return cached.data;
  }

  const existingInFlight = inFlightTrainingPageData.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const compute = async (): Promise<TrainingPageData> => {
    const club = await clubRepository.findById(clubId.toString());

    if (!club) {
      throw new Error(`Club not found: ${clubId}`);
    }

    const [snapshots, history, persistedPlayers] = await Promise.all([
      snapshotRepository.findLatestNByClub(club.clubId, VALUE_CHANGE_SNAPSHOT_LOOKBACK),
      trainingWeekRepository.listByClub(club.clubId),
      playerRepository.listByClub(club.clubId)
    ]);
    const { training: result } = buildTrainingPageFromLoadedData(club, snapshots, history, persistedPlayers);

    trainingPageDataCache.set(cacheKey, { data: result, timestamp: Date.now() });
    return result;
  };

  const executionPromise = compute().finally(() => {
    inFlightTrainingPageData.delete(cacheKey);
  });

  inFlightTrainingPageData.set(cacheKey, executionPromise);
  return executionPromise;
}

async function loadSquadPlayersData(clubId: ClubId) {
  const club = await clubRepository.findById(clubId.toString());
  if (!club) throw new Error(`Club not found: ${clubId}`);
  const [snapshots, history, players] = await Promise.all([
    snapshotRepository.listByClub(club.clubId), trainingWeekRepository.listByClub(club.clubId), playerRepository.listByClub(club.clubId)
  ]);
  const { training, histories, talentByPlayer } = buildTrainingPageFromLoadedData(club, snapshots, history, players);
  const development = getPlayerDevelopmentFromLoadedData(clubId, club, snapshots);
  let recommendations: PlayerTrainingRecommendation[] | null = null;
  try {
    recommendations = histories.length === 0 ? [] : buildTrainingRecommendationData(
      snapshots, players, histories, talentByPlayer, undefined, club.training
    ).recommendations;
  } catch (error) {
    console.error("Failed to calculate squad training recommendations", error);
  }
  const trainingHistories = new Map(histories.map((entry) => [entry.playerId, entry]));
  const assessment = await getSquadAssessment(clubId, {
    club,
    snapshots,
    trainingWeeks: history,
    trainingHistories,
    persistedPlayers: players,
    includeMarketValues: false
  });
  const planning: SquadPlayerPlanningSummary[] = assessment.depthPlayers.map((player) => ({
    playerId: player.playerId,
    role: player.role,
    automaticRole: player.automaticRole,
    manualRole: player.manualRole,
    lifecycle: player.lifecycle,
    configuredDevelopmentObjective: player.configuredDevelopmentObjective,
    currentContributionScore: player.currentContributionScore,
    futureContributionScore: player.futureContributionScore
  }));
  return { training, development: { ...development, trainingRecommendations: recommendations }, planning };
}

export async function getSquadPlayersData(
  clubId: ClubId
): Promise<Awaited<ReturnType<typeof loadSquadPlayersData>>> {
  const key = String(clubId);
  const cached = squadPlayersCache.get(key);
  if (cached && Date.now() - cached.timestamp < TRAINING_CACHE_TTL_MS) {
    return cached.data as Awaited<ReturnType<typeof loadSquadPlayersData>>;
  }
  const existing = inFlightSquadPlayers.get(key);
  if (existing) {
    return existing as Promise<Awaited<ReturnType<typeof loadSquadPlayersData>>>;
  }
  const generation = getSquadPlayersGeneration();
  const pending = loadSquadPlayersData(clubId).then((data) => {
    if (generation === getSquadPlayersGeneration() && data.development.trainingRecommendations !== null) {
      squadPlayersCache.set(key, { data, timestamp: Date.now() });
    }
    return data;
  }).finally(() => {
    if (inFlightSquadPlayers.get(key) === pending) inFlightSquadPlayers.delete(key);
  });
  inFlightSquadPlayers.set(key, pending);
  return pending;
}

export async function getPlayerTrainingHistory(clubId: ClubId, playerId: number): Promise<PersistedPlayerTrainingWeek[]> {
  const club = await clubRepository.findById(clubId.toString());
  if (!club) {
    throw new Error(`Club not found: ${clubId}`);
  }
  return trainingWeekRepository.listByPlayer(club.clubId, playerId);
}

export async function getPlayerTrainingData(clubId: ClubId, playerId: number, includeTalent = true): Promise<TrainingPageData> {
  const club = await clubRepository.findById(clubId.toString());
  if (!club) throw new Error(`Club not found: ${clubId}`);
  const [snapshots, history, persistedPlayer] = await Promise.all([
    snapshotRepository.findLatestNByClub(club.clubId, VALUE_CHANGE_SNAPSHOT_LOOKBACK),
    trainingWeekRepository.listByPlayer(club.clubId, playerId),
    playerRepository.findByPlayerId({ clubId: club.clubId, playerId })
  ]);
  const latest = snapshots.at(-1);
  const player = latest?.players.find((item) => item.playerId === playerId);
  const previousValue = findPreviousPlayerValues(snapshots).get(playerId) ?? null;
  const histories = includeTalent ? buildTrainingHistories(history) : [];
  const talent = histories[0] ? estimateTalentFromTrainingHistory(histories[0]) : null;
  const latestReport = history.at(-1);
  const latestByPlayer = new Map(latestReport ? [[playerId, latestReport]] : []);
  return {
    snapshotId: latest?.id ?? null,
    snapshotDate: latest?.snapshotDate.toISOString().slice(0, 10) ?? null,
    configuration: club.training,
    players: player ? [mapPlayer(player, previousValue, latestByPlayer, talent, persistedPlayer)] : [],
    history
  };
}

/** Returns the recommendation that the squad table shows for one player. */
export async function getPlayerTrainingRecommendation(
  clubId: ClubId,
  playerId: number
): Promise<PlayerTrainingRecommendation | null> {
  const club = await clubRepository.findById(clubId.toString());
  if (!club) throw new Error(`Club not found: ${clubId}`);
  const [snapshots, clubReports, persistedPlayer] = await Promise.all([
    snapshotRepository.findLatestNByPlayer(club.clubId, playerId, 1),
    trainingWeekRepository.listByClub(club.clubId),
    playerRepository.findByPlayerId({ clubId: club.clubId, playerId })
  ]);
  // The squad table only uses the latest week of the club, so older player reports do not count.
  const gameWeek = clubReports.at(-1)?.gameWeek;
  const reports = clubReports.filter((report) => report.playerId === playerId);
  if (!reports.some((report) => report.gameWeek === gameWeek)) return null;

  try {
    const [recommendation] = buildTrainingRecommendationsFromLoadedData(
      reports,
      snapshots,
      persistedPlayer ? [persistedPlayer] : [],
      gameWeek,
      club.training
    );
    return recommendation ?? null;
  } catch (error) {
    console.error("Failed to calculate player training recommendation", error);
    return null;
  }
}

export function buildWeeklyTrainingReportFromLoadedData(
  reports: PersistedPlayerTrainingWeek[],
  gameWeek?: number
): WeeklyTrainingReport {
  const histories = buildTrainingHistories(reports);
  const talents = new Map<number, number | null>();

  for (const history of histories) {
    talents.set(history.playerId, estimateTalentFromTrainingHistory(history).value);
  }

  return buildWeeklyTrainingReport({
    players: histories.map((history) => ({ history })),
    gameWeek,
    talents
  });
}

export async function getWeeklyTrainingReport(
  clubId: ClubId,
  gameWeek?: number
): Promise<WeeklyTrainingReport> {
  const club = await clubRepository.findById(clubId.toString());

  if (!club) {
    throw new Error(`Club not found: ${clubId}`);
  }

  const reports = await trainingWeekRepository.listByClub(club.clubId);
  return buildWeeklyTrainingReportFromLoadedData(reports, gameWeek);
}

export function buildTrainingRecommendationsFromLoadedData(
  reports: PersistedPlayerTrainingWeek[],
  snapshots: PersistedSnapshot[],
  persistedPlayers: PersistedPlayer[],
  gameWeek?: number,
  trainingConfiguration?: TrainingPageData["configuration"] | null
): PlayerTrainingRecommendation[] {
  const persistedPlayerMap = new Map(persistedPlayers.map((p) => [p.playerId, p]));
  const histories = buildTrainingHistories(reports);
  const talentByPlayer = new Map<number, ReturnType<typeof estimateTalentFromTrainingHistory>>();

  for (const history of histories) {
    talentByPlayer.set(history.playerId, estimateTalentFromTrainingHistory(history));
  }

  const talents = new Map<number, number | null>();
  for (const [playerId, estimate] of talentByPlayer) {
    talents.set(playerId, estimate.value);
  }

  const weeklyReport = buildWeeklyTrainingReport({
    players: histories.map((history) => ({ history })),
    gameWeek,
    talents
  });
  const latestSnapshot = snapshots.at(-1);
  const historyByPlayer = new Map(histories.map((h) => [h.playerId, h]));
  const latestSnapshotPlayerMap = new Map(
    (latestSnapshot?.players ?? []).map((p) => [p.playerId, p])
  );

  return buildTrainingRecommendations(
    weeklyReport.players.flatMap((playerReport) => {
      const history = historyByPlayer.get(playerReport.playerId);
      const currentWeek = history?.weeks.find((week) => week.week === playerReport.gameWeek);
      if (!history || !currentWeek) {
        return [];
      }

      const snapshotPlayer = latestSnapshotPlayerMap.get(playerReport.playerId);
      const persistedPlayer = persistedPlayerMap.get(playerReport.playerId);
      const talent = talentByPlayer.get(playerReport.playerId) ?? null;
      const plannedSkill = resolvePlannedSkill({
        persistedPlayer,
        snapshotPlayer,
        currentSkills: currentWeek.skills,
        playerAge: currentWeek.playerAge,
        talent,
        history
      });
      const currentTrainingSkill = resolveCurrentTrainingSkill({
        persistedPlayer,
        snapshotPlayer,
        trainingConfiguration,
        fallbackSkill: playerReport.training.skill
      });

      return [
        {
          player: {
            playerId: playerReport.playerId,
            age: currentWeek.playerAge,
            position: resolvePlayerPosition(persistedPlayer, snapshotPlayer),
            skills: currentWeek.skills
          },
          weeklyReport: playerReport,
          trainingHistory: history,
          talent,
          plannedSkill,
          currentTrainingSkill
        }
      ];
    })
  );
}

export async function getTrainingRecommendations(
  clubId: ClubId,
  gameWeek?: number
): Promise<PlayerTrainingRecommendation[]> {
  const club = await clubRepository.findById(clubId.toString());

  if (!club) {
    throw new Error(`Club not found: ${clubId}`);
  }

  const [reports, snapshots, persistedPlayers] = await Promise.all([
    trainingWeekRepository.listByClub(club.clubId),
    snapshotRepository.listByClub(club.clubId),
    playerRepository.listByClub(club.clubId)
  ]);
  return buildTrainingRecommendationsFromLoadedData(
    reports,
    snapshots,
    persistedPlayers,
    gameWeek,
    club.training
  );
}

export interface PrecomputedTrainingData {
  histories?: TrainingHistory[];
  talentByPlayer?: Map<number, ReturnType<typeof estimateTalentFromTrainingHistory>>;
  weeklyReport?: WeeklyTrainingReport;
  recommendations?: PlayerTrainingRecommendation[];
  trainingConfiguration?: TrainingPageData["configuration"] | null;
}

export function buildAdvancedTrainingOptimizationFromLoadedData(
  reports: PersistedPlayerTrainingWeek[],
  snapshots: PersistedSnapshot[],
  juniors: PersistedJunior[],
  persistedPlayers: PersistedPlayer[],
  gameWeek?: number,
  precomputed?: PrecomputedTrainingData
): AdvancedTrainingOptimization {
  const persistedPlayerMap = new Map(persistedPlayers.map((p) => [p.playerId, p]));
  const histories = precomputed?.histories ?? buildTrainingHistories(reports);
  const talentByPlayer =
    precomputed?.talentByPlayer ??
    new Map(
      histories.map((history) => [
        history.playerId,
        estimateTalentFromTrainingHistory(history)
      ])
    );

  const talents = new Map<number, number | null>();
  for (const [playerId, estimate] of talentByPlayer) {
    talents.set(playerId, estimate.value);
  }

  const weeklyReport =
    precomputed?.weeklyReport ??
    buildWeeklyTrainingReport({
      players: histories.map((history) => ({ history })),
      gameWeek,
      talents
    });
  const latestSnapshot = snapshots.at(-1);
  const latestSnapshotPlayerMap = new Map(
    (latestSnapshot?.players ?? []).map((player) => [player.playerId, player])
  );
  const historyByPlayer = new Map(histories.map((h) => [h.playerId, h]));

  const academyTalentByJuniorId = new Map(
    juniors.flatMap((junior) => {
      const talent = academyTalentForPromotedJunior(junior);
      return talent === null ? [] : [[junior.juniorId, talent] as const];
    })
  );
  const academyTalentByJuniorName = new Map(
    juniors.flatMap((junior) => {
      const talent = academyTalentForPromotedJunior(junior);
      return talent === null ? [] : [[normalizePlayerName(junior.name), talent] as const];
    })
  );
  const academyTalentByPlayer = new Map(
    (latestSnapshot?.players ?? []).flatMap((player) => {
      const talent =
        academyTalentByJuniorId.get(player.playerId) ??
        academyTalentByJuniorName.get(normalizePlayerName(player.name));
      return talent === undefined ? [] : [[player.playerId, talent] as const];
    })
  );
  const weeklyReportByPlayer = new Map(
    weeklyReport.players.map((playerReport) => [playerReport.playerId, playerReport])
  );
  const recommendationByPlayer = new Map<number, PlayerTrainingRecommendation>();

  const recommendations =
    precomputed?.recommendations ??
    buildTrainingRecommendations(
      weeklyReport.players.flatMap((playerReport) => {
        const history = historyByPlayer.get(playerReport.playerId);
        const currentWeek = history?.weeks.find((week) => week.week === playerReport.gameWeek);
        if (!history || !currentWeek) {
          return [];
        }

        const snapshotPlayer = latestSnapshotPlayerMap.get(playerReport.playerId);
        const persistedPlayer = persistedPlayerMap.get(playerReport.playerId);
        const talent = talentByPlayer.get(playerReport.playerId) ?? null;
        const plannedSkill = resolvePlannedSkill({
          persistedPlayer,
          snapshotPlayer,
          currentSkills: currentWeek.skills,
          playerAge: currentWeek.playerAge,
          talent,
          history
        });
        const currentTrainingSkill = resolveCurrentTrainingSkill({
          persistedPlayer,
          snapshotPlayer,
          trainingConfiguration: precomputed?.trainingConfiguration,
          fallbackSkill: playerReport.training.skill
        });

        return [
          {
            player: {
              playerId: playerReport.playerId,
              age: currentWeek.playerAge,
              position: resolvePlayerPosition(persistedPlayer, snapshotPlayer),
              skills: currentWeek.skills
            },
            weeklyReport: playerReport,
            trainingHistory: history,
            talent,
            plannedSkill,
            currentTrainingSkill
          }
        ];
      })
    );

  recommendations.forEach((recommendation) => {
    recommendationByPlayer.set(recommendation.playerId, recommendation);
  });

  const historicalContexts: AdvancedTrainingCandidateContext[] = histories.flatMap((history) => {
    const currentWeek = history.weeks.find((week) => week.week === weeklyReport.gameWeek);
    if (!currentWeek) {
      return [];
    }

    const snapshotPlayer = latestSnapshotPlayerMap.get(history.playerId);
    const persistedPlayer = persistedPlayerMap.get(history.playerId);
    const academyTalent = academyTalentByPlayer.get(history.playerId);
    const seniorTalent = talentByPlayer.get(history.playerId);
    const hasObservedSeniorTalent =
      seniorTalent?.value !== null && seniorTalent?.value !== undefined;
    const isTrialCandidate =
      validSeniorTrainingWeekCount(history) < 2 ||
      (academyTalent !== undefined && !hasObservedSeniorTalent);
    const projectedIntensity =
      currentWeek.intensity > 0
        ? currentWeek.intensity
        : DEFAULT_TRIAL_ADVANCED_PROJECTED_INTENSITY;
    return [
      {
        player: {
          playerId: history.playerId,
          age: currentWeek.playerAge,
          position:
            resolvePlayerPosition(persistedPlayer, snapshotPlayer) ??
            (snapshotPlayer
              ? trialPositionForTrainingPosition(snapshotPlayer.training.position)
              : null),
          skills: currentWeek.skills
        },
        weeklyReport: weeklyReportByPlayer.get(history.playerId),
        trainingRecommendation: recommendationByPlayer.get(history.playerId),
        trainingHistory: history,
        currentTraining: {
          skill:
            resolveCurrentTrainingSkill({
              persistedPlayer,
              snapshotPlayer,
              trainingConfiguration: precomputed?.trainingConfiguration,
              fallbackSkill: currentWeek.skill
            }) ?? currentWeek.skill,
          kind: snapshotPlayer
            ? snapshotPlayer.training.advanced
              ? "advanced"
              : "formation"
            : currentWeek.kind,
          intensity: currentWeek.intensity
        },
        talent: talentByPlayer.get(history.playerId) ?? null,
        prospectQualityScore: assessYouthProspect({
          player: {
            playerId: history.playerId,
            age: currentWeek.playerAge,
            skills: currentWeek.skills
          },
          talent: talentByPlayer.get(history.playerId) ?? null
        }).prospectScore,
        ...(isTrialCandidate
          ? {
              trial: {
                projectedIntensity,
                ...(academyTalent !== undefined ? { academyTalent: academyTalent ?? null } : {})
              }
            }
          : {})
      }
    ];
  });
  const historicalPlayerIds = new Set(historicalContexts.map((context) => context.player.playerId));
  const trialContexts: AdvancedTrainingCandidateContext[] = (latestSnapshot?.players ?? [])
    .filter((player) => {
      const history = historyByPlayer.get(player.playerId);
      return (
        !historicalPlayerIds.has(player.playerId) &&
        validSeniorTrainingWeekCount(history ?? null) < 2
      );
    })
    .map((player) =>
      buildSnapshotTrialContext({
        player,
        trainingHistory: historyByPlayer.get(player.playerId) ?? {
          playerId: player.playerId,
          weeks: []
        },
        academyTalent: academyTalentByPlayer.get(player.playerId)
      })
    );
  const contexts = [...historicalContexts, ...trialContexts];

  return optimizeAdvancedTrainingSlots(contexts, weeklyReport.gameWeek ?? undefined);
}

export async function getAdvancedTrainingOptimization(
  clubId: ClubId,
  gameWeek?: number
): Promise<AdvancedTrainingOptimization> {
  const club = await clubRepository.findById(clubId.toString());

  if (!club) {
    throw new Error(`Club not found: ${clubId}`);
  }

  const [reports, snapshots, juniors, persistedPlayers] = await Promise.all([
    trainingWeekRepository.listByClub(club.clubId),
    snapshotRepository.listByClub(club.clubId),
    juniorRepository.listByClub(club.clubId),
    playerRepository.listByClub(club.clubId)
  ]);
  return buildAdvancedTrainingOptimizationFromLoadedData(
    reports,
    snapshots,
    juniors,
    persistedPlayers,
    gameWeek,
    { trainingConfiguration: club.training }
  );
}

function buildTrainingRecommendationData(
  snapshots: PersistedSnapshot[], persistedPlayers: PersistedPlayer[], histories: TrainingHistory[],
  talentByPlayer: Map<number, ReturnType<typeof estimateTalentFromTrainingHistory>>,
  gameWeek?: number, trainingConfiguration?: TrainingPageData["configuration"] | null
) {
  const persistedPlayerMap = new Map(persistedPlayers.map((p) => [p.playerId, p]));
  const talents = new Map<number, number | null>();
  for (const [playerId, estimate] of talentByPlayer) {
    talents.set(playerId, estimate.value);
  }

  const weeklyReport = buildWeeklyTrainingReport({
    players: histories.map((history) => ({ history })),
    gameWeek,
    talents
  });

  const latestSnapshot = snapshots.at(-1);
  const historyByPlayer = new Map(histories.map((h) => [h.playerId, h]));
  const latestSnapshotPlayerMap = new Map(
    (latestSnapshot?.players ?? []).map((p) => [p.playerId, p])
  );

  const recommendations = buildTrainingRecommendations(
    weeklyReport.players.flatMap((playerReport) => {
      const history = historyByPlayer.get(playerReport.playerId);
      const currentWeek = history?.weeks.find((week) => week.week === playerReport.gameWeek);
      if (!history || !currentWeek) {
        return [];
      }

      const snapshotPlayer = latestSnapshotPlayerMap.get(playerReport.playerId);
      const persistedPlayer = persistedPlayerMap.get(playerReport.playerId);
      const talent = talentByPlayer.get(playerReport.playerId) ?? null;
      const plannedSkill = resolvePlannedSkill({
        persistedPlayer,
        snapshotPlayer,
        currentSkills: currentWeek.skills,
        playerAge: currentWeek.playerAge,
        talent,
        history
      });
      const currentTrainingSkill = resolveCurrentTrainingSkill({
        persistedPlayer,
        snapshotPlayer,
        trainingConfiguration,
        fallbackSkill: playerReport.training.skill
      });

      return [
        {
          player: {
            playerId: playerReport.playerId,
            age: currentWeek.playerAge,
            position: resolvePlayerPosition(persistedPlayer, snapshotPlayer),
            skills: currentWeek.skills
          },
          weeklyReport: playerReport,
          trainingHistory: history,
          talent,
          plannedSkill,
          currentTrainingSkill
        }
      ];
    })
  );

  return { weeklyReport, recommendations };
}

export function buildWeeklyTrainingIntelligenceFromLoadedData(
  reports: PersistedPlayerTrainingWeek[],
  snapshots: PersistedSnapshot[],
  juniors: PersistedJunior[],
  persistedPlayers: PersistedPlayer[],
  gameWeek?: number,
  trainingConfiguration?: TrainingPageData["configuration"] | null
): WeeklyTrainingIntelligence {
  const histories = buildTrainingHistories(reports);
  const talentByPlayer = new Map(histories.map((history) => [history.playerId, estimateTalentFromTrainingHistory(history)]));
  const { weeklyReport, recommendations } = buildTrainingRecommendationData(snapshots, persistedPlayers, histories, talentByPlayer, gameWeek, trainingConfiguration);

  const advancedOptimization = buildAdvancedTrainingOptimizationFromLoadedData(
    reports,
    snapshots,
    juniors,
    persistedPlayers,
    gameWeek,
    {
      histories,
      talentByPlayer,
      weeklyReport,
      recommendations,
      trainingConfiguration
    }
  );

  return { report: weeklyReport, recommendations, advancedOptimization };
}

export async function getWeeklyTrainingIntelligence(
  clubId: ClubId
): Promise<WeeklyTrainingIntelligence> {
  const cacheKey = String(clubId);
  const cached = trainingIntelligenceCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < TRAINING_CACHE_TTL_MS) {
    return cached.data;
  }

  const existingInFlight = inFlightTrainingIntelligence.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const compute = async (): Promise<WeeklyTrainingIntelligence> => {
    const club = await clubRepository.findById(clubId.toString());

    if (!club) {
      throw new Error(`Club not found: ${clubId}`);
    }

    const [reports, snapshots, juniors, persistedPlayers] = await Promise.all([
      trainingWeekRepository.listByClub(club.clubId),
      snapshotRepository.listByClub(club.clubId),
      juniorRepository.listByClub(club.clubId),
      playerRepository.listByClub(club.clubId)
    ]);

    const result = buildWeeklyTrainingIntelligenceFromLoadedData(
      reports,
      snapshots,
      juniors,
      persistedPlayers,
      undefined,
      club.training
    );

    trainingIntelligenceCache.set(cacheKey, { data: result, timestamp: Date.now() });
    return result;
  };

  const executionPromise = compute().finally(() => {
    inFlightTrainingIntelligence.delete(cacheKey);
  });

  inFlightTrainingIntelligence.set(cacheKey, executionPromise);
  return executionPromise;
}

export async function getWeeklyTrainingCalibration(
  clubId: ClubId,
  gameWeek?: number
): Promise<WeeklyTrainingCalibrationReport> {
  const club = await clubRepository.findById(clubId.toString());
  if (!club) {
    throw new Error(`Club not found: ${clubId}`);
  }

  const [reports, snapshots, persistedPlayers] = await Promise.all([
    trainingWeekRepository.listByClub(club.clubId),
    snapshotRepository.listByClub(club.clubId),
    playerRepository.listByClub(club.clubId)
  ]);
  const persistedPlayerMap = new Map(persistedPlayers.map((p) => [p.playerId, p]));
  const histories = buildTrainingHistories(reports);
  const talentByPlayer = new Map<number, ReturnType<typeof estimateTalentFromTrainingHistory>>();
  for (const history of histories) {
    talentByPlayer.set(history.playerId, estimateTalentFromTrainingHistory(history));
  }

  const talents = new Map<number, number | null>();
  for (const [playerId, talent] of talentByPlayer) {
    talents.set(playerId, talent.value);
  }
  const weeklyReport = buildWeeklyTrainingReport({
    players: histories.map((history) => ({ history })),
    gameWeek,
    talents
  });
  const latestSnapshot = snapshots.at(-1);
  const latestSnapshotPlayerMap = new Map(
    (latestSnapshot?.players ?? []).map((p) => [p.playerId, p])
  );
  const reportByPlayer = new Map(
    weeklyReport.players.map((playerReport) => [playerReport.playerId, playerReport])
  );
  const recommendationContexts = histories.flatMap((history) => {
    const currentWeek = history.weeks.find((week) => week.week === weeklyReport.gameWeek);
    const report = reportByPlayer.get(history.playerId);
    if (!currentWeek || !report) {
      return [];
    }
    const snapshotPlayer = latestSnapshotPlayerMap.get(history.playerId);
    const persistedPlayer = persistedPlayerMap.get(history.playerId);
    const talent = talentByPlayer.get(history.playerId) ?? null;
    const plannedSkill = resolvePlannedSkill({
      persistedPlayer,
      snapshotPlayer,
      currentSkills: currentWeek.skills,
      playerAge: currentWeek.playerAge,
      talent,
      history
    });
    const currentTrainingSkill = resolveCurrentTrainingSkill({
      persistedPlayer,
      snapshotPlayer,
      trainingConfiguration: club.training,
      fallbackSkill: report.training.skill
    });
    return [
      {
        player: {
          playerId: history.playerId,
          age: currentWeek.playerAge,
          position: resolvePlayerPosition(persistedPlayer, snapshotPlayer),
          skills: currentWeek.skills
        },
        weeklyReport: report,
        trainingHistory: history,
        talent,
        plannedSkill,
        currentTrainingSkill
      }
    ];
  });
  const recommendations = buildTrainingRecommendations(recommendationContexts);
  const recommendationByPlayer = new Map(
    recommendations.map((recommendation) => [recommendation.playerId, recommendation])
  );
  const advancedContexts = recommendationContexts.flatMap((context) => {
    const snapshotPlayer = latestSnapshotPlayerMap.get(context.player.playerId);
    const persistedPlayer = persistedPlayerMap.get(context.player.playerId);
    const currentWeek = context.trainingHistory.weeks.find(
      (week) => week.week === weeklyReport.gameWeek
    );
    if (!currentWeek) {
      return [];
    }
    const currentTrainingSkill = resolveCurrentTrainingSkill({
      persistedPlayer,
      snapshotPlayer,
      trainingConfiguration: club.training,
      fallbackSkill: currentWeek.skill
    });
    return [
      {
        ...context,
        trainingRecommendation: recommendationByPlayer.get(context.player.playerId),
        currentTraining: {
          skill: currentTrainingSkill ?? currentWeek.skill,
          kind: snapshotPlayer
            ? snapshotPlayer.training.advanced
              ? ("advanced" as const)
              : ("formation" as const)
            : currentWeek.kind === "missing"
              ? ("formation" as const)
              : currentWeek.kind,
          intensity: currentWeek.intensity
        }
      }
    ];
  });
  const advancedOptimization = optimizeAdvancedTrainingSlots(
    advancedContexts,
    weeklyReport.gameWeek
  );
  const calibrationPlayers: TrainingCalibrationPlayerContext[] = advancedContexts.map(
    (context) => ({
      player: context.player,
      trainingHistory: context.trainingHistory,
      currentTraining: context.currentTraining,
      currentlyAdvanced: context.currentTraining.kind === "advanced"
    })
  );

  const datasetSelection = selectTrainingCalibrationDataset(calibrationPlayers);
  return buildWeeklyTrainingCalibrationReport({
    players: datasetSelection.players,
    datasetSelection,
    gameWeek: weeklyReport.gameWeek,
    weeklyReport,
    recommendations,
    advancedOptimization
  });
}

function buildTrainingHistories(
  reports: readonly TrainingPageData["history"][number][]
): TrainingHistory[] {
  const weeksByPlayer = new Map<number, Array<ReturnType<typeof createTrainingWeek>>>();

  for (const report of reports) {
    let playerWeeks = weeksByPlayer.get(report.playerId);
    if (!playerWeeks) {
      playerWeeks = [];
      weeksByPlayer.set(report.playerId, playerWeeks);
    }
    playerWeeks.push(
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
    );
  }

  return [...weeksByPlayer.entries()].map(([playerId, weeks]) => ({ playerId, weeks }));
}

function toDomainSkills(skills: PersistedPlayerSkills): PlayerSkills {
  const domainSkills: PlayerSkills = {};

  for (const skill of DOMAIN_PLAYER_SKILLS) {
    const value = skills[skill];
    if (value !== undefined) {
      domainSkills[skill] = value;
    }
  }

  return domainSkills;
}

function toDomainSkillsChange(change: PersistedPlayerSkillsChange): PlayerSkillsChange {
  const domainChange: PlayerSkillsChange = {
    up: change.up,
    down: change.down
  };

  for (const skill of DOMAIN_PLAYER_SKILLS) {
    const value = change[skill];
    if (value !== undefined) {
      domainChange[skill] = value;
    }
  }

  return domainChange;
}

export async function importTrainingReports(
  clubId: number,
  reports: readonly PlayerTrainingWeekDto[]
): Promise<number> {
  for (const report of reports) {
    await trainingWeekRepository.save({
      clubId,
      playerId: report.playerId,
      gameWeek: report.gameWeek,
      season: report.season,
      seasonWeek: report.seasonWeek,
      date: new Date(report.date),
      type: report.trainedSkill,
      kind: report.kind,
      intensity: report.intensity,
      age: report.age,
      skills: toPersistedSkills(report.skills),
      skillsChange: toPersistedSkillsChange(report.skillsChange)
    });
  }

  return reports.length;
}

function toPersistedSkills(skills: PlayerTrainingWeekDto["skills"]): PersistedPlayerSkills {
  return {
    stamina: skills.stamina,
    keeper: skills.keeper,
    playmaking: skills.playmaking,
    passing: skills.passing,
    technique: skills.technique,
    defending: skills.defending,
    striker: skills.striker,
    pace: skills.pace
  };
}
function toPersistedSkillsChange(
  change: PlayerTrainingWeekDto["skillsChange"]
): PersistedPlayerSkillsChange {
  return {
    stamina: change.stamina,
    keeper: change.keeper,
    playmaking: change.playmaking,
    passing: change.passing,
    technique: change.technique,
    defending: change.defending,
    striker: change.striker,
    pace: change.pace,
    up: change.up,
    down: change.down
  };
}

function positionCodeToNumber(code: string | null | undefined): number | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  if (upper === "GK" || upper === "GOALKEEPER") return 0;
  if (upper === "DEF" || upper === "DEFENDER") return 1;
  if (upper === "MID" || upper === "MIDFIELDER") return 2;
  if (upper === "ATT" || upper === "STRIKER" || upper === "FORWARD") return 3;
  return null;
}

function mapPlayer(
  player: PersistedPlayerSnapshot,
  previousValue: number | null,
  latestByPlayer: ReadonlyMap<number, TrainingPageData["history"][number]>,
  talentEstimate: ReturnType<typeof estimateTalentFromTrainingHistory> | null,
  persistedPlayer?: PersistedPlayer | null
): TrainingPageData["players"][number] {
  const currentPositionNumber = positionCodeToNumber(persistedPlayer?.position);
  const trainingPosition = currentPositionNumber ?? player.training.position;

  return {
    id: player.id,
    playerId: player.playerId,
    name: player.name,
    countryName: player.countryName,
    age: player.age,
    form: player.form,
    skills: player.skills,
    training: {
      ...player.training,
      position: trainingPosition
    },
    value: player.value,
    wage: player.wage ?? null,
    valueChange: previousValue === null ? null : player.value - previousValue,
    latestReport: latestByPlayer.get(player.playerId) ?? null,
    talentEstimate,
    cards: player.cards ?? { yellow: 0, red: 0 },
    injury: player.injury ?? { days: null, severe: null }
  };
}

export * from "./types.js";

function trialPositionForTrainingPosition(
  position: number
): AdvancedTrainingCandidateContext["player"]["position"] {
  if (position === 0) return "goalkeeper";
  if (position === 1) return "defender";
  if (position === 3) return "striker";
  if (position === 2) return "midfielder";
  return null;
}

function trialSkillForTrainingPosition(position: number): SkillTrainingCostSkill | null {
  if (position === 0) return "keeper";
  if (position === 1) return "defending";
  if (position === 2) return "playmaking";
  if (position === 3) return "scoring";
  return null;
}

function buildSnapshotTrialContext(input: {
  player: PersistedPlayerSnapshot;
  trainingHistory: TrainingHistory;
  academyTalent: number | undefined;
}): AdvancedTrainingCandidateContext {
  const position = trialPositionForTrainingPosition(input.player.training.position);
  const skill = trialSkillForTrainingPosition(input.player.training.position);
  const hasTrainingTarget = position !== null && skill !== null;

  return {
    player: {
      playerId: input.player.playerId,
      age: input.player.age,
      position,
      skills: toDomainSnapshotSkills(input.player.skills)
    },
    trainingHistory: input.trainingHistory,
    currentTraining: {
      skill: skill ?? "stamina",
      kind: hasTrainingTarget
        ? input.player.training.advanced
          ? "advanced"
          : "formation"
        : "missing",
      intensity: 0
    },
    ...(hasTrainingTarget
      ? {
          trial: {
            projectedIntensity: DEFAULT_TRIAL_ADVANCED_PROJECTED_INTENSITY,
            ...(input.academyTalent !== undefined ? { academyTalent: input.academyTalent } : {})
          }
        }
      : {})
  };
}

function toDomainSnapshotSkills(skills: PersistedPlayerSnapshot["skills"]): PlayerSkills {
  const domainSkills: PlayerSkills = {};
  if (skills.stamina !== null) domainSkills.stamina = skills.stamina;
  if (skills.pace !== null) domainSkills.pace = skills.pace;
  if (skills.technique !== null) domainSkills.technique = skills.technique;
  if (skills.passing !== null) domainSkills.passing = skills.passing;
  if (skills.keeper !== null) domainSkills.keeper = skills.keeper;
  if (skills.defender !== null) domainSkills.defending = skills.defender;
  if (skills.playmaker !== null) domainSkills.playmaking = skills.playmaker;
  if (skills.striker !== null) domainSkills.striker = skills.striker;
  return domainSkills;
}

function normalizePlayerName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLocaleLowerCase();
}
function academyTalentForPromotedJunior(junior: PersistedJunior): number | null {
  if (
    junior.status !== "promoted" ||
    junior.currentLevel <= junior.initialLevel ||
    junior.initialWeeks <= junior.weeksLeft
  ) {
    return null;
  }

  const talent =
    (junior.initialWeeks - junior.weeksLeft) / (junior.currentLevel - junior.initialLevel);
  return Number.isFinite(talent) && talent > 0 ? talent : null;
}

function validSeniorTrainingWeekCount(history: TrainingHistory | null): number {
  if (!history) {
    return 0;
  }

  return history.weeks.filter(
    (week) =>
      (week.kind === "advanced" || week.kind === "formation") &&
      week.intensity !== undefined &&
      week.intensity > 0
  ).length;
}
