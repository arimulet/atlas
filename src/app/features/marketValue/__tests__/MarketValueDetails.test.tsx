import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MarketComparable } from "@atlas/domain";
import { Comparables, ValuationConfidence, ValueRange } from "../MarketValueDetails";

describe("market value details", () => {
  it("shows the expected value between the minimum and maximum", () => {
    const html = renderToStaticMarkup(
      <ValueRange range={{ low: 100, expected: 200, high: 300 }} currency="USD" />
    );

    expect(html).toMatch(/Minimum.*100.*strong.*200.*Maximum.*300/);
    expect(renderToStaticMarkup(<ValueRange range={null} currency="USD" />)).toContain("—");
  });

  it("shows transfer evidence with the player name, age, normalized price and similarity", () => {
    const comparable: MarketComparable = {
      transfer: {
        playerName: "Comparable Player",
        playerId: 42,
        age: 24,
        transferDate: new Date(),
        salePrice: 4000,
        skills: {
          stamina: 1,
          pace: 1,
          technique: 1,
          passing: 1,
          keeper: 1,
          defender: 1,
          playmaker: 1,
          striker: 1
        },
        source: "imported"
      },
      similarityScore: 0.92,
      recencyWeight: 1,
      dataQualityWeight: 1,
      adjustedSimilarityScore: 0.92,
      normalizedSalePrice: 1000,
      adjustedSalePrice: 1200,
      differences: []
    };

    const html = renderToStaticMarkup(
      <Comparables title="Projected peak" comparables={[comparable]} currency="USD" />
    );

    expect(html).toContain("Comparable Player");
    expect(html).toContain("24");
    expect(html).toContain("1,000");
    expect(html).toContain("92%");
    expect(html).not.toContain("1,200");
    expect(html).toContain('aria-label="Show skills of Comparable Player at the time of transfer"');
  });

  it("shows the reason for a low confidence", () => {
    const sale = (adjustedSalePrice: number): MarketComparable => ({
      transfer: {
        age: 18,
        transferDate: new Date(),
        salePrice: adjustedSalePrice,
        skills: {},
        source: "imported"
      },
      similarityScore: 0.95,
      recencyWeight: 1,
      dataQualityWeight: 1,
      adjustedSimilarityScore: 0.95,
      normalizedSalePrice: adjustedSalePrice,
      adjustedSalePrice,
      differences: []
    });
    const render = (level: "low" | "high", prices: number[]) =>
      renderToStaticMarkup(
        <ValuationConfidence
          confidence={{ level, label: level === "low" ? "Low confidence" : "High confidence" }}
          comparables={prices.map(sale)}
        />
      );

    expect(render("low", [])).toContain("Low · no sales");
    expect(render("low", [100, 110])).toContain("Low · few sales");
    expect(render("low", [10, 100, 1000])).toContain("Low · dispersed prices");
    expect(render("high", [100, 100, 100])).toContain("is-high");
    expect(render("high", [100, 100, 100])).not.toContain("·");
  });

  it("explains when an estimate has no direct comparable evidence", () => {
    const html = renderToStaticMarkup(
      <Comparables title="Projected peak" comparables={[]} currency="USD" />
    );

    expect(html).toContain("No direct market comparables available.");
  });
});
