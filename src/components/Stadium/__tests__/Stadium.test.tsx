import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { DEFAULT_SOKKER_STADIUM } from "@/domain/stadium/mockData";
import { Stadium } from "../index";

describe("Stadium sector grid", () => {
  it("renders every sector as a keyboard operable button", () => {
    const html = renderToStaticMarkup(<Stadium />);

    expect(html.match(/<button type="button" class="atlas-stadium__sector-cell /g)).toHaveLength(8);
  });

  it("keeps the slot of a sector that has no data", () => {
    const data = {
      ...DEFAULT_SOKKER_STADIUM,
      stands: DEFAULT_SOKKER_STADIUM.stands.filter((stand) => stand.location !== 5)
    };

    const html = renderToStaticMarkup(<Stadium initialData={data} />);

    expect(html).toContain("atlas-stadium__sector-cell--empty");
    expect(html.indexOf("Northwest Corner")).toBeLessThan(html.indexOf("North Stand"));
  });
});
