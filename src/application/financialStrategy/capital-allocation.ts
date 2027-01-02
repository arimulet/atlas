import {
  assessInvestmentSafety,
  buildCapitalAllocationPlan,
  inferPositionFromSkills,
  simulatePlayerAcquisition,
  type CapitalAllocationContext,
  type CapitalAllocationPlan,
  type InvestmentSafetyAssessment,
  type PlayerAcquisitionSimulationInput,
  type PlayerAcquisitionSimulationResult,
  type PlayerMarketValueEstimate,
  type PlayerTransferRecord,
  type DevelopmentProfile,
  analyzeSquadDepth,
  generateSquadPlanningRecommendations,
  resolveTransferGameWeek
} from "@atlas/domain";
import {
  findFinalMarketTransfersUpToDate,
  findLatestFinalMarketTransferByPlayerId,
  type PersistedMarketTransfer,
  PlayerModel,
  MarketTransferCurrentModel,
  MongoClubRepository,
  MongoCountryRepository
} from "@atlas/database";
import { convertWageCurrency } from "./wage-currency.js";
import { getClubFinancialAssessment } from "./index.js";
import { getSquadAssessment, type SquadPlanningBundleData } from "../squadPlanning/index.js";
import { getTrainingPageData } from "../training/index.js";
import type { SquadAssessmentData } from "../squadPlanning/types.js";
import type { ClubId } from "../types.js";

const clubRepository = new MongoClubRepository();
const countryRepository = new MongoCountryRepository();

export async function getCapitalAllocationPlan(clubId: ClubId): Promise<CapitalAllocationPlan> {
  const context = await getCapitalAllocationContext(clubId);
  return buildCapitalAllocationPlan(context);
}

export async function getInvestmentSafety(
  clubId: ClubId,
  amount: number
): Promise<InvestmentSafetyAssessment> {
  const financialAssessment = await getClubFinancialAssessment(clubId);
  return assessInvestmentSafety(financialAssessment, amount);
}

export async function simulatePlayerAcquisitionApplication(
  clubId: ClubId,
  input: PlayerAcquisitionSimulationInput
): Promise<PlayerAcquisitionSimulationResult> {
  const clubIdStr = clubId.toString();
  const club = await (
    /^[0-9a-fA-F]{24}$/.test(clubIdStr)
      ? clubRepository.findById(clubIdStr)
      : clubRepository.findByClubId(Number(clubId))
  ).catch(() => null);
  const [context, training, transfers, clubCountry] = await Promise.all([
    getCapitalAllocationContext(clubId),
    getTrainingPageData(clubId).catch(() => null),
    findFinalMarketTransfersUpToDate(new Date()).catch(() => []),
    club?.country ? countryRepository.getById(club.country).catch(() => null) : null
  ]);

  const currencyRate = clubCountry?.currencyRate ?? 1;
  const currencyName = clubCountry?.currencyName ?? club?.currency ?? "u$s";

  const weeklyWage = await resolveWageInClubCurrency(input, club?.currency ?? currencyName);
  let enrichedInput: PlayerAcquisitionSimulationInput = { ...input, weeklyWage };

  // If playerId is provided and skills/age are missing, lookup from database
  if (input.playerId && (!input.skills || Object.keys(input.skills).length === 0)) {
    const playerId = input.playerId;
    const [playerDoc, currentTransferDoc, histTransferDoc] = await Promise.all([
      PlayerModel.findOne({ playerId }).lean().catch(() => null),
      MarketTransferCurrentModel.findOne({ playerId }).lean().catch(() => null),
      findLatestFinalMarketTransferByPlayerId(playerId).catch(() => null)
    ]);

    const rawSkills = ((playerDoc?.skills ?? currentTransferDoc?.player.skills ?? histTransferDoc?.skills ?? {}) as Record<string, number>);
    const resolvedSkills: Record<string, number> = {
      stamina: rawSkills.stamina ?? 0,
      pace: rawSkills.pace ?? 0,
      technique: rawSkills.technique ?? 0,
      passing: rawSkills.passing ?? 0,
      keeper: rawSkills.keeper ?? 0,
      defender: rawSkills.defender ?? rawSkills.defending ?? 0,
      playmaker: rawSkills.playmaker ?? rawSkills.playmaking ?? 0,
      striker: rawSkills.striker ?? rawSkills.scoring ?? 0
    };
    if (typeof rawSkills.form === "number") {
      resolvedSkills.form = rawSkills.form;
    }
    const resolvedAge = playerDoc?.age ?? currentTransferDoc?.player.age ?? histTransferDoc?.age ?? input.age ?? null;
    const resolvedName = playerDoc?.name ?? currentTransferDoc?.player.name ?? histTransferDoc?.name ?? input.name ?? null;
    const resolvedWage = playerDoc?.wage ?? weeklyWage;
    let resolvedPosition = playerDoc?.position ?? input.position ?? null;

    if (!resolvedPosition && Object.keys(resolvedSkills).length > 0) {
      resolvedPosition = inferPositionFromSkills(resolvedSkills);
    }

    enrichedInput = {
      ...input,
      name: resolvedName,
      age: resolvedAge,
      skills: resolvedSkills,
      position: resolvedPosition,
      weeklyWage: resolvedWage
    };
  }

  const activeAdvancedTraineeCount =
    training?.players?.filter((p) => p.training?.advanced === true).length ?? 0;

  return simulatePlayerAcquisition(
    {
      financialAssessment: context.financialAssessment,
      squadDepth: context.depthAnalysis,
      squadPlanning: context.squadPlanning,
      squadPlayers: context.squadPlayers,
      currentGameWeek: context.currentGameWeek,
      trainingConfiguration: training?.configuration ?? null,
      activeAdvancedTraineeCount,
      marketTransfers: transfers.map((t) => mapPersistedToTransferRecord(t, currencyName, currencyRate))
    },
    enrichedInput
  );
}

async function resolveWageInClubCurrency(
  input: PlayerAcquisitionSimulationInput,
  clubCurrency: string
): Promise<number | null> {
  const wage = input.weeklyWage ?? null;
  const wageCurrency = input.weeklyWageCurrency;
  if (wage === null || !wageCurrency || wageCurrency === clubCurrency) return wage;
  const countries = await countryRepository.getAll().catch(() => []);
  return convertWageCurrency(wage, wageCurrency, clubCurrency, countries);
}

function mapPersistedToTransferRecord(
  transfer: PersistedMarketTransfer,
  _currencyName: string = "u$s",
  currencyRate: number = 4
): PlayerTransferRecord {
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
      defender: (transfer.skills as Record<string, number | undefined>).defending ?? (transfer.skills as Record<string, number | undefined>).defender ?? null,
      playmaker: (transfer.skills as Record<string, number | undefined>).playmaking ?? (transfer.skills as Record<string, number | undefined>).playmaker ?? null,
      striker: transfer.skills.striker ?? null
    },
    developmentProfile: (transfer.profile as DevelopmentProfile | null) ?? null,
    source: "imported",
    salePriceType: "final_sale",
    dataQuality: "complete"
  };
}

export async function getCapitalAllocationContext(
  clubId: ClubId,
  planning?: Promise<SquadPlanningBundleData>
): Promise<CapitalAllocationContext> {
  const [financialAssessment, squadAssessment, bundle] = await Promise.all([
    getClubFinancialAssessment(clubId),
    planning ? planning.then((result) => result.assessment) : getSquadAssessment(clubId),
    planning ?? Promise.resolve(null)
  ]);
  const depthAnalysis = bundle?.depth ?? analyzeSquadDepth(squadAssessment.depthPlayers, {
    currentGameWeek: squadAssessment.currentGameWeek
  });
  const squadPlanning = bundle?.recommendations ?? generateSquadPlanningRecommendations({
    depthAnalysis,
    players: squadAssessment.depthPlayers
  });
  return {
    financialAssessment,
    currentGameWeek: squadAssessment.currentGameWeek,
    squadPlanning,
    depthAnalysis,
    playerMarketValues: buildPlayerMarketValues(squadAssessment),
    marketProjections: squadAssessment.depthPlayers
      .map((player) => player.marketProjection)
      .filter((projection): projection is NonNullable<typeof projection> => projection !== null),
    squadPlayers: squadAssessment.depthPlayers,
    playerProfiles: squadAssessment.depthPlayers.map((player) => ({
      playerId: player.playerId,
      profile: player.profile
    }))
  };
}

function buildPlayerMarketValues(assessment: SquadAssessmentData): PlayerMarketValueEstimate[] {
  return assessment.depthPlayers
    .map((player) => player.marketValue)
    .filter((value): value is NonNullable<typeof value> => value !== null)
    .map((value) => ({
      ...value.fundamental,
      estimatedValue: value.calibratedValue,
      estimatedMarketValue: value.calibratedValue,
      confidence: value.confidence,
      reasons: value.reasons
    }));
}
