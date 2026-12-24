import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import { DEFAULT_SOKKER_STADIUM } from "@/domain/stadium/mockData";
import { MAX_STAND_CAPACITY, clampStandCapacity } from "@/domain/stadium/types";
import { disposeObject3D } from "../dispose-object";
import { buildStandsGroup } from "../stadium-stands";

const options = { pitchLength: 95, pitchWidth: 72, showRoofs: true, selectedLocation: null };

describe("buildStandsGroup", () => {
  it("does not build anything for an empty sector", () => {
    const stands = DEFAULT_SOKKER_STADIUM.stands.map((stand) =>
      stand.location === 1 ? { ...stand, size: 0 } : stand
    );

    const group = buildStandsGroup(stands, options);

    const locations = group.children.map((child) => child.userData.location);
    expect(locations).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it("releases the geometry of every mesh on dispose", () => {
    const group = buildStandsGroup(DEFAULT_SOKKER_STADIUM.stands, options);
    const spies: Array<ReturnType<typeof vi.spyOn>> = [];
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) spies.push(vi.spyOn(object.geometry, "dispose"));
    });

    disposeObject3D(group);

    expect(spies.length).toBeGreaterThan(0);
    expect(spies.every((spy) => spy.mock.calls.length === 1)).toBe(true);
  });
});

describe("clampStandCapacity", () => {
  it("keeps the capacity inside the editor limits", () => {
    const inputs = [-500, Number.NaN, 1200, MAX_STAND_CAPACITY + 1];

    const results = inputs.map(clampStandCapacity);

    expect(results).toEqual([0, 0, 1200, MAX_STAND_CAPACITY]);
  });
});
