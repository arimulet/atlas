import {
  ADVANCED_TRAINING_CUTOFF_AGE,
  estimateTalentFromTrainingHistory,
  getSokkerSeason,
  NEUTRAL_HISTORICAL_TALENT,
  normalizeSeasonWeek,
  planSharedTraining,
  PlayerDevelopmentPlanner,
  resolveProjectionTalent,
  toTalentCostFactor,
  WEEKS_PER_SOKKER_SEASON,
  type DevelopmentProfile,
  type DevelopmentTrainingCalendar,
  type SharedTrainingInput,
  type SharedTrainingPlayerInput,
  type SharedTrainingSession,
  type TrainingBlock,
  type TrainingHistory
} from "@atlas/domain";
import type { PersistedPlayerDevelopmentOverride, PersistedPlayerSnapshot } from "@atlas/database";

const BLOCK_BY_PROFILE: Readonly<Record<DevelopmentProfile, TrainingBlock | null>> = {
  goalkeeper: null,
  defender: "DEF",
  midfielder: "MID",
  forward: "ATT"
};

let lastPlan: { signature: string; sessions: ReturnType<typeof planSharedTraining> } | null = null;

export interface PlayerSharedTraining {
  sessions: readonly SharedTrainingSession[];
  calendar?: DevelopmentTrainingCalendar;
  /** Age on the path scale when advanced training stops. Null if the player is already older. */
  formationFromAge: number | null;
}

/** Plans the sessions of every outfield player from the synchronized squad. */
export function planSquadSharedTraining(input: {
  players: readonly PersistedPlayerSnapshot[];
  histories: ReadonlyMap<number, TrainingHistory>;
  overrides: ReadonlyMap<number, Pick<PersistedPlayerDevelopmentOverride, "profile">>;
  snapshotGameWeek: number | null;
}): Map<number, PlayerSharedTraining> {
  if (input.snapshotGameWeek === null) return new Map();
  const lastTraining = findLastTraining(input.histories, input.snapshotGameWeek);
  const lastTrainedGameWeek = lastTraining?.week ?? input.snapshotGameWeek;
  const calendar = lastTraining
    ? { lastTrainedGameWeek, lastTrainedDate: lastTraining.date }
    : undefined;
  // The snapshot can already show the age of a season that has not trained yet.
  const seasonsSinceTraining =
    getSokkerSeason(input.snapshotGameWeek) - getSokkerSeason(lastTrainedGameWeek);
  const players = input.players.flatMap((player) => {
    const shared = toSharedPlayer(
      player,
      input.histories.get(player.playerId) ?? null,
      input.overrides.get(player.playerId)?.profile ?? null
    );
    return shared ? [{ ...shared, age: shared.age - seasonsSinceTraining }] : [];
  });
  const sessions = planWithCache({ players, lastTrainedGameWeek });

  return new Map(
    players.map((player) => {
      const weeksUntilCutoff =
        (ADVANCED_TRAINING_CUTOFF_AGE - player.age) * WEEKS_PER_SOKKER_SEASON -
        normalizeSeasonWeek(lastTrainedGameWeek);
      return [
        player.playerId,
        {
          sessions: sessions.get(player.playerId) ?? [],
          calendar,
          formationFromAge:
            weeksUntilCutoff >= 0
              ? player.age + seasonsSinceTraining + weeksUntilCutoff / WEEKS_PER_SOKKER_SEASON
              : null
        }
      ];
    })
  );
}

/** Player detail asks for the same plan twice. The signature covers the whole input. */
function planWithCache(input: SharedTrainingInput): ReturnType<typeof planSharedTraining> {
  const signature = JSON.stringify(input);
  if (lastPlan?.signature !== signature) {
    lastPlan = { signature, sessions: planSharedTraining(input) };
  }
  return lastPlan.sessions;
}

export function formationForTrainingPosition(position: number): "GK" | TrainingBlock {
  if (position === 0) return "GK";
  if (position === 1) return "DEF";
  if (position === 3) return "ATT";
  return "MID";
}

/** The current week can be in the snapshot before its training report exists. */
function findLastTraining(
  histories: ReadonlyMap<number, TrainingHistory>,
  snapshotGameWeek: number
): TrainingHistory["weeks"][number] | undefined {
  return [...histories.values()]
    .flatMap((history) => history.weeks)
    .filter(
      (week) => week.week <= snapshotGameWeek && week.kind !== "missing" && week.intensity > 0
    )
    .reduce<TrainingHistory["weeks"][number] | undefined>(
      (latest, week) => (!latest || week.week > latest.week ? week : latest),
      undefined
    );
}

function toSharedPlayer(
  player: PersistedPlayerSnapshot,
  history: TrainingHistory | null,
  configuredProfile: DevelopmentProfile | null
): SharedTrainingPlayerInput | null {
  const formation = formationForTrainingPosition(player.training.position);
  const profile =
    configuredProfile ??
    new PlayerDevelopmentPlanner().createPlan({
      playerId: player.playerId,
      skills: player.skills,
      age: player.age,
      formation,
      observedPosition: player.observedPosition
    }).suggestion.profile;
  const projectBlock = BLOCK_BY_PROFILE[profile];
  if (!projectBlock || formation === "GK") return null;
  const talent = resolveProjectionTalent(
    history ? estimateTalentFromTrainingHistory(history) : null
  );

  return {
    playerId: player.playerId,
    age: player.age,
    projectBlock,
    trainingBlock: formation,
    isAdvanced: player.training.advanced,
    skills: player.skills,
    history,
    talentFactor: toTalentCostFactor(talent.value ?? NEUTRAL_HISTORICAL_TALENT)
  };
}
