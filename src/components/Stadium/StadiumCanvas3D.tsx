"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { StadiumData, StandLocation } from "@/domain/stadium/types";
import { disposeObject3D } from "./dispose-object";
import { ND, TD, RD, buildStandsGroup } from "./stadium-stands";
import { RotateCcw, Eye, Compass, Layers } from "lucide-react";

interface StadiumCanvas3DProps {
  stadium: StadiumData;
  selectedLocation?: StandLocation | null;
  onSelectStand?: (location: StandLocation) => void;
  showRoofs?: boolean;
  onReset?: () => void;
}

export function StadiumCanvas3D({
  stadium,
  selectedLocation = null,
  onSelectStand,
  showRoofs = true,
  onReset
}: StadiumCanvas3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const standsRef = useRef<THREE.Group | null>(null);
  const onSelectStandRef = useRef(onSelectStand);

  const [activeRoofView, setActiveRoofView] = useState(showRoofs);

  useEffect(() => {
    setActiveRoofView(showRoofs);
  }, [showRoofs]);

  useEffect(() => {
    onSelectStandRef.current = onSelectStand;
  }, [onSelectStand]);

  const pitchLength = stadium.pitch.length || 95;
  const pitchWidth = stadium.pitch.width || 72;

  const setCameraView = useCallback((preset: "iso" | "side" | "goal" | "top") => {
    if (!cameraRef.current || !controlsRef.current) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;

    controls.target.set(0, 10, 0);

    switch (preset) {
      case "iso":
        camera.position.set(135, 105, 135);
        break;
      case "side":
        camera.position.set(0, 55, 160);
        break;
      case "goal":
        camera.position.set(175, 55, 0);
        break;
      case "top":
        camera.position.set(0, 220, 0.1);
        break;
    }

    camera.lookAt(0, 10, 0);
    controls.update();
  }, []);

  const handleReset = useCallback(() => {
    setCameraView("iso");
    setActiveRoofView(true);
    if (onReset) {
      onReset();
    }
  }, [setCameraView, onReset]);

  // Renderer, camera, controls and lights live as long as the component, so that
  // selecting or editing a stand never resets the user's viewpoint.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    // --- Scene & Renderer ---
    const scene = new THREE.Scene();
    sceneRef.current = scene;
    scene.background = new THREE.Color("#0c1322");
    scene.fog = new THREE.FogExp2("#0c1322", 0.002);

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 500;

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 900);
    camera.position.set(135, 105, 135);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance"
    });
    rendererRef.current = renderer;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.01;
    controls.minDistance = 25;
    controls.maxDistance = 500;
    controls.target.set(0, 10, 0);
    controlsRef.current = controls;

    // --- Lighting ---
    const ambientLight = new THREE.AmbientLight("#a0aec0", 0.9);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight("#ffffff", "#1e293b", 0.65);
    hemiLight.position.set(0, 120, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight("#fffbeb", 1.5);
    sunLight.position.set(90, 140, 80);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 400;
    sunLight.shadow.camera.left = -140;
    sunLight.shadow.camera.right = 140;
    sunLight.shadow.camera.top = 140;
    sunLight.shadow.camera.bottom = -140;
    sunLight.shadow.bias = -0.0004;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight("#93c5fd", 0.6);
    fillLight.position.set(-90, 100, -80);
    scene.add(fillLight);

    // --- Raycasting ---
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const dragThreshold = 5;
    const activePointers = new Set<number>();
    let pointerStart: { x: number; y: number; id: number } | null = null;
    let didDrag = false;

    const handlePointerDown = (event: PointerEvent) => {
      activePointers.add(event.pointerId);
      if (activePointers.size === 1) {
        pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
        didDrag = false;
      } else {
        didDrag = true;
      }
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (!pointerStart || event.pointerId !== pointerStart.id) return;
      if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > dragThreshold) {
        didDrag = true;
      }
    };
    const handlePointerEnd = (event: PointerEvent) => {
      activePointers.delete(event.pointerId);
      if (event.type === "pointercancel") didDrag = true;
      if (activePointers.size === 0) pointerStart = null;
    };

    const handleClick = (e: MouseEvent) => {
      if (didDrag) {
        didDrag = false;
        return;
      }
      const standsParent = standsRef.current;
      if (!standsParent || !onSelectStandRef.current) return;
      const rect = canvas.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(standsParent.children, true);

      if (intersects.length > 0 && intersects[0]) {
        let curr: THREE.Object3D | null = intersects[0].object;
        while (curr && curr !== standsParent) {
          if (curr.userData?.location) {
            const loc = curr.userData.location as StandLocation;
            onSelectStandRef.current(loc);
            break;
          }
          curr = curr.parent;
        }
      }
    };

    canvas.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    canvas.addEventListener("click", handleClick);

    // --- Render Loop ---
    let animId: number;
    let isMounted = true;

    const animate = () => {
      if (!isMounted) return;
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // --- Resize Observer ---
    const ro = new ResizeObserver((entries) => {
      const first = entries[0];
      if (!first) return;
      const { width: newW, height: newH } = first.contentRect;
      if (newW > 0 && newH > 0) {
        camera.aspect = newW / newH;
        camera.updateProjectionMatrix();
        renderer.setSize(newW, newH);
      }
    });
    ro.observe(container);

    return () => {
      isMounted = false;
      cancelAnimationFrame(animId);
      ro.disconnect();
      canvas.removeEventListener("click", handleClick);
      canvas.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      sceneRef.current = null;
      rendererRef.current = null;
    };
  }, []);

  // Pitch, goals and floodlights only depend on the pitch dimensions.
  useEffect(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    if (!scene || !renderer) return;

    const pitchGroup = new THREE.Group();

    // --- Canvas Constants ---
    const PITCH_CANVAS_WIDTH = 2048;
    const PITCH_CANVAS_HEIGHT = 1536;

    // Ground Plane (Exterior terrain outside the stadium)
    const groundGeo = new THREE.PlaneGeometry(360, 320);
    const groundMat = new THREE.MeshStandardMaterial({
      color: "#080c14",
      roughness: 0.95
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.2;
    ground.receiveShadow = true;
    pitchGroup.add(ground);

    // Octagonal Grass Field extending to cover the inner border/base of the stands
    const n = pitchLength / 2 + ND;
    const r = pitchWidth / 2 + TD;
    const i = RD;

    // Extend 0.5m under the stand front wall to guarantee seamless coverage without z-fighting
    const nGrass = n + 0.5;
    const rGrass = r + 0.5;
    const spanX = 2 * nGrass;
    const spanZ = 2 * rGrass;

    const octPoly = [
      { x: -nGrass + i, z: -rGrass },     // v0 (North-West)
      { x:  nGrass - i, z: -rGrass },     // v1 (North-East)
      { x:  nGrass,     z: -rGrass + i }, // v2 (East-North)
      { x:  nGrass,     z:  rGrass - i }, // v3 (East-South)
      { x:  nGrass - i, z:  rGrass },     // v4 (South-East)
      { x: -nGrass + i, z:  rGrass },     // v5 (South-West)
      { x: -nGrass,     z:  rGrass - i }, // v6 (West-South)
      { x: -nGrass,     z: -rGrass + i }  // v7 (West-North)
    ];

    const grassPositions: number[] = [];
    const grassNormals: number[] = [];
    const grassUvs: number[] = [];

    for (let k = 0; k < octPoly.length; k++) {
      const p1 = octPoly[k]!;
      const p2 = octPoly[(k + 1) % octPoly.length]!;

      grassPositions.push(
        0, 0, 0,
        p2.x, 0, p2.z,
        p1.x, 0, p1.z
      );

      grassNormals.push(
        0, 1, 0,
        0, 1, 0,
        0, 1, 0
      );

      grassUvs.push(
        0.5, 0.5,
        (p2.x + nGrass) / spanX, 1 - (p2.z + rGrass) / spanZ,
        (p1.x + nGrass) / spanX, 1 - (p1.z + rGrass) / spanZ
      );
    }

    const grassGeo = new THREE.BufferGeometry();
    grassGeo.setAttribute("position", new THREE.Float32BufferAttribute(grassPositions, 3));
    grassGeo.setAttribute("normal", new THREE.Float32BufferAttribute(grassNormals, 3));
    grassGeo.setAttribute("uv", new THREE.Float32BufferAttribute(grassUvs, 2));

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Dynamic High-Res Pitch Canvas Texture mapped across the whole stadium floor
    function createPitchTexture(): THREE.CanvasTexture {
      const cv = document.createElement("canvas");
      cv.width = PITCH_CANVAS_WIDTH;
      cv.height = PITCH_CANVAS_HEIGHT;
      const ctx = cv.getContext("2d");
      if (!ctx) return new THREE.CanvasTexture(cv);

      ctx.fillStyle = "#15803d";
      ctx.fillRect(0, 0, cv.width, cv.height);

      // Lawn mowing stripes spanning across the entire ground up to the stands
      const stripes = 24;
      const stripeW = cv.width / stripes;
      for (let s = 0; s < stripes; s++) {
        if (s % 2 === 0) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
          ctx.fillRect(s * stripeW, 0, stripeW, cv.height);
        }
      }

      // Playing field boundaries inside the global octagonal ground
      const pw = (pitchLength / spanX) * cv.width;
      const ph = (pitchWidth / spanZ) * cv.height;
      const padX = (cv.width - pw) / 2;
      const padY = (cv.height - ph) / 2;
      const midX = cv.width / 2;
      const midY = cv.height / 2;

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.2;
      ctx.fillStyle = "#ffffff";

      // Boundary touchlines & goal lines
      ctx.strokeRect(padX, padY, pw, ph);

      // Halfway line
      ctx.beginPath();
      ctx.moveTo(midX, padY);
      ctx.lineTo(midX, padY + ph);
      ctx.stroke();

      // Center circle & spot
      const centerR = (9.15 / pitchLength) * pw;
      ctx.beginPath();
      ctx.arc(midX, midY, centerR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(midX, midY, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Penalty areas
      const penDepth = (16.5 / pitchLength) * pw;
      const penWidth = (40.32 / pitchWidth) * ph;
      const penY = midY - penWidth / 2;
      const goalDepth = (5.5 / pitchLength) * pw;
      const goalWidth = (18.32 / pitchWidth) * ph;
      const goalY = midY - goalWidth / 2;

      // Left (West) Penalty box
      ctx.strokeRect(padX, penY, penDepth, penWidth);
      ctx.strokeRect(padX, goalY, goalDepth, goalWidth);
      const leftPenX = padX + (11 / pitchLength) * pw;
      ctx.beginPath();
      ctx.arc(leftPenX, midY, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(leftPenX, midY, centerR, -0.92, 0.92);
      ctx.stroke();

      // Right (East) Penalty box
      ctx.strokeRect(padX + pw - penDepth, penY, penDepth, penWidth);
      ctx.strokeRect(padX + pw - goalDepth, goalY, goalDepth, goalWidth);
      const rightPenX = padX + pw - (11 / pitchLength) * pw;
      ctx.beginPath();
      ctx.arc(rightPenX, midY, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(rightPenX, midY, centerR, Math.PI - 0.92, Math.PI + 0.92);
      ctx.stroke();

      // Corner arcs
      const cornerR = (1 / pitchLength) * pw;
      const cornerArcs: Array<[number, number, number, number]> = [
        [padX, padY, 0, Math.PI / 2],
        [padX, padY + ph, -Math.PI / 2, 0],
        [padX + pw, padY, Math.PI / 2, Math.PI],
        [padX + pw, padY + ph, Math.PI, Math.PI * 1.5]
      ];
      cornerArcs.forEach(([x, y, sa, ea]) => {
        ctx.beginPath();
        ctx.arc(x, y, cornerR, sa, ea);
        ctx.stroke();
      });

      const tex = new THREE.CanvasTexture(cv);
      tex.anisotropy = maxAnisotropy;
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    const pitchTex = createPitchTexture();
    const grassMat = new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.7,
      metalness: 0.05,
      side: THREE.DoubleSide
    });

    const grassMesh = new THREE.Mesh(grassGeo, grassMat);
    grassMesh.position.y = 0;
    grassMesh.receiveShadow = true;
    pitchGroup.add(grassMesh);

    // --- 3D Goals ---
    function createGoal(xPos: number, isLeft: boolean) {
      const goalGroup = new THREE.Group();

      // Front frame material: Bright white, thick
      const frontPostMat = new THREE.MeshStandardMaterial({
        color: "#ffffff",
        metalness: 0.15,
        roughness: 0.3
      });

      // Rear support structure: Ultra-thin and light gray
      const rearFrameMat = new THREE.MeshStandardMaterial({
        color: "#9ca3af",
        metalness: 0.35,
        roughness: 0.4
      });

      const postRadius = 0.08;
      const rearRadius = 0.018; // Significantly thinner than the 0.08 front posts
      const postHeight = 2.44;
      const goalWidthM = 7.32;
      const goalDepthM = 2.0;
      const halfWidth = goalWidthM / 2;
      const dirX = isLeft ? -1 : 1; // Projects outwards/behind the goal line

      // 1. Marco frontal recto: 2 postes verticales + 1 travesaño horizontal (gruesos y blancos)
      const postGeo = new THREE.CylinderGeometry(postRadius, postRadius, postHeight, 16);

      const postLeft = new THREE.Mesh(postGeo, frontPostMat);
      postLeft.position.set(0, postHeight / 2, -halfWidth);
      postLeft.castShadow = true;

      const postRight = new THREE.Mesh(postGeo, frontPostMat);
      postRight.position.set(0, postHeight / 2, halfWidth);
      postRight.castShadow = true;

      const crossbarGeo = new THREE.CylinderGeometry(postRadius, postRadius, goalWidthM + postRadius * 2, 16);
      const crossbar = new THREE.Mesh(crossbarGeo, frontPostMat);
      crossbar.rotation.x = Math.PI / 2;
      crossbar.position.set(0, postHeight, 0);
      crossbar.castShadow = true;

      goalGroup.add(postLeft, postRight, crossbar);

      // 2. Estructura trasera que va hacia afuera del campo (más finos y más oscuros)
      const depthBarGeo = new THREE.CylinderGeometry(rearRadius, rearRadius, goalDepthM, 12);
      const rearCrossbarGeo = new THREE.CylinderGeometry(rearRadius, rearRadius, goalWidthM + rearRadius * 2, 12);
      const rearPostGeo = new THREE.CylinderGeometry(rearRadius, rearRadius, postHeight, 12);

      // Barras superiores de profundidad (izquierda y derecha)
      const topBarLeft = new THREE.Mesh(depthBarGeo, rearFrameMat);
      topBarLeft.rotation.z = Math.PI / 2;
      topBarLeft.position.set(dirX * (goalDepthM / 2), postHeight, -halfWidth);

      const topBarRight = new THREE.Mesh(depthBarGeo, rearFrameMat);
      topBarRight.rotation.z = Math.PI / 2;
      topBarRight.position.set(dirX * (goalDepthM / 2), postHeight, halfWidth);

      // Travesaño superior trasero
      const backTopBar = new THREE.Mesh(rearCrossbarGeo, rearFrameMat);
      backTopBar.rotation.x = Math.PI / 2;
      backTopBar.position.set(dirX * goalDepthM, postHeight, 0);

      // Barras inferiores de suelo (izquierda y derecha)
      const groundBarLeft = new THREE.Mesh(depthBarGeo, rearFrameMat);
      groundBarLeft.rotation.z = Math.PI / 2;
      groundBarLeft.position.set(dirX * (goalDepthM / 2), rearRadius, -halfWidth);

      const groundBarRight = new THREE.Mesh(depthBarGeo, rearFrameMat);
      groundBarRight.rotation.z = Math.PI / 2;
      groundBarRight.position.set(dirX * (goalDepthM / 2), rearRadius, halfWidth);

      // Travesaño inferior trasero de suelo
      const backGroundBar = new THREE.Mesh(rearCrossbarGeo, rearFrameMat);
      backGroundBar.rotation.x = Math.PI / 2;
      backGroundBar.position.set(dirX * goalDepthM, rearRadius, 0);

      // Postes verticales traseros de apoyo
      const backPostLeft = new THREE.Mesh(rearPostGeo, rearFrameMat);
      backPostLeft.position.set(dirX * goalDepthM, postHeight / 2, -halfWidth);

      const backPostRight = new THREE.Mesh(rearPostGeo, rearFrameMat);
      backPostRight.position.set(dirX * goalDepthM, postHeight / 2, halfWidth);

      goalGroup.add(
        topBarLeft, topBarRight, backTopBar,
        groundBarLeft, groundBarRight, backGroundBar,
        backPostLeft, backPostRight
      );

      // 3. Red de portería cuadrangular (más blanca y con cuadrícula fina realista)
      const netTexCanvas = document.createElement("canvas");
      netTexCanvas.width = 64;
      netTexCanvas.height = 64;
      const netCtx = netTexCanvas.getContext("2d");
      if (netCtx) {
        netCtx.clearRect(0, 0, 64, 64);
        netCtx.strokeStyle = "#ffffff";
        netCtx.lineWidth = 6;
        netCtx.strokeRect(0, 0, 64, 64);
      }
      const netBaseTex = new THREE.CanvasTexture(netTexCanvas);
      netBaseTex.wrapS = THREE.RepeatWrapping;
      netBaseTex.wrapT = THREE.RepeatWrapping;
      netBaseTex.colorSpace = THREE.SRGBColorSpace;

      const createNetPlaneMat = (repeatX: number, repeatY: number) => {
        const tex = netBaseTex.clone();
        tex.repeat.set(repeatX, repeatY);
        tex.needsUpdate = true;
        return new THREE.MeshStandardMaterial({
          map: tex,
          color: "#ffffff",
          emissive: new THREE.Color("#ffffff"),
          emissiveIntensity: 0.15,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
          roughness: 0.3
        });
      };

      // Cara trasera (fondo de la red: 7.32m x 2.44m con cuadrados de ~12cm)
      const backNetGeo = new THREE.PlaneGeometry(goalWidthM, postHeight);
      const backNetMesh = new THREE.Mesh(backNetGeo, createNetPlaneMat(60, 20));
      backNetMesh.position.set(dirX * goalDepthM, postHeight / 2, 0);
      backNetMesh.rotation.y = Math.PI / 2;
      goalGroup.add(backNetMesh);

      // Cara superior (techo de la red: 2.0m x 7.32m con cuadrados de ~12cm)
      const topNetGeo = new THREE.PlaneGeometry(goalDepthM, goalWidthM);
      const topNetMesh = new THREE.Mesh(topNetGeo, createNetPlaneMat(16, 60));
      topNetMesh.position.set(dirX * (goalDepthM / 2), postHeight, 0);
      topNetMesh.rotation.x = Math.PI / 2;
      goalGroup.add(topNetMesh);

      // Cara lateral izquierda (2.0m x 2.44m con cuadrados de ~12cm)
      const sideNetGeo = new THREE.PlaneGeometry(goalDepthM, postHeight);
      const leftNetMesh = new THREE.Mesh(sideNetGeo, createNetPlaneMat(16, 20));
      leftNetMesh.position.set(dirX * (goalDepthM / 2), postHeight / 2, -halfWidth);
      goalGroup.add(leftNetMesh);

      // Cara lateral derecha (2.0m x 2.44m con cuadrados de ~12cm)
      const rightNetMesh = new THREE.Mesh(sideNetGeo, createNetPlaneMat(16, 20));
      rightNetMesh.position.set(dirX * (goalDepthM / 2), postHeight / 2, halfWidth);
      goalGroup.add(rightNetMesh);

      // (El frente que da a la cancha permanece 100% abierto sin red)

      goalGroup.position.set(xPos, 0, 0);
      return goalGroup;
    }

    // Align goals exactly with the boundary white goal line, projecting strictly outwards (from line to outside)
    const goalLineX = pitchLength / 2;
    const goalPostRadius = 0.08;
    pitchGroup.add(createGoal(-goalLineX - goalPostRadius, true));
    pitchGroup.add(createGoal(goalLineX + goalPostRadius, false));

    // --- 4 Floodlight Masts ---
    function createFloodlight(x: number, z: number) {
      const mastGroup = new THREE.Group();
      const mastH = 50;
      const mastMat = new THREE.MeshStandardMaterial({ color: "#64748b", metalness: 0.7, roughness: 0.3 });

      const mastGeo = new THREE.CylinderGeometry(0.6, 1.4, mastH, 8);
      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.y = mastH / 2;
      mast.castShadow = true;
      mastGroup.add(mast);

      const headGeo = new THREE.BoxGeometry(8, 5, 1.4);
      const head = new THREE.Mesh(headGeo, mastMat);
      head.position.set(0, mastH + 1, 0);
      head.lookAt(0, 10, 0);
      mastGroup.add(head);

      const bulbGeo = new THREE.PlaneGeometry(7.2, 4.2);
      const bulbMat = new THREE.MeshBasicMaterial({ color: "#fffbeb" });
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.set(0, 0, 0.75);
      head.add(bulb);

      const spot = new THREE.SpotLight("#fff7ed", 0.95);
      spot.position.set(0, mastH + 1, 0);
      spot.target.position.set(0, 0, 0);
      spot.angle = 0.55;
      spot.penumbra = 0.45;
      mastGroup.add(spot);
      mastGroup.add(spot.target);

      mastGroup.position.set(x, 0, z);
      return mastGroup;
    }

    const maxSpanX = pitchLength / 2 + 65;
    const maxSpanZ = pitchWidth / 2 + 55;
    pitchGroup.add(createFloodlight(-maxSpanX, -maxSpanZ));
    pitchGroup.add(createFloodlight(+maxSpanX, -maxSpanZ));
    pitchGroup.add(createFloodlight(-maxSpanX, +maxSpanZ));
    pitchGroup.add(createFloodlight(+maxSpanX, +maxSpanZ));

    scene.add(pitchGroup);

    return () => {
      scene.remove(pitchGroup);
      disposeObject3D(pitchGroup);
    };
  }, [pitchLength, pitchWidth]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const standsGroup = buildStandsGroup(stadium.stands, {
      pitchLength,
      pitchWidth,
      showRoofs: activeRoofView,
      selectedLocation
    });
    scene.add(standsGroup);
    standsRef.current = standsGroup;

    return () => {
      scene.remove(standsGroup);
      disposeObject3D(standsGroup);
      standsRef.current = null;
    };
  }, [stadium.stands, pitchLength, pitchWidth, activeRoofView, selectedLocation]);

  return (
    <div className="stadium-3d-wrapper" ref={containerRef} style={{ position: "relative", width: "100%", height: "100%", minHeight: "520px" }}>
      <canvas ref={canvasRef} style={{ display: "block", width: "100%", height: "100%", outline: "none", cursor: "grab" }} />

      <div className="stadium-3d-toolbar" style={{
        position: "absolute",
        top: 16,
        right: 16,
        display: "flex",
        flexWrap: "wrap",
        gap: "8px",
        zIndex: 10,
        backgroundColor: "rgba(15, 23, 42, 0.75)",
        backdropFilter: "blur(8px)",
        padding: "6px 8px",
        borderRadius: "10px",
        border: "1px solid rgba(255, 255, 255, 0.1)"
      }}>
        <button
          type="button"
          onClick={() => setCameraView("iso")}
          title="Diagonal / Isometric View"
          style={toolBtnStyle}
        >
          <Compass size={16} /> Isometric
        </button>
        <button
          type="button"
          onClick={() => setCameraView("side")}
          title="Side View (Main Stand)"
          style={toolBtnStyle}
        >
          <Eye size={16} /> Side
        </button>
        <button
          type="button"
          onClick={() => setCameraView("goal")}
          title="Behind the Goal View"
          style={toolBtnStyle}
        >
          <Eye size={16} /> Goal
        </button>
        <button
          type="button"
          onClick={() => setCameraView("top")}
          title="Top / Aerial View"
          style={toolBtnStyle}
        >
          <Eye size={16} /> Top
        </button>
        <button
          type="button"
          onClick={() => setActiveRoofView(!activeRoofView)}
          title="Toggle Roofs"
          style={{
            ...toolBtnStyle,
            backgroundColor: activeRoofView ? "rgba(59, 130, 246, 0.3)" : "transparent",
            borderColor: activeRoofView ? "#3b82f6" : "rgba(255, 255, 255, 0.15)"
          }}
        >
          <Layers size={16} /> {activeRoofView ? "Roofs ON" : "Roofs OFF"}
        </button>
        <button
          type="button"
          onClick={handleReset}
          title="Reset original camera and stadium values"
          style={toolBtnStyle}
        >
          <RotateCcw size={16} /> Reset
        </button>
      </div>

      <div style={{
        position: "absolute",
        bottom: 12,
        left: 14,
        zIndex: 10,
        backgroundColor: "rgba(15, 23, 42, 0.75)",
        backdropFilter: "blur(6px)",
        padding: "6px 12px",
        borderRadius: "8px",
        fontSize: "12px",
        color: "#94a3b8",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        pointerEvents: "none"
      }}>
        <span>🖱️ Drag to rotate 360° · Scroll to zoom · Click on stand to inspect</span>
      </div>
    </div>
  );
}

const toolBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  padding: "5px 10px",
  fontSize: "12px",
  fontWeight: 500,
  color: "#f8fafc",
  backgroundColor: "rgba(30, 41, 59, 0.6)",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  borderRadius: "6px",
  cursor: "pointer",
  transition: "all 0.2s ease"
};
