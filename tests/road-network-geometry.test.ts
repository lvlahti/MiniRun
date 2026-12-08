import { describe, expect, it } from 'vitest';
import {
  BUILTIN_MAP_LIST,
  DEFAULT_ROAD_THICKNESS,
  MAX_ROAD_THICKNESS,
  MIN_ROAD_THICKNESS,
  TrackJunctionDef,
  TrackRibbon,
  analyzeTrackConnectivity,
  clampRoadThickness,
  compileTrackRibbons,
  generateJunctionMeshData,
  queryTrackSurface,
} from '@rouzrun/shared';

describe('Stages 1, 2 & 4 — Volumetric 3D Road Geometry, Connectivity Masking & Official Maps', () => {
  it('clamps configurable road slab thickness cleanly to [0.25m, 2.5m]', () => {
    expect(DEFAULT_ROAD_THICKNESS).toBe(0.6);
    expect(MIN_ROAD_THICKNESS).toBe(0.25);
    expect(MAX_ROAD_THICKNESS).toBe(2.5);
    expect(clampRoadThickness(undefined)).toBe(0.6);
    expect(clampRoadThickness(0.05)).toBe(0.25);
    expect(clampRoadThickness(8.4)).toBe(2.5);
    expect(clampRoadThickness(1.25)).toBe(1.25);
  });

  it('suppresses internal end caps at connected ribbons and curbs at same-level junctions while preserving elevated overpasses', () => {
    const ribbons: TrackRibbon[] = [
      {
        id: 'main_a',
        progressStart: 0,
        progressEnd: 0.5,
        roadThickness: 0.75,
        points: [
          { x: 0, y: 12, z: 0, width: 15, kind: 'start', guardRails: true },
          { x: 0, y: 12, z: 40, width: 15, kind: 'road', guardRails: true },
        ],
      },
      {
        id: 'main_b',
        progressStart: 0.5,
        progressEnd: 1.0,
        roadThickness: 0.75,
        points: [
          { x: 0, y: 12, z: 40, width: 15, kind: 'road', guardRails: true },
          { x: 0, y: 12, z: 90, width: 15, kind: 'finish', guardRails: true },
        ],
      },
      {
        id: 'overpass_hi',
        progressStart: 0.6,
        progressEnd: 0.9,
        isAlternate: true,
        points: [
          { x: -30, y: 19, z: 40, width: 14, kind: 'bridge', guardRails: true },
          { x: 30, y: 19, z: 40, width: 14, kind: 'bridge', guardRails: true },
        ],
      },
    ];

    const junctions: TrackJunctionDef[] = [
      {
        id: 'j_cross',
        kind: 'cross',
        center: { x: 0, y: 12, z: 40 },
        radius: 16,
        width: 15,
        rotationY: 0,
        armAnglesRad: [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5],
      },
    ];

    const compiled = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
    const analysis = analyzeTrackConnectivity({
      ribbons,
      samples: compiled.samples,
      junctions,
    });

    expect(analysis.suppressedCaps).toBeGreaterThanOrEqual(2);
    expect(analysis.suppressedCurbSamples).toBeGreaterThan(0);
    expect(analysis.overpassCrossings).toBeGreaterThanOrEqual(1);

    const highBridgeSamples = compiled.samples.filter((s) => s.ribbonId === 'overpass_hi');
    expect(highBridgeSamples.every((s) => !s.inJunctionMask)).toBe(true);
    expect(compiled.samples.find((s) => s.ribbonId === 'main_a')?.roadThickness).toBe(0.75);
  });

  it('generates volumetric junction top, side walls, underside, and curb runs cleanly', () => {
    for (const kind of ['y_split', 't_junction', 'cross', 'roundabout'] as const) {
      const mesh = generateJunctionMeshData({
        id: `test_${kind}`,
        kind,
        center: { x: 0, y: 14, z: 0 },
        radius: 16,
        innerRadius: kind === 'roundabout' ? 7 : undefined,
        rotationY: 0.3,
        width: 15,
        roadThickness: 0.8,
        armAnglesRad: kind === 'roundabout' ? [0, Math.PI * 0.5, Math.PI] : undefined,
      });

      expect(mesh.thickness).toBe(0.8);
      expect(mesh.top.positions.length).toBeGreaterThan(12);
      expect(mesh.sides.positions.length).toBeGreaterThan(12);
      expect(mesh.bottom.positions.length).toBeGreaterThan(12);
      expect(mesh.top.indices.length).toBeGreaterThan(0);
      expect(mesh.sides.indices.length).toBeGreaterThan(0);
      expect(mesh.bottom.indices.length).toBeGreaterThan(0);
      for (const n of mesh.top.positions) expect(Number.isFinite(n)).toBe(true);
    }
  });

  it('compiles all 9 official maps with volumetric roads, junctions, and seamless queryTrackSurface', () => {
    expect(BUILTIN_MAP_LIST).toHaveLength(9);
    for (const map of BUILTIN_MAP_LIST) {
      expect(map.roadThickness).toBe(DEFAULT_ROAD_THICKNESS);
      expect(map.segments.length).toBeGreaterThan(10);
      const startSeg = map.segments[0];
      const hit = queryTrackSurface(map, startSeg.start.x, startSeg.start.y + 1.0, startSeg.start.z, 4, 0.25);
      expect(hit).not.toBeNull();
      expect(Math.abs((hit?.surfaceY ?? 0) - startSeg.start.y)).toBeLessThan(0.5);
    }
  });
});
