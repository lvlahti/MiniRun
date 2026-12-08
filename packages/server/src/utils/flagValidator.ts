import {
  FlagMountSide,
  FlagShape,
  FlagSize,
  VEHICLE_CATALOG,
  VehicleCustomization,
  VehicleFlagConfig,
  createDefaultCustomization,
} from '@rouzrun/shared';

const MAX_FLAG_PNG_BYTES = 64 * 1024;
const MAX_FLAG_WIDTH = 256;
const MAX_FLAG_HEIGHT = 128;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

const VALID_SHAPES = new Set<FlagShape>(['rect', 'pennant', 'swallowtail']);
const VALID_SIZES = new Set<FlagSize>(['sm', 'md', 'lg']);
const VALID_SIDES = new Set<FlagMountSide>(['center', 'left', 'right']);

export function validateFlagPngDataUrl(dataUrl: string): {
  valid: boolean;
  reason?: string;
  width?: number;
  height?: number;
  byteLength?: number;
} {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { valid: false, reason: 'Flag image data must be a non-empty string.' };
  }
  const lower = dataUrl.toLowerCase();
  if (lower.includes('image/svg') || lower.includes('<svg') || lower.includes('<script')) {
    return { valid: false, reason: 'SVG and script payloads are strictly disallowed.' };
  }
  const prefix = 'data:image/png;base64,';
  if (!dataUrl.startsWith(prefix)) {
    return { valid: false, reason: 'Flag artwork must be a valid PNG base64 data URL.' };
  }

  const b64 = dataUrl.slice(prefix.length);
  if (b64.length === 0 || b64.length > Math.ceil((MAX_FLAG_PNG_BYTES * 4) / 3) + 16) {
    return { valid: false, reason: 'Flag PNG exceeds maximum encoded payload size (64 KB).' };
  }

  const raw = Buffer.from(b64, 'base64');
  if (raw.length < 24 || raw.length > MAX_FLAG_PNG_BYTES) {
    return { valid: false, reason: `Flag PNG size (${raw.length} B) out of bounds.` };
  }

  if (!raw.subarray(0, 8).equals(PNG_MAGIC)) {
    return { valid: false, reason: 'Invalid PNG magic signature.' };
  }

  const ihdr = raw.subarray(12, 16).toString('ascii');
  if (ihdr !== 'IHDR') {
    return { valid: false, reason: 'Malformed PNG header (missing IHDR).' };
  }

  const width = raw.readUInt32BE(16);
  const height = raw.readUInt32BE(20);
  if (width < 1 || width > MAX_FLAG_WIDTH || height < 1 || height > MAX_FLAG_HEIGHT) {
    return {
      valid: false,
      reason: `Flag dimensions ${width}x${height} exceed ${MAX_FLAG_WIDTH}x${MAX_FLAG_HEIGHT}.`,
    };
  }

  return { valid: true, width, height, byteLength: raw.length };
}

export function sanitizeFlagConfig(raw: unknown): {
  flag?: VehicleFlagConfig;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') return { flag: undefined };
  const f = raw as Record<string, unknown>;
  const enabled = Boolean(f.enabled);
  const shape: FlagShape = VALID_SHAPES.has(f.shape as FlagShape) ? (f.shape as FlagShape) : 'rect';
  const size: FlagSize = VALID_SIZES.has(f.size as FlagSize) ? (f.size as FlagSize) : 'md';
  const mountSide: FlagMountSide = VALID_SIDES.has(f.mountSide as FlagMountSide)
    ? (f.mountSide as FlagMountSide)
    : 'center';
  const poleColor =
    typeof f.poleColor === 'string' && HEX_COLOR_RE.test(f.poleColor.trim())
      ? f.poleColor.trim()
      : '#e2e8f0';

  const img = typeof f.imageDataUrl === 'string' ? f.imageDataUrl.trim() : '';
  if (!img) {
    return {
      flag: {
        enabled: false,
        imageDataUrl: '',
        shape,
        size,
        poleColor,
        mountSide,
      },
    };
  }

  const check = validateFlagPngDataUrl(img);
  if (!check.valid) {
    return { error: check.reason };
  }

  return {
    flag: {
      enabled,
      imageDataUrl: img,
      shape,
      size,
      poleColor,
      mountSide,
    },
  };
}

export function sanitizeVehicleCustomization(
  raw: unknown,
  fallback?: VehicleCustomization
): VehicleCustomization {
  const base = fallback ?? createDefaultCustomization(0);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;

  const modelId =
    typeof r.modelId === 'string' && r.modelId in VEHICLE_CATALOG
      ? (r.modelId as VehicleCustomization['modelId'])
      : base.modelId;

  const flagRes = sanitizeFlagConfig(r.flag);

  return {
    ...base,
    modelId,
    primaryColor:
      typeof r.primaryColor === 'string' && HEX_COLOR_RE.test(r.primaryColor)
        ? r.primaryColor
        : base.primaryColor,
    secondaryColor:
      typeof r.secondaryColor === 'string' && HEX_COLOR_RE.test(r.secondaryColor)
        ? r.secondaryColor
        : base.secondaryColor,
    nitroColor:
      typeof r.nitroColor === 'string' && HEX_COLOR_RE.test(r.nitroColor)
        ? r.nitroColor
        : base.nitroColor,
    tireSmokeColor:
      typeof r.tireSmokeColor === 'string' && HEX_COLOR_RE.test(r.tireSmokeColor)
        ? r.tireSmokeColor
        : base.tireSmokeColor,
    racingNumber:
      typeof r.racingNumber === 'number'
        ? Math.max(1, Math.min(99, Math.round(r.racingNumber)))
        : base.racingNumber,
    licensePlate:
      typeof r.licensePlate === 'string' ? r.licensePlate.slice(0, 8) : base.licensePlate,
    flag: flagRes.flag ?? base.flag,
  };
}
