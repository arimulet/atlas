import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/player/101"
}));

import { PlayerDetail } from "../index";
import type { PlayerDetailProps } from "../types";

type Recommendation = NonNullable<PlayerDetailProps["trainingRecommendation"]>;

const SWITCH_TO_PASSING = {
  playerId: 101,
  status: "switch_skill",
  currentSkill: "playmaking",
  recommendedSkill: "passing"
} as Recommendation;

function renderPlayer(input: {
  isAdvanced: boolean;
  recommendation: PlayerDetailProps["trainingRecommendation"];
}): string {
  const training = {
    snapshotId: "s-1",
    snapshotDate: "2026-08-14",
    configuration: null,
    history: [],
    players: [
      {
        id: "snapshot-player",
        playerId: 101,
        name: "Test Midfielder",
        age: 19,
        value: 1000,
        training: { position: 2, advanced: input.isAdvanced },
        // The last report can still show the previous assignment.
        latestReport: { playerId: 101, kind: input.isAdvanced ? "formation" : "advanced" }
      }
    ]
  } as unknown as PlayerDetailProps["training"];

  return renderToStaticMarkup(
    <PlayerDetail
      playerId="101"
      currency={null}
      development={null}
      training={training}
      trainingDiagnostic={null}
      trainingStatus="ready"
      squadPlanning={null}
      trainingRecommendation={input.recommendation}
      onBack={vi.fn()}
      onBackToSquad={vi.fn()}
    />
  );
}

describe("PlayerDetail - training recommendation", () => {
  it("shows the recommended skill next to the name of an advanced player", () => {
    const html = renderPlayer({ isAdvanced: true, recommendation: SWITCH_TO_PASSING });

    expect(html).toMatch(/<h1>.*Test Midfielder.*Recommended action: Switch → Passing.*<\/h1>/);
  });

  it("hides the icon for formation players, like the squad table", () => {
    const html = renderPlayer({ isAdvanced: false, recommendation: SWITCH_TO_PASSING });

    expect(html).not.toContain("Recommended action");
  });

  it("hides the icon when no change is recommended", () => {
    const keepSkill = { ...SWITCH_TO_PASSING, status: "continue" } as Recommendation;

    expect(renderPlayer({ isAdvanced: true, recommendation: keepSkill })).not.toContain(
      "Recommended action"
    );
    expect(renderPlayer({ isAdvanced: true, recommendation: null })).not.toContain(
      "Recommended action"
    );
  });
});
