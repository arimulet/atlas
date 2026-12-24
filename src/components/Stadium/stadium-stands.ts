import * as THREE from "three";
import type { StadiumStand, StandLocation } from "@/domain/stadium/types";

// --- Sokker Exact Mathematical Constants ---
export const ND = 9;   // touchline/length margin
export const TD = 7;   // goal line/width margin
export const RD = 14;  // corner chamfer offset

// Stand seating tier parameters: width, depth, rise per seat
const STAND_SPECS: Record<number, { width: number; depth: number; rise: number }> = {
  0: { width: 0.5, depth: 0.5, rise: 0.12 },  // STANDING
  1: { width: 0.45, depth: 0.55, rise: 0.26 }, // TERRACES (Populares)
  2: { width: 0.48, depth: 0.75, rise: 0.36 }, // BENCHES (Gradas)
  3: { width: 0.5, depth: 0.8, rise: 0.42 }    // SEATS (Butacas)
};

const WALL_HEIGHT_FIRST = 1.1; // initial front wall height
const DEPTH_FIRST_ROW = 1.2;   // front walkway depth
const ROWS_PER_BREAK = 25;     // gangway aisle every 25 rows
const BREAK_DEPTH = 1.6;       // gangway walkway depth
const BREAK_RISE = 2.6;        // gangway riser height
const BACK_WALKWAY = 0.8;      // back safety walkway
const BACK_WALL_HEIGHT = 1.1;  // back safety wall height
const BACK_WALL_THICK = 0.3;   // back wall thickness
const LATERAL_MARGIN = 0.7;    // seat side margin
const MAX_ROWS = 200;

// Roof & column parameters
const ROOF_OVERHANG = -1.5;    // canopy front projection over field
const ROOF_CLEARANCE = 3.5;    // height of roof above stand top
const ROOF_SLOPE = 0.04;       // slight slope towards pitch
const ROOF_THICKNESS = 0.35;   // roof sandwich thickness
const PILLAR_SPACING = 12;     // max meters between rear pillars

// 2D Stadium Edge connecting two polygon vertices
class StadiumEdge {
  start: { x: number; z: number };
  end: { x: number; z: number };
  startMiter: { x: number; z: number };
  endMiter: { x: number; z: number };
  normal: { x: number; z: number };

  constructor(
    start: { x: number; z: number },
    end: { x: number; z: number },
    startMiter: { x: number; z: number },
    endMiter: { x: number; z: number },
    normal: { x: number; z: number }
  ) {
    this.start = start;
    this.end = end;
    this.startMiter = startMiter;
    this.endMiter = endMiter;
    this.normal = normal;
  }

  a(depth: number, lateralOffset = 0): { x: number; z: number } {
    return this.along(this.start, this.startMiter, depth, lateralOffset);
  }

  b(depth: number, lateralOffset = 0): { x: number; z: number } {
    return this.along(this.end, this.endMiter, depth, -lateralOffset);
  }

  length(depth: number): number {
    const pa = this.a(depth);
    const pb = this.b(depth);
    return Math.hypot(pb.x - pa.x, pb.z - pa.z);
  }

  along(
    point: { x: number; z: number },
    miter: { x: number; z: number },
    depth: number,
    lateralOffset: number
  ): { x: number; z: number } {
    const dx = this.end.x - this.start.x;
    const dz = this.end.z - this.start.z;
    const len = Math.hypot(dx, dz);
    return {
      x: point.x + miter.x * depth + (dx / len) * lateralOffset,
      z: point.z + miter.z * depth + (dz / len) * lateralOffset
    };
  }
}

// Computes the 8-sided octagon around the pitch matching Sokker
export function getStadiumEdges(pitchLength: number, pitchWidth: number): Record<number, StadiumEdge> {
  const n = pitchLength / 2 + ND; // length half-span
  const r = pitchWidth / 2 + TD;  // width half-span
  const i = RD;

  // 8 vertices of the inner perimeter octagon around the pitch
  const poly = [
    { x: -n + i, z: -r },     // v0 (North-West inner)
    { x:  n - i, z: -r },     // v1 (North-East inner)
    { x:  n,     z: -r + i }, // v2 (East-North inner)
    { x:  n,     z:  r - i }, // v3 (East-South inner)
    { x:  n - i, z:  r },     // v4 (South-East inner)
    { x: -n + i, z:  r },     // v5 (South-West inner)
    { x: -n,     z:  r - i }, // v6 (West-South inner)
    { x: -n,     z: -r + i }  // v7 (West-North inner)
  ];

  // Stand locations matching Sokker's indexing: [1, 6, 4, 8, 2, 7, 3, 5]
  // 1: N, 6: NE, 4: E, 8: SE, 2: S, 7: SW, 3: W, 5: NW
  const locationOrder = [1, 6, 4, 8, 2, 7, 3, 5];

  // Outward normals for each edge
  const normals = poly.map((v, idx) => {
    const next = poly[(idx + 1) % poly.length]!;
    const dx = next.x - v.x;
    const dz = next.z - v.z;
    const len = Math.hypot(dx, dz);
    return { x: dz / len, z: -dx / len };
  });

  // Miter joint vectors
  function bisectMiter(v1: { x: number; z: number }, v2: { x: number; z: number }) {
    const dot = 1 + v1.x * v2.x + v1.z * v2.z;
    return { x: (v1.x + v2.x) / dot, z: (v1.z + v2.z) / dot };
  }

  const edgeMap: Record<number, StadiumEdge> = {};
  poly.forEach((v, idx) => {
    const nextIdx = (idx + 1) % poly.length;
    const prevIdx = (idx + poly.length - 1) % poly.length;
    const loc = locationOrder[idx]!;
    edgeMap[loc] = new StadiumEdge(
      v,
      poly[nextIdx]!,
      bisectMiter(normals[prevIdx]!, normals[idx]!),
      bisectMiter(normals[idx]!, normals[nextIdx]!),
      normals[idx]!
    );
  });

  return edgeMap;
}

// Procedural 3D Mesh Builder from 2D profile extrusion
class GeometryBuilder {
  edge: StadiumEdge;
  positions: number[] = [];

  constructor(edge: StadiumEdge) {
    this.edge = edge;
  }

  get empty(): boolean {
    return this.positions.length === 0;
  }

  triangle(
    p1: { x: number; z: number }, y1: number,
    p2: { x: number; z: number }, y2: number,
    p3: { x: number; z: number }, y3: number
  ) {
    this.positions.push(
      p1.x, y1, p1.z,
      p2.x, y2, p2.z,
      p3.x, y3, p3.z
    );
  }

  quad(
    p1: { x: number; z: number }, y1: number,
    p2: { x: number; z: number }, y2: number,
    p3: { x: number; z: number }, y3: number,
    p4: { x: number; z: number }, y4: number
  ) {
    this.triangle(p1, y1, p2, y2, p3, y3);
    this.triangle(p1, y1, p3, y3, p4, y4);
  }

  // Generates the stepped concrete stand body
  solid(profile: Array<[number, number]>) {
    for (let t = 1; t < profile.length; t++) {
      const [d0, h0] = profile[t - 1]!;
      const [d1, h1] = profile[t]!;

      // Top/riser surface quad
      this.quad(
        this.edge.a(d0), h0,
        this.edge.b(d0), h0,
        this.edge.b(d1), h1,
        this.edge.a(d1), h1
      );

      // Side lateral closing walls
      if (d0 !== d1) {
        this.quad(
          this.edge.a(d0), 0,
          this.edge.a(d0), h0,
          this.edge.a(d1), h1,
          this.edge.a(d1), 0
        );
        this.quad(
          this.edge.b(d0), 0,
          this.edge.b(d0), h0,
          this.edge.b(d1), h1,
          this.edge.b(d1), 0
        );
      }
    }
  }

  // Extrudes a horizontal beam (e.g. seat planks, backrests, canopy)
  beam(poly: Array<[number, number]>, margin = 0) {
    const na = poly.map(([d]) => this.edge.a(d, margin));
    const nb = poly.map(([d]) => this.edge.b(d, margin));

    for (let i = 0; i < poly.length; i++) {
      const next = (i + 1) % poly.length;
      this.quad(
        na[i]!, poly[i]![1],
        nb[i]!, poly[i]![1],
        nb[next]!, poly[next]![1],
        na[next]!, poly[next]![1]
      );
    }
    for (let i = 1; i < poly.length - 1; i++) {
      this.triangle(na[0]!, poly[0]![1], na[i]!, poly[i]![1], na[i + 1]!, poly[i + 1]![1]);
      this.triangle(nb[0]!, poly[0]![1], nb[i]!, poly[i]![1], nb[i + 1]!, poly[i + 1]![1]);
    }
  }

  // Vertical structural pillar/post
  post(fraction: number, dStart: number, dEnd: number, width: number, yMin: number, yMax: number) {
    const calc = (depth: number, lateral: number) => {
      const pa = this.edge.a(depth);
      const pb = this.edge.b(depth);
      const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
      const alpha = fraction + lateral / len;
      return {
        x: pa.x + (pb.x - pa.x) * alpha,
        z: pa.z + (pb.z - pa.z) * alpha
      };
    };

    const s = width / 2;
    const corners = [
      calc(dStart, -s),
      calc(dStart,  s),
      calc(dEnd,    s),
      calc(dEnd,   -s)
    ];

    for (let e = 0; e < 4; e++) {
      const p1 = corners[e]!;
      const p2 = corners[(e + 1) % 4]!;
      this.quad(p1, yMin, p2, yMin, p2, yMax, p1, yMax);
    }
    this.quad(corners[0]!, yMax, corners[1]!, yMax, corners[2]!, yMax, corners[3]!, yMax);
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geo.computeVertexNormals();
    return geo;
  }
}

// Stand Row Layout Calculator
interface StandLayout {
  rows: Array<{ depth: number; height: number; places: number }>;
  top: number;
  back: number;
  profile: Array<[number, number]>;
}

function calculateStandLayout(stand: StadiumStand, edge: StadiumEdge): StandLayout {
  const spec = STAND_SPECS[stand.type] || STAND_SPECS[3]!;
  const isStanding = stand.type === 1; // 1 = Terraces (standing)
  const { depth: r, rise: i, width: a } = spec;

  let depth = isStanding ? 0.5 : DEPTH_FIRST_ROW;
  let height = isStanding ? 0 : WALL_HEIGHT_FIRST;

  const profile: Array<[number, number]> = isStanding
    ? [[0, 0], [depth, 0]]
    : [[0, 0], [0, height], [depth, height]];

  let totalPlaces = 0;
  const rows: Array<{ depth: number; height: number; places: number }> = [];

  while (totalPlaces < stand.size && rows.length < MAX_ROWS) {
    if (rows.length > 0 && rows.length % ROWS_PER_BREAK === 0) {
      profile.push([depth, height + BREAK_RISE], [depth + BREAK_DEPTH, height + BREAK_RISE]);
      depth += BREAK_DEPTH;
      height += BREAK_RISE;
    }

    height += i;
    const availableWidth = edge.length(depth + r / 2) - 2 * LATERAL_MARGIN;
    const placesInRow = Math.max(1, Math.floor(availableWidth / a));
    const places = Math.min(placesInRow, stand.size - totalPlaces);

    rows.push({ depth, height, places });
    totalPlaces += placesInRow;

    if (isStanding) {
      profile.push([depth + r, height]);
    } else {
      profile.push([depth, height], [depth + r, height]);
    }
    depth += r;
  }

  depth += BACK_WALKWAY;
  profile.push([depth, height]);

  const top = height + (isStanding ? 0 : BACK_WALL_HEIGHT);
  profile.push([depth, top], [depth + BACK_WALL_THICK, top], [depth + BACK_WALL_THICK, 0]);

  const back = depth + BACK_WALL_THICK;
  return { rows, top, back, profile };
}

interface BuildStandsOptions {
  pitchLength: number;
  pitchWidth: number;
  showRoofs: boolean;
  selectedLocation: StandLocation | null;
}

// Builds one group per occupied sector, tagged with its location for raycasting.
export function buildStandsGroup(
  stands: StadiumStand[],
  { pitchLength, pitchWidth, showRoofs, selectedLocation }: BuildStandsOptions
): THREE.Group {
  const edgeMap = getStadiumEdges(pitchLength, pitchWidth);
  const standsParent = new THREE.Group();

  // Standard materials
  const concreteMat = new THREE.MeshStandardMaterial({
    color: "#475569",
    roughness: 0.85,
    metalness: 0.1,
    side: THREE.DoubleSide
  });
  const terraceConcreteMat = new THREE.MeshStandardMaterial({
    color: "#cbd5e1",
    roughness: 0.85,
    metalness: 0.1,
    side: THREE.DoubleSide
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: "#f8fafc",
    roughness: 0.35,
    metalness: 0.45,
    side: THREE.DoubleSide
  });

  const fasciaMat = new THREE.MeshStandardMaterial({
    color: "#dc2626", // Red club trim on canopy edge
    roughness: 0.5,
    side: THREE.DoubleSide
  });

  const steelPillarMat = new THREE.MeshStandardMaterial({
    color: "#334155",
    metalness: 0.7,
    roughness: 0.3,
    side: THREE.DoubleSide
  });

  stands.forEach((stand) => {
    const edge = edgeMap[stand.location];
    // An empty sector has nothing built on it: no concrete, roof or pillars.
    if (!edge || stand.size <= 0) return;

    const standGroup = new THREE.Group();
    const layout = calculateStandLayout(stand, edge);

    // 1. Stepped Concrete Body
    const concreteBuilder = new GeometryBuilder(edge);
    concreteBuilder.solid(layout.profile);
    const concreteGeo = concreteBuilder.build();
    const concreteMesh = new THREE.Mesh(concreteGeo, stand.type === 1 ? terraceConcreteMat : concreteMat);
    concreteMesh.castShadow = true;
    concreteMesh.receiveShadow = true;
    standGroup.add(concreteMesh);

    // 2. Seating Rows
    // Colors: Type 1 (Terraza/Populares) = Gris claro (#cbd5e1)
    //         Type 2 (Bancos/Gradas)     = Azul claro (#38bdf8)
    //         Type 3 (Asientos/Butacas)  = Rojo (#dc2626)
    const seatColor = stand.type === 1 ? "#cbd5e1" : stand.type === 2 ? "#38bdf8" : "#dc2626";
    const isSelected = selectedLocation === stand.location;

    // La tribuna seleccionada se muestra con su mismo color pero más claro
    const baseColor = new THREE.Color(seatColor);
    const displayColor = isSelected ? baseColor.clone().lerp(new THREE.Color("#ffffff"), 0.45) : baseColor;

    const seatMat = new THREE.MeshStandardMaterial({
      color: displayColor,
      roughness: isSelected ? 0.35 : 0.6,
      metalness: 0.15,
      side: THREE.DoubleSide
    });

    if (isSelected) {
      seatMat.emissive = baseColor.clone().multiplyScalar(0.35);
    }

    const seatsBuilder = new GeometryBuilder(edge);
    for (const { depth: d, height: h } of layout.rows) {
      if (stand.type === 3) {
        // Seat cushion bench
        seatsBuilder.beam([
          [d + 0.22, h + 0.4],
          [d + 0.6,  h + 0.4],
          [d + 0.6,  h + 0.46],
          [d + 0.22, h + 0.46]
        ], LATERAL_MARGIN);
        // Seat backrest
        seatsBuilder.beam([
          [d + 0.6,  h + 0.4],
          [d + 0.66, h + 0.4],
          [d + 0.68, h + 0.85],
          [d + 0.62, h + 0.85]
        ], LATERAL_MARGIN);
      } else if (stand.type === 2) {
        // Benches
        seatsBuilder.beam([
          [d + 0.3, h + 0.38],
          [d + 0.62, h + 0.38],
          [d + 0.62, h + 0.44],
          [d + 0.3, h + 0.44]
        ], LATERAL_MARGIN);
      } else {
        // Terraces barriers
        seatsBuilder.beam([
          [d + 0.04, h + 0.9],
          [d + 0.1,  h + 0.9],
          [d + 0.1,  h + 0.96],
          [d + 0.04, h + 0.96]
        ], LATERAL_MARGIN);
      }
    }

    if (!seatsBuilder.empty) {
      const seatsGeo = seatsBuilder.build();
      const seatsMesh = new THREE.Mesh(seatsGeo, seatMat);
      seatsMesh.castShadow = true;
      seatsMesh.receiveShadow = true;
      standGroup.add(seatsMesh);
    }

    // 3. Cantilevered Roof Structure (if showRoofs and stand.roof)
    if (showRoofs && stand.roof) {
      const { back, top } = layout;
      const roofFront = ROOF_OVERHANG;
      const roofBackHeight = top + ROOF_CLEARANCE;
      const roofFrontHeight = roofBackHeight + ROOF_SLOPE * (back - roofFront);

      // Canopy roof plate
      const roofBuilder = new GeometryBuilder(edge);
      roofBuilder.beam([
        [roofFront, roofFrontHeight],
        [back,      roofBackHeight],
        [back,      roofBackHeight + ROOF_THICKNESS],
        [roofFront, roofFrontHeight + ROOF_THICKNESS]
      ], 0);
      const roofGeo = roofBuilder.build();
      const roofMesh = new THREE.Mesh(roofGeo, roofMat);
      roofMesh.castShadow = true;
      standGroup.add(roofMesh);

      // Front fascia trim
      const fasciaBuilder = new GeometryBuilder(edge);
      fasciaBuilder.beam([
        [roofFront - 0.15, roofFrontHeight - 0.8],
        [roofFront,        roofFrontHeight - 0.8],
        [roofFront,        roofFrontHeight + 0.45],
        [roofFront - 0.15, roofFrontHeight + 0.45]
      ], 0);
      const fasciaGeo = fasciaBuilder.build();
      const fasciaMesh = new THREE.Mesh(fasciaGeo, fasciaMat);
      standGroup.add(fasciaMesh);

      // Rear support pillars
      const pillarsBuilder = new GeometryBuilder(edge);
      const pillarCount = Math.max(2, Math.ceil(edge.length(back) / PILLAR_SPACING));
      for (let p = 0; p <= pillarCount; p++) {
        pillarsBuilder.post(
          0.02 + 0.96 * (p / pillarCount),
          back - 0.45,
          back - 0.05,
          0.4,
          0,
          roofBackHeight
        );
      }
      const pillarsGeo = pillarsBuilder.build();
      const pillarsMesh = new THREE.Mesh(pillarsGeo, steelPillarMat);
      pillarsMesh.castShadow = true;
      standGroup.add(pillarsMesh);
    }

    standGroup.userData = { location: stand.location, stand };
    standsParent.add(standGroup);
  });

  return standsParent;
}
