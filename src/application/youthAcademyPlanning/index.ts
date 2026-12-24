import {
  MongoClubRepository,
  MongoCountryRepository,
  MongoJuniorRepository,
  MongoSnapshotRepository,
  PlayerModel
} from "@atlas/database";
import type { PersistedSnapshot } from "@atlas/database";
import { getSokkerSeason, normalizeSeasonWeek, WEEKS_PER_SOKKER_SEASON } from "@atlas/domain";
import type {
  RealYouthAcademyPlayerPlan,
  RealYouthAcademyPlanning,
  YouthAcademyCategory,
  YouthAcademyEvidence,
  YouthAcademyObservedPlayer,
  YouthAcademySignal,
  YouthAcademyWarning
} from "./types.js";
import { ClubId, buildClubOperatingSettings } from "@atlas/application";

const clubRepository = new MongoClubRepository();
const juniorRepository = new MongoJuniorRepository();
const snapshotRepository = new MongoSnapshotRepository();
const countryRepository = new MongoCountryRepository();

const inFlightYouthAcademy = new Map<string, Promise<RealYouthAcademyPlanning>>();
const youthAcademyCache = new Map<string, { data: RealYouthAcademyPlanning; timestamp: number }>();
const YOUTH_ACADEMY_CACHE_TTL_MS = 60_000;

export function invalidateYouthAcademyCache(clubId?: ClubId): void {
  if (clubId) {
    youthAcademyCache.delete(String(clubId));
  } else {
    youthAcademyCache.clear();
  }
}

export const getRealYouthAcademyPlanning = async (
  clubId: ClubId
): Promise<RealYouthAcademyPlanning> => {
  const cacheKey = String(clubId);
  const cached = youthAcademyCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < YOUTH_ACADEMY_CACHE_TTL_MS) {
    return cached.data;
  }

  const existingInFlight = inFlightYouthAcademy.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const compute = async (): Promise<RealYouthAcademyPlanning> => {
    const club = await clubRepository.findById(clubId.toString());

    if (!club) {
      throw new Error(`Club not found: ${clubId}`);
    }

  const [snapshots, currentJuniors, allCountries, clubPlayers] = await Promise.all([
    snapshotRepository.listByClub(club.clubId),
    juniorRepository.listByClub(club.clubId),
    countryRepository.getAll(),
    PlayerModel.find({ clubId: club.clubId }).select({ countryId: 1, countryName: 1 }).lean()
  ]);

  const countryNameById = new Map<number, string>();
  for (const country of allCountries) {
    if (country.countryId && country.name) {
      countryNameById.set(country.countryId, country.name);
    }
  }
  for (const player of clubPlayers) {
    if (player.countryId && player.countryName && !countryNameById.has(player.countryId)) {
      countryNameById.set(player.countryId, player.countryName);
    }
  }

  const settings = buildClubOperatingSettings(club);
  const academyInvestment = settings.effective.preferences["academy.investment"] ?? "balanced";

  const snapshotsWithJuniors = snapshots.filter((snapshot) => snapshot.juniors.length > 0);
  const latest = snapshotsWithJuniors.at(-1) ?? null;

  if (!latest) {
    return buildEmptyPlanning(clubId, academyInvestment);
  }

  const currentJuniorById = new Map(currentJuniors.map((junior) => [junior.juniorId, junior]));
  const latestCompletedTrainingSkillChanges =
    calculateLatestCompletedYouthSkillChanges(snapshotsWithJuniors);
    
  const historyByJuniorId = new Map<number, import("./types.js").YouthSkillHistoryEntry[]>();
  const snapshotsSorted = [...snapshotsWithJuniors].sort(
    (a, b) => (a.gameWeek ?? 0) - (b.gameWeek ?? 0)
  );

  for (const snapshot of snapshotsSorted) {
    if (snapshot.gameWeek === null) continue;
    const season = getSokkerSeason(snapshot.gameWeek);
    const seasonWeek = normalizeSeasonWeek(snapshot.gameWeek);

    for (const junior of snapshot.juniors) {
      if (junior.skill === null) continue;

      const history = historyByJuniorId.get(junior.playerId) ?? [];
      if (!history.some((h) => h.gameWeek === snapshot.gameWeek)) {
        history.push({
          gameWeek: snapshot.gameWeek,
          season,
          seasonWeek,
          skill: junior.skill
        });
      }
      historyByJuniorId.set(junior.playerId, history);
    }
  }
    
  const warnings: YouthAcademyWarning[] = [];
  const observedPlayers: YouthAcademyObservedPlayer[] = latest.juniors.map((p) => {
    const currentJunior = currentJuniorById.get(p.playerId);
    const countryId = currentJunior?.countryId ?? club.country ?? null;
    const countryName = countryId !== null ? (countryNameById.get(countryId) ?? null) : null;

    return {
      id: p.id,
      playerId: p.playerId,
      name: p.name,
      countryId,
      countryName,
      age: p.age,
      initialLevel: currentJunior?.initialLevel ?? p.initialLevel,
      initialWeeks: currentJunior?.initialWeeks ?? null,
      weeksRemaining: p.weeksRemaining,
      skill: p.skill,
      skillChange: latestCompletedTrainingSkillChanges.get(p.playerId) ?? null,
      formation: currentJunior?.formation ?? null,
      observations: currentJunior?.observations ?? "",
      status: p.status
    };
  });

  const playerPlans = observedPlayers.map((player) => classifyYouthPlayer(player, latest.week, historyByJuniorId.get(player.playerId) ?? []));

  const categoryCounts: Record<YouthAcademyCategory, number> = {
    standout_prospect: 0,
    ready_for_promotion: 0,
    follow_up: 0,
    stagnation_risk: 0,
    insufficient_data: 0
  };

  for (const plan of playerPlans) {
    categoryCounts[plan.category]++;
  }

  if (snapshotsWithJuniors.length < 2) {
    warnings.push({
      code: "insufficient_youth_snapshots",
      message:
        "Hay pocos snapshots de cantera; las proyecciones de promocion dependen de los datos observados actuales.",
      evidence: [
        { kind: "observed", label: "Snapshots de cantera", value: snapshotsWithJuniors.length }
      ]
    });
  }

    const result: RealYouthAcademyPlanning = {
      clubId,
      snapshotId: latest.id,
      snapshotDate: latest.snapshotDate.toISOString().slice(0, 10),
      observed: {
        players: observedPlayers,
        coverage: {
          totalYouthCount: observedPlayers.length,
          youthsWithWeeksRemaining: observedPlayers.filter((p) => p.weeksRemaining !== null).length,
          youthsWithSkill: observedPlayers.length
        },
        source: "snapshot.juniors"
      },
      manual: {
        academyInvestment
      },
      derived: {
        categoryCounts,
        players: playerPlans
      },
      warnings
    };

    youthAcademyCache.set(cacheKey, { data: result, timestamp: Date.now() });
    return result;
  };

  const executionPromise = compute().finally(() => {
    inFlightYouthAcademy.delete(cacheKey);
  });

  inFlightYouthAcademy.set(cacheKey, executionPromise);
  return executionPromise;
};

function buildEmptyPlanning(clubId: ClubId, academyInvestment: string): RealYouthAcademyPlanning {
  return {
    clubId,
    snapshotId: null,
    snapshotDate: null,
    observed: {
      players: [],
      coverage: {
        totalYouthCount: 0,
        youthsWithWeeksRemaining: 0,
        youthsWithSkill: 0
      },
      source: "snapshot.juniors"
    },
    manual: {
      academyInvestment
    },
    derived: {
      categoryCounts: {
        standout_prospect: 0,
        ready_for_promotion: 0,
        follow_up: 0,
        stagnation_risk: 0,
        insufficient_data: 0
      },
      players: []
    },
    warnings: [
      {
        code: "no_youth_snapshots",
        message:
          "Sin snapshots de cantera importados para este club; importa un snapshot de escuela juvenil para analizar prospectos.",
        evidence: [{ kind: "observed", label: "Snapshots de cantera", value: 0 }]
      }
    ]
  };
}

function classifyYouthPlayer(
  player: YouthAcademyObservedPlayer,
  currentSeasonWeek: number | null,
  history: import("./types.js").YouthSkillHistoryEntry[]
): RealYouthAcademyPlayerPlan {
  const signals: YouthAcademySignal[] = [];
  const warnings: YouthAcademyWarning[] = [];
  const evidence: YouthAcademyEvidence[] = [
    { kind: "observed", label: "Nombre", value: player.name },
    { kind: "observed", label: "Edad", value: player.age }
  ];

  if (player.weeksRemaining !== null) {
    evidence.push({ kind: "observed", label: "Semanas restantes", value: player.weeksRemaining });
  }

  const weeksInAcademy =
    player.initialWeeks !== null && player.weeksRemaining !== null
      ? player.initialWeeks - player.weeksRemaining + 1
      : null;

  if (weeksInAcademy !== null) {
    evidence.push({ kind: "derived", label: "Weeks in academy", value: weeksInAcademy });
  }

  if (player.skill !== null) {
    evidence.push({ kind: "observed", label: "Skill", value: player.skill });
  }

  const projectedPromotionAge = calculateProjectedPromotionAge({
    age: player.age,
    currentSeasonWeek,
    weeksRemaining: player.weeksRemaining
  });
  const developmentMetrics = calculateYouthDevelopmentMetrics({
    initialLevel: player.initialLevel,
    initialWeeks: player.initialWeeks,
    currentLevel: player.skill,
    weeksRemaining: player.weeksRemaining
  });

  if (projectedPromotionAge !== null) {
    evidence.push({
      kind: "derived",
      label: "Projected promotion age",
      value: projectedPromotionAge
    });
  }

  let category: YouthAcademyCategory = "follow_up";
  let severity: RealYouthAcademyPlayerPlan["severity"] = "info";
  let confidence: RealYouthAcademyPlayerPlan["confidence"] = "medium";
  let rationale = "Youth player in standard academy development.";

  const isReady =
    player.status === "ready_for_promotion" ||
    (player.weeksRemaining !== null && player.weeksRemaining <= 0);

  const isHigh = isHighLevel(player.skill);

  if (isReady) {
    category = "ready_for_promotion";
    severity = "info";
    confidence = player.weeksRemaining !== null ? "high" : "medium";
    rationale =
      "The youth player has completed their development cycle and is ready for promotion to the first team.";
    signals.push({
      code: "youth_ready_for_promotion",
      severity: "info",
      confidence,
      message: "Ready for promotion to the first team.",
      evidence
    });
  } else if (
    isHigh &&
    (player.age <= 17 || (player.weeksRemaining !== null && player.weeksRemaining <= 4))
  ) {
    category = "standout_prospect";
    severity = "low";
    confidence = player.weeksRemaining !== null ? "high" : "medium";
    rationale = "Standout prospect with high skill level and favorable promotion outlook.";
    signals.push({
      code: "standout_youth_prospect",
      severity: "low",
      confidence,
      message: "Standout prospect with high estimated talent.",
      evidence
    });
  } else if (weeksInAcademy !== null && weeksInAcademy >= 16 && !isHigh) {
    category = "stagnation_risk";
    severity = "medium";
    confidence = "medium";
    rationale = "Youth player with long tenure in academy and average skill level.";
    signals.push({
      code: "youth_stagnation_risk",
      severity,
      confidence,
      message: "Stagnation risk due to extended tenure without reaching a high level.",
      evidence
    });
  } else if (player.weeksRemaining === null || player.skill === null) {
    if (player.weeksRemaining === null) {
      warnings.push({
        code: "missing_weeks_remaining",
        message: "Missing weeks remaining; exact promotion date cannot be projected.",
        evidence
      });
    }
    if (player.skill === null) {
      warnings.push({
        code: "missing_skill",
        message: "Missing skill; confidence in talent evaluation is reduced.",
        evidence
      });
    }
  }

  return {
    id: player.id,
    playerId: player.playerId,
    name: player.name,
    countryId: player.countryId ?? null,
    countryName: player.countryName ?? null,
    age: player.age,
    initialLevel: player.initialLevel,
    initialWeeks: player.initialWeeks,
    weeksRemaining: player.weeksRemaining,
    weeksInAcademy,
    projectedPromotionAge,
    projectedPromotionWeek: calculateProjectedPromotionWeek(currentSeasonWeek, player.weeksRemaining),
    skill: player.skill,
    skillChange: player.skillChange,
    levelPops: developmentMetrics.levelPops,
    talent: developmentMetrics.talent,
    expectedLevel: developmentMetrics.expectedLevel,
    formation: player.formation,
    observations: player.observations,
    status: player.status,
    category,
    severity,
    confidence,
    rationale,
    signals,
    warnings,
    history
  };
}

function isHighLevel(skill: number | null): boolean {
  return skill !== null && skill >= 8;
}

export function calculateLatestCompletedYouthSkillChanges(
  snapshots: readonly PersistedSnapshot[]
): Map<number, number> {
  const datedSnapshots = [...snapshots].sort((a, b) => {
    const dateDifference = b.snapshotDate.getTime() - a.snapshotDate.getTime();
    return dateDifference || b.importedAt.getTime() - a.importedAt.getTime();
  });
  const latest = datedSnapshots[0];
  const maxIntervalMs = 14 * 24 * 60 * 60 * 1000;

  // Weeks remaining drop by one per academy update, so they identify consecutive updates even
  // when several syncs share a season week or a season week is skipped.
  const previousUpdate = latest
    ? datedSnapshots.slice(1).find((snapshot) => countYouthUpdatesBetween(latest, snapshot) > 0)
    : undefined;
  if (latest && previousUpdate) {
    const isPreviousUpdate =
      countYouthUpdatesBetween(latest, previousUpdate) === 1 &&
      latest.snapshotDate.getTime() - previousUpdate.snapshotDate.getTime() <= maxIntervalMs;
    return isPreviousUpdate ? compareYouthSnapshotSkills(latest, previousUpdate) : new Map();
  }

  if (latest && isValidYouthSeasonWeek(latest.week)) {
    const previousWeek = latest.week === 1 ? WEEKS_PER_SOKKER_SEASON : latest.week - 1;
    const previous = datedSnapshots.find((snapshot) =>
      isValidYouthSeasonWeek(snapshot.week) && snapshot.week !== latest.week
    );
    if (!previous || previous.week !== previousWeek ||
        latest.snapshotDate.getTime() - previous.snapshotDate.getTime() > maxIntervalMs) {
      return new Map();
    }
    return compareYouthSnapshotSkills(latest, previous);
  }

  const latestSnapshotByGameWeek = new Map<number, PersistedSnapshot>();

  for (const snapshot of snapshots) {
    if (snapshot.gameWeek === null) {
      continue;
    }

    const currentSnapshot = latestSnapshotByGameWeek.get(snapshot.gameWeek);
    if (currentSnapshot === undefined || isMoreRecentSnapshot(snapshot, currentSnapshot)) {
      latestSnapshotByGameWeek.set(snapshot.gameWeek, snapshot);
    }
  }

  const gameWeeks = Array.from(latestSnapshotByGameWeek.keys()).sort((a, b) => b - a);
  
  if (gameWeeks.length < 2) {
    return new Map();
  }

  const latestWeek = gameWeeks[0] as number;
  const previousWeek = latestWeek - 1;

  const latestCompletedTraining = latestSnapshotByGameWeek.get(latestWeek) ?? null;
  const previousCompletedTraining = latestSnapshotByGameWeek.get(previousWeek) ?? null;

  if (!latestCompletedTraining || !previousCompletedTraining) {
    return new Map();
  }

  return compareYouthSnapshotSkills(latestCompletedTraining, previousCompletedTraining);
}

function isValidYouthSeasonWeek(week: number | null): week is number {
  return week !== null && Number.isInteger(week) && week >= 1 && week <= WEEKS_PER_SOKKER_SEASON;
}

function countYouthUpdatesBetween(latest: PersistedSnapshot, previous: PersistedSnapshot): number {
  const previousWeeksByJuniorId = new Map(
    previous.juniors.map((junior) => [junior.playerId, junior.weeksRemaining] as const)
  );

  for (const junior of latest.juniors) {
    const previousWeeks = previousWeeksByJuniorId.get(junior.playerId);
    if (junior.weeksRemaining !== null && previousWeeks !== null && previousWeeks !== undefined) {
      return previousWeeks - junior.weeksRemaining;
    }
  }

  return 0;
}

function compareYouthSnapshotSkills(
  latest: PersistedSnapshot,
  previous: PersistedSnapshot
): Map<number, number> {
  const previousSkillByJuniorId = new Map(
    previous.juniors.map((junior) => [junior.playerId, junior.skill] as const)
  );

  return new Map(
    latest.juniors.flatMap((junior) => {
      const previousSkill = previousSkillByJuniorId.get(junior.playerId);

      if (junior.skill === null || previousSkill === null || previousSkill === undefined) {
        return [];
      }

      return [[junior.playerId, junior.skill - previousSkill] as const];
    })
  );
}

function isMoreRecentSnapshot(candidate: PersistedSnapshot, current: PersistedSnapshot): boolean {
  if (candidate.importedAt.getTime() !== current.importedAt.getTime()) {
    return candidate.importedAt.getTime() > current.importedAt.getTime();
  }

  return candidate.snapshotDate.getTime() >= current.snapshotDate.getTime();
}

export function calculateYouthDevelopmentMetrics(input: {
  initialLevel: number | null;
  initialWeeks: number | null;
  currentLevel: number | null;
  weeksRemaining: number | null;
}): {
  levelPops: number | null;
  talent: number | null;
  expectedLevel: number | null;
} {
  if (input.currentLevel === null) {
    return { levelPops: null, talent: null, expectedLevel: null };
  }

  const levelPops = input.initialLevel === null ? null : Math.max(0, input.currentLevel - input.initialLevel);

  if (input.currentLevel >= 17) {
    return { levelPops, talent: null, expectedLevel: 17 };
  }

  if (
    levelPops === null || levelPops <= 0 ||
    input.initialWeeks === null ||
    input.weeksRemaining === null ||
    input.initialWeeks <= input.weeksRemaining
  ) {
    return {
      levelPops,
      talent: null,
      expectedLevel: input.weeksRemaining === null || input.weeksRemaining < 0
        ? null
        : Math.min(17, input.currentLevel + Math.floor(input.weeksRemaining / 4))
    };
  }

  const talent = (input.initialWeeks - input.weeksRemaining) / levelPops;

  return {
    levelPops,
    talent,
    expectedLevel: Math.min(17, input.currentLevel + Math.floor(input.weeksRemaining / talent))
  };
}

export function calculateProjectedPromotionAge(input: {
  age: number;
  currentSeasonWeek: number | null;
  weeksRemaining: number | null;
}): number | null {
  if (
    input.weeksRemaining === null ||
    input.currentSeasonWeek === null ||
    input.currentSeasonWeek < 1 ||
    input.currentSeasonWeek > WEEKS_PER_SOKKER_SEASON
  ) {
    return null;
  }

  const seasonChanges = Math.floor(
    (input.currentSeasonWeek - 1 + input.weeksRemaining) / WEEKS_PER_SOKKER_SEASON
  );

  return input.age + seasonChanges;
}

export function calculateProjectedPromotionWeek(
  currentSeasonWeek: number | null,
  weeksRemaining: number | null
): number | null {
  if (
    currentSeasonWeek === null || !Number.isInteger(currentSeasonWeek) ||
    currentSeasonWeek < 1 || currentSeasonWeek > WEEKS_PER_SOKKER_SEASON ||
    weeksRemaining === null || !Number.isInteger(weeksRemaining) || weeksRemaining < 0
  ) return null;

  return ((currentSeasonWeek - 1 + weeksRemaining) % WEEKS_PER_SOKKER_SEASON) + 1;
}
export * from "./types.js";
export * from "./youthMatchPerformancesTypes.js";
export * from "./getYouthPerformances.js";
export * from "./updateObservations.js";

