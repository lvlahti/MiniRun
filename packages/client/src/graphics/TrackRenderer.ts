import * as THREE from 'three';
import {
  PowerUpBoxState,
  TrackDefinition,
  TrackSample,
  TrackSegment,
  segmentLength3D,
  segmentYaw,
} from '@rouzrun/shared';
import { getCheckerTexture, getHazardStripeTexture, getRoadTexture } from './Textures.js';

export interface AnimatedTrackProp {
  mesh: THREE.Object3D;
  kind: string;
  baseY: number;
  phase: number;
}

export class TrackRenderer {
  readonly group = new THREE.Group();
  private animatedProps: AnimatedTrackProp[] = [];
  private powerUpMeshes = new Map<string, THREE.Object3D>();
  private finishBannerMat?: THREE.MeshStandardMaterial;

  buildTrack(track: TrackDefinition, scene: THREE.Scene): void {
    this.clear();

    // Update sky/background/fog per theme
    if (track.theme === 'lava_factory') {
      scene.background = new THREE.Color('#2d1b2e');
      scene.fog = new THREE.FogExp2('#2d1b2e', 0.0028);
    } else if (track.theme === 'candy_chaos') {
      scene.background = new THREE.Color('#fbcfe8');
      scene.fog = new THREE.FogExp2('#fbcfe8', 0.0022);
    } else {
      scene.background = new THREE.Color('#60a5fa');
      scene.fog = new THREE.FogExp2('#93c5fd', 0.002);
    }

    // Sea / Lava / Cloud floor plane far below
    if (track.theme === 'lava_factory') {
      const lava = new THREE.Mesh(
        new THREE.PlaneGeometry(900, 900),
        new THREE.MeshBasicMaterial({ color: '#ff5722' })
      );
      lava.rotation.x = -Math.PI / 2;
      lava.position.y = track.fallLimitY - 2;
      this.group.add(lava);
    } else {
      const cloudSea = new THREE.Mesh(
        new THREE.PlaneGeometry(900, 900),
        new THREE.MeshBasicMaterial({
          color: track.theme === 'candy_chaos' ? '#fce7f3' : '#e0f2fe',
          transparent: true,
          opacity: 0.65,
        })
      );
      cloudSea.rotation.x = -Math.PI / 2;
      cloudSea.position.y = track.fallLimitY - 6;
      this.group.add(cloudSea);
    }

    const roadTex = getRoadTexture(track.theme);
    const curbTex = getHazardStripeTexture(
      track.theme === 'candy_chaos' ? '#ff80ab' : '#ef4444',
      '#ffffff'
    );

    if (track.samples && track.samples.length >= 2) {
      // Group samples by ribbonId to generate continuous seamless curved meshes
      const byRibbon = new Map<string, TrackSample[]>();
      for (const s of track.samples) {
        if (!byRibbon.has(s.ribbonId)) byRibbon.set(s.ribbonId, []);
        byRibbon.get(s.ribbonId)!.push(s);
      }
      for (const ribbonSamples of byRibbon.values()) {
        this.buildSmoothRibbonMesh(ribbonSamples, track.theme, roadTex, curbTex);
      }
    } else {
      for (const seg of track.segments) {
        this.buildSegmentMesh(seg, track.theme, roadTex, curbTex);
      }
    }

    // Checkpoints
    for (const cp of track.checkpoints) {
      this.buildCheckpointArch(cp.position, cp.yaw, cp.width, cp.index);
    }

    // Finish gate on first finish segment
    const finishSeg = track.segments.find((s) => s.kind === 'finish');
    if (finishSeg) {
      this.buildFinishGate(finishSeg);
    }

    // Mystery Power-Up Boxes
    for (let i = 0; i < track.powerUpSpawns.length; i++) {
      const pos = track.powerUpSpawns[i];
      const boxGroup = new THREE.Group();
      boxGroup.position.set(pos.x, pos.y, pos.z);
      const cube = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 1.3, 1.3),
        new THREE.MeshStandardMaterial({
          color: '#fbbf24',
          emissive: '#f59e0b',
          emissiveIntensity: 0.35,
          roughness: 0.25,
        })
      );
      cube.castShadow = true;
      const halo = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.18, 0),
        new THREE.MeshBasicMaterial({ color: '#fef08a', wireframe: true, transparent: true, opacity: 0.5 })
      );
      boxGroup.add(cube, halo);
      this.powerUpMeshes.set(`pbox_${i}`, boxGroup);
      this.group.add(boxGroup);
    }

    // Theme Decorations
    for (let i = 0; i < track.decorations.length; i++) {
      this.buildDecoration(track.decorations[i], track.theme, i);
    }
  }

  /**
   * Builds continuous extruded curved ribbon meshes:
   * road deck, sculpted underside hull, left/right striped curbs, guardrails, and ramp glow strips.
   */
  private buildSmoothRibbonMesh(
    samples: TrackSample[],
    theme: string,
    baseRoadTex: THREE.CanvasTexture,
    baseCurbTex: THREE.CanvasTexture
  ): void {
    if (samples.length < 2) return;

    const buildStrip = (
      offsetFn: (s: TrackSample) => { left: THREE.Vector3; right: THREE.Vector3; n: THREE.Vector3 },
      vScale: number,
      material: THREE.Material,
      castShadow = true,
      receiveShadow = true
    ) => {
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const { left, right, n } = offsetFn(s);
        positions.push(left.x, left.y, left.z, right.x, right.y, right.z);
        normals.push(n.x, n.y, n.z, n.x, n.y, n.z);
        const v = s.arcLength / vScale;
        uvs.push(0, v, 1, v);

        if (i < samples.length - 1) {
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
      color: isShortcut ? '#a5f3fc' : '#ffffff',
      roughness: 0.62,
      side: THREE.DoubleSide,
    });

    // 1. Continuous curved top road deck
    buildStrip(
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
      10,
      roadMat,
      true,
      true
    );

    // 2. Continuous sculpted underside body + side walls for solid 3D thickness
    const trimColor =
      theme === 'candy_chaos'
        ? '#f472b6'
        : theme === 'lava_factory'
        ? '#475569'
        : '#34d399';
    const underMat = new THREE.MeshStandardMaterial({
      color: trimColor,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });

    // Side skirts (left & right vertical faces) + bottom belly
    for (const side of [-1, 1]) {
      buildStrip(
        (s) => {
          const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
          const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
          const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
          const hw = s.width * 0.5;
          const topEdge = c.clone().addScaledVector(r, side * hw);
          const botEdge = c.clone().addScaledVector(r, side * (hw * 0.86)).addScaledVector(n, -1.25);
          return side < 0
            ? { left: botEdge, right: topEdge, n: r.clone().multiplyScalar(-1) }
            : { left: topEdge, right: botEdge, n: r };
        },
        10,
        underMat,
        true,
        false
      );
    }

    buildStrip(
      (s) => {
        const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
        const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
        const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
        const hw = s.width * 0.43;
        return {
          left: c.clone().addScaledVector(r, hw).addScaledVector(n, -1.25),
          right: c.clone().addScaledVector(r, -hw).addScaledVector(n, -1.25),
          n: n.clone().multiplyScalar(-1),
        };
      },
      10,
      underMat,
      false,
      false
    );

    // 3. Continuous striped curbs along both curved road edges
    const cTex = baseCurbTex.clone();
    cTex.needsUpdate = true;
    const curbMat = new THREE.MeshStandardMaterial({
      map: cTex,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });

    for (const side of [-1, 1]) {
      buildStrip(
        (s) => {
          const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
          const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
          const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
          const inner = s.width * 0.5 - 0.55;
          const outer = s.width * 0.5 + 0.12;
          const pIn = c.clone().addScaledVector(r, side * inner).addScaledVector(n, 0.1);
          const pOut = c.clone().addScaledVector(r, side * outer).addScaledVector(n, 0.14);
          return side < 0 ? { left: pOut, right: pIn, n } : { left: pIn, right: pOut, n };
        },
        4,
        curbMat,
        false,
        true
      );
    }

    // 4. Smooth guardrails along flagged runs + posts
    const railMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const postGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.8, 8);

    let run: TrackSample[] = [];
    const flushRailRun = () => {
      if (run.length >= 2) {
        const localRun = run;
        for (const side of [-1, 1]) {
          const positions: number[] = [];
          const indices: number[] = [];
          for (let i = 0; i < localRun.length; i++) {
            const s = localRun[i];
            const c = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
            const r = new THREE.Vector3(s.right.x, s.right.y, s.right.z);
            const n = new THREE.Vector3(s.normal.x, s.normal.y, s.normal.z);
            const basePt = c.clone().addScaledVector(r, side * (s.width * 0.5 + 0.15));
            const top = basePt.clone().addScaledVector(n, 0.82);
            const bot = basePt.clone().addScaledVector(n, 0.42);
            positions.push(bot.x, bot.y, bot.z, top.x, top.y, top.z);
            if (i < localRun.length - 1) {
              const b = i * 2;
              indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            }
            if (i % 4 === 0) {
              const post = new THREE.Mesh(postGeo, railMat);
              post.position.copy(basePt).addScaledVector(n, 0.4);
              this.group.add(post);
            }
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
          geo.setIndex(indices);
          geo.computeVertexNormals();
          this.group.add(new THREE.Mesh(geo, railMat));
        }
      }
      run = [];
    };

    for (const s of samples) {
      if (s.guardRails) run.push(s);
      else flushRailRun();
    }
    flushRailRun();

    // 5. Smooth glowing boost strips along curved/sloped ramps
    const rampMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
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
          const hw = s.width * 0.25;
          const pL = c.clone().addScaledVector(r, -hw).addScaledVector(n, 0.05);
          const pR = c.clone().addScaledVector(r, hw).addScaledVector(n, 0.05);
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
    tex.repeat.set(1, Math.max(1, Math.round(len3 / 10)));

    const isShortcut = seg.kind === 'shortcut';
    const isRamp = seg.kind === 'ramp';
    const deckColor = isRamp ? '#fef08a' : isShortcut ? '#a5f3fc' : '#ffffff';

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(seg.width, 0.8, len3 + 0.6),
      new THREE.MeshStandardMaterial({
        map: tex,
        color: deckColor,
        roughness: 0.65,
      })
    );
    deck.position.y = -0.4;
    deck.receiveShadow = true;
    deck.castShadow = true;
    segGroup.add(deck);

    const trimColor =
      theme === 'candy_chaos'
        ? '#f472b6'
        : theme === 'lava_factory'
        ? '#475569'
        : '#34d399';
    const under = new THREE.Mesh(
      new THREE.BoxGeometry(seg.width * 0.88, 1.1, len3 * 0.96),
      new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.75 })
    );
    under.position.y = -1.25;
    segGroup.add(under);

    const cTex = baseCurbTex.clone();
    cTex.needsUpdate = true;
    cTex.repeat.set(1, Math.max(2, Math.round(len3 / 4)));
    const curbMat = new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.5 });

    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.25, len3 + 0.4), curbMat);
      curb.position.set(side * (seg.width * 0.5 - 0.15), 0.1, 0);
      segGroup.add(curb);

      if (seg.guardRails) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.9, len3 + 0.2),
          new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 })
        );
        rail.position.set(side * (seg.width * 0.5 + 0.15), 0.55, 0);
        rail.castShadow = true;
        segGroup.add(rail);
      }
    }

    this.group.add(segGroup);
  }

  private buildCheckpointArch(pos: { x: number; y: number; z: number }, yaw: number, width: number, index: number): void {
    const g = new THREE.Group();
    g.position.set(pos.x, pos.y, pos.z);
    g.rotation.y = yaw;

    const pillarMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.35 });
    for (const sx of [-width * 0.46, width * 0.46]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 6.5, 12), pillarMat);
      p.position.set(sx, 3.25, 0);
      p.castShadow = true;
      g.add(p);
    }

    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.96, 1.25, 0.7),
      new THREE.MeshStandardMaterial({ color: '#0ea5e9', emissive: '#0284c7', emissiveIntensity: 0.4 })
    );
    banner.position.y = 6.5;
    g.add(banner);

    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 0.92, 2.2),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.35 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.05;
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
        new THREE.CylinderGeometry(0.55, 0.7, 8.2, 14),
        new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.3 })
      );
      pole.position.set(sx, 4.1, 0);
      pole.castShadow = true;
      g.add(pole);
    }

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(seg.width, 2.0, 1.0), this.finishBannerMat);
    topBar.position.y = 7.8;
    g.add(topBar);

    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(seg.width * 0.95, 3.2),
      new THREE.MeshBasicMaterial({ map: checker })
    );
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.06;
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
        const top = new THREE.Mesh(
          new THREE.CylinderGeometry(s * 0.65, s * 0.55, 2.5, 10),
          new THREE.MeshStandardMaterial({
            color: theme === 'candy_chaos' ? '#f9a8d4' : '#4ade80',
            roughness: 0.8,
          })
        );
        const rock = new THREE.Mesh(
          new THREE.ConeGeometry(s * 0.58, s * 0.9, 8),
          new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.9 })
        );
        rock.rotation.x = Math.PI;
        rock.position.y = -s * 0.45 - 1.0;
        g.add(top, rock);
        break;
      }

      case 'cloud': {
        const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 });
        for (const [cx, cy, cz, r] of [
          [0, 0, 0, 1.3],
          [1.2, -0.2, 0.2, 1.0],
          [-1.2, -0.2, -0.1, 1.0],
        ]) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(r * dec.scale, 12, 10), cloudMat);
          puff.position.set(cx * dec.scale, cy * dec.scale, cz * dec.scale);
          g.add(puff);
        }
        this.animatedProps.push({ mesh: g, kind: 'cloud', baseY: dec.position.y, phase: idx * 1.1 });
        break;
      }

      case 'balloon': {
        const s = dec.scale;
        const env = new THREE.Mesh(
          new THREE.SphereGeometry(1.8 * s, 14, 12),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ff5252', roughness: 0.4 })
        );
        env.scale.y = 1.25;
        const basket = new THREE.Mesh(
          new THREE.BoxGeometry(0.9 * s, 0.7 * s, 0.9 * s),
          new THREE.MeshStandardMaterial({ color: '#92400e' })
        );
        basket.position.y = -2.8 * s;
        g.add(env, basket);
        this.animatedProps.push({ mesh: g, kind: 'balloon', baseY: dec.position.y, phase: idx * 1.5 });
        break;
      }

      case 'windmill': {
        const s = dec.scale;
        const tower = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9 * s, 1.4 * s, 7 * s, 10),
          new THREE.MeshStandardMaterial({ color: '#f8fafc' })
        );
        tower.position.y = 3.5 * s;
        const blades = new THREE.Group();
        blades.position.set(0, 6.2 * s, 1.1 * s);
        for (let i = 0; i < 4; i++) {
          const b = new THREE.Mesh(
            new THREE.BoxGeometry(0.55 * s, 3.8 * s, 0.1 * s),
            new THREE.MeshStandardMaterial({ color: '#f97316' })
          );
          b.rotation.z = (i * Math.PI) / 2;
          blades.add(b);
        }
        g.add(tower, blades);
        this.animatedProps.push({ mesh: blades, kind: 'spinZ', baseY: blades.position.y, phase: idx });
        break;
      }

      case 'donut': {
        const dough = new THREE.Mesh(
          new THREE.TorusGeometry(dec.scale, dec.scale * 0.42, 12, 24),
          new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.6 })
        );
        const icing = new THREE.Mesh(
          new THREE.TorusGeometry(dec.scale, dec.scale * 0.44, 12, 24),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ff80ab', roughness: 0.3 })
        );
        icing.position.y = 0.2;
        g.add(dough, icing);
        this.animatedProps.push({ mesh: g, kind: 'spinY', baseY: dec.position.y, phase: idx });
        break;
      }

      case 'lollipop':
      case 'candy_cane': {
        const stick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.25 * dec.scale, 0.25 * dec.scale, 5 * dec.scale, 10),
          new THREE.MeshStandardMaterial({ color: '#ffffff' })
        );
        stick.position.y = 2.5 * dec.scale;
        const head = new THREE.Mesh(
          new THREE.CylinderGeometry(1.5 * dec.scale, 1.5 * dec.scale, 0.5 * dec.scale, 18),
          new THREE.MeshStandardMaterial({ color: dec.color ?? '#ff4081' })
        );
        head.rotation.x = Math.PI / 2;
        head.position.y = 5.5 * dec.scale;
        g.add(stick, head);
        break;
      }

      case 'gear': {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(dec.scale, dec.scale, 1.2, 12),
          new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.5, roughness: 0.4 })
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
            emissiveIntensity: 0.4,
          })
        );
        cry.scale.y = 2.1;
        g.add(cry);
        break;
      }

      case 'pipe': {
        const pipe = new THREE.Mesh(
          new THREE.CylinderGeometry(dec.scale * 0.7, dec.scale * 0.7, dec.scale * 5, 12),
          new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.4, roughness: 0.4 })
        );
        g.add(pipe);
        break;
      }

      case 'tree':
      default: {
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.35 * dec.scale, 0.5 * dec.scale, 2.2 * dec.scale, 8),
          new THREE.MeshStandardMaterial({ color: '#92400e' })
        );
        trunk.position.y = 1.1 * dec.scale;
        const crown = new THREE.Mesh(
          new THREE.ConeGeometry(1.6 * dec.scale, 3.2 * dec.scale, 9),
          new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.75 })
        );
        crown.position.y = 3.2 * dec.scale;
        crown.castShadow = true;
        g.add(trunk, crown);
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
    this.powerUpMeshes.clear();
  }
}
