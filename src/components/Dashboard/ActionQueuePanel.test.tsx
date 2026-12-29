import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActionQueueItem } from "./action-queue-view-model";
import { ActionQueuePanel } from "./ActionQueuePanel";

describe("ActionQueuePanel", () => {
  it("renders the compact queue grouped by horizon and exposes the expansion control", () => {
    const html = renderToStaticMarkup(
      <ActionQueuePanel
        financialStatus="ready"
        items={createActions(6)}
        onNavigateToView={vi.fn()}
        onSelectPlayer={vi.fn()}
        squadStatus="ready"
      />
    );

    expect(html).toContain("Action queue");
    expect(html).toContain("Now");
    expect(html).toContain("Next season");
    expect(html).toContain("View all actions (1 more)");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Action 5");
    expect(html).not.toContain("Action 6");
  });

  it("renders module CTAs only for actions without players and reports unavailable sources without hiding actions", () => {
    const html = renderToStaticMarkup(
      <ActionQueuePanel
        financialStatus="error"
        items={[
          createAction({
            id: "player-action",
            players: [
              { id: "42", name: "Action Player", countryName: "Argentina", position: "defender" }
            ],
            destinationView: null
          }),
          createAction({
            id: "squad-action",
            destinationView: "squad"
          })
        ]}
        onNavigateToView={vi.fn()}
        onSelectPlayer={vi.fn()}
        squadStatus="ready"
      />
    );

    expect(html).not.toContain("View player");
    expect(html).toContain("View First Team");
    expect(html).toContain("financial strategy is unavailable.");
    expect(html).toContain("Action Player");
  });

  it("shows the position badge before the player and the confidence as a badge", () => {
    const html = renderAction({
      profile: "Defender",
      players: [{ id: "42", name: "Action Player", countryName: null, position: "defender" }],
      destinationView: null
    });

    expect(html.match(/atlas-position-badge--/g)).toHaveLength(1);
    expect(html.indexOf(">DEF<")).toBeGreaterThan(-1);
    expect(html.indexOf(">DEF<")).toBeLessThan(html.indexOf("Action Player"));
    expect(html).toContain("atlas-action-queue__confidence is-high");
  });

  it("shows how close a player is to counting after the name", () => {
    const html = renderAction({
      profile: "Defender",
      players: [
        {
          id: "42",
          name: "Action Player",
          countryName: null,
          position: "defender",
          readiness: { tone: "close", label: "Close · 70%" }
        }
      ],
      destinationView: null
    });

    expect(html).toContain("atlas-action-queue__readiness is-close");
    expect(html.indexOf("Close · 70%")).toBeGreaterThan(html.indexOf("Action Player"));
  });

  it("keeps the target position visible when it differs from the player's or has no player", () => {
    const reprofile = renderAction({
      profile: "Defender",
      players: [{ id: "42", name: "Action Player", countryName: null, position: "midfielder" }],
      destinationView: null
    });

    expect(reprofile).toContain(">DEF<");
    expect(reprofile).toContain(">MID<");
    expect(renderAction({ profile: "Forward" })).toContain(">ATT<");
  });

  it("renders the empty state after available sources return no actions", () => {
    const html = renderToStaticMarkup(
      <ActionQueuePanel
        financialStatus="ready"
        items={[]}
        onNavigateToView={vi.fn()}
        onSelectPlayer={vi.fn()}
        squadStatus="ready"
      />
    );

    expect(html).toContain("No active actions.");
  });
});

function renderAction(overrides: Partial<ActionQueueItem>): string {
  return renderToStaticMarkup(
    <ActionQueuePanel
      financialStatus="ready"
      items={[createAction(overrides)]}
      onNavigateToView={vi.fn()}
      onSelectPlayer={vi.fn()}
      squadStatus="ready"
    />
  );
}

function createActions(count: number): ActionQueueItem[] {
  return Array.from({ length: count }, (_, index) =>
    createAction({
      id: `action-${index + 1}`,
      title: `Action ${index + 1}`,
      horizon: index < 3 ? "current" : "next_season"
    })
  );
}

function createAction(overrides: Partial<ActionQueueItem> = {}): ActionQueueItem {
  return {
    id: "action",
    source: "squad",
    priority: "high",
    horizon: "current",
    confidence: "High",
    title: "Action",
    description: "Action description",
    reasons: ["Action reason"],
    financialImpact: [],
    profile: null,
    players: [],
    destinationView: "finances",
    ...overrides
  };
}
