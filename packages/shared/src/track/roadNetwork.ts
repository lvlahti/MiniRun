import {
  RoadNetworkSummary,
  TrackJunctionDef,
  TrackRibbon,
  TrackSample,
  clampRoadThickness,
} from './types.js';

/**
 * Analyzes spatial connectivity across compiled road ribbons and junctions:
 * 1. Suppresses end caps where a ribbon smoothly joins another ribbon or junction.
 * 2. Suppresses internal curbs and guardrails inside same-level junction openings.
 * 3. Preserves elevated overpasses/underpasses (|dy| > 1.8m) without accidental merging.
 */
export function analyzeTrackConnectivity(params: {
  ribbons: TrackRibbon[];
  samples: TrackSample[];
  junctions?: TrackJunctionDef[];
  defaultThickness?: number;
}): RoadNetworkSummary {
  const { ribbons, samples, junctions = [], defaultThickness } = params;
  const byRibbon = new Map<string, TrackSample[]>();
  for (const s of samples) {
    s.roadThickness = clampRoadThickness(s.roadThickness ?? defaultThickness);
    s.suppressLeftCurb = false;
    s.suppressRightCurb = false;
    s.suppressStartCap = false;
    s.suppressEndCap = false;
    s.inJunctionMask = false;
    if (!byRibbon.has(s.ribbonId)) byRibbon.set(s.ribbonId, []);
    byRibbon.get(s.ribbonId)!.push(s);
  }

  let suppressedCaps = 0;
  let suppressedCurbSamples = 0;
  let edgeCount = 0;
  let overpassCrossings = 0;

  // 1. Suppress end caps when ribbon endpoints meet another ribbon at matching elevation
  const ribbonLists = Array.from(byRibbon.entries());
  for (let i = 0; i < ribbonLists.length; i++) {
    const [ridA, arrA] = ribbonLists[i];
    if (arrA.length < 2) continue;
    const firstA = arrA[0];
    const lastA = arrA[arrA.length - 1];

    // Check against junctions
    for (const j of junctions) {
      const openR = j.radius * 1.38 + 1.4;
      const dStartXZ = Math.hypot(firstA.position.x - j.center.x, firstA.position.z - j.center.z);
      const dEndXZ = Math.hypot(lastA.position.x - j.center.x, lastA.position.z - j.center.z);
      if (dStartXZ <= openR && Math.abs(firstA.position.y - j.center.y) <= 1.55) {
        if (!firstA.suppressStartCap) {
          firstA.suppressStartCap = true;
          suppressedCaps += 1;
          edgeCount += 1;
        }
      }
      if (dEndXZ <= openR && Math.abs(lastA.position.y - j.center.y) <= 1.55) {
        if (!lastA.suppressEndCap) {
          lastA.suppressEndCap = true;
          suppressedCaps += 1;
          edgeCount += 1;
        }
      }
    }

    // Check against other ribbons (T-connections or chained ribbons)
    for (let k = 0; k < samples.length; k++) {
      const s = samples[k];
      if (s.ribbonId === ridA) continue;
      const maxConnectDist = Math.max(3.6, s.width * 0.55);

      if (!firstA.suppressStartCap) {
        const dXZ = Math.hypot(firstA.position.x - s.position.x, firstA.position.z - s.position.z);
        const dy = Math.abs(firstA.position.y - s.position.y);
        if (dXZ <= maxConnectDist && dy <= 1.3) {
          firstA.suppressStartCap = true;
          suppressedCaps += 1;
          edgeCount += 1;
        }
      }
      if (!lastA.suppressEndCap) {
        const dXZ = Math.hypot(lastA.position.x - s.position.x, lastA.position.z - s.position.z);
        const dy = Math.abs(lastA.position.y - s.position.y);
        if (dXZ <= maxConnectDist && dy <= 1.3) {
          lastA.suppressEndCap = true;
          suppressedCaps += 1;
          edgeCount += 1;
        }
      }
    }
  }

  // 2. Mask internal curbs & guardrails inside same-level junction hubs (while keeping overpasses intact!)
  for (const s of samples) {
    for (const j of junctions) {
      const dXZ = Math.hypot(s.position.x - j.center.x, s.position.z - j.center.z);
      const dy = Math.abs(s.position.y - j.center.y);
      if (dXZ <= j.radius * 1.24) {
        if (dy > 1.8) {
          overpassCrossings += 1;
          continue;
        }
        if (dy <= 1.55) {
          s.inJunctionMask = true;
          s.suppressLeftCurb = true;
          s.suppressRightCurb = true;
          suppressedCurbSamples += 1;
          break;
        }
      }
    }
  }

  // 3. Also detect overpass crossings between ribbons at clearly different heights
  for (let i = 0; i < samples.length; i += 3) {
    const a = samples[i];
    for (let j = i + 3; j < samples.length; j += 3) {
      const b = samples[j];
      if (a.ribbonId === b.ribbonId) continue;
      const dXZ = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
      if (dXZ < Math.min(a.width, b.width) * 0.45 && Math.abs(a.position.y - b.position.y) > 2.0) {
        overpassCrossings += 1;
      }
    }
  }

  return {
    nodeCount: ribbons.length + junctions.length,
    edgeCount,
    suppressedCaps,
    suppressedCurbSamples,
    overpassCrossings,
  };
}
