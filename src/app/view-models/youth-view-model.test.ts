import { describe, expect, it } from "vitest";

import type { RealYouthAcademyPlanning } from "@atlas/web/app/types";
import { assessYouthPromotion, createYouthPlayerRows } from "./youth-view-model";

describe("assessYouthPromotion", () => {
  it.each([
    [19, 13, 7, "excellent"], [19, 13, 8, "acceptable"],
    [18, 9, 8, "late"], [19, 9, 8, "very-late"],
    [16, 8, 1, "excellent"], [17, 11, 13, "excellent"],
    [20, 12, 1, "late"]
  ] as const)("assesses age %i level %i week %i", (age, level, week, expected) => {
    expect(assessYouthPromotion(age, level, week)).toBe(expected);
  });

  it("does not assess missing or invalid data", () => {
    expect(assessYouthPromotion(19, 13, null)).toBe("unknown");
    expect(assessYouthPromotion(19, 13, 14)).toBe("unknown");
  });
});

describe("youth view model", () => {
  it("maps observed youth fields without inventing position or progress", () => {
    const planning = createPlanning();

    const rows = createYouthPlayerRows(planning);

    expect(rows[0]).toMatchObject({
      id: "youth-1",
      name: "Ana Silva",
      countryName: "Argentina",
      age: 16,
      position: null,
      level: { value: 8, label: "solid", change: 1 },
      expectedLevel: 8,
      expectedAge: null,
      initialWeeks: 8,
      levelPops: 2,
      talent: 4,
      weeksLeft: 0,
      progress: null,
      promotion: "Ready",
      status: "Promotion"
    });
  });

  it("marks only the juniors in their first academy week as new", () => {
    const planning = createPlanning();
    planning.derived.players[0]!.weeksInAcademy = 1;

    expect(createYouthPlayerRows(planning).map((row) => row.isNew)).toEqual([true, false]);
  });

  it("maps each player attention for inline display", () => {
    const rows = createYouthPlayerRows(createPlanning());

    expect(rows[0]?.attentions).toEqual([
      {
        id: "youth_ready_for_promotion",
        message: "Ready for promotion",
        severity: "info"
      }
    ]);
    expect(rows[1]?.attentions).toEqual([
      {
        id: "youth_stagnation_risk",
        message: "Stagnation risk",
        severity: "medium"
      },
      {
        id: "missing_skill",
        message: "Missing current-level data",
        severity: "info"
      }
    ]);
  });
  it("uses the persisted promotion status instead of inferring it from weeks", () => {
    const planning = createPlanning();
    const academyPlayerPlanning = {
      ...planning,
      derived: {
        ...planning.derived,
        players: [{ ...planning.derived.players[0]!, status: "in_academy" as const }]
      }
    };

    const academyRows = createYouthPlayerRows(academyPlayerPlanning);

    expect(academyRows[0]?.promotion).toBeNull();

    const promotedPlayerPlanning = {
      ...planning,
      derived: {
        ...planning.derived,
        players: [{ ...planning.derived.players[0]!, status: "promoted" as const }]
      }
    };

    const promotedRows = createYouthPlayerRows(promotedPlayerPlanning);

    expect(promotedRows[0]?.promotion).toBe("Promoted");
  });
});

function createPlanning(): RealYouthAcademyPlanning {
  return {
    clubId: "club-1",
    snapshotId: "snapshot-1",
    snapshotDate: "2026-08-14",
    observed: {
      players: [],
      coverage: {
        totalYouthCount: 2,
        youthsWithWeeksRemaining: 2,
        youthsWithSkill: 1
      },
      source: "snapshot.juniors"
    },
    manual: { academyInvestment: "balanced" },
    derived: {
      categoryCounts: {
        standout_prospect: 0,
        ready_for_promotion: 1,
        follow_up: 0,
        stagnation_risk: 1,
        insufficient_data: 0
      },
      players: [
        {
          id: "youth-1",
          externalId: null,
          name: "Ana Silva",
          countryName: "Argentina",
          age: 16,
          initialLevel: 6,
          initialWeeks: 8,
          weeksRemaining: 0,
          weeksInAcademy: 5,
          projectedPromotionAge: null,
          skill: 8,
          skillChange: 1,
          levelPops: 2,
          talent: 4,
          expectedLevel: 8,
          formation: null, observations: "",
          status: "ready_for_promotion",
          category: "ready_for_promotion",
          severity: "info",
          confidence: "high",
          rationale: "Ready",
          signals: [
            {
              code: "youth_ready_for_promotion",
              severity: "info",
              confidence: "high",
              message: "Ready for promotion",
              evidence: []
            }
          ],
          warnings: [] as import("@atlas/web/app/types").RealYouthAcademyWarning[],
          history: [] as import("@atlas/web/app/types").YouthSkillHistoryEntry[]
        },
        {
          id: "youth-2",
          externalId: null,
          name: "Luis Costa",
          age: 17,
          initialLevel: 4,
          initialWeeks: 20,
          weeksRemaining: 4,
          weeksInAcademy: 16,
          projectedPromotionAge: null,
          skill: null,
          skillChange: null,
          levelPops: null,
          talent: null,
          expectedLevel: null,
          formation: null, observations: "",
          status: "in_academy" as const,
          category: "stagnation_risk" as const,
          severity: "medium" as const,
          confidence: "medium" as const,
          rationale: "Review",
          signals: [
            {
              code: "youth_stagnation_risk",
              severity: "medium",
              confidence: "medium",
              message: "Stagnation risk",
              evidence: []
            }
          ] as import("@atlas/web/app/types").RealYouthAcademySignal[],
          warnings: [
            {
              code: "missing_skill",
              message: "The source message is intentionally not rendered verbatim.",
              evidence: []
            }
          ] as import("@atlas/web/app/types").RealYouthAcademyWarning[],
          history: [] as import("@atlas/web/app/types").YouthSkillHistoryEntry[]
        }
      ]
    },
    warnings: []
  };
}


