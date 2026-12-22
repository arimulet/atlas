import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Squad } from "../index";

vi.mock("@/components/Training/useWeeklyTrainingIntelligence", () => ({
  useWeeklyTrainingIntelligence: () => ({ data: null, isLoading: false, error: null })
}));

describe("Squad without market calculations", () => {
  it("loads the squad without requesting market values", () => {
    const html = renderToStaticMarkup(
      <Squad
        clubId={null}
        currency={null}
        development={null}
        onSelectPlayer={vi.fn()}
        onSaveSquadRole={vi.fn()}
        squadPlanning={null}
        squadPlanningStatus="loading"
        training={null}
        trainingDiagnostic={null}
        trainingStatus="loading"
      />
    );

    expect(html).not.toContain("Calculating market values");
    expect(html).toContain("Loading squad");
    expect(html).not.toContain("Training Configuration");
    expect(html).not.toContain("Squad Overview");
    expect(html).not.toContain("0/0");
  });

  it("does not show market errors in First Team", () => {
    const html = renderToStaticMarkup(
      <Squad
        clubId={null}
        currency={null}
        development={null}
        onSelectPlayer={vi.fn()}
        onSaveSquadRole={vi.fn()}
        squadPlanning={null}
        squadPlanningStatus="error"
        training={null}
        trainingDiagnostic={null}
        trainingStatus="loading"
      />
    );

    expect(html).not.toContain("Unable to load market values.");
    expect(html).not.toContain("0/0");
  });
});
