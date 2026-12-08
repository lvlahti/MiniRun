import * as THREE from 'three';
import {
  PowerUpBoxState,
  TrackDefinition,
  TrackSample,
  TrackSegment,
  clampRoadThickness,
  generateJunctionMeshData,
  segmentLength3D,
  segmentYaw,
} from '@rouzrun/shared';
import { getCheckerTexture, getChevronTexture, getCurbTexture, getRoadTexture } from './Textures.js';

function resolveThemeStructurePalette(theme: string): {
  side: string;
  bottom: string;
  trim: string;
} {
  switch (theme) {
    case 'candy_chaos':
      return { side: '#f472b6', bottom: '#db2777', trim: '#fbcfe8' };
    case 'pirate_island':
      return { side: '#b45309', bottom: '#78350f', trim: '#f59e0b' };
    case 'frozen_madness':
      return { side: '#93c5fd', bottom: '#60a5fa', trim: '#e0f2fe' };
    case 'lava_factory':
      return { side: '#475569', bottom: '#1e293b', trim: '#f97316' };
    case 'neon_city':
      return { side: '#1e293b', bottom: '#0f172a', trim: '#22d3ee' };
    case 'toy_room':
      return { side: '#f59e0b', bottom: '#b45309', trim: '#fde047' };
    case 'space_station':
      return { side: '#334155', bottom: '#0f172a', trim: '#818cf8' };
    case 'cartoon_city':
      return { side: '#94a3b8', bottom: '#64748b', trim: '#e2e8f0' };
    default:
      return { side: '#64748b', bottom: '#475569', trim: '#5eead4' };
  }
}

export interface AnimatedTrackProp {
  mesh: THREE.Object3D;
  kind: string;
  baseY: number;
  phase: number;
}

export class TrackRenderer {
  readonly group = new THREE.Group();
  private animatedProps: AnimatedTrackProp[] = [];
  private animatedMovingPlatforms: Array<{
    mesh: THREE.Object3D;
    base: { x: number; y: number; z: number };
    axis: 'x' | 'y' | 'z';
    amplitude: number;
    speed: number;
    phaseOffset: number;
  }> = [];
  private animatedTiltBridges: Array<{
    mesh: THREE.Object3D;
    axis: 'pitch' | 'roll';
    maxAngleRad: number;
    speed: number;
    phaseOffset: number;
  }> = [];
  private powerUpMeshes = new Map<string, THREE.Object3D>();
  private finishBannerMat?: THREE.MeshStandardMaterial;

  buildTrack(track: TrackDefinition, options?: { showPowerUps?: boolean }): void {
    this.clear();
    const defaultThickness = clampRoadThickness(track.roadThickness);
    const palette = resolveThemeStructurePalette(track.theme);

    // Suspended-in-air / bottomless void atmosphere: sparse distant wisps or orbital particles (NO ground collider or flat floor!)
    if (track.theme === 'space_station') {
      const starGeo = new THREE.OctahedronGeometry(0.45, 0);
      const starMat = new THREE.MeshBasicMaterial({ color: '#e0e7ff', transparent: true, opacity: 0.75 });
      for (let i = 0; i < 60; i++) {
        const s = new THREE.Mesh(starGeo, starMat);
        const a = (i / 60) * Math.PI * 2;
        const r = 140 + (i % 5) * 45;
        s.position.set(Math.cos(a) * r, -30 + (i % 7) * 14, Math.sin(a) * r);
        this.group.add(s);
      }
    }

    const roadTex = getRoadTexture(track.theme);
    const curbTex = getCurbTexture(track.theme);

    if (track.samples && track.samples.length >= 2) {
      const byRibbon = new Map<string, TrackSample[]>();
      for (const s of track.samples) {
        if (!byRibbon.has(s.ribbonId)) byRibbon.set(s.ribbonId, []);
        byRibbon.get(s.ribbonId)!.push(s);
      }
      for (const ribbonSamples of byRibbon.values()) {
        this.buildSmoothRibbonMesh(
          ribbonSamples,
          track.theme,
          roadTex,
          curbTex,
          defaultThickness,
          palette
        );
        if (!ribbonSamples[0]?.isAlternate) {
          this.buildCornerChevronSigns(ribbonSamples);
        }
      }
    } else {
      for (const seg of track.segments) {
        this.buildSegmentMesh(seg, track.theme, roadTex, curbTex);
      }
    }

    // Unified smooth volumetric junctions & roundabouts (top, sides, underside, open-arm curbs)
    if (track.junctions && track.junctions.length > 0) {
      const jMat = new THREE.MeshStandardMaterial({
        map: roadTex.clone(),
        roughness: 0.78,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      (jMat.map as THREE.CanvasTexture).needsUpdate = true;
      const jSideMat = new THREE.MeshStandardMaterial({
        color: palette.side,
        roughness: 0.68,
        metalness: 0.06,
      });
      const jBotMat = new THREE.MeshStandardMaterial({
        color: palette.bottom,
        roughness: 0.75,
        metalness: 0.05,
      });
      const curbTexJ = curbTex.clone();
      curbTexJ.needsUpdate = true;
      const curbEdgeMat = new THREE.MeshStandardMaterial({
        map: curbTexJ,
        color: '#f8fafc',
        roughness: 0.55,
      });
      const centerRingMat = new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.45 });

      for (const j of track.junctions) {
        const data = generateJunctionMeshData({
          ...j,
          roadThickness: j.roadThickness ?? defaultThickness,
        });

        const buildSubMesh = (
          sub: { positions: number[]; normals: number[]; uvs: number[]; indices: number[] },
          mat: THREE.Material,
          yOff: number,
          cast: boolean,
          receive: boolean
        ) => {
          if (sub.positions.length === 0 || sub.indices.length === 0) return;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(sub.positions, 3));
          geo.setAttribute('normal', new THREE.Float32BufferAttribute(sub.normals, 3));
          geo.setAttribute('uv', new THREE.Float32BufferAttribute(sub.uvs, 2));
          geo.setIndex(sub.indices);
          const m = new THREE.Mesh(geo, mat);
          m.position.y = yOff;
          m.castShadow = cast;
          m.receiveShadow = receive;
          this.group.add(m);
        };

        buildSubMesh(data.top, jMat, 0.012, false, true);
        buildSubMesh(data.sides, jSideMat, 0.0, true, true);
        buildSubMesh(data.bottom, jBotMat, 0.0, true, false);

        // Smooth curb rails ONLY along closed boundary arcs between road arms
        for (const run of data.curbRuns) {
          for (let i = 0; i < run.length - 1; i++) {
            const p0 = run[i];
            const p1 = run[i + 1];
            const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
            if (len < 0.2) continue;
            const segMesh = new THREE.Mesh(
              new THREE.BoxGeometry(0.48, 0.24, len + 0.14),
              curbEdgeMat
            );
            segMesh.position.set((p0.x + p1.x) * 0.5, j.center.y + 0.12, (p0.z + p1.z) * 0.5);
            segMesh.rotation.y = Math.atan2(p1.x - p0.x, p1.z - p0.z);
            this.group.add(segMesh);
          }
        }

        if (j.kind === 'roundabout') {
          const innerR = Math.max(3.5, j.innerRadius ?? j.radius * 0.42);
          const hub = new THREE.Mesh(
            new THREE.CylinderGeometry(innerR - 0.3, innerR, 0.75, 28),
            centerRingMat
          );
          hub.position.set(j.center.x, j.center.y + 0.38, j.center.z);
          hub.castShadow = true;
          this.group.add(hub);
        }
      }
    }

    // Track holes (visible bottomless drop cutouts + hazard rim)
    if (track.holes && track.holes.length > 0) {
      const holeCoreMat = new THREE.MeshBasicMaterial({ color: '#020617' });
      const holeRimMat = new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#f59e0b',
        emissiveIntensity: 0.45,
        roughness: 0.35,
      });
      for (const h of track.holes) {
        if (h.shape === 'rect' && h.halfX && h.halfZ) {
          const voidBox = new THREE.Mesh(
            new THREE.BoxGeometry(h.halfX * 2, 0.22, h.halfZ * 2),
            holeCoreMat
          );
          voidBox.position.set(h.center.x, h.center.y - 0.03, h.center.z);
          voidBox.rotation.y = h.rotationY ?? 0;
          this.group.add(voidBox);
        } else {
          const rim = new THREE.Mesh(
            new THREE.TorusGeometry(h.radius, 0.22, 10, 28),
            holeRimMat
          );
          rim.rotation.x = Math.PI / 2;
          rim.position.set(h.center.x, h.center.y + 0.08, h.center.z);
          const voidDisc = new THREE.Mesh(
            new THREE.CylinderGeometry(h.radius * 0.96, h.radius * 0.96, 0.28, 24),
            holeCoreMat
          );
          voidDisc.position.set(h.center.x, h.center.y - 0.05, h.center.z);
          this.group.add(rim, voidDisc);
        }
      }
    }

    // Animated tilting bridges
    if (track.tiltingBridges && track.tiltingBridges.length > 0) {
      const deckMat = new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.55 });
      const trimMat = new THREE.MeshStandardMaterial({ color: '#fef08a', roughness: 0.35 });
      for (const tb of track.tiltingBridges) {
        const pivot = new THREE.Group();
        pivot.position.set(tb.center.x, tb.center.y, tb.center.z);
        pivot.rotation.y = tb.rotationY;

        const deckGroup = new THREE.Group();
        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(tb.halfX * 2, 0.5, tb.halfZ * 2),
          deckMat
        );
        plank.position.y = -0.25;
        plank.receiveShadow = true;
        plank.castShadow = true;
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(tb.halfX * 2 + 0.25, 0.16, 1.4),
          trimMat
        );
        stripe.position.y = -0.05;
        deckGroup.add(plank, stripe);
        pivot.add(deckGroup);
        this.group.add(pivot);

        this.animatedTiltBridges.push({
          mesh: deckGroup,
          axis: tb.axis,
          maxAngleRad: tb.maxAngleRad,
          speed: tb.speed,
          phaseOffset: tb.phaseOffset ?? 0,
        });
      }
    }

    // Checkpoints
    for (const cp of track.checkpoints) {
      this.buildCheckpointArch(cp.position, cp.yaw, cp.width, cp.index);
    }

    // Start & Finish gates
    const startSeg = track.segments.find((s) => s.kind === 'start');
    if (startSeg) {
      this.buildStartBanners(startSeg);
    }
    const finishSeg = track.segments.find((s) => s.kind === 'finish');
    if (finishSeg) {
      this.buildFinishGate(finishSeg);
    }

    // Optional Power-Up Pickups (strictly disabled by default unless host enables them)
    if (options?.showPowerUps === true) {
      for (let i = 0; i < track.powerUpSpawns.length; i++) {
        const pos = track.powerUpSpawns[i];
        const boxGroup = new THREE.Group();
        boxGroup.position.set(pos.x, pos.y, pos.z);
        const cube = new THREE.Mesh(
          new THREE.BoxGeometry(1.25, 1.25, 1.25),
          new THREE.MeshStandardMaterial({
            color: '#fbbf24',
            emissive: '#f59e0b',
            emissiveIntensity: 0.3,
            roughness: 0.25,
          })
        );
        cube.castShadow = true;
        const halo = new THREE.Mesh(
          new THREE.OctahedronGeometry(1.12, 0),
          new THREE.MeshBasicMaterial({
            color: '#fef08a',
            wireframe: true,
            transparent: true,
            opacity: 0.45,
          })
        );
        boxGroup.add(cube, halo);
        this.powerUpMeshes.set(`pbox_${i}`, boxGroup);
        this.group.add(boxGroup);
      }
    }

    // Theme Decorations
    for (let i = 0; i < track.decorations.length; i++) {
      this.buildDecoration(track.decorations[i], track.theme, i);
    }

    // Optional proving grounds surface zones, speed bumps & barriers
    this.buildArenaFeatures(track);
  }

  /**
   * Builds volumetric 3D curved road geometry:
   * - Top driving asphalt deck at exact sample y
   * - Left & right solid vertical walls descending by roadThickness (default 0.6m)
   * - Solid underside face with downward normals
   * - Closed end caps at exposed starts/ends (omitted seamlessly at connected seams)
   * - Connectivity-aware curbs & guardrails (never blocking intersections)
   */
  private buildSmoothRibbonMesh(
    samples: TrackSample[],
    theme: string,
    baseRoadTex: THREE.CanvasTexture,
    baseCurbTex: THREE.CanvasTexture,
    defaultThickness: number,
    palette: { side: string; bottom: string; trim: string }
  ): void {
    if (samples.length < 2) return;
    void theme;

    const buildStrip = (
      sampleList: TrackSample[],
      offsetFn: (s: TrackSample) => { left: THREE.Vector3; right: THREE.Vector3; n: THREE.Vector3 },
      vScale: number,
      material: THREE.Material,
      castShadow: boolean,
      receiveShadow: boolean
    ) => {
      if (sampleList.length < 2) return;
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      for (let i = 0; i < sampleList.length; i++) {
        const s = sampleList[i];
        const { left, right, n } = offsetFn(s);
        positions.push(left.x, left.y, left.z, right.x, right.y, right.z);
        normals.push(n.x, n.y, n.z, n.x, n.y, n.z);
        const v = s.arcLength / vScale;
        uvs.push(0, v, 1, v);

        if (i < sampleList.length - 1) {
          const base = i * 2;
          indices.push(base + 1, base, base + 2, base + 1, base + 2, base + 3);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      this.group.add(mesh);
    };

    const rTex = baseRoadTex.clone();
    rTex.needsUpdate = true;
    const isShortcut = samples[0].isAlternate;
    const roadMat = new THREE.MeshStandardMaterial({
      map: rTex,
      color: isShortcut ? '#bae6fd' : '#ffffff',
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.FrontSide,
    });

    // 1. Clean top road deck at exact driving surface y (receiveShadow=true, castShadow=false)
    buildStrip(
      samples,
      (s) => {
        const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
        const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
        const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
        const hw = s.width * 0.5;
        return {
          left: c.clone().addScaledVector(r, -hw),
          right: c.clone().addScaledVector(r, hw),
          n,
        };
      },
      14,
      roadMat,
      false,
      true
    );

    // 2. Solid volumetric side walls + underside hull
    const sideMat = new THREE.MeshStandardMaterial({
      color: palette.side,
      roughness: 0.66,
      metalness: 0.06,
      side: THREE.FrontSide,
    });
    const botMat = new THREE.MeshStandardMaterial({
      color: palette.bottom,
      roughness: 0.75,
      metalness: 0.05,
      side: THREE.FrontSide,
    });

    for (const side of [-1, 1]) {
      buildStrip(
        samples,
        (s) => {
          const thick = clampRoadThickness(s.roadThickness ?? defaultThickness);
          const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
          const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
          const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
          const hw = s.width * 0.5 + 0.12;
          const botHw = hw * 0.94;
          const topEdge = c.clone().addScaledVector(r, side * hw);
          const botEdge = c.clone().addScaledVector(r, side * botHw).addScaledVector(n, -thick);
          return side < 0
            ? { left: botEdge, right: topEdge, n: r.clone().multiplyScalar(-1) }
            : { left: topEdge, right: botEdge, n: r };
        },
        14,
        sideMat,
        true,
        true
      );
    }

    buildStrip(
      samples,
      (s) => {
        const thick = clampRoadThickness(s.roadThickness ?? defaultThickness);
        const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
        const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
        const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
        const botHw = (s.width * 0.5 + 0.12) * 0.94;
        return {
          left: c.clone().addScaledVector(r, botHw).addScaledVector(n, -thick),
          right: c.clone().addScaledVector(r, -botHw).addScaledVector(n, -thick),
          n: n.clone().multiplyScalar(-1),
        };
      },
      14,
      botMat,
      true,
      false
    );

    // 2b. Exposed end caps (strictly omitted where connected to another road or junction)
    const addEndCap = (s: TrackSample, flipOutward: boolean) => {
      const thick = clampRoadThickness(s.roadThickness ?? defaultThickness);
      const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
      const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
      const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
      const tVec = new THREE.Vector3(s.tangent.x, s.tangent.y, s.tangent.z);
      const capNormal = flipOutward ? tVec.clone() : tVec.clone().multiplyScalar(-1);
      const topHw = s.width * 0.5 + 0.12;
      const botHw = topHw * 0.94;

      const tl = c.clone().addScaledVector(r, -topHw);
      const tr = c.clone().addScaledVector(r, topHw);
      const bl = c.clone().addScaledVector(r, -botHw).addScaledVector(n, -thick);
      const br = c.clone().addScaledVector(r, botHw).addScaledVector(n, -thick);

      const pos = [tl.x, tl.y, tl.z, tr.x, tr.y, tr.z, bl.x, bl.y, bl.z, br.x, br.y, br.z];
      const nrm = [
        capNormal.x, capNormal.y, capNormal.z,
        capNormal.x, capNormal.y, capNormal.z,
        capNormal.x, capNormal.y, capNormal.z,
        capNormal.x, capNormal.y, capNormal.z,
      ];
      const uvs = [0, 0, 1, 0, 0, 1, 1, 1];
      const idx = flipOutward ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, sideMat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    };

    if (!samples[0].suppressStartCap) {
      addEndCap(samples[0], false);
    }
    if (!samples[samples.length - 1].suppressEndCap) {
      addEndCap(samples[samples.length - 1], true);
    }

    // 3. Connectivity-aware alternating curbs (automatically split open at junctions)
    const cTex = baseCurbTex.clone();
    cTex.needsUpdate = true;
    const curbMat = new THREE.MeshStandardMaterial({
      map: cTex,
      roughness: 0.58,
      metalness: 0.03,
      side: THREE.FrontSide,
    });

    for (const side of [-1, 1]) {
      let curbRun: TrackSample[] = [];
      const flushCurbRun = () => {
        if (curbRun.length >= 2) {
          buildStrip(
            curbRun,
            (s) => {
              const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
              const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
              const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
              const inner = s.width * 0.5 - 0.55;
              const outer = s.width * 0.5 + 0.14;
              const pIn = c.clone().addScaledVector(r, side * inner).addScaledVector(n, 0.06);
              const pOut = c.clone().addScaledVector(r, side * outer).addScaledVector(n, 0.12);
              return side < 0 ? { left: pOut, right: pIn, n } : { left: pIn, right: pOut, n };
            },
            6.5,
            curbMat,
            false,
            true
          );
        }
        curbRun = [];
      };

      for (const s of samples) {
        const suppressed =
          s.inJunctionMask || (side < 0 ? s.suppressLeftCurb : s.suppressRightCurb);
        if (!suppressed) curbRun.push(s);
        else flushCurbRun();
      }
      flushCurbRun();
    }

    // 4. Connectivity-aware smooth rounded guardrails (never block intersection entrances!)
    const railMat = new THREE.MeshStandardMaterial({
      color: '#fffdf7',
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      roughness: 0.38,
    });
    const postGeo = new THREE.CylinderGeometry(0.13, 0.15, 0.85, 10);

    for (const side of [-1, 1]) {
      let railRun: TrackSample[] = [];
      const flushRailRun = () => {
        if (railRun.length >= 2) {
          const localRun = railRun;
          const positions: number[] = [];
          const indices: number[] = [];
          for (let i = 0; i < localRun.length; i++) {
            const s = localRun[i];
            const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
            const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
            const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
            const basePt = c.clone().addScaledVector(r, side * (s.width * 0.5 + 0.16));
            const top = basePt.clone().addScaledVector(n, 0.8);
            const bot = basePt.clone().addScaledVector(n, 0.44);
            positions.push(bot.x, bot.y, bot.z, top.x, top.y, top.z);
            if (i < localRun.length - 1) {
              const b = i * 2;
              indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            }
            if (i % 4 === 0) {
              const post = new THREE.Mesh(postGeo, postMat);
              post.position.copy(basePt).addScaledVector(n, 0.42);
              this.group.add(post);
            }
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
          geo.setIndex(indices);
          geo.computeVertexNormals();
          this.group.add(new THREE.Mesh(geo, railMat));
        }
        railRun = [];
      };

      for (const s of samples) {
        const suppressed =
          s.inJunctionMask || (side < 0 ? s.suppressLeftCurb : s.suppressRightCurb);
        if (s.guardRails && !suppressed) railRun.push(s);
        else flushRailRun();
      }
      flushRailRun();
    }

    // 5. Smooth glowing boost strips along curved/sloped ramps
    const rampMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.42,
      side: THREE.FrontSide,
    });
    let rampRun: TrackSample[] = [];
    const flushRampRun = () => {
      if (rampRun.length >= 2) {
        const local = rampRun;
        const positions: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i < local.length; i++) {
          const s = local[i];
          const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
          const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
          const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
          const hw = s.width * 0.22;
          const pL = c.clone().addScaledVector(r, -hw).addScaledVector(n, 0.04);
          const pR = c.clone().addScaledVector(r, hw).addScaledVector(n, 0.04);
          positions.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
          if (i < local.length - 1) {
            const b = i * 2;
            indices.push(b + 1, b, b + 2, b + 1, b + 2, b + 3);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        this.group.add(new THREE.Mesh(geo, rampMat));
      }
      rampRun = [];
    };
    for (const s of samples) {
      if (s.kind === 'ramp') rampRun.push(s);
      else flushRampRun();
    }
    flushRampRun();
  }

  /**
   * Places tasteful curved arcade chevron signs outside tight turns for readability & style.
   */
  private buildCornerChevronSigns(samples: TrackSample[]): void {
    const signMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.35 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 });
    let cooldown = 0;
    for (let i = 3; i < samples.length - 3; i++) {
      if (cooldown > 0) {
        cooldown--;
        continue;
      }
      const prev = samples[i - 2];
      const curr = samples[i];
      const next = samples[i + 2];
      const yaw0 = Math.atan2(prev.tangent.x, prev.tangent.z);
      const yaw1 = Math.atan2(next.tangent.x, next.tangent.z);
      let diff = yaw1 - yaw0;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      if (Math.abs(diff) > 0.14 && curr.kind === 'road') {
        const outerSide = diff > 0 ? -1 : 1;
        const px = curr.position.x + curr.right.x * outerSide * (curr.width * 0.5 + 1.2);
        const py = curr.position.y + curr.right.y * outerSide * (curr.width * 0.5 + 1.2);
        const pz = curr.position.z + curr.right.z * outerSide * (curr.width * 0.5 + 1.2);

        const g = new THREE.Group();
        g.position.set(px, py, pz);
        g.rotation.y = Math.atan2(curr.tangent.x, curr.tangent.z);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.8, 8), postMat);
        post.position.y = 0.9;
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 0.18), signMat);
        board.position.y = 1.85;
        g.add(post, board);
        this.group.add(g);
        cooldown = 7;
      }
    }
  }

  private buildStartBanners(seg: TrackSegment): void {
    const yaw = segmentYaw(seg);
    const g = new THREE.Group();
    g.position.set(seg.start.x, seg.start.y, seg.start.z);
    g.rotation.y = yaw;
    const colors = ['#ff6b6b', '#facc15', '#4ade80', '#38bdf8', '#f472b6'];
    for (let i = 0; i < 6; i++) {
      const flag = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 0.95, 4),
        new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.4 })
      );
      flag.rotation.x = Math.PI;
      flag.position.set(-seg.width * 0.36 + i * (seg.width * 0.145), 5.8, 12);
      g.add(flag);
    }
    this.group.add(g);
  }

  private buildSegmentMesh(
    seg: TrackSegment,
    theme: string,
    baseRoadTex: THREE.CanvasTexture,
    baseCurbTex: THREE.CanvasTexture
  ): void {
    const len3 = segmentLength3D(seg);
    const yaw = segmentYaw(seg);
    const dx = seg.end.x - seg.start.x;
    const dy = seg.end.y - seg.start.y;
    const dz = seg.end.z - seg.start.z;
    const lenXZ = Math.hypot(dx, dz) || 0.01;
    const pitch = -Math.atan2(dy, lenXZ);

    const segGroup = new THREE.Group();
    segGroup.position.set(
      (seg.start.x + seg.end.x) * 0.5,
      (seg.start.y + seg.end.y) * 0.5,
      (seg.start.z + seg.end.z) * 0.5
    );
    segGroup.rotation.order = 'YXZ';
    segGroup.rotation.y = yaw;
    segGroup.rotation.x = pitch;
    segGroup.rotation.z = -(seg.bankAngle ?? 0);

    const tex = baseRoadTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(1, Math.max(1, Math.round(len3 / 14)));

    const isShortcut = seg.kind === 'shortcut';
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(seg.width, 0.8, len3 + 0.6),
      new THREE.MeshStandardMaterial({
        map: tex,
        color: isShortcut ? '#bae6fd' : '#ffffff',
        roughness: 0.78,
        metalness: 0.02,
      })
    );
    deck.position.y = -0.4;
    deck.receiveShadow = true;
    deck.castShadow = false;
    segGroup.add(deck);

    const trimColor =
      theme === 'candy_chaos'
        ? '#f9a8d4'
        : theme === 'lava_factory'
        ? '#525f7a'
        : '#5eead4';
    const under = new THREE.Mesh(
      new THREE.BoxGeometry(seg.width * 0.88, 1.1, len3 * 0.96),
      new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.7 })
    );
    under.position.y = -1.25;
    under.castShadow = true;
    segGroup.add(under);

    const cTex = baseCurbTex.clone();
    cTex.needsUpdate = true;
    cTex.repeat.set(1, Math.max(1, Math.round(len3 / 6)));
    const curbMat = new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.55 });

    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.25, len3 + 0.4), curbMat);
      curb.position.set(side * (seg.width * 0.5 - 0.15), 0.1, 0);
      segGroup.add(curb);
    }

    this.group.add(segGroup);
  }

  private buildCheckpointArch(pos: { x: number; y: number; z: number }, yaw: number, width: number, index: number): void {
    const g = new THREE.Group();
    g.position.set(pos.x, pos.y, pos.z);
    g.rotation.y = yaw;

    const pillarMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.3 });
    for (const sx of [-width * 0.46, width * 0.46]) {
      const p = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 5.5, 6, 12), pillarMat);
      p.position.set(sx, 3.1, 0);
      p.castShadow = true;
      g.add(p);
    }

    const banner = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.55, width * 0.86, 6, 12),
      new THREE.MeshStandardMaterial({
        color: '#0ea5e9',
        emissive: '#0284c7',
        emissiveIntensity: 0.35,
        roughness: 0.25,
      })
    );
    banner.rotation.z = Math.PI / 2;
    banner.position.y = 6.3;
    g.add(banner);

    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 0.9, 2.0),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.26 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.04;
    g.add(pad);

    void index;
    this.group.add(g);
  }

  private buildFinishGate(seg: TrackSegment): void {
    const yaw = segmentYaw(seg);
    const g = new THREE.Group();
    g.position.set(seg.start.x, seg.start.y, seg.start.z);
    g.rotation.y = yaw;

    const checker = getCheckerTexture();
    checker.repeat.set(6, 1);
    this.finishBannerMat = new THREE.MeshStandardMaterial({
      map: checker,
      roughness: 0.3,
    });

    for (const sx of [-seg.width * 0.48, seg.width * 0.48]) {
      const pole = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.55, 7.2, 6, 12),
        new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.28 })
      );
      pole.position.set(sx, 4.0, 0);
      pole.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.85, 12, 10),
        new THREE.MeshStandardMaterial({ color: '#ff6b6b', roughness: 0.3 })
      );
      cap.position.set(sx, 8.3, 0);
      g.add(pole, cap);
    }

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(seg.width, 2.0, 0.9), this.finishBannerMat);
    topBar.position.y = 7.7;
    g.add(topBar);

    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(seg.width * 0.95, 3.2),
      new THREE.MeshBasicMaterial({ map: checker })
    );
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.05;
    g.add(line);

    this.group.add(g);
  }

  private buildDecoration(dec: TrackDefinition['decorations'][number], theme: string, idx: number): void {
    const g = new THREE.Group();
    g.position.set(dec.position.x, dec.position.y, dec.position.z);
    g.rotation.y = dec.rotationY;

    switch (dec.kind) {
      case 'island': {
        const s = dec.scale;
        const grassColor = theme === 'candy_chaos' ? '#f9a8d4' : '#4ade80';
        const top = new THREE.Mesh(
          new THREE.CylinderGeometry(s * 0.64, s * 0.56, 2.6, 16),
          new THREE.MeshStandardMaterial({ color: grassColor, roughness: 0.8 })
        );
        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(s * 0.58, 0.9, 8, 18),
          new THREE.MeshStandardMaterial({ color: grassColor, roughness: 0.8 })
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 0.9;
        const rock = new THREE.Mesh(
          new THREE.ConeGeometry(s * 0.56, s * 0.88, 12),
          new THREE.MeshStandardMaterial({ color: '#a16207', roughness: 0.9 })
        );
        rock.rotation.x = Math.PI;
        rock.position.y = -s * 0.44 - 1.1;
        g.add(top, rim, rock);
        break;
      }

      case 'cloud': {
        const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 });
        for (const [cx, cy, cz, r] of [
          [0, 0, 0, 1.35],
          [1.2, -0.2, 0.2, 1.05],
          [-1.2, -0.2, -0.1, 1.05],
          [0.35, 0.5, -0.2, 0.92],
        ]) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(r * dec.scale, 14, 12), cloudMat);
          puff.position.set(cx * dec.scale, cy * dec.scale, cz * dec.scale);
          g.add(puff);
        }
        this.animatedProps.push({ mesh: g, kind: 'cloud', baseY: dec.position.y, phase: idx * 1.1 });
        break;
      }

      case 'balloon': {
        const s = dec.scale;
        const env = new THREE.Mesh(
          new THREE.SphereGeometry(1.8 * s, 18, 14),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ff5252', roughness: 0.35 })
        );
        env.scale.y = 1.25;
        const band = new THREE.Mesh(
          new THREE.TorusGeometry(1.78 * s, 0.16 * s, 8, 22),
          new THREE.MeshStandardMaterial({ color: '#fffbeb', roughness: 0.4 })
        );
        band.rotation.x = Math.PI / 2;
        const basket = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55 * s, 0.45 * s, 0.7 * s, 10),
          new THREE.MeshStandardMaterial({ color: '#a16207', roughness: 0.8 })
        );
        basket.position.y = -2.8 * s;
        g.add(env, band, basket);
        this.animatedProps.push({ mesh: g, kind: 'balloon', baseY: dec.position.y, phase: idx * 1.5 });
        break;
      }

      case 'windmill': {
        const s = dec.scale;
        const tower = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9 * s, 1.45 * s, 7 * s, 14),
          new THREE.MeshStandardMaterial({ color: '#fffdf7', roughness: 0.6 })
        );
        tower.position.y = 3.5 * s;
        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(1.0 * s, 12, 10),
          new THREE.MeshStandardMaterial({ color: '#fb7185', roughness: 0.4 })
        );
        cap.position.y = 7.0 * s;
        const blades = new THREE.Group();
        blades.position.set(0, 6.2 * s, 1.1 * s);
        for (let i = 0; i < 4; i++) {
          const b = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.28 * s, 3.1 * s, 4, 8),
            new THREE.MeshStandardMaterial({ color: '#fb923c', roughness: 0.4 })
          );
          b.position.y = Math.cos((i * Math.PI) / 2) * 1.6 * s;
          b.position.x = -Math.sin((i * Math.PI) / 2) * 1.6 * s;
          b.rotation.z = (i * Math.PI) / 2;
          blades.add(b);
        }
        g.add(tower, cap, blades);
        this.animatedProps.push({ mesh: blades, kind: 'spinZ', baseY: blades.position.y, phase: idx });
        break;
      }

      case 'donut': {
        const dough = new THREE.Mesh(
          new THREE.TorusGeometry(dec.scale, dec.scale * 0.42, 14, 28),
          new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.55 })
        );
        const icing = new THREE.Mesh(
          new THREE.TorusGeometry(dec.scale, dec.scale * 0.44, 14, 28),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ff80ab', roughness: 0.25 })
        );
        icing.position.y = 0.2;
        g.add(dough, icing);
        this.animatedProps.push({ mesh: g, kind: 'spinY', baseY: dec.position.y, phase: idx });
        break;
      }

      case 'lollipop':
      case 'candy_cane': {
        const stick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.25 * dec.scale, 0.25 * dec.scale, 5 * dec.scale, 12),
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 })
        );
        stick.position.y = 2.5 * dec.scale;
        const head = new THREE.Mesh(
          new THREE.CylinderGeometry(1.5 * dec.scale, 1.5 * dec.scale, 0.5 * dec.scale, 22),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ff4081', roughness: 0.25 })
        );
        head.rotation.x = Math.PI / 2;
        head.position.y = 5.5 * dec.scale;
        g.add(stick, head);
        break;
      }

      case 'gear': {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(dec.scale, dec.scale, 1.2, 16),
          new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.45, roughness: 0.38 })
        );
        wheel.rotation.x = Math.PI / 2;
        g.add(wheel);
        this.animatedProps.push({ mesh: g, kind: 'spinZ', baseY: dec.position.y, phase: idx });
        break;
      }

      case 'crystal': {
        const cry = new THREE.Mesh(
          new THREE.OctahedronGeometry(dec.scale, 0),
          new THREE.MeshStandardMaterial({
            color: dec.color ?? '#ff6d00',
            emissive: dec.color ?? '#ff3d00',
            emissiveIntensity: 0.35,
            roughness: 0.2,
          })
        );
        cry.scale.y = 2.1;
        g.add(cry);
        break;
      }

      case 'pipe': {
        const pipe = new THREE.Mesh(
          new THREE.CylinderGeometry(dec.scale * 0.7, dec.scale * 0.7, dec.scale * 5, 14),
          new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.4, roughness: 0.38 })
        );
        g.add(pipe);
        break;
      }

      case 'house': {
        const s = dec.scale;
        const walls = new THREE.Mesh(
          new THREE.BoxGeometry(3.2 * s, 2.4 * s, 2.8 * s),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#fb7185', roughness: 0.65 })
        );
        walls.position.y = 1.2 * s;
        walls.castShadow = true;
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(2.6 * s, 1.8 * s, 4),
          new THREE.MeshStandardMaterial({ color: '#fef08a', roughness: 0.55 })
        );
        roof.rotation.y = Math.PI / 4;
        roof.position.y = 3.25 * s;
        const door = new THREE.Mesh(
          new THREE.BoxGeometry(0.7 * s, 1.2 * s, 0.15 * s),
          new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.8 })
        );
        door.position.set(0, 0.6 * s, 1.42 * s);
        g.add(walls, roof, door);
        break;
      }

      case 'pirate_ship': {
        const s = dec.scale;
        const hull = new THREE.Mesh(
          new THREE.BoxGeometry(2.6 * s, 1.5 * s, 6.4 * s),
          new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.75 })
        );
        hull.position.y = 0.8 * s;
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18 * s, 0.24 * s, 5.2 * s, 10),
          new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.8 })
        );
        mast.position.y = 3.6 * s;
        const sail = new THREE.Mesh(
          new THREE.BoxGeometry(2.8 * s, 2.5 * s, 0.18 * s),
          new THREE.MeshStandardMaterial({ color: '#fffbeb', roughness: 0.5 })
        );
        sail.position.set(0, 3.8 * s, 0.2 * s);
        g.add(hull, mast, sail);
        this.animatedProps.push({ mesh: g, kind: 'balloon', baseY: dec.position.y, phase: idx * 0.9 });
        break;
      }

      case 'palm': {
        const s = dec.scale;
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24 * s, 0.44 * s, 3.6 * s, 10),
          new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.85 })
        );
        trunk.position.y = 1.8 * s;
        trunk.rotation.z = 0.12;
        const leafMat = new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.65 });
        for (let i = 0; i < 5; i++) {
          const leaf = new THREE.Mesh(new THREE.CapsuleGeometry(0.24 * s, 1.4 * s, 4, 8), leafMat);
          const a = (i / 5) * Math.PI * 2;
          leaf.position.set(Math.cos(a) * 0.95 * s - 0.15 * s, 3.5 * s, Math.sin(a) * 0.95 * s);
          leaf.rotation.z = -Math.cos(a) * 1.1;
          leaf.rotation.x = Math.sin(a) * 1.1;
          g.add(leaf);
        }
        g.add(trunk);
        break;
      }

      case 'cabin': {
        const s = dec.scale;
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(3.0 * s, 2.1 * s, 2.6 * s),
          new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.82 })
        );
        base.position.y = 1.05 * s;
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(2.5 * s, 1.7 * s, 4),
          new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 })
        );
        roof.rotation.y = Math.PI / 4;
        roof.position.y = 2.9 * s;
        g.add(base, roof);
        break;
      }

      case 'pine': {
        const s = dec.scale;
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28 * s, 0.42 * s, 1.8 * s, 8),
          new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.85 })
        );
        trunk.position.y = 0.9 * s;
        const pineMat = new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.72 });
        const snowMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 });
        for (let i = 0; i < 3; i++) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry((1.5 - i * 0.32) * s, 1.6 * s, 10), pineMat);
          cone.position.y = (2.1 + i * 1.0) * s;
          const cap = new THREE.Mesh(new THREE.ConeGeometry((0.75 - i * 0.14) * s, 0.55 * s, 10), snowMat);
          cap.position.y = (2.6 + i * 1.0) * s;
          g.add(cone, cap);
        }
        g.add(trunk);
        break;
      }

      case 'skyscraper': {
        const s = dec.scale;
        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(3.2 * s, 12 * s, 3.2 * s),
          new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.4 })
        );
        tower.position.y = 6 * s;
        const neonStrip = new THREE.Mesh(
          new THREE.BoxGeometry(3.3 * s, 0.35 * s, 3.3 * s),
          new THREE.MeshBasicMaterial({ color: dec.color ?? '#22d3ee' })
        );
        neonStrip.position.y = 11.4 * s;
        const neonStrip2 = neonStrip.clone();
        neonStrip2.position.y = 7.2 * s;
        g.add(tower, neonStrip, neonStrip2);
        break;
      }

      case 'neon_arch': {
        const s = dec.scale;
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(9.2 * s, 0.38 * s, 10, 28, Math.PI),
          new THREE.MeshBasicMaterial({ color: dec.color ?? '#22d3ee' })
        );
        g.add(torus);
        break;
      }

      case 'toy_block': {
        const s = dec.scale;
        const block = new THREE.Mesh(
          new THREE.BoxGeometry(2.2 * s, 2.2 * s, 2.2 * s),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ef4444', roughness: 0.35 })
        );
        block.position.y = 1.1 * s;
        const stud = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45 * s, 0.45 * s, 0.35 * s, 12),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ef4444', roughness: 0.35 })
        );
        stud.position.y = 2.35 * s;
        g.add(block, stud);
        break;
      }

      case 'book_stack': {
        const s = dec.scale;
        const cols = ['#ef4444', '#3b82f6', '#22c55e'];
        for (let i = 0; i < 3; i++) {
          const book = new THREE.Mesh(
            new THREE.BoxGeometry(3.6 * s, 0.8 * s, 2.6 * s),
            new THREE.MeshStandardMaterial({ color: cols[i], roughness: 0.6 })
          );
          book.position.y = (0.4 + i * 0.85) * s;
          book.rotation.y = (i - 1) * 0.18;
          g.add(book);
        }
        break;
      }

      case 'pencil': {
        const s = dec.scale;
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.42 * s, 0.42 * s, 5.5 * s, 6),
          new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.45 })
        );
        body.position.y = 2.75 * s;
        const tip = new THREE.Mesh(
          new THREE.ConeGeometry(0.42 * s, 1.1 * s, 6),
          new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.7 })
        );
        tip.position.y = 6.0 * s;
        const eraser = new THREE.Mesh(
          new THREE.CylinderGeometry(0.43 * s, 0.43 * s, 0.55 * s, 12),
          new THREE.MeshStandardMaterial({ color: '#fb7185', roughness: 0.5 })
        );
        eraser.position.y = -0.25 * s;
        g.add(body, tip, eraser);
        break;
      }

      case 'planet': {
        const s = dec.scale;
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(s, 20, 16),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#6366f1', roughness: 0.55 })
        );
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(s * 1.48, s * 0.14, 8, 32),
          new THREE.MeshStandardMaterial({ color: '#e0e7ff', roughness: 0.4 })
        );
        ring.rotation.x = Math.PI / 2.4;
        g.add(sphere, ring);
        this.animatedProps.push({ mesh: g, kind: 'spinY', baseY: dec.position.y, phase: idx });
        break;
      }

      case 'asteroid': {
        const rock = new THREE.Mesh(
          new THREE.DodecahedronGeometry(dec.scale, 1),
          new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.88 })
        );
        g.add(rock);
        this.animatedProps.push({ mesh: g, kind: 'spinY', baseY: dec.position.y, phase: idx });
        break;
      }

      case 'tree':
      default: {
        // Fluffy rounded cartoon bubble-tree instead of sharp cone
        const s = dec.scale;
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32 * s, 0.48 * s, 2.2 * s, 10),
          new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.85 })
        );
        trunk.position.y = 1.1 * s;
        const leafMat = new THREE.MeshStandardMaterial({ color: '#4ade80', roughness: 0.72 });
        const puffMain = new THREE.Mesh(new THREE.SphereGeometry(1.45 * s, 14, 12), leafMat);
        puffMain.position.y = 2.9 * s;
        puffMain.castShadow = true;
        const puffL = new THREE.Mesh(new THREE.SphereGeometry(1.05 * s, 12, 10), leafMat);
        puffL.position.set(-0.9 * s, 2.55 * s, 0.2 * s);
        const puffR = new THREE.Mesh(new THREE.SphereGeometry(1.0 * s, 12, 10), leafMat);
        puffR.position.set(0.85 * s, 2.65 * s, -0.25 * s);
        const puffTop = new THREE.Mesh(new THREE.SphereGeometry(0.95 * s, 12, 10), leafMat);
        puffTop.position.set(0.1 * s, 3.85 * s, 0.1 * s);
        g.add(trunk, puffMain, puffL, puffR, puffTop);
        break;
      }
    }

    this.group.add(g);
  }

  update(timeSec: number, powerUpBoxes?: PowerUpBoxState[]): void {
    for (const p of this.animatedProps) {
      if (p.kind === 'balloon' || p.kind === 'cloud') {
        p.mesh.position.y = p.baseY + Math.sin(timeSec * 0.9 + p.phase) * 1.4;
      } else if (p.kind === 'spinZ') {
        p.mesh.rotation.z = timeSec * 1.1 + p.phase;
      } else if (p.kind === 'spinY') {
        p.mesh.rotation.y = timeSec * 0.6 + p.phase;
      }
    }

    for (const mp of this.animatedMovingPlatforms) {
      const osc = Math.sin(timeSec * mp.speed + mp.phaseOffset) * mp.amplitude;
      mp.mesh.position.set(
        mp.base.x + (mp.axis === 'x' ? osc : 0),
        mp.base.y + (mp.axis === 'y' ? osc : 0),
        mp.base.z + (mp.axis === 'z' ? osc : 0)
      );
    }

    for (const tb of this.animatedTiltBridges) {
      const ang = Math.sin(timeSec * tb.speed + tb.phaseOffset) * tb.maxAngleRad;
      if (tb.axis === 'pitch') {
        tb.mesh.rotation.x = ang;
      } else {
        tb.mesh.rotation.z = ang;
      }
    }

    if (powerUpBoxes) {
      for (const box of powerUpBoxes) {
        const m = this.powerUpMeshes.get(box.id);
        if (m) {
          m.visible = box.active;
          m.rotation.y = timeSec * 2.2;
          m.position.y = box.position.y + Math.sin(timeSec * 3.5) * 0.25;
        }
      }
    } else {
      for (const m of this.powerUpMeshes.values()) {
        m.visible = true;
        m.rotation.y = timeSec * 2.2;
      }
    }
  }

  clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.animatedProps = [];
    this.animatedMovingPlatforms = [];
    this.animatedTiltBridges = [];
    this.powerUpMeshes.clear();
  }

  private buildArenaFeatures(track: TrackDefinition): void {
    if (track.surfaceZones) {
      const zoneColors: Record<string, string> = {
        asphalt: '#334155',
        ice: '#bae6fd',
        oil: '#1e1b4b',
        grass: '#4ade80',
        sand: '#fde68a',
        metal: '#94a3b8',
        slime: '#84cc16',
      };
      for (const z of track.surfaceZones) {
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(z.halfX * 2, z.halfZ * 2),
          new THREE.MeshStandardMaterial({
            color: zoneColors[z.surface] ?? '#94a3b8',
            roughness: z.surface === 'ice' || z.surface === 'oil' ? 0.14 : 0.85,
            metalness: z.surface === 'metal' ? 0.55 : 0.05,
            transparent: true,
            opacity: z.surface === 'asphalt' ? 0.25 : 0.85,
          })
        );
        mesh.rotation.order = 'YXZ';
        mesh.rotation.y = z.rotationY ?? 0;
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(z.center.x, z.center.y + 0.03, z.center.z);
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }

    if (track.speedBumps) {
      const bumpMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.45 });
      for (const b of track.speedBumps) {
        const geom = new THREE.BoxGeometry(b.width, b.height, b.length, 1, 1, 8);
        const pos = geom.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const zNorm = (pos.getZ(i) + b.length * 0.5) / Math.max(0.01, b.length);
          const arch = Math.sin(clamp01(zNorm) * Math.PI);
          if (pos.getY(i) > 0) {
            pos.setY(i, b.height * arch * arch);
          } else {
            pos.setY(i, 0);
          }
        }
        geom.computeVertexNormals();
        const m = new THREE.Mesh(geom, bumpMat);
        m.position.set(b.center.x, b.center.y, b.center.z);
        m.rotation.y = b.rotationY;
        m.castShadow = true;
        m.receiveShadow = true;
        this.group.add(m);
      }
    }

    if (track.barriers) {
      for (const bar of track.barriers) {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(bar.halfX * 2, bar.halfY * 2, bar.halfZ * 2),
          new THREE.MeshStandardMaterial({
            color: bar.color ?? '#ef4444',
            roughness: 0.35,
          })
        );
        m.position.set(bar.center.x, bar.center.y, bar.center.z);
        m.rotation.y = bar.rotationY;
        m.castShadow = true;
        m.receiveShadow = true;
        this.group.add(m);
      }
    }

    if (track.movingPlatforms) {
      for (const mp of track.movingPlatforms) {
        const platGroup = new THREE.Group();
        const deck = new THREE.Mesh(
          new THREE.BoxGeometry(mp.halfX * 2, 0.7, mp.halfZ * 2),
          new THREE.MeshStandardMaterial({ color: mp.color ?? '#f59e0b', roughness: 0.45 })
        );
        deck.position.y = -0.35;
        deck.receiveShadow = true;
        const rim = new THREE.Mesh(
          new THREE.BoxGeometry(mp.halfX * 2 + 0.3, 0.2, mp.halfZ * 2 + 0.3),
          new THREE.MeshStandardMaterial({ color: '#fef08a', roughness: 0.35 })
        );
        rim.position.y = -0.05;
        platGroup.add(deck, rim);
        platGroup.position.set(mp.center.x, mp.center.y, mp.center.z);
        this.group.add(platGroup);
        this.animatedMovingPlatforms.push({
          mesh: platGroup,
          base: { ...mp.center },
          axis: mp.axis,
          amplitude: mp.amplitude,
          speed: mp.speed,
          phaseOffset: mp.phaseOffset ?? 0,
        });
      }
    }

    if (track.tunnels) {
      for (const tun of track.tunnels) {
        const archCount = Math.max(4, Math.round(tun.length / 8));
        const tunGroup = new THREE.Group();
        tunGroup.position.set(tun.center.x, tun.center.y, tun.center.z);
        tunGroup.rotation.y = tun.rotationY;
        const col = tun.color ?? '#22d3ee';
        for (let i = 0; i < archCount; i++) {
          const z = -tun.length * 0.5 + (i / (archCount - 1)) * tun.length;
          const arch = new THREE.Mesh(
            new THREE.TorusGeometry(tun.radius, 0.35, 10, 26, Math.PI),
            new THREE.MeshBasicMaterial({ color: col })
          );
          arch.position.set(0, 0, z);
          tunGroup.add(arch);
        }
        this.group.add(tunGroup);
      }
    }

    if (track.bounceZones) {
      for (const bz of track.bounceZones) {
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(bz.radius, bz.radius * 1.05, 0.25, 24),
          new THREE.MeshStandardMaterial({ color: '#ec4899', emissive: '#db2777', emissiveIntensity: 0.35, roughness: 0.25 })
        );
        pad.position.set(bz.center.x, bz.center.y + 0.08, bz.center.z);
        this.group.add(pad);
      }
    }

    if (track.lowGravZones) {
      for (const lg of track.lowGravZones) {
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(lg.radius, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: '#818cf8', transparent: true, opacity: 0.16, wireframe: true })
        );
        dome.position.set(lg.center.x, lg.center.y, lg.center.z);
        this.group.add(dome);
      }
    }

    if (track.conveyorZones) {
      const chevTex = getChevronTexture('#0284c7', '#bae6fd');
      chevTex.repeat.set(1, 3);
      for (const cz of track.conveyorZones) {
        const belt = new THREE.Mesh(
          new THREE.PlaneGeometry(cz.halfX * 2, cz.halfZ * 2),
          new THREE.MeshBasicMaterial({ map: chevTex })
        );
        belt.rotation.order = 'YXZ';
        belt.rotation.y = cz.rotationY ?? 0;
        belt.rotation.x = -Math.PI / 2;
        belt.position.set(cz.center.x, cz.center.y + 0.05, cz.center.z);
        this.group.add(belt);
      }
    }
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
