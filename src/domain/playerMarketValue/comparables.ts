import {
  estimatePlayerMarketValue,
  type PlayerMarketValueConfig
} from "./index.js";
import {
  DEVELOPMENT_PRIORITY_WEIGHTS,
  DEVELOPMENT_PROFILES,
  suggestDevelopmentProfile
} from "../playerDevelopment/index.js";
import type {
  DevelopmentProfile,
  DevelopmentPlayer,
  Formation
} from "../playerDevelopment/index.js";
import type { SkillKey, SkillSet } from "../types.js";
import { WEEKS_PER_SOKKER_SEASON, normalizeSeasonWeek } from "../sokker/calendar.js";
import { MARKET_CALIBRATION_CONFIG } from "./calibration-constants.js";
import type {
  ComparableDifference,
  ComparableMarketEstimate,
  FindMarketComparablesOptions,
  LowConfidenceReason,
  MarketCalibrationConfig,
  MarketComparable,
  MarketComparableTarget,
  PlayerTransferRecord,
  TransferDataQuality
} from "./calibration-types.js";
import type {
  MarketValueRange,
  PlayerMarketValueContext,
  PlayerMarketValuePlayerInput
} from "./types.js";

const VALID_MINIMUM_AGE = 15;
const VALID_MAXIMUM_AGE = 45;
const VALID_MAXIMUM_SKILL = 20;
/** 90% similarity equals a weighted distance of about 1.4 levels (the square root of two). */
const SIMILARITY_LOSS_PER_LEVEL = 0.1 / Math.SQRT2;
const MAXIMUM_MEDIUM_CONFIDENCE_DISPERSION = 0.55;

export function calculatePlayerMarketSimilarity(
  target: MarketComparableTarget,
  comparable: PlayerTransferRecord,
  config: MarketCalibrationConfig = MARKET_CALIBRATION_CONFIG,
  precomputedTargetProfile?: DevelopmentProfile | null
): number {
  const targetPlayer = readPlayer(target);
  const targetAge = typeof targetPlayer.age === "number" ? Math.floor(targetPlayer.age) : targetPlayer.age;
  const targetSeasonWeek = resolveTargetSeasonWeek(targetPlayer);
  const comparableSeasonWeek = resolveTransferSeasonWeek(comparable);
  if (!isWithinAgeAndSeasonWeekWindow(targetAge, targetSeasonWeek, comparable.age, comparableSeasonWeek, config)) {
    return 0;
  }

  const targetProfile =
    precomputedTargetProfile !== undefined
      ? precomputedTargetProfile
      : resolveProfile(targetPlayer, readContextProfile(target));
  const comparableProfile = resolveTransferProfile(comparable);
  const skillSimilarity = calculateSkillSimilarity(
    targetPlayer.skills,
    comparable.skills,
    targetProfile,
    config
  );
  if (skillSimilarity === null || skillSimilarity === 0) return 0;

  const ageSimilarity = calculateAgePenaltySimilarity(
    targetAge,
    targetSeasonWeek,
    comparable.age,
    comparableSeasonWeek
  );
  const profileSimilarity = calculateProfileSimilarity(
    targetProfile,
    comparableProfile,
    targetPlayer,
    comparable
  );
  return clamp(
    skillSimilarity - (1 - ageSimilarity) * 0.2 - (1 - profileSimilarity) * 0.2,
    0,
    1
  );
}

export function calculateComparableAgeSimilarity(targetAge: number, comparableAge: number): number {
  if (!isValidAge(targetAge) || !isValidAge(comparableAge)) return 0;
  return clamp(Math.exp(-Math.abs(Math.floor(targetAge) - Math.floor(comparableAge)) * 0.18), 0, 1);
}

export function calculateTransferRecencyWeight(
  transferDate: Date,
  asOfDate: Date,
  config: MarketCalibrationConfig = MARKET_CALIBRATION_CONFIG
): number {
  const ageInDays = Math.max(0, (asOfDate.getTime() - transferDate.getTime()) / 86_400_000);
  if (!Number.isFinite(ageInDays)) return 0;
  return clamp(Math.exp((-Math.log(2) * ageInDays) / config.recencyHalfLifeDays), 0, 1);
}

export function findMarketComparables(
  target: MarketComparableTarget,
  transfers: readonly PlayerTransferRecord[],
  options: FindMarketComparablesOptions = {}
): MarketComparable[] {
  const config = resolveCalibrationConfig(options);
  const targetPlayer = readPlayer(target);
  const targetAge = typeof targetPlayer.age === "number" ? Math.floor(targetPlayer.age) : targetPlayer.age;
  const targetSeasonWeek = resolveTargetSeasonWeek(targetPlayer);
  const targetProfile = resolveProfile(targetPlayer, readContextProfile(target));
  const asOfDate =
    options.asOfDate ?? options.beforeDateExclusive ?? latestTransferDate(transfers) ?? new Date(0);
  const beforeDate = options.beforeDateExclusive;
  const uniqueTransfers = deduplicateTransferRecords(transfers);

  return uniqueTransfers
    .filter((transfer) => isUsableTransferDate(transfer.transferDate))
    .filter((transfer) => {
      if (beforeDate && transfer.transferDate.getTime() >= beforeDate.getTime()) return false;
      if (!beforeDate && transfer.transferDate.getTime() > asOfDate.getTime()) return false;
      if (options.excludeTransferId && transfer.transferId === options.excludeTransferId)
        return false;
      if (
        options.excludePlayerId !== undefined &&
        transfer.playerId !== undefined &&
        transfer.playerId === options.excludePlayerId
      ) {
        return false;
      }
      const comparableSeasonWeek = resolveTransferSeasonWeek(transfer);
      if (
        !isWithinAgeAndSeasonWeekWindow(
          targetAge,
          targetSeasonWeek,
          transfer.age,
          comparableSeasonWeek,
          config
        )
      ) {
        return false;
      }
      if (
        config.requireMatchingProfile &&
        targetProfile !== null &&
        resolveTransferProfile(transfer) !== targetProfile
      ) {
        return false;
      }
      return true;
    })
    .map((transfer): MarketComparable | null => {
      const normalizedSalePrice = normalizeSalePrice(transfer, options, config);
      if (normalizedSalePrice === null || normalizedSalePrice <= 0) return null;
      const minPrice = options.minimumTransferPrice ?? config.minimumTransferPrice ?? 0;
      if (normalizedSalePrice < minPrice) return null;
      const similarityScore = calculatePlayerMarketSimilarity(target, transfer, config, targetProfile);
      const minSimilarity = options.minimumSimilarity ?? config.minimumSimilarity;
      if (similarityScore < minSimilarity) return null;
      const recencyWeight = calculateTransferRecencyWeight(transfer.transferDate, asOfDate, config);
      const dataQualityWeight = calculateTransferDataQualityWeight(
        assessTransferDataQuality(transfer, targetPlayer),
        config
      );
      const adjustedSimilarityScore = similarityScore * recencyWeight * dataQualityWeight;

      return {
        transfer,
        similarityScore,
        recencyWeight,
        dataQualityWeight,
        adjustedSimilarityScore,
        normalizedSalePrice,
        adjustedSalePrice: normalizedSalePrice,
        differences: calculateComparableDifferences(target, transfer)
      };
    })
    .filter((comparable): comparable is MarketComparable => comparable !== null)
    .sort(compareComparables)
    .slice(0, options.maxComparables ?? config.maxComparables);
}

export function adjustComparablePrice(
  target: MarketComparableTarget,
  comparable: MarketComparable | PlayerTransferRecord,
  config: MarketCalibrationConfig = MARKET_CALIBRATION_CONFIG,
  fundamentalConfig?: PlayerMarketValueConfig
): number {
  const transfer = "transfer" in comparable ? comparable.transfer : comparable;
  const normalizedPrice =
    "transfer" in comparable
      ? comparable.normalizedSalePrice
      : normalizeSalePrice(transfer, {}, config);
  if (normalizedPrice === null || normalizedPrice <= 0) return 0;

  const targetEstimate = estimatePlayerMarketValue(asContext(target), fundamentalConfig);
  const comparablePlayer = playerFromTransferRecord(transfer);
  const comparableEstimate = estimatePlayerMarketValue(
    { player: comparablePlayer },
    fundamentalConfig
  );
  if (comparableEstimate.estimatedValue.expected <= 0) return normalizedPrice;
  const ratio = targetEstimate.estimatedValue.expected / comparableEstimate.estimatedValue.expected;
  const boundedRatio = clamp(
    ratio,
    1 - config.maximumComparablePriceAdjustment,
    1 + config.maximumComparablePriceAdjustment
  );
  return roundMoney(normalizedPrice * boundedRatio);
}

export function estimateComparableMarketValue(
  target: MarketComparableTarget,
  transfers: readonly PlayerTransferRecord[],
  options: FindMarketComparablesOptions = {},
  fundamentalConfig?: PlayerMarketValueConfig
): ComparableMarketEstimate {
  const config = resolveCalibrationConfig(options);
  const selected = findMarketComparables(target, transfers, options).map((comparable) => ({
    ...comparable,
    adjustedSalePrice: adjustComparablePrice(target, comparable, config, fundamentalConfig)
  }));
  if (selected.length === 0) {
    return {
      comparables: [],
      estimatedValue: null,
      weightedAverage: null,
      weightedMedian: null,
      sampleSize: 0,
      confidence: "low",
      outliers: [],
      priceDispersion: { coefficient: null, low: 0, high: 0, median: null }
    };
  }

  const weightedAverage = calculateWeightedAverage(selected);
  const weightedMedian = calculateWeightedMedian(selected);
  const expected = roundMoney(weightedMedian * 0.65 + weightedAverage * 0.35);
  const priceDispersion = calculatePriceDispersion(selected);
  const confidence = calculateComparableConfidence(selected, priceDispersion, config);
  const estimatedValue = createComparableRange(expected, confidence, priceDispersion, config);
  return {
    comparables: selected,
    estimatedValue,
    weightedAverage,
    weightedMedian,
    sampleSize: selected.length,
    confidence,
    outliers: [],
    priceDispersion
  };
}

/** The part of the evidence that keeps a valuation at low confidence, if the sales explain it. */
export function findLowConfidenceReason(
  comparables: readonly MarketComparable[],
  config: MarketCalibrationConfig = MARKET_CALIBRATION_CONFIG
): LowConfidenceReason | null {
  if (comparables.length === 0) return "no_sales";
  if (comparables.length < config.minimumSamplesForMediumConfidence) return "few_sales";
  const { coefficient } = calculatePriceDispersion(comparables);
  return (coefficient ?? 1) > MAXIMUM_MEDIUM_CONFIDENCE_DISPERSION ? "dispersed_prices" : null;
}

/** Prices between which the middle half of the comparable sales falls. */
export function calculateCentralPriceRange(
  comparables: readonly MarketComparable[]
): { low: number; high: number } | null {
  if (comparables.length === 0) return null;
  const prices = comparables
    .map((comparable) => comparable.adjustedSalePrice)
    .sort((left, right) => left - right);
  return {
    low: roundMoney(interpolateQuantile(prices, 0.25)),
    high: roundMoney(interpolateQuantile(prices, 0.75))
  };
}

export function assessTransferDataQuality(
  transfer: PlayerTransferRecord,
  target?: PlayerMarketValuePlayerInput
): TransferDataQuality {
  if (transfer.dataQuality) return transfer.dataQuality;
  const profile = resolveTransferProfile(transfer) ?? resolveProfile(target ?? null, null);
  const profileDef = profile && Object.hasOwn(DEVELOPMENT_PROFILES, profile) ? DEVELOPMENT_PROFILES[profile] : null;
  const knownSkills = profileDef
    ? profileDef.relevantSkills.filter(
        ({ skill }) => skill !== "stamina" && readSkill(transfer.skills, skill) !== null
      ).length
    : Object.entries(transfer.skills).filter(
        ([key, value]) => key !== "stamina" && typeof value === "number" && Number.isFinite(value)
      ).length;
  const requiredSkills = profileDef
    ? profileDef.relevantSkills.filter(({ skill }) => skill !== "stamina").length
    : 4;
  if (isValidAge(transfer.age) && knownSkills >= requiredSkills) return "complete";
  if (isValidAge(transfer.age) && knownSkills >= 2) return "partial";
  return "weak";
}

const deduplicatedTransfersCache = new WeakMap<
  readonly PlayerTransferRecord[],
  PlayerTransferRecord[]
>();

export function deduplicateTransferRecords(
  transfers: readonly PlayerTransferRecord[]
): PlayerTransferRecord[] {
  const cached = deduplicatedTransfersCache.get(transfers);
  if (cached) return cached;
  const byKey = new Map<string, PlayerTransferRecord>();
  for (const transfer of transfers) {
    const key = transferKey(transfer);
    const current = byKey.get(key);
    if (
      !current ||
      transferQualityRank(transfer) > transferQualityRank(current) ||
      (transferQualityRank(transfer) === transferQualityRank(current) &&
        transferFingerprint(transfer) < transferFingerprint(current))
    ) {
      byKey.set(key, transfer);
    }
  }
  const result = [...byKey.values()].sort(compareTransfers);
  deduplicatedTransfersCache.set(transfers, result);
  return result;
}

export function transferKey(transfer: PlayerTransferRecord): string {
  if (transfer.transferId) return `id:${transfer.transferId}`;
  const date = Number.isFinite(transfer.transferDate.getTime())
    ? transfer.transferDate.toISOString()
    : "invalid-date";
  return `player:${transfer.playerId ?? "unknown"}|date:${date}|price:${transfer.salePrice}`;
}

function calculateSkillSimilarity(
  targetSkills: SkillSet,
  comparableSkills: SkillSet,
  profile: DevelopmentProfile | null,
  config?: MarketCalibrationConfig
): number | null {
  const profileDef = profile && Object.hasOwn(DEVELOPMENT_PROFILES, profile) ? DEVELOPMENT_PROFILES[profile] : null;
  const relevantSkills = profileDef
    ? profileDef.relevantSkills
    : Object.keys(targetSkills).map((skill) => ({
        skill: skill as SkillKey,
        priority: "supporting" as const,
        defaultTargetLevel: 0
      }));
  const known = relevantSkills
    .filter((item) => item.skill !== "stamina")
    .map((item) => ({
      ...item,
      target: readSkill(targetSkills, item.skill),
      comparable: readSkill(comparableSkills, item.skill)
    }))
    .filter(
      (item): item is typeof item & { target: number; comparable: number } =>
        item.target !== null && item.comparable !== null
    );
  if (known.length === 0) return null;

  const maxPrimaryDiff = config?.maxPrimarySkillDifference ?? 2;
  const hasSeverePrimaryMismatch = known.some(
    (item) => item.priority === "primary" && Math.abs(item.target - item.comparable) > maxPrimaryDiff
  );
  if (hasSeverePrimaryMismatch) return 0;

  const hasProminentSkillMismatch = known.some(
    (item) => item.target >= 6 && Math.abs(item.target - item.comparable) > 3
  );
  if (hasProminentSkillMismatch) return 0;

  const totalWeight = known.reduce(
    (total, item) => total + DEVELOPMENT_PRIORITY_WEIGHTS[item.priority],
    0
  );
  const squaredDistance = known.reduce(
    (total, item) =>
      total +
      Math.pow(item.target - item.comparable, 2) * DEVELOPMENT_PRIORITY_WEIGHTS[item.priority],
    0
  );
  // Root mean square: one wide gap costs more than the same gap spread over several skills.
  const levelDistance = Math.sqrt(squaredDistance / Math.max(totalWeight, 1));
  return clamp(1 - levelDistance * SIMILARITY_LOSS_PER_LEVEL, 0, 1);
}

/** Inside the season-week window an age of 18 and one of 19 can be a few weeks apart. */
function calculateAgePenaltySimilarity(
  targetAge: number | null | undefined,
  targetSeasonWeek: number | null,
  comparableAge: number,
  comparableSeasonWeek: number | null
): number {
  if (typeof targetAge !== "number") return 0;
  if (targetSeasonWeek === null || comparableSeasonWeek === null) {
    return calculateComparableAgeSimilarity(targetAge, comparableAge);
  }
  const weeksApart = Math.abs(
    (Math.floor(targetAge) - Math.floor(comparableAge)) * WEEKS_PER_SOKKER_SEASON +
      targetSeasonWeek -
      comparableSeasonWeek
  );
  const seasonsApart = Math.floor(weeksApart / WEEKS_PER_SOKKER_SEASON);
  return calculateComparableAgeSimilarity(targetAge, Math.floor(targetAge) + seasonsApart);
}

function calculateProfileSimilarity(
  targetProfile: DevelopmentProfile | null,
  comparableProfile: DevelopmentProfile | null,
  target: PlayerMarketValuePlayerInput,
  comparable: PlayerTransferRecord
): number {
  if (targetProfile && comparableProfile) {
    if (targetProfile === comparableProfile) return 1;
    if (formationForProfile(targetProfile) === formationForProfile(comparableProfile)) return 0.92;
    return 0.35;
  }
  const targetFormation = target.formation ?? formationForProfile(targetProfile);
  const comparableFormation = comparable.formation ?? formationForProfile(comparableProfile);
  if (targetFormation && comparableFormation)
    return targetFormation === comparableFormation ? 0.85 : 0.35;
  return 0.5;
}

function calculateComparableDifferences(
  target: MarketComparableTarget,
  comparable: PlayerTransferRecord
): ComparableDifference[] {
  const targetPlayer = readPlayer(target);
  const targetProfile = resolveProfile(targetPlayer, readContextProfile(target));
  const comparableProfile = resolveTransferProfile(comparable);
  const differences: ComparableDifference[] = [];
  if (targetPlayer.age !== comparable.age)
    differences.push({ type: "age", target: targetPlayer.age ?? 0, comparable: comparable.age });
  const profile = targetProfile ?? comparableProfile;
  const profileDef = profile && Object.hasOwn(DEVELOPMENT_PROFILES, profile) ? DEVELOPMENT_PROFILES[profile] : null;
  if (profileDef) {
    for (const { skill } of profileDef.relevantSkills) {
      if (skill === "stamina") continue;
      const targetLevel = readSkill(targetPlayer.skills, skill);
      const comparableLevel = readSkill(comparable.skills, skill);
      if (targetLevel !== null && comparableLevel !== null && targetLevel !== comparableLevel) {
        differences.push({
          type: "skill",
          skill,
          target: targetLevel,
          comparable: comparableLevel
        });
      }
    }
  }
  if (targetProfile !== comparableProfile) {
    differences.push({ type: "profile", target: targetProfile, comparable: comparableProfile });
  }
  return differences;
}

function resolveProfile(
  player: PlayerMarketValuePlayerInput | null,
  explicitProfile: DevelopmentProfile | null | undefined
): DevelopmentProfile | null {
  if (explicitProfile && Object.hasOwn(DEVELOPMENT_PROFILES, explicitProfile)) return explicitProfile;
  if (!player) return null;
  const developmentPlayer: DevelopmentPlayer = {
    playerId: player.playerId,
    age: player.age,
    skills: player.skills,
    formation: player.formation ?? formationFromTrainingPosition(player.training?.position),
    position: player.position,
    observedPosition: player.observedPosition
  };
  const suggested = suggestDevelopmentProfile(developmentPlayer).profile;
  return Object.hasOwn(DEVELOPMENT_PROFILES, suggested) ? suggested : null;
}

const transferProfileCache = new WeakMap<PlayerTransferRecord, DevelopmentProfile | null>();

function resolveTransferProfile(transfer: PlayerTransferRecord): DevelopmentProfile | null {
  if (transfer.developmentProfile && Object.hasOwn(DEVELOPMENT_PROFILES, transfer.developmentProfile)) {
    return transfer.developmentProfile;
  }
  const cached = transferProfileCache.get(transfer);
  if (cached !== undefined) return cached;
  const player = playerFromTransferRecord(transfer);
  const profile = resolveProfile(player, null);
  transferProfileCache.set(transfer, profile);
  return profile;
}

function readContextProfile(target: MarketComparableTarget): DevelopmentProfile | null {
  return "player" in target ? (target.developmentProfile ?? null) : (target.profile ?? null);
}

function readPlayer(target: MarketComparableTarget): PlayerMarketValuePlayerInput {
  return "player" in target ? target.player : target;
}

function asContext(target: MarketComparableTarget): PlayerMarketValueContext {
  return "player" in target ? target : { player: target };
}

export function playerFromTransferRecord(
  transfer: PlayerTransferRecord
): PlayerMarketValuePlayerInput {
  return {
    playerId: transfer.playerId ?? 0,
    age: transfer.age,
    skills: transfer.skills,
    formation: transfer.formation,
    profile: transfer.developmentProfile,
    sokkerValue: transfer.sokkerValue,
    value: transfer.normalizedSalePrice ?? transfer.salePrice
  };
}

function normalizeSalePrice(
  transfer: PlayerTransferRecord,
  options: FindMarketComparablesOptions,
  config: MarketCalibrationConfig
): number | null {
  const price = transfer.normalizedSalePrice ?? transfer.salePrice;
  if (!Number.isFinite(price) || price < 0) return null;
  if (transfer.normalizedSalePrice !== undefined && transfer.normalizedSalePrice !== null)
    return price;
  if (options.currencyNormalizer)
    return options.currencyNormalizer.normalize(price, transfer.currency);
  const baseCurrency = options.baseCurrency ?? config.baseCurrency;
  const currency = transfer.currency ?? baseCurrency;
  if (!baseCurrency || !currency || currency === baseCurrency) return price;
  const rate = options.currencyRates?.[currency] ?? config.currencyRates[currency];
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) return null;
  const normalized = price * rate;
  return Number.isFinite(normalized) && normalized >= 0 ? normalized : null;
}

function calculateTransferDataQualityWeight(
  quality: TransferDataQuality,
  config: MarketCalibrationConfig
): number {
  if (quality === "complete") return config.completeDataQualityWeight;
  if (quality === "partial") return config.partialDataQualityWeight;
  return config.weakDataQualityWeight;
}

function calculateComparableConfidence(
  comparables: readonly MarketComparable[],
  dispersion: { coefficient: number | null },
  config: MarketCalibrationConfig
): "low" | "medium" | "high" {
  if (comparables.length === 0) return "low";
  const averageSimilarity = weightedMetric(comparables, (item) => item.similarityScore);
  const averageRecency = weightedMetric(comparables, (item) => item.recencyWeight);
  const strongCount = comparables.filter(
    (item) =>
      item.dataQualityWeight >= config.completeDataQualityWeight && item.similarityScore >= 0.8
  ).length;
  if (
    strongCount >= config.minimumSamplesForHighConfidence &&
    averageSimilarity >= 0.8 &&
    averageRecency >= 0.6 &&
    (dispersion.coefficient ?? 1) <= 0.25
  ) {
    return "high";
  }
  if (
    comparables.length >= config.minimumSamplesForMediumConfidence &&
    averageSimilarity >= 0.65 &&
    (dispersion.coefficient ?? 1) <= MAXIMUM_MEDIUM_CONFIDENCE_DISPERSION
  ) {
    return "medium";
  }
  return "low";
}

function calculateWeightedAverage(comparables: readonly MarketComparable[]): number {
  const totalWeight = comparables.reduce((total, item) => total + item.adjustedSimilarityScore, 0);
  if (totalWeight <= 0) return 0;
  return roundMoney(
    comparables.reduce(
      (total, item) => total + item.adjustedSalePrice * item.adjustedSimilarityScore,
      0
    ) / totalWeight
  );
}

function calculateWeightedMedian(comparables: readonly MarketComparable[]): number {
  const ordered = [...comparables].sort(
    (left, right) =>
      left.adjustedSalePrice - right.adjustedSalePrice || compareComparables(left, right)
  );
  const totalWeight = ordered.reduce((total, item) => total + item.adjustedSimilarityScore, 0);
  let accumulated = 0;
  for (const item of ordered) {
    accumulated += item.adjustedSimilarityScore;
    if (accumulated >= totalWeight / 2) return item.adjustedSalePrice;
  }
  return ordered.at(-1)?.adjustedSalePrice ?? 0;
}

function calculatePriceDispersion(comparables: readonly MarketComparable[]): {
  coefficient: number | null;
  low: number;
  high: number;
  median: number | null;
} {
  if (comparables.length === 0) return { coefficient: null, low: 0, high: 0, median: null };
  const prices = comparables.map((item) => item.adjustedSalePrice);
  const median = calculateMedian(prices);
  const average = prices.reduce((total, price) => total + price, 0) / prices.length;
  const standardDeviation = Math.sqrt(
    prices.reduce((total, price) => total + Math.pow(price - average, 2), 0) / prices.length
  );
  return {
    coefficient: median > 0 ? standardDeviation / median : null,
    low: Math.min(...prices),
    high: Math.max(...prices),
    median
  };
}

function createComparableRange(
  expected: number,
  confidence: "low" | "medium" | "high",
  dispersion: { coefficient: number | null },
  config: MarketCalibrationConfig
): MarketValueRange {
  const spread = clamp(
    config.rangeSpreadByConfidence[confidence] + Math.min(dispersion.coefficient ?? 0, 0.5) * 0.15,
    0.1,
    0.5
  );
  return {
    low: Math.max(0, roundMoney(expected * (1 - spread))),
    expected: Math.max(0, roundMoney(expected)),
    high: Math.max(0, roundMoney(expected * (1 + spread)))
  };
}

function weightedMetric(
  comparables: readonly MarketComparable[],
  metric: (item: MarketComparable) => number
): number {
  const totalWeight = comparables.reduce((total, item) => total + item.adjustedSimilarityScore, 0);
  return totalWeight > 0
    ? comparables.reduce((total, item) => total + metric(item) * item.adjustedSimilarityScore, 0) /
        totalWeight
    : 0;
}

function resolveCalibrationConfig(options: FindMarketComparablesOptions): MarketCalibrationConfig {
  return {
    ...MARKET_CALIBRATION_CONFIG,
    ...(options.calibrationConfig ?? {}),
    ...(options.maxComparables === undefined ? {} : { maxComparables: options.maxComparables }),
    ...(options.minimumSimilarity === undefined
      ? {}
      : { minimumSimilarity: options.minimumSimilarity }),
    ...(options.requireMatchingProfile === undefined
      ? {}
      : { requireMatchingProfile: options.requireMatchingProfile }),
    ...(options.maxAgeDifference === undefined
      ? {}
      : { maxAgeDifference: options.maxAgeDifference }),
    ...(options.maxSeasonWeekDifference === undefined
      ? {}
      : { maxSeasonWeekDifference: options.maxSeasonWeekDifference }),
    ...(options.maxPrimarySkillDifference === undefined
      ? {}
      : { maxPrimarySkillDifference: options.maxPrimarySkillDifference }),
    ...(options.minimumTransferPrice === undefined
      ? {}
      : { minimumTransferPrice: options.minimumTransferPrice }),
    ...(options.baseCurrency === undefined ? {} : { baseCurrency: options.baseCurrency }),
    ...(options.currencyRates === undefined ? {} : { currencyRates: options.currencyRates })
  };
}

function compareComparables(left: MarketComparable, right: MarketComparable): number {
  return (
    right.similarityScore * right.dataQualityWeight -
      left.similarityScore * left.dataQualityWeight ||
    right.transfer.transferDate.getTime() - left.transfer.transferDate.getTime() ||
    transferKey(left.transfer).localeCompare(transferKey(right.transfer))
  );
}

function compareTransfers(left: PlayerTransferRecord, right: PlayerTransferRecord): number {
  return (
    left.transferDate.getTime() - right.transferDate.getTime() ||
    transferKey(left).localeCompare(transferKey(right))
  );
}

function latestTransferDate(transfers: readonly PlayerTransferRecord[]): Date | null {
  const latest = transfers
    .filter((transfer) => isUsableTransferDate(transfer.transferDate))
    .map((transfer) => transfer.transferDate.getTime())
    .sort((left, right) => right - left)[0];
  return latest === undefined ? null : new Date(latest);
}

function transferQualityRank(transfer: PlayerTransferRecord): number {
  const quality = transfer.dataQuality ?? "weak";
  return quality === "complete" ? 3 : quality === "partial" ? 2 : 1;
}

function transferFingerprint(transfer: PlayerTransferRecord): string {
  const skills = Object.entries(transfer.skills)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([skill, level]) => `${skill}:${level ?? "null"}`)
    .join(",");
  return [
    transfer.salePrice,
    transfer.normalizedSalePrice ?? "null",
    transfer.currency ?? "null",
    transfer.source,
    transfer.age,
    transfer.formation ?? "null",
    transfer.developmentProfile ?? "null",
    skills
  ].join("|");
}

function formationForProfile(profile: DevelopmentProfile | null): Formation | null {
  if (profile === "goalkeeper") return "GK";
  if (profile === "defender") return "DEF";
  if (profile === "midfielder") return "MID";
  if (profile === "forward") return "ATT";
  return null;
}

function formationFromTrainingPosition(position: number | undefined): Formation | null {
  if (position === undefined) return null;
  if (position === 0) return "GK";
  if (position === 1) return "DEF";
  if (position === 3) return "ATT";
  return "MID";
}

function readSkill(skills: SkillSet, skill: SkillKey): number | null {
  const mappedSkill = skill === "defender" ? "defending" : skill === "playmaker" ? "playmaking" : skill;
  const value =
    skills[skill] ?? (skills as Partial<Record<string, unknown>>)[mappedSkill];
  return typeof value === "number" && Number.isFinite(value)
    ? clamp(value, 0, VALID_MAXIMUM_SKILL)
    : null;
}

function isValidAge(age: number): boolean {
  return Number.isFinite(age) && age >= VALID_MINIMUM_AGE && age <= VALID_MAXIMUM_AGE;
}

function resolveTargetSeasonWeek(player: PlayerMarketValuePlayerInput): number | null {
  if (
    typeof player.seasonWeek === "number" &&
    Number.isInteger(player.seasonWeek) &&
    player.seasonWeek >= 1 &&
    player.seasonWeek <= WEEKS_PER_SOKKER_SEASON
  ) {
    return player.seasonWeek;
  }
  return safeNormalizeSeasonWeek(player.gameWeek);
}

function resolveTransferSeasonWeek(transfer: PlayerTransferRecord): number | null {
  return safeNormalizeSeasonWeek(transfer.gameWeek);
}

function safeNormalizeSeasonWeek(gameWeek: number | null | undefined): number | null {
  if (typeof gameWeek !== "number" || !Number.isInteger(gameWeek)) return null;
  try {
    return normalizeSeasonWeek(gameWeek);
  } catch {
    return null;
  }
}

function isWithinAgeAndSeasonWeekWindow(
  targetAge: number | null | undefined,
  targetSeasonWeek: number | null,
  comparableAge: number,
  comparableSeasonWeek: number | null,
  config: MarketCalibrationConfig
): boolean {
  if (typeof targetAge !== "number" || !isValidAge(targetAge) || !isValidAge(comparableAge)) {
    return true;
  }
  const maxAgeDiff = config.maxAgeDifference ?? 0;
  const maxWeekDiff = config.maxSeasonWeekDifference;
  if (
    targetSeasonWeek !== null &&
    comparableSeasonWeek !== null &&
    typeof maxWeekDiff === "number" &&
    Number.isFinite(maxWeekDiff) &&
    maxWeekDiff >= 0
  ) {
    const targetTotalWeeks = Math.floor(targetAge) * WEEKS_PER_SOKKER_SEASON + targetSeasonWeek;
    const comparableTotalWeeks =
      Math.floor(comparableAge) * WEEKS_PER_SOKKER_SEASON + comparableSeasonWeek;
    const effectiveMaxWeekDiff = maxAgeDiff * WEEKS_PER_SOKKER_SEASON + maxWeekDiff;
    return Math.abs(comparableTotalWeeks - targetTotalWeeks) <= effectiveMaxWeekDiff;
  }
  return Math.abs(Math.floor(targetAge) - Math.floor(comparableAge)) <= maxAgeDiff;
}

function isUsableTransferDate(date: Date): boolean {
  return date instanceof Date && Number.isFinite(date.getTime());
}

function calculateMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

function interpolateQuantile(sorted: readonly number[], quantile: number): number {
  const position = (sorted.length - 1) * quantile;
  const lower = sorted[Math.floor(position)]!;
  const upper = sorted[Math.ceil(position)]!;
  return lower + (upper - lower) * (position - Math.floor(position));
}

function roundMoney(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
