import {
  MongoClubRepository,
  MongoSnapshotRepository,
  MongoCountryRepository,
  findFinalMarketTransfersUpToDate,
  type PersistedSnapshot,
  type PersistedMarketTransfer
} from "@atlas/database";
import { 
  generateBasicDiagnostic, 
  type BasicDiagnostic,
  calibratePlayerMarketValue,
  resolveTransferGameWeek,
  type PlayerTransferRecord
} from "@atlas/domain";

import type { ClubId } from "../types.js";

const clubRepository = new MongoClubRepository();
const snapshotRepository = new MongoSnapshotRepository();
const countryRepository = new MongoCountryRepository();

const inFlightDiagnostics = new Map<string, Promise<BasicDiagnostic | null>>();
const diagnosticsCache = new Map<string, { data: BasicDiagnostic | null; timestamp: number }>();
const DIAGNOSTICS_CACHE_TTL_MS = 60_000;

export async function getIndividualTrainingDiagnostic(clubId: ClubId, playerId: number): Promise<BasicDiagnostic | null> {
  const club = await clubRepository.findById(clubId.toString());
  if (!club) throw new Error(`Club not found: ${clubId}`);
  const snapshot = (await snapshotRepository.findLatestNByPlayer(club.clubId, playerId, 1))[0];
  if (!snapshot?.players.length) return null;
  const diagnostic = createSnapshotDiagnostic(snapshot, club.currency);
  return { ...diagnostic, findings: diagnostic.findings.filter((finding) => finding.category === "training-potential") };
}

export function invalidateDiagnosticsCache(clubId?: ClubId): void {
  if (clubId) {
    diagnosticsCache.delete(String(clubId));
  } else {
    diagnosticsCache.clear();
  }
}

export async function getClubDiagnostic(clubId: ClubId): Promise<BasicDiagnostic | null> {
  const cacheKey = String(clubId);
  const cached = diagnosticsCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < DIAGNOSTICS_CACHE_TTL_MS) {
    return cached.data;
  }

  const existingInFlight = inFlightDiagnostics.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const compute = async (): Promise<BasicDiagnostic | null> => {
    const club = await clubRepository.findById(clubId.toString());

    if (!club) {
      throw new Error("Club not found: " + clubId);
    }

    const [latestSnapshot, clubCountry, rawTransfers] = await Promise.all([
      snapshotRepository.findLatestByClub(club.clubId),
      countryRepository.getById(club.country),
      findFinalMarketTransfersUpToDate(new Date())
    ]);

    if (!latestSnapshot) return null;

    const currencyRate = clubCountry?.currencyRate ?? 1;
    const currencyName = clubCountry?.currencyName ?? club.currency;
    const mappedTransfers = rawTransfers.map((t) =>
      mapMarketTransferToRecord(t, currencyName, currencyRate)
    );

    const result = createSnapshotDiagnostic(latestSnapshot, club.currency, mappedTransfers);
    diagnosticsCache.set(cacheKey, { data: result, timestamp: Date.now() });
    return result;
  };

  const executionPromise = compute().finally(() => {
    inFlightDiagnostics.delete(cacheKey);
  });

  inFlightDiagnostics.set(cacheKey, executionPromise);
  return executionPromise;
}

export function createSnapshotDiagnostic(
  snapshot: PersistedSnapshot,
  currency: string | null,
  transfers: PlayerTransferRecord[] = []
): BasicDiagnostic {
  return generateBasicDiagnostic(
    {
      id: snapshot.id,
      players: snapshot.players.map((player) => {
        let calibratedValue: number | null = null;
        
        if (player.age >= 30 && player.playerId) {
           const context = {
             player: {
               playerId: player.playerId,
               age: player.age,
               skills: player.skills
             }
           };
           const calibration = calibratePlayerMarketValue(context, transfers);
           // Only use it if we found actual comparable transfers on the market
            if (calibration.comparableEstimate) {
              calibratedValue = calibration.calibratedValue.expected;
           }
        }

        return {
          id: player.id,
          playerId: player.playerId,
          name: player.name,
          age: player.age,
          wage: { amount: player.wage, currency },
          value: { amount: player.value, currency },
          calibratedValue: calibratedValue ? { amount: calibratedValue, currency } : null,
          form: player.form,
          availabilityStatus: player.availabilityStatus,
          observedPosition: player.observedPosition,
          position: positionFromTraining(player.training.position),
          skills: player.skills
        };
      })
    },
    snapshot.importedAt
  );
}

function mapMarketTransferToRecord(
  transfer: PersistedMarketTransfer,
  currencyName: string,
  currencyRate: number
): PlayerTransferRecord {
  const transferRate = currencyRate > 1 ? currencyRate : 4;
  return {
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

function positionFromTraining(positionNum: number): string | null {
  switch (positionNum) {
    case 0: return "GK";
    case 1: return "DEF";
    case 2: return "MID";
    case 3: return "ATT";
    default: return null;
  }
}

