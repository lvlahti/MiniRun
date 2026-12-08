import { describe, expect, it } from 'vitest';
import {
  BUILTIN_MAP_LIST,
  DEV_MAPS,
  FIXED_DT,
  KMH_TO_MS,
  createDefaultCustomization,
  createInitialVehicleContext,
  generateJunctionMeshData,
  getMapById,
  isPointInTrackHole,
  queryJunctionSurface,
  queryTiltBridgeSurface,
  queryTrackSurface,
  stepVehiclePhysics,
  validateTrackDefinition,
} from '@rouzrun/shared';

describe('Smooth Junctions, Holes, Tilting Bridges & 9 Floating Maps Drivability', () => {
  it('validates all 9 official floating maps and keeps dev_test_arena separate', () => {
    expect(BUILTIN_MAP_LIST).toHaveLength(9);
    expect(BUILTIN_MAP_LIST.some((m) => m.id === 'dev_test_arena')).toBe(false);
    expect(DEV_MAPS.dev_test_arena).toBeDefined();

    for (const track of BUILTIN_MAP_LIST) {
      expect(validateTrackDefinition(track).valid).toBe(true);
      expect(track.fallLimitY).toBeLessThan(-10);
      expect(track.checkpoints.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('generates unified triangulated junction geometry and seamless surface queries for intersections & roundabouts', () => {
    const town = getMapById('mini_town');
    const rb = town.junctions?.find((j) => j.kind === 'roundabout');
    expect(rb).toBeDefined();
    const mesh = generateJunctionMeshData(rb!);
    expect(mesh.positions.length).toBeGreaterThan(100);
    expect(mesh.indices.length).toBeGreaterThan(50);

    // Center island is cutout/un-driveable inside innerRadius, while ring lane is completely solid
    const centerMiss = queryJunctionSurface(town, rb!.center.x, rb!.center.y + 0.3, rb!.center.z, 2.0);
    expect(centerMiss).toBeNull();
    const ringHit = queryJunctionSurface(town, rb!.center.x + 17, rb!.center.y + 0.3, rb!.center.z, 2.0);
    expect(ringHit).not.toBeNull();
    expect(ringHit!.surfaceY).toBeCloseTo(rb!.center.y, 3);

    // Lava 4-way cross intersection covers center and all 4 approach directions cleanly
    const lava = getMapById('lava_factory');
    const cross = lava.junctions?.[0];
    expect(cross?.kind).toBe('cross');
    expect(queryJunctionSurface(lava, cross!.center.x, cross!.center.y + 0.3, cross!.center.z, 2.0)).not.toBeNull();
  });

  it('handles road cutout holes and animated tilting bridges accurately in physics', () => {
    const candy = getMapById('candy_chaos');
    const hole = candy.holes?.[0];
    expect(hole).toBeDefined();
    expect(isPointInTrackHole(candy, hole!.center.x, hole!.center.y, hole!.center.z)).toBe(true);
    const holeMiss = queryTrackSurface(candy, hole!.center.x, hole!.center.y + 0.3, hole!.center.z);
    expect(holeMiss).toBeNull();

    const pirate = getMapById('pirate_bay');
    const tb = pirate.tiltingBridges?.[0];
    expect(tb).toBeDefined();
    const hitT0 = queryTiltBridgeSurface(pirate, tb!.center.x + 4, tb!.center.y + 0.5, tb!.center.z, 0, 2.5);
    const hitT1 = queryTiltBridgeSurface(pirate, tb!.center.x + 4, tb!.center.y + 0.5, tb!.center.z, 1000, 2.5);
    expect(hitT0).not.toBeNull();
    expect(hitT1).not.toBeNull();
  });

  it('verifies every mandatory ramp jump on all 9 maps is clearable at both 50 km/h and 80 km/h WITHOUT turbo', () => {
    for (const track of BUILTIN_MAP_LIST) {
      const ribbons = track.ribbons ?? [];
      for (let i = 0; i < ribbons.length - 1; i++) {
        const cur = ribbons[i];
        const next = ribbons[i + 1];
        if (cur.isAlternate || next.isAlternate) continue;
        const pExit = cur.points[cur.points.length - 1];
        const pEntry = next.points[0];
        const gapXZ = Math.hypot(pEntry.x - pExit.x, pEntry.z - pExit.z);
        if (pExit.kind !== 'ramp' || gapXZ < 3.5) continue; // Only check airborne ramp jumps

        const yaw = Math.atan2(pEntry.x - pExit.x, pEntry.z - pExit.z);
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);

        for (const testSpeedKmh of [50, 80]) {
          const ctx = createInitialVehicleContext('jmp', 0, track, createDefaultCustomization(0));
          // Start 18m behind jump lip seated cleanly on the approach ramp surface with NO turbo
          const spawnX = pExit.x - fx * 18;
          const spawnZ = pExit.z - fz * 18;
          const ground = queryTrackSurface(track, spawnX, pExit.y, spawnZ, 8);
          ctx.state.position = {
            x: spawnX,
            y: (ground ? ground.surfaceY : pExit.y) + 0.4,
            z: spawnZ,
          };
          ctx.state.yaw = yaw;
          const vMs = testSpeedKmh * KMH_TO_MS;
          ctx.state.velocity = { x: fx * vMs, y: 0, z: fz * vMs };
          ctx.state.speed = vMs;

          let landedPastGap = false;
          for (let tick = 0; tick < 180; tick++) {
            stepVehiclePhysics(
              ctx,
              { seq: tick + 1, throttle: 1, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
              track,
              { dt: FIXED_DT, maxSpeedKmh: testSpeedKmh, raceElapsedMs: tick * 16.67, allowControl: true }
            );
            const pastEntry =
              (ctx.state.position.x - pEntry.x) * fx + (ctx.state.position.z - pEntry.z) * fz;
            if (ctx.state.isGrounded && pastEntry >= -1.0 && ctx.state.fallsCount === 0) {
              landedPastGap = true;
              break;
            }
          }
          expect(
            landedPastGap,
            `${track.id} jump (${cur.id} -> ${next.id}, gap=${gapXZ.toFixed(1)}m) must clear at ${testSpeedKmh} km/h`
          ).toBe(true);
        }
      }
    }
  });
});
