import type { MarketComparable } from "@atlas/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ComparableTransfers } from "../ComparableTransfers";

function createSale(index: number, defender = 12): MarketComparable {
  return {
    transfer: {
      playerName: `Sale ${index}`,
      transferId: `sale-${index}`,
      age: 21,
      transferDate: new Date("2026-12-20T00:00:00Z"),
      salePrice: index * 1000,
      skills: { defender, pace: 11, striker: 3 },
      source: "imported"
    },
    similarityScore: 0.95,
    recencyWeight: 1,
    dataQualityWeight: 1,
    adjustedSimilarityScore: 0.95,
    normalizedSalePrice: index * 1000,
    adjustedSalePrice: index * 1000,
    differences: []
  };
}

function renderCard(
  comparables: MarketComparable[],
  estimatedFee: number | null = 4500,
  countryName: string | null = null
): string {
  return renderToStaticMarkup(
    <ComparableTransfers
      player={{ name: null, countryName, age: 21, skills: { defender: 12, pace: 11, striker: 9 } }}
      estimatedFee={estimatedFee}
      safety="aggressive"
      comparables={comparables}
      comparedSkills={["defender", "pace"]}
      confidence="medium"
      currency="USD"
    />
  );
}

describe("ComparableTransfers", () => {
  it("compares each sale with the simulated player on the compared skills only", () => {
    const html = renderCard([createSale(1, 13), createSale(2, 11), createSale(3)]);

    expect(html).toContain("Simulated player");
    expect(html).toContain("4,500");
    expect(html).toContain("Aggressive");
    expect(html).toContain("13<small> +1</small>");
    expect(html).toContain("11<small> −1</small>");
    expect(html).toContain("Defending");
    expect(html).not.toContain("Scoring");
  });

  it("shows five sales and offers the rest", () => {
    const html = renderCard([1, 2, 3, 4, 5, 6, 7].map((index) => createSale(index)));

    expect(html).toContain("Sale 5");
    expect(html).not.toContain("Sale 6");
    expect(html).toContain("Show 2 more");
    expect(html).toContain("7 sales");
    expect(html).toContain("7,000");
  });

  it("shows the flag before the name only when the country is known", () => {
    const html = renderCard([createSale(1)], 4500, "Polska");

    expect(html).toMatch(/alt="Bandera de Polska"[^>]*>Simulated player/);
    expect(renderCard([createSale(1)])).not.toContain("Bandera");
  });

  it("keeps the player and explains the missing price without comparable sales", () => {
    const html = renderCard([], null);

    expect(html).toContain("Simulated player");
    expect(html).toContain("No comparable sales.");
    expect(html).not.toContain("Investment safety</span>");
    expect(html).not.toContain("<table");
  });
});
