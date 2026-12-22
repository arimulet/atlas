import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TrainingPageData } from "@/app/types";
import { MarketValueTable } from "../MarketValueTable";

describe("MarketValueTable", () => {
  it("shows player value right after the player column alongside current and peak valuations", () => {
    const players: TrainingPageData["players"] = [
      {
        id: "player-7",
        playerId: 7,
        name: "Player Seven",
        age: 24,
        value: 752750,
        valueChange: 12000,
        training: { position: 1, advanced: true }
      }
    ];

    const html = renderToStaticMarkup(
      <MarketValueTable players={players} entries={[]} currency="USD" onSelectPlayer={vi.fn()} />
    );

    const headers = [...html.matchAll(/<th[^>]*scope="col"[^>]*>(.*?)<\/th>/g)].map(
      (match) => match[1]
    );
    expect(headers).toEqual([
      "Player",
      "Value",
      "Age",
      "Current market value",
      "Age",
      "Projected peak market value"
    ]);
    expect(html).not.toContain('scope="colgroup"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="View comparables for Player Seven"');
    expect(html).toContain("atlas-training-player-detail__toggle");
    expect(html).toContain("/player/7");
    expect(html).toContain("752,750");
    expect(html).toContain("is-value-up");
    const body = html.slice(html.indexOf("<tbody>"));
    expect(body.match(/<tr>/g)).toHaveLength(1);
    expect(body).not.toContain("<details");
    expect(body).not.toContain("No direct market comparables");
    expect(body).toContain(">24</td>");
  });

  it("sorts players by player value descending with alphabetical tie-breaking like squad", () => {
    const players: TrainingPageData["players"] = [
      {
        id: "player-1",
        playerId: 1,
        name: "Zeta Low",
        age: 21,
        value: 150000,
        training: { position: 1, advanced: false }
      },
      {
        id: "player-2",
        playerId: 2,
        name: "Missing Value",
        age: 22,
        value: null,
        training: { position: 1, advanced: false }
      },
      {
        id: "player-3",
        playerId: 3,
        name: "Beta Tie",
        age: 23,
        value: 500000,
        training: { position: 1, advanced: false }
      },
      {
        id: "player-4",
        playerId: 4,
        name: "Alpha Tie",
        age: 20,
        value: 500000,
        training: { position: 1, advanced: false }
      },
      {
        id: "player-5",
        playerId: 5,
        name: "Top Asset",
        age: 25,
        value: 1200000,
        valueChange: -5000,
        training: { position: 1, advanced: true }
      }
    ];

    const html = renderToStaticMarkup(
      <MarketValueTable players={players} entries={[]} currency="USD" onSelectPlayer={vi.fn()} />
    );

    const renderedNames = [
      ...html.matchAll(/class="atlas-player-link__name">([^<]+)<\/span>/g)
    ].map((match) => match[1]);
    expect(renderedNames).toEqual([
      "Top Asset",
      "Alpha Tie",
      "Beta Tie",
      "Zeta Low",
      "Missing Value"
    ]);
    expect(html).toContain("is-value-down");
  });
});
