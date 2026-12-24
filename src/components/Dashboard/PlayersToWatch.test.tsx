import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RealYouthAcademyPlanning } from "@atlas/web/app/types";
import { Dashboard } from "./index";
import { buildWatchPlayers, visibleWatchPlayers } from "./watch-players-view-model";

describe("Players to Watch", () => {
  it("ranks players ready for promotion as high priority, above stagnation risks", () => {
    const players = buildWatchPlayers(
      null,
      createAcademy([
        { id: "risk", name: "Alpha", category: "stagnation_risk", severity: "medium" },
        { id: "ready", name: "Zulu", category: "ready_for_promotion", severity: "info" }
      ])
    );

    expect(players.map(({ id, severity }) => [id, severity])).toEqual([
      ["ready", "high"],
      ["risk", "medium"]
    ]);
  });

  it("limits the compact list to eight players and returns all of them when expanded", () => {
    const players = buildWatchPlayers(null, createStagnatedAcademy(10));

    expect(players).toHaveLength(10);
    expect(visibleWatchPlayers(players, false)).toHaveLength(8);
    expect(visibleWatchPlayers(players, true)).toHaveLength(10);
  });

  it("reports how many players are hidden", () => {
    const html = renderDashboard(createStagnatedAcademy(10));

    expect(html).toContain("View all players (2 more)");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Player 08");
    expect(html).not.toContain("Player 09");
  });

  it("omits the expansion control when every player fits", () => {
    const html = renderDashboard(createStagnatedAcademy(8));

    expect(html).toContain("Player 08");
    expect(html).not.toContain("View all players");
  });
});

function renderDashboard(youthAcademy: RealYouthAcademyPlanning): string {
  return renderToStaticMarkup(
    <Dashboard
      dashboard={null}
      dashboardStatus="idle"
      financialStrategy={{ status: "idle", viewModel: null }}
      onNavigateToView={vi.fn()}
      onSelectPlayer={vi.fn()}
      squadPlanning={null}
      squadPlanningStatus="idle"
      youthAcademy={youthAcademy}
      youthStatus="ready"
    />
  );
}

function createStagnatedAcademy(count: number): RealYouthAcademyPlanning {
  return createAcademy(
    Array.from({ length: count }, (_, index) => ({
      id: `player-${index + 1}`,
      name: `Player ${String(index + 1).padStart(2, "0")}`,
      category: "stagnation_risk",
      severity: "medium"
    }))
  );
}

function createAcademy(players: Array<Record<string, unknown>>): RealYouthAcademyPlanning {
  return { derived: { players } } as unknown as RealYouthAcademyPlanning;
}
