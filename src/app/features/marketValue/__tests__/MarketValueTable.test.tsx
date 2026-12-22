import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MarketValueTable } from "../MarketValueTable";

describe("MarketValueTable", () => {
  it("shows a single header row with current and peak valuations and an inline toggle", () => {
    const players = [
      {
        id: "player-7",
        playerId: 7,
        name: "Player Seven",
        age: 24,
        training: { position: 1, advanced: true }
      }
    ];

    const html = renderToStaticMarkup(
      <MarketValueTable players={players} entries={[]} currency="USD" onSelectPlayer={vi.fn()} />
    );

    expect(html).not.toContain('scope="colgroup"');
    expect(html).toContain("Current market value");
    expect(html).toContain("Projected peak market value");
    expect(html.match(/>Age<\/th>/g)).toHaveLength(2);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="View comparables for Player Seven"');
    expect(html).toContain("atlas-training-player-detail__toggle");
    expect(html).toContain("/player/7");
    const body = html.slice(html.indexOf("<tbody>"));
    expect(body.match(/<tr>/g)).toHaveLength(1);
    expect(body).not.toContain("<details");
    expect(body).not.toContain("No direct market comparables");
    expect(body).toContain(">24</td>");
  });
});
