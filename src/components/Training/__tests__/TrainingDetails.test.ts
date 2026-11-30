import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TrainingReport } from "@atlas/web/app/types";
import { TrainingDetails } from "../TrainingDetails";
import { TRAINABLE_SKILL_DEFINITIONS } from "@/app/view-models/player-skills";

describe("TrainingDetails", () => {
  const mockHistory: TrainingReport[] = [
    {
      id: "report-1",
      playerId: 101,
      date: "2026-05-01",
      gameWeek: 105,
      season: 25,
      seasonWeek: 5,
      age: 21,
      type: "pace",
      kind: "advanced",
      intensity: 100,
      skills: {
        form: 14,
        stamina: 9,
        pace: 11,
        technique: 8,
        passing: 6,
        keeper: 2,
        defending: 5,
        playmaking: 7,
        scoring: 4
      },
      skillsChange: {},
      skillChanges: []
    }
  ];

  it("does not include the form (FOR) column in training history headers", () => {
    const element = TrainingDetails({
      history: mockHistory,
      player: {
        etaWeeks: 2,
        nextSkillUp: 12,
        progress: 45,
        trainingType: "pace"
      }
    });

    expect(element).not.toBeNull();

    const table = element?.props.children;
    const thead = table.props.children[1];
    const headerRow = thead.props.children;
    const [ageTh, skillThs] = headerRow.props.children;

    expect(ageTh.props.children).toBe("Age");

    const headerLabels = skillThs.map((th: { props: { children: string } }) => th.props.children);

    expect(headerLabels).not.toContain("FOR");
    expect(headerLabels).toEqual(TRAINABLE_SKILL_DEFINITIONS.map((s) => s.shortLabel));
    expect(headerLabels).toEqual(["STA", "PAC", "TEC", "PAS", "GK", "DEF", "PM", "SCO"]);
  });

  it("excludes form from the colgroup", () => {
    const element = TrainingDetails({
      history: mockHistory,
      player: {
        etaWeeks: 2,
        nextSkillUp: 12,
        progress: 45,
        trainingType: "pace"
      }
    });

    const table = element?.props.children;
    const colgroup = table.props.children[0];
    const [seasonCol, skillCols] = colgroup.props.children;

    expect(seasonCol.props.className).toBe("is-season");
    expect(skillCols).toHaveLength(8);
  });

  it("keeps each week's sessions in their level groups, including an ending level", () => {
    const reports = [1, 2, 3, 4].map((week) => ({
      ...mockHistory[0]!,
      id: `report-${week}`,
      gameWeek: 100 + week,
      seasonWeek: week,
      skills: {
        ...mockHistory[0]!.skills,
        pace: week >= 4 ? 12 : week >= 2 ? 11 : 10,
        playmaking: 7
      }
    }));

    const html = renderToStaticMarkup(createElement(TrainingDetails, {
      history: reports,
      player: { etaWeeks: null, nextSkillUp: null, progress: null, trainingType: null }
    }));

    const cells = [...html.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((match) => match[1] ?? "");
    const pace = cells[1] ?? "";
    const playmaking = cells[6] ?? "";
    expect(pace).toContain("atlas-training-details__level-group is-ending");
    expect(pace).toContain("L12");
    expect(pace.match(/atlas-training-details__level-group(?: |")/g)).toHaveLength(3);
    expect(playmaking.match(/atlas-training-details__level-group(?: |")/g)).toHaveLength(1);
    for (const week of [1, 2, 3, 4]) {
      expect(pace).toContain(`W${week}`);
      expect(playmaking).toContain(`W${week}`);
    }
  });

  it.each([false, true])("shows first-week skill rises with a later report: %s", (hasLaterReport) => {
    const first = {
      ...mockHistory[0]!, gameWeek: 1219, seasonWeek: 10,
      skills: { ...mockHistory[0]!.skills, pace: 4, passing: 4 },
      skillsChange: { pace: 1, passing: 1 }, skillChanges: []
    };
    const next = { ...first, gameWeek: 1220, seasonWeek: 11, skillsChange: {} };

    const html = renderToStaticMarkup(createElement(TrainingDetails, {
      history: hasLaterReport ? [first, next] : [first],
      player: { etaWeeks: null, nextSkillUp: null, progress: null, trainingType: null }
    }));

    const cells = [...html.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((match) => match[1] ?? "");
    for (const cell of [cells[1], cells[3]]) {
      expect(cell).toContain("L4");
      expect(cell).toContain("L3");
      expect(cell).toContain("W10");
      expect(cell!.indexOf("L4")).toBeLessThan(cell!.indexOf("L3"));
      if (hasLaterReport) expect(cell).toContain("W11");
    }
  });

  it("infers the previous level from a recorded decline for mapped skills", () => {
    const report = {
      ...mockHistory[0]!, skills: { defending: 5 }, skillsChange: {},
      skillChanges: [{ skill: "defending", before: 6, after: 5, delta: -1, direction: "down" as const }]
    };

    const html = renderToStaticMarkup(createElement(TrainingDetails, {
      history: [report], player: { etaWeeks: null, nextSkillUp: null, progress: null, trainingType: null }
    }));

    const cells = [...html.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((match) => match[1] ?? "");
    expect(cells[5]).toContain("L5");
    expect(cells[5]).toContain("L6");
  });

  it.each([
    { kind: "advanced" as const, intensity: 80, direct: 80, residual: 80 },
    { kind: "formation" as const, intensity: 80, direct: 80, residual: 80 },
    { kind: "formation" as const, intensity: 100, direct: 100, residual: 100 },
    { kind: "missing" as const, intensity: 80, direct: null, residual: null },
    { kind: "advanced" as const, intensity: 0, direct: null, residual: null }
  ])("shows available training values for $kind at intensity $intensity", ({
    kind,
    intensity,
    direct,
    residual
  }) => {
    const history = [{ ...mockHistory[0]!, kind, intensity }];

    const html = renderToStaticMarkup(createElement(TrainingDetails, {
      history,
      player: { etaWeeks: null, nextSkillUp: null, progress: null, trainingType: null }
    }));

    const cells = [...html.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((match) => match[1] ?? "");
    expect(cells).toHaveLength(8);
    cells.forEach((cell, index) => {
      const expected = index === 1 ? direct : residual;
      if (expected === null) {
        expect(cell).not.toContain("<strong>");
      } else {
        expect(cell).toContain(`<strong>${expected}</strong>`);
        expect(cell).toContain(`width:${expected}%`);
        expect(cell).toContain(`session intensity ${intensity}`);
      }
    });
  });
});
