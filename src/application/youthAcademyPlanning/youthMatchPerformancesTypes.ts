export interface YouthPlayerMatchRating {
  rating: number;
  minutes: number;
  isImproved?: boolean;
}

export interface YouthMatchPerformancesDto {
  clubId: string;
  players: Record<string, YouthPlayerMatchPerformanceDto>;
}

export interface YouthPerformancesResponse extends YouthMatchPerformancesDto {
  academyPlayers: Array<Pick<import("./types.js").RealYouthAcademyPlayerPlan, "id" | "playerId" | "name" | "countryName" | "age" | "weeksRemaining" | "weeksInAcademy" | "skill" | "formation" | "observations" | "status">>;
}

export interface YouthPlayerMatchPerformanceDto {
  juniorId: number;
  calculatedPosition: "GK" | "DEF" | "MID" | "ATT" | "RELEASE" | null;
  gk: YouthPlayerMatchRating[];
  def: YouthPlayerMatchRating | null;
  mid: YouthPlayerMatchRating | null;
  att: YouthPlayerMatchRating | null;
}
