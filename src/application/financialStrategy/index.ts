import { MongoClubRepository, MongoCountryRepository, MongoSnapshotRepository } from "@atlas/database";
import {
  assessClubFinancialPosition,
  buildClubFinancialPosition,
  type ClubFinancialAssessment,
  type ClubFinancialPosition,
  type FinancialPositionContext,
  type PlayerMarketValueEstimate,
  type SquadMarketValueAssessment,
  type SquadMarketValueRankingEntry
} from "@atlas/domain";
import { getSquadAssessment } from "../squadPlanning/index.js";
import type { SquadAssessmentData } from "../squadPlanning/types.js";
import type { ClubId } from "../types.js";
import { convertWageCurrency } from "./wage-currency.js";
import { financialCacheVersion, invalidateFinancialAssessmentCache } from "./cache-version.js";
import { measureActionQueue, recordActionQueueCache } from "../action-queue-timing.js";

export { invalidateFinancialAssessmentCache };

const clubRepository = new MongoClubRepository();
const snapshotRepository = new MongoSnapshotRepository();

const inFlightFinancialAssessments = new Map<string, { version: string; promise: Promise<ClubFinancialAssessment> }>();
const financialAssessmentCache = new Map<string, { data: ClubFinancialAssessment; timestamp: number; version: string }>();
const FINANCIAL_ASSESSMENT_CACHE_TTL_MS = 60 * 1000;

export async function getClubFinancialAssessment(clubId: ClubId): Promise<ClubFinancialAssessment> {
  const cacheKey = String(clubId);
  const now = Date.now();
  const version = financialCacheVersion(clubId);

  const cached = financialAssessmentCache.get(cacheKey);
  if (cached && cached.version === version && now - cached.timestamp < FINANCIAL_ASSESSMENT_CACHE_TTL_MS) {
    recordActionQueueCache("financial", "hit");
    return cached.data;
  }

  const inFlight = inFlightFinancialAssessments.get(cacheKey);
  if (inFlight?.version === version) {
    recordActionQueueCache("financial", "inflight");
    return inFlight.promise;
  }

  recordActionQueueCache("financial", "miss");
  const promise = (async () => {
      const context = await measureActionQueue("financial_context", () => getClubFinancialContext(clubId));
      const assessment = assessClubFinancialPosition(context);
      if (financialCacheVersion(clubId) === version) {
        financialAssessmentCache.set(cacheKey, { data: assessment, timestamp: Date.now(), version });
      }
      return assessment;
  })().finally(() => {
      if (inFlightFinancialAssessments.get(cacheKey)?.promise === promise) {
        inFlightFinancialAssessments.delete(cacheKey);
      }
  });

  inFlightFinancialAssessments.set(cacheKey, { version, promise });
  return promise;
}

export async function getClubFinancialPosition(clubId: ClubId): Promise<ClubFinancialPosition> {
  const context = await getClubFinancialContext(clubId);
  return buildClubFinancialPosition(context);
}

export async function getClubFinancialContext(clubId: ClubId): Promise<FinancialPositionContext> {
  const club = await measureActionQueue("financial_club", () => clubRepository.findById(clubId.toString()));
  if (!club) throw new Error(`Club not found: ${clubId}`);

  const [latest, squadAssessment, minimumCashReserve] = await Promise.all([
    measureActionQueue("financial_snapshot", () => snapshotRepository.findLatestByClub(club.clubId)),
    getSquadAssessment(clubId),
    resolveMinimumCashReserve(club.currency)
  ]);
  const roleByPlayer = new Map(
    squadAssessment.players.map((player) => [player.playerId, player.role] as const)
  );

  return {
    club: { budget: club.budget, currency: club.currency, minimumCashReserve },
    players: (latest?.players ?? []).map((player) => ({
      playerId: player.playerId,
      wage: player.wage,
      active: true,
      squadRole: roleByPlayer.get(player.playerId) ?? null
    })),
    trainers: club.staff.map((trainer) => ({
      trainerId: trainer.trainerId,
      salary: trainer.salary,
      active: trainer.active,
      contracted: trainer.contracted
    })),
    squadMarketValue: buildSquadMarketValueAssessment(squadAssessment),
    squadAssessment,
    marketProjections: squadAssessment.depthPlayers
      .map((player) => player.marketProjection)
      .filter((projection): projection is NonNullable<typeof projection> => projection !== null),
    squadPlayerCount: latest?.players.length ?? 0
  };
}

const MINIMUM_CASH_RESERVE_USD = 4_000_000;
const USD_CURRENCY_NAMES = ["u$s", "USD"];

/** Returns null when the exchange rate is unknown, which leaves only the payroll reserve. */
async function resolveMinimumCashReserve(currency: string): Promise<number | null> {
  if (USD_CURRENCY_NAMES.includes(currency)) return MINIMUM_CASH_RESERVE_USD;
  const countries = await new MongoCountryRepository().getAll().catch(() => []);
  return convertWageCurrency(MINIMUM_CASH_RESERVE_USD, "u$s", currency, countries);
}

function buildSquadMarketValueAssessment(
  assessment: SquadAssessmentData
): SquadMarketValueAssessment | null {
  const players = assessment.depthPlayers
    .map((player) => player.marketValue)
    .filter((value): value is NonNullable<typeof value> => value !== null)
    .map((value) => toMarketValueEstimate(value));
  if (players.length === 0) return null;

  const ranking: SquadMarketValueRankingEntry[] = [...players]
    .sort(
      (left, right) =>
        right.estimatedValue.expected - left.estimatedValue.expected ||
        left.playerId - right.playerId
    )
    .map((player, index) => ({
      playerId: player.playerId,
      expectedValue: player.estimatedValue.expected,
      rank: index + 1
    }));
  const values = players.map((player) => player.estimatedValue.expected);
  const totalEstimatedValue = values.reduce((total, value) => total + value, 0);

  return {
    players,
    ranking,
    totalEstimatedValue,
    averageEstimatedValue: values.length > 0 ? totalEstimatedValue / values.length : 0,
    medianEstimatedValue: median(values),
    mostValuablePlayerIds:
      ranking.length > 0 && ranking[0] !== undefined
        ? ranking
            .filter((entry) => entry.expectedValue === ranking[0]!.expectedValue)
            .map((entry) => entry.playerId)
        : []
  };
}

function toMarketValueEstimate(
  value: NonNullable<SquadAssessmentData["depthPlayers"][number]["marketValue"]>
): PlayerMarketValueEstimate {
  return {
    ...value.fundamental,
    estimatedValue: value.calibratedValue,
    estimatedMarketValue: value.calibratedValue,
    confidence: value.confidence,
    reasons: value.reasons
  };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 0
    ? ((ordered[middle - 1] ?? 0) + (ordered[middle] ?? 0)) / 2
    : (ordered[middle] ?? 0);
}
