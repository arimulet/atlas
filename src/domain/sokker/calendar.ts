const SEASON_61_BASE_GAME_WEEK = 976;
export const WEEKS_PER_SOKKER_SEASON = 13;

export function calculateGameWeek(season: number, seasonWeek: number): number {
  if (
    Number.isInteger(season) === false ||
    Number.isInteger(seasonWeek) === false ||
    seasonWeek < 1 ||
    seasonWeek > WEEKS_PER_SOKKER_SEASON
  ) {
    throw new Error(`Unsupported Sokker season/week ${season}/${seasonWeek}.`);
  }

  return SEASON_61_BASE_GAME_WEEK + (season - 61) * WEEKS_PER_SOKKER_SEASON + seasonWeek - 1;
}

export function getSokkerSeason(gameWeek: number): number {
  if (Number.isInteger(gameWeek) === false || gameWeek < SEASON_61_BASE_GAME_WEEK) {
    throw new Error("Unsupported Sokker game week " + gameWeek);
  }

  return 61 + Math.floor((gameWeek - SEASON_61_BASE_GAME_WEEK) / WEEKS_PER_SOKKER_SEASON);
}

export function normalizeSeasonWeek(gameWeek: number): number {
  if (Number.isInteger(gameWeek) === false || gameWeek < SEASON_61_BASE_GAME_WEEK) {
    throw new Error(
      "Unsupported Sokker game week " +
        gameWeek +
        "; expected an integer at or after " +
        SEASON_61_BASE_GAME_WEEK +
        "."
    );
  }

  return ((gameWeek - SEASON_61_BASE_GAME_WEEK) % WEEKS_PER_SOKKER_SEASON) + 1;
}

/** Players turn a year older when the season starts, early on Saturday (UTC). */
const REFERENCE_GAME_WEEK = 1223;
const REFERENCE_GAME_WEEK_START = Date.UTC(2026, 11, 19, 5);
const MILLISECONDS_PER_WEEK = 7 * 86_400_000;

/**
 * The market sync labels a sale with the week in which it runs, so a sale closed just before the
 * week change is stored one week ahead. At a season change that makes the player look a year
 * younger than they are. A label may only be moved back, never forward.
 */
export function resolveTransferGameWeek(gameWeek: number, transferDate: Date): number {
  const elapsedWeeks = Math.floor(
    (transferDate.getTime() - REFERENCE_GAME_WEEK_START) / MILLISECONDS_PER_WEEK
  );
  if (!Number.isFinite(elapsedWeeks)) return gameWeek;
  return REFERENCE_GAME_WEEK + elapsedWeeks === gameWeek - 1 ? gameWeek - 1 : gameWeek;
}

export function addSokkerWeeks(ageYYWW: number, weeksToAdd: number): number {
  if (weeksToAdd === 0) return ageYYWW;
  const years = Math.floor(ageYYWW);
  const baseWeeks = Math.round((ageYYWW - years) * 100);
  const totalWeeksSinceBirth = years * WEEKS_PER_SOKKER_SEASON + baseWeeks;
  const newTotal = totalWeeksSinceBirth + weeksToAdd;

  let newYears = Math.floor(newTotal / WEEKS_PER_SOKKER_SEASON);
  let newWeeks = newTotal % WEEKS_PER_SOKKER_SEASON;

  if (Math.abs(newWeeks) < 1e-9 && newYears > 0) {
    newYears -= 1;
    newWeeks = WEEKS_PER_SOKKER_SEASON;
  }

  return newYears + newWeeks / 100;
}
