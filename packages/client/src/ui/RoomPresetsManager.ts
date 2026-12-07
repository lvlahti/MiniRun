import {
  DEFAULT_BUILTIN_ROOM_PRESETS,
  ROOM_PRESET_SCHEMA_VERSION,
  RoomSettings,
  SavedRoomPreset,
  migrateSavedPreset,
  sanitizeRoomSettings,
  createPresetSettings,
} from '@rouzrun/shared';

const STORAGE_KEY = 'minirun_room_presets_v2';

export function loadUserPresets(): SavedRoomPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedRoomPreset[] = [];
    for (const entry of parsed) {
      const migrated = migrateSavedPreset(entry);
      if (migrated) out.push(migrated);
    }
    return out;
  } catch {
    return [];
  }
}

function saveUserPresets(list: SavedRoomPreset[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function getAllPresetsWithBuiltins(): Array<SavedRoomPreset & { isBuiltin?: boolean }> {
  const builtins = DEFAULT_BUILTIN_ROOM_PRESETS.map((p) => ({ ...p, isBuiltin: true }));
  const custom = loadUserPresets().map((p) => ({ ...p, isBuiltin: false }));
  return [...builtins, ...custom];
}

export function saveNewRoomPreset(name: string, settings: RoomSettings): SavedRoomPreset {
  const cleanName = name.trim().slice(0, 32) || 'Custom Preset';
  const clean = sanitizeRoomSettings(settings, createPresetSettings('casual', settings.mapId));
  // Never store passwords or private credentials
  const stripped = { ...clean } as Record<string, unknown>;
  delete stripped.password;
  delete stripped.isPublic;

  const list = loadUserPresets();
  const preset: SavedRoomPreset = {
    id: `user_preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    settings: stripped as Partial<RoomSettings>,
    updatedAt: Date.now(),
  };
  list.unshift(preset);
  saveUserPresets(list.slice(0, 24));
  return preset;
}

export function renameRoomPreset(id: string, nextName: string): void {
  const clean = nextName.trim().slice(0, 32);
  if (!clean) return;
  const list = loadUserPresets();
  const item = list.find((p) => p.id === id);
  if (item) {
    item.name = clean;
    item.updatedAt = Date.now();
    saveUserPresets(list);
  }
}

export function duplicateRoomPreset(id: string): SavedRoomPreset | null {
  const all = getAllPresetsWithBuiltins();
  const src = all.find((p) => p.id === id);
  if (!src) return null;
  const list = loadUserPresets();
  const copy: SavedRoomPreset = {
    id: `user_preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${src.name.slice(0, 26)} Copy`,
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    settings: { ...src.settings },
    updatedAt: Date.now(),
  };
  list.unshift(copy);
  saveUserPresets(list.slice(0, 24));
  return copy;
}

export function deleteRoomPreset(id: string): void {
  const list = loadUserPresets().filter((p) => p.id !== id);
  saveUserPresets(list);
}
