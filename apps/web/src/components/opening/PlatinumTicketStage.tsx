"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { clamp01 } from "./revelationConfig";

export interface TicketTakeoffRect {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

export interface PlatinumTicketHandle {
  root: HTMLDivElement | null;
  setProgress: (
    liftProgress: number,
    fadeOut: number,
    origin: TicketTakeoffRect | null
  ) => void;
}

interface PlatinumTicketStageProps {
  active: boolean;
  captionVisible: boolean;
  onHandleReady?: (handle: PlatinumTicketHandle) => void;
}

function createNotchedPlaqueShape(
  width: number,
  height: number,
  scale = 1
): THREE.Shape {
  const hw = (width * scale) / 2;
  const hh = (height * scale) / 2;
  const xOuter = hw;
  const xStep = hw * 0.88;
  const xCorner = hw * 0.8;
  const yStep = hh * 0.68;
  const yMid = hh * 0.52;
  const yTop = hh;

  const shape = new THREE.Shape();
  shape.moveTo(-xCorner, yTop);
  shape.lineTo(xCorner, yTop);
  shape.lineTo(xStep, yStep);
  shape.lineTo(xOuter, yMid);
  shape.lineTo(xOuter, -yMid);
  shape.lineTo(xStep, -yStep);
  shape.lineTo(xCorner, -yTop);
  shape.lineTo(-xCorner, -yTop);
  shape.lineTo(-xStep, -yStep);
  shape.lineTo(-xOuter, -yMid);
  shape.lineTo(-xOuter, yMid);
  shape.lineTo(-xStep, yStep);
  shape.closePath();
  return shape;
}

function buildPlatinumFaceTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 410;

  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext("2d")!;

  // Brushed metallic platinum gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#5e6775");
  grad.addColorStop(0.24, "#cfd7e3");
  grad.addColorStop(0.48, "#f7f9fc");
  grad.addColorStop(0.72, "#b8c2d1");
  grad.addColorStop(1, "#4f5764");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal brushed-metal striations + orbital arcs
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  for (let y = 0; y < height; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(18, 20, 24, 0.14)";
  ctx.lineWidth = 1.5;
  for (let r = 115; r <= 490; r += 55) {
    ctx.beginPath();
    ctx.arc(width * 0.25, height * 0.5, r, -0.7, 0.7);
    ctx.stroke();
  }

  // Etched interior dark metallic notched border matching the outer bezel silhouette
  const padX = width * 0.045;
  const padY = height * 0.085;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  ctx.strokeStyle = "rgba(20, 22, 26, 0.36)";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(padX + innerW * 0.1, padY);
  ctx.lineTo(padX + innerW * 0.9, padY);
  ctx.lineTo(padX + innerW * 0.94, padY + innerH * 0.16);
  ctx.lineTo(padX + innerW, padY + innerH * 0.24);
  ctx.lineTo(padX + innerW, padY + innerH * 0.76);
  ctx.lineTo(padX + innerW * 0.94, padY + innerH * 0.84);
  ctx.lineTo(padX + innerW * 0.9, padY + innerH);
  ctx.lineTo(padX + innerW * 0.1, padY + innerH);
  ctx.lineTo(padX + innerW * 0.06, padY + innerH * 0.84);
  ctx.lineTo(padX, padY + innerH * 0.76);
  ctx.lineTo(padX, padY + innerH * 0.24);
  ctx.lineTo(padX + innerW * 0.06, padY + innerH * 0.16);
  ctx.closePath();
  ctx.stroke();

  // Left Stellar orbital emblem
  const cx = width * 0.181;
  const cy = height / 2;
  ctx.strokeStyle = "#17191d";
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, 50, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#f2c21a";
  ctx.beginPath();
  ctx.arc(cx, cy, 50, 0, Math.PI * 2);
  ctx.globalAlpha = 0.14;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = "#17191d";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(cx - 78, cy + 28);
  ctx.lineTo(cx + 78, cy - 37);
  ctx.moveTo(cx - 78, cy + 50);
  ctx.lineTo(cx + 78, cy - 15);
  ctx.stroke();

  // Main PLATINUM ACHIEVEMENT typography
  ctx.fillStyle = "#15171b";
  ctx.textBaseline = "middle";
  ctx.font = "900 84px 'Hanken Grotesk', system-ui, sans-serif";
  ctx.fillText("PLATINUM", width * 0.294, height * 0.41);

  ctx.fillStyle = "#3c424d";
  ctx.font = "700 25.5px 'JetBrains Mono', monospace";
  ctx.fillText("ACHIEVEMENT · EDITION 2026", width * 0.298, height * 0.58);

  // Accent bar & credential micro-mark
  ctx.fillStyle = "#d4a616";
  ctx.fillRect(width * 0.298, height * 0.67, 115, 4);

  ctx.fillStyle = "#272b33";
  ctx.font = "500 16.5px 'JetBrains Mono', monospace";
  ctx.fillText("STELLAR SUMMIT  //  CLEARANCE TIER I", width * 0.298, height * 0.76);

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rctx = roughCanvas.getContext("2d")!;
  rctx.fillStyle = "#2a2a2a";
  rctx.fillRect(0, 0, width, height);
  rctx.fillStyle = "#888888";
  rctx.font = "900 84px 'Hanken Grotesk', system-ui, sans-serif";
  rctx.textBaseline = "middle";
  rctx.fillText("PLATINUM", width * 0.294, height * 0.41);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  return { map, roughnessMap };
}

function buildStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0d0b09);

  const panelGeo = new THREE.PlaneGeometry(10, 6);
  const warmMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffe09a).multiplyScalar(2.4),
    side: THREE.DoubleSide,
  });
  const warmPanel = new THREE.Mesh(panelGeo, warmMat);
  warmPanel.position.set(6, 4, 6);
  warmPanel.lookAt(0, 0, 0);
  envScene.add(warmPanel);

  const coolMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xd8e8ff).multiplyScalar(2.2),
    side: THREE.DoubleSide,
  });
  const coolPanel = new THREE.Mesh(panelGeo, coolMat);
  coolPanel.position.set(-6, 3, 5);
  coolPanel.lookAt(0, 0, 0);
  envScene.add(coolPanel);

  const rimMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xf2c21a).multiplyScalar(1.9),
    side: THREE.DoubleSide,
  });
  const rimPanel = new THREE.Mesh(panelGeo, rimMat);
  rimPanel.position.set(0, -5, 4);
  rimPanel.lookAt(0, 0, 0);
  envScene.add(rimPanel);

  const envRT = pmrem.fromScene(envScene, 0.035);
  panelGeo.dispose();
  warmMat.dispose();
  coolMat.dispose();
  rimMat.dispose();
  pmrem.dispose();
  return envRT.texture;
}

export function PlatinumTicketStage({
  active,
  captionVisible,
  onHandleReady,
}: PlatinumTicketStageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  const scheduleRef = useRef<() => void>(() => {});

  const scrollStateRef = useRef<{
    lift: number;
    fadeOut: number;
    origin: TicketTakeoffRect | null;
  }>({
    lift: 0,
    fadeOut: 0,
    origin: null,
  });

  useEffect(() => {
    if (active) {
      scheduleRef.current();
    }
  }, [active]);

  useEffect(() => {
    if (onHandleReady) {
      onHandleReady({
        root: rootRef.current,
        setProgress: (lift, fadeOut, origin) => {
          const prev = scrollStateRef.current;
          const changed =
            Math.abs(prev.lift - lift) > 0.0005 ||
            Math.abs(prev.fadeOut - fadeOut) > 0.0005 ||
            prev.origin !== origin;
          prev.lift = lift;
          prev.fadeOut = fadeOut;
          prev.origin = origin;
          if (changed) {
            scheduleRef.current();
          }
        },
      });
    }
  }, [onHandleReady]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = rootRef.current;
    if (!canvas || !container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "default",
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
    camera.position.set(0, 0, 8.2);

    const envTexture = buildStudioEnvironment(renderer);
    scene.environment = envTexture;

    // Ticket group
    const ticketGroup = new THREE.Group();
    scene.add(ticketGroup);

    const plaqueWidth = 3.8;
    const plaqueHeight = 1.52;

    // Gold outer chamfered rim
    const goldShape = createNotchedPlaqueShape(plaqueWidth, plaqueHeight, 1.038);
    const goldGeo = new THREE.ExtrudeGeometry(goldShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    goldGeo.center();

    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xf2c21a,
      metalness: 0.94,
      roughness: 0.2,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });
    const goldRimMesh = new THREE.Mesh(goldGeo, goldMat);
    goldRimMesh.position.z = -0.025;
    ticketGroup.add(goldRimMesh);

    // Core Platinum body
    const platinumShape = createNotchedPlaqueShape(plaqueWidth, plaqueHeight, 1);
    const platinumGeo = new THREE.ExtrudeGeometry(platinumShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    platinumGeo.center();

    const platinumSideMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbe2ec,
      metalness: 0.96,
      roughness: 0.14,
      iridescence: 1,
      iridescenceIOR: 1.38,
      iridescenceThicknessRange: [180, 520],
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    const bodyMesh = new THREE.Mesh(platinumGeo, platinumSideMat);
    ticketGroup.add(bodyMesh);

    // Crisp engraved front & back face plates mapped with [0..1] UVs
    const { map, roughnessMap } = buildPlatinumFaceTextures();
    const faceMat = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap,
      metalness: 0.88,
      roughness: 0.22,
      iridescence: 1,
      iridescenceIOR: 1.42,
      iridescenceThicknessRange: [200, 560],
      clearcoat: 1,
      clearcoatRoughness: 0.07,
    });

    const faceGeo = new THREE.ShapeGeometry(
      createNotchedPlaqueShape(plaqueWidth * 0.965, plaqueHeight * 0.94, 1)
    );
    // Normalize UVs across the notched face polygon cleanly into [0..1]
    const posAttr = faceGeo.attributes.position;
    const uvs = new Float32Array(posAttr.count * 2);
    const spanW = plaqueWidth * 0.965;
    const spanH = plaqueHeight * 0.94;
    for (let i = 0; i < posAttr.count; i++) {
      uvs[i * 2] = posAttr.getX(i) / spanW + 0.5;
      uvs[i * 2 + 1] = posAttr.getY(i) / spanH + 0.5;
    }
    faceGeo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));

    const frontFace = new THREE.Mesh(faceGeo, faceMat);
    frontFace.position.z = 0.092;
    ticketGroup.add(frontFace);

    const backFace = new THREE.Mesh(faceGeo, faceMat);
    backFace.position.z = -0.092;
    backFace.rotation.y = Math.PI;
    ticketGroup.add(backFace);

    // Lighting
    const keyLight = new THREE.DirectionalLight(0xfff1cf, 2.2);
    keyLight.position.set(3.5, 3, 5);
    scene.add(keyLight);

    const coolFill = new THREE.DirectionalLight(0xcfe4ff, 1.5);
    coolFill.position.set(-4, -2, 4);
    scene.add(coolFill);

    const sweepLight = new THREE.PointLight(0xf2c21a, 7, 22);
    sweepLight.position.set(0, 1.4, 6.4);
    scene.add(sweepLight);

    // Sparse golden dust embers in 3D space
    const moteCount = 48;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 11;
      motePositions[i * 3 + 1] = (Math.random() - 0.5) * 6.5;
      motePositions[i * 3 + 2] = (Math.random() - 0.5) * 5 - 1;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xf2c21a,
      size: 0.032,
      transparent: true,
      opacity: 0.45,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 };
    let rafId = 0;

    const renderFrame = () => {
      rafId = 0;
      if (!renderer || !activeRef.current) return;

      const { lift, fadeOut, origin } = scrollStateRef.current;

      // Smooth pointer damping toward target; stops rAF completely once settled
      const dx = pointer.targetX - pointer.x;
      const dy = pointer.targetY - pointer.y;
      pointer.x += dx * 0.1;
      pointer.y += dy * 0.1;
      const pointerSettling = Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001;

      const halfV =
        Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
      const halfH = halfV * camera.aspect;

      let startX = 0.9;
      let startY = 0;
      let startScale = 0.28;
      if (origin && window.innerWidth > 0 && window.innerHeight > 0) {
        const ndcX = (origin.centerX / window.innerWidth) * 2 - 1;
        const ndcY = -(origin.centerY / window.innerHeight) * 2 + 1;
        startX = ndcX * halfH;
        startY = ndcY * halfV;
        const targetWorldW = (origin.width / window.innerWidth) * (halfH * 2);
        startScale = Math.max(0.14, targetWorldW / plaqueWidth);
      }

      const heroMaxW = halfH * 2 * 0.54;
      const heroMaxH = halfV * 2 * 0.45;
      const heroScale = Math.min(heroMaxW / plaqueWidth, heroMaxH / plaqueHeight);

      const t = clamp01(lift);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const currentScale =
        startScale + (heroScale - startScale) * easeOut + fadeOut * 0.32;

      ticketGroup.position.x = startX * (1 - easeOut);
      ticketGroup.position.y =
        startY * (1 - easeOut) + 0.24 * easeOut + fadeOut * 0.35;
      ticketGroup.position.z = fadeOut * 1.4;
      ticketGroup.scale.setScalar(currentScale);

      ticketGroup.rotation.y = (1 - easeOut) * -0.42 + pointer.x * 0.16 * easeOut;
      ticketGroup.rotation.x = (1 - easeOut) * 0.14 - pointer.y * 0.12 * easeOut;
      ticketGroup.rotation.z = (1 - easeOut) * -0.05;

      sweepLight.position.x = pointer.x * 4.5 + 1.2;
      sweepLight.position.y = -pointer.y * 2.5 + 1.2;

      motes.rotation.y = easeOut * 0.12;
      moteMat.opacity = Math.max(0, 0.48 * easeOut * (1 - fadeOut));

      renderer.render(scene, camera);

      if (pointerSettling && activeRef.current) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const scheduleRender = () => {
      if (!rafId && activeRef.current) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };
    scheduleRef.current = scheduleRender;

    const onPointerMove = (ev: PointerEvent) => {
      if (!activeRef.current) return;
      pointer.targetX = (ev.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointer.targetY = (ev.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      scheduleRender();
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const handleResize = () => {
      if (!renderer || !container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      scheduleRender();
    };
    handleResize();
    window.addEventListener("resize", handleResize);

    if (activeRef.current) {
      scheduleRender();
    }

    return () => {
      scheduleRef.current = () => {};
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", handleResize);
      goldGeo.dispose();
      goldMat.dispose();
      platinumGeo.dispose();
      platinumSideMat.dispose();
      faceGeo.dispose();
      faceMat.dispose();
      map.dispose();
      roughnessMap.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      envTexture.dispose();
      renderer?.dispose();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      data-active={active ? "true" : "false"}
      data-caption={active && captionVisible ? "true" : "false"}
      className="platinum-3d-layer"
    >
      <canvas ref={canvasRef} className="platinum-3d-canvas" aria-hidden="true" />
      <div className="platinum-caption-wrap">
        <p className="platinum-caption-headline">
          This ticket now unlocks another door.
        </p>
        <p className="platinum-caption-sub">
          What began as a collectible now opens the threshold to the next chapter.
        </p>
      </div>
    </div>
  );
}
