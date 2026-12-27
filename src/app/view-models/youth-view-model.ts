import type { RealYouthAcademyPlayerPlan, RealYouthAcademyPlanning } from "@atlas/web/app/types";
import { skillLevelLabel } from "./skill-level-label";

export type YouthStatusLabel = "In academy" | "Promotion" | "Promoted" | "Attention" | "Review";
export type YouthPromotionLabel = "Ready" | "Promoted";

export interface YouthLevelValue {
  value: number;
  label: string | null;
  change: number | null;
}

export interface YouthPlayerRow {
  id: string;
  name: string;
  countryName?: string | null;
  age: number;
  position: string | null;
  level: YouthLevelValue | null;
  expectedLevel: number | null;
  isExpectedLevelEstimated: boolean;
  expectedAge: number | null;
  expectedWeek: number | null;
  promotionAssessment: YouthPromotionAssessment;
  initialWeeks: number | null;
  levelPops: number | null;
  talent: number | null;
  weeksLeft: number | null;
  isNew: boolean;
  progress: number | null;
  attentions: YouthPlayerAttention[];
  promotion: YouthPromotionLabel | null;
  status: YouthStatusLabel | null;
  history: import("@atlas/web/app/types").YouthSkillHistoryEntry[];
}

export type YouthPromotionAssessment = "excellent" | "acceptable" | "late" | "very-late" | "unknown";

export function assessYouthPromotion(
  age: number | null,
  level: number | null,
  week: number | null
): YouthPromotionAssessment {
  if (age === null || level === null || week === null || !Number.isInteger(age) ||
      !Number.isInteger(level) || level < 0 || level > 17 ||
      !Number.isInteger(week) || week < 1 || week > 13) return "unknown";

  const excellentAge = level <= 8 ? 16 : level <= 10 ? 17 : level <= 12 ? 18 : 19;
  const adjustedAge = age + (week >= 8 ? 0.5 : 0);
  if (adjustedAge <= excellentAge) return "excellent";
  if (adjustedAge <= excellentAge + 1) return "acceptable";
  if (adjustedAge <= excellentAge + 2) return "late";
  return "very-late";
}

export interface YouthPlayerAttention {
  id: string;
  message: string;
  severity: RealYouthAcademyPlayerPlan["severity"];
}
export function createYouthPlayerRows(planning: RealYouthAcademyPlanning | null): YouthPlayerRow[] {
  return (planning?.derived.players ?? []).map((player) => ({
    id: player.id,
    name: player.name,
    countryName: player.countryName ?? null,
    age: player.age,
    position: null,
    level:
      player.skill === null
        ? null
        : {
            value: player.skill,
            label: skillLevelLabel(player.skill),
            change: player.skillChange
          },
    expectedLevel: player.expectedLevel,
    isExpectedLevelEstimated: player.expectedLevel !== null && player.talent === null && player.skill !== null && player.skill < 17,
    expectedAge: player.projectedPromotionAge,
    expectedWeek: player.projectedPromotionWeek ?? null,
    promotionAssessment: assessYouthPromotion(player.projectedPromotionAge, player.expectedLevel, player.projectedPromotionWeek ?? null),
    initialWeeks: player.initialWeeks,
    levelPops: player.levelPops,
    talent: player.talent,
    weeksLeft: player.weeksRemaining,
    isNew: player.weeksInAcademy === 1,
    progress: null,
    attentions: youthAttentionForPlayer(player),
    promotion: youthPromotionForPlayer(player),
    status: youthStatusForPlayer(player),
    history: player.history ?? []
  }));
}

function youthAttentionForPlayer(player: RealYouthAcademyPlayerPlan): YouthPlayerAttention[] {
  return [
    ...player.signals
      .filter((signal) => signal.code !== "standout_youth_prospect")
      .map((signal) => ({
        id: signal.code,
        message: signal.message,
        severity: signal.severity
      })),
    ...player.warnings.map((warning) => ({
      id: warning.code,
      message: youthWarningMessage(warning.code),
      severity: "info" as const
    }))
  ];
}
function youthStatusForPlayer(player: RealYouthAcademyPlayerPlan): YouthStatusLabel {
  if (player.category === "stagnation_risk") {
    return "Attention";
  }

  if (player.status === "ready_for_promotion") {
    return "Promotion";
  }

  if (player.status === "promoted") {
    return "Promoted";
  }

  if (player.warnings.length > 0) {
    return "Review";
  }

  return "In academy";
}

function youthPromotionForPlayer(player: RealYouthAcademyPlayerPlan): YouthPromotionLabel | null {
  if (player.status === "ready_for_promotion") {
    return "Ready";
  }

  if (player.status === "promoted") {
    return "Promoted";
  }

  return null;
}

function youthWarningMessage(code: string): string {
  const messages: Record<string, string> = {
    missing_weeks_remaining: "Missing weeks-left data",
    missing_skill: "Missing current-level data",
    no_youth_snapshots: "No youth snapshots available",
    insufficient_youth_snapshots: "Youth history is limited"
  };

  return messages[code] ?? "Youth data requires review";
}
