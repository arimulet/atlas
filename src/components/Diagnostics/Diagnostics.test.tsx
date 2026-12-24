import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Diagnostics } from "./index";
import type { DiagnosticsProps } from "./types";

describe("Diagnostics", () => {
  it("shows the clear state when every source loads without issues", () => {
    const markup = render({});

    expect(markup).toContain("No issues requiring attention");
    expect(markup).not.toContain("could not be loaded");
  });

  it("shows an error instead of the clear state when a source fails", () => {
    const markup = render({ youthStatus: "error" });

    expect(markup).toContain("could not be loaded: youth academy.");
    expect(markup).toContain("Try again");
    expect(markup).not.toContain("No issues requiring attention");
  });

  it("keeps the diagnostics that loaded when another source fails", () => {
    const markup = render({
      dashboardStatus: "error",
      trainingDiagnostic: {
        findings: [
          {
            code: "squad-balance.striker.deficit",
            category: "squad-balance",
            severity: "medium",
            parameters: { role: "striker", currentCount: 1, minimum: 2 },
            evidence: [],
            assumptions: [],
            confidence: "high",
            affectedPlayerIds: [],
            recommendations: []
          }
        ]
      } as unknown as DiagnosticsProps["trainingDiagnostic"]
    });

    expect(markup).toContain("could not be loaded: player development.");
    expect(markup).toContain("Squad has 1 player(s) in striker");
  });
});

function render(overrides: Partial<DiagnosticsProps>): string {
  return renderToStaticMarkup(
    <Diagnostics
      dashboardStatus="ready"
      development={null}
      onRetry={() => undefined}
      onSelectPlayer={() => undefined}
      training={null}
      trainingDiagnostic={null}
      trainingStatus="ready"
      youthAcademy={null}
      youthPipeline={null}
      youthPipelineStatus="ready"
      youthStatus="ready"
      {...overrides}
    />
  );
}
