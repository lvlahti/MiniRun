import * as THREE from 'three';
import {
  ALL_POWERUP_IDS,
  CustomMapProject,
  FIXED_DT,
  GADGET_REGISTRY,
  GadgetDynamicState,
  GadgetId,
  GadgetInstance,
  InputFrame,
  LIGHT_HEADLIGHTS,
  MatchResultData,
  POWERUP_REGISTRY,
  PowerUpBoxState,
  RoomFullState,
  RoomSettings,
  TRAP_REGISTRY,
  TemporaryOilPatch,
  TrackDefinition,
  TrapDynamicState,
  TrapId,
  TrapInstance,
  Vec3,
  VehicleCustomization,
  VehicleLifeState,
  VehicleModelId,
  VehicleNetState,
  VehiclePhysicsConfig,
  VehicleSimContext,
  WeatherKind,
  WorldSnapshot,
  activateVehiclePowerUp,
  clamp,
  createGadgetRuntimeState,
  createInitialVehicleContext,
  createPresetSettings,
  createTrapRuntimeState,
  getMapById,
  lerp,
  normalizeRotationY,
  queryTrackSurface,
  resolveWeatherPhysics,
  stepGadgetsAndApplyEffects,
  stepTrapsAndResolveHits,
  stepVehiclePhysics,
  validateEraserTarget,
  validateGadgetPlacement,
  validateTrapPlacement,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { CameraController, SpectatorMode } from '../graphics/CameraController.js';
import { DestructionEffectSystem } from '../graphics/DestructionEffectSystem.js';
import {
  EditorSnapSettings,
  EditorViewportController,
} from '../graphics/EditorViewportController.js';
import {
  GadgetVisualRig,
  createGadgetVisual,
  setGadgetGhostValidity,
  updateGadgetVisualAnimation,
} from '../graphics/GadgetMeshFactory.js';
import { LobbyShowroom } from '../graphics/LobbyShowroom.js';
import { NameplateSystem, NametagTarget } from '../graphics/NameplateSystem.js';
import { ParticleSystem } from '../graphics/ParticleSystem.js';
import { PhysicsDebugRenderer } from '../graphics/PhysicsDebugRenderer.js';
import { SkyEnvironment } from '../graphics/SkyEnvironment.js';
import { setTextureMaxAnisotropy } from '../graphics/Textures.js';
import { TrackRenderer } from '../graphics/TrackRenderer.js';
import {
  TrapVisualRig,
  createTrapVisual,
  setEraserHighlight,
  setTrapGhostValidity,
  updateTrapVisualAnimation,
} from '../graphics/TrapMeshFactory.js';
import { VehicleRig, createVehicleMesh, syncVehicleLights } from '../graphics/VehicleMeshFactory.js';
import { WeatherSystem } from '../graphics/WeatherSystem.js';
import { attachOrUpdateVehicleFlag } from '../graphics/FlagClothSystem.js';
import { InputManager } from '../input/InputManager.js';
import { ClientSyncController } from '../network/ClientSyncController.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { DebugTelemetrySnapshot } from '../ui/PhysicsDebugUI.js';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type EngineMode =
  | 'menu'
  | 'garage'
  | 'lobby'
  | 'drafting'
  | 'building'
  | 'map_editor'
  | 'countdown'
  | 'racing'
  | 'podium'
  | 'practice_build'
  | 'practice_race';

export type BuildToolKind = 'trap' | 'gadget' | 'eraser';

export class GameEngine {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.4, 900);
  readonly renderer: THREE.WebGLRenderer;
  readonly trackRenderer = new TrackRenderer();
  readonly skyEnv = new SkyEnvironment();
  readonly particles = new ParticleSystem(300);
  readonly camCtrl = new CameraController();
  readonly sync = new ClientSyncController();
  readonly debugRenderer = new PhysicsDebugRenderer();
  readonly weatherSystem = new WeatherSystem();
  readonly destructionFx = new DestructionEffectSystem();
  readonly lobbyShowroom = new LobbyShowroom();
  readonly nameplates = new NameplateSystem();
  readonly editorViewport = new EditorViewportController();
  private podiumNametags: NametagTarget[] = [];
  activeEditorProject: CustomMapProject | null = null;
  getEditorSnapSettings?: () => EditorSnapSettings;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private showcaseGroup = new THREE.Group();
  private showcaseRig: VehicleRig | null = null;
  private podiumGroup = new THREE.Group();
  private editorOverlayGroup = new THREE.Group();

  private vehicleRigs = new Map<string, VehicleRig>();
  private trapRigs = new Map<string, TrapVisualRig>();
  private trapDataMap = new Map<string, TrapInstance>();
  private trapDynMap = new Map<string, TrapDynamicState>();
  private gadgetRigs = new Map<string, GadgetVisualRig>();
  private gadgetDataMap = new Map<string, GadgetInstance>();
  private gadgetDynMap = new Map<string, GadgetDynamicState>();

  // Ghost preview during building
  buildTool: BuildToolKind = 'trap';
  private ghostRig: TrapVisualRig | null = null;
  private ghostGadgetRig: GadgetVisualRig | null = null;
  private ghostTrapId: TrapId = 'rotating_hammer';
  private ghostGadgetId: GadgetId = 'mini_ramp';
  private ghostValid = false;
  private ghostPos = new THREE.Vector3();
  private ghostRotY = 0;
  ghostSnapDeg: 0 | 15 | 45 = 0;
  private selectedOwnedTrapId: string | null = null;
  private selectedOwnedGadgetId: string | null = null;
  private hoveredEraseTarget: {
    kind: 'trap' | 'gadget';
    id: string;
    name: string;
    ownerName: string;
  } | null = null;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private isDraggingCam = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private dragButton = -1;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private spectatingTargetId: string | null = null;
  private lastRemoteRespawnCount = 0;

  // Mode & state
  mode: EngineMode = 'menu';
  quality: GraphicsQuality = 'high';
  currentTrack: TrackDefinition = getMapById('sky_islands');
  roomState: RoomFullState | null = null;

  // Local simulation / prediction / telemetry
  private localPredCtx: VehicleSimContext | null = null;
  private simAccumulator = 0;
  private lastFrameTime = performance.now();
  private totalTimeSec = 0;
  private localPhysicsOverrides: Partial<VehiclePhysicsConfig> = {};
  private remoteSampledMap = new Map<string, VehicleNetState>();
  private renderLocalScratch: VehicleNetState | null = null;
  private remoteEnginesScratch: Array<{ playerId: string; state: VehicleNetState; modelId: VehicleModelId }> = [];

  // Reusable math scratch objects (zero per-frame allocations)
  private scratchQuatPrev = new THREE.Quaternion();
  private scratchQuatCurr = new THREE.Quaternion();
  private scratchQuatOut = new THREE.Quaternion();
  private scratchEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private scratchCamFwd = new THREE.Vector3();
  private scratchCamUp = new THREE.Vector3();

  // Frame-time & physics performance profiling
  private frameTimesMs: number[] = [];
  private physicsSimMs = 0;
  private fpsSmoothed = 60;
  private p95FrameTimeMs = 16.7;
  private lastFrameDurationMs = 16.7;

  onDebugTick?: (snap: DebugTelemetrySnapshot) => void;

  // Solo practice / sandbox mode state
  practiceSettings: RoomSettings = {
    ...createPresetSettings('casual', 'sky_islands'),
    unlimitedBudget: true,
    maxGlobalTraps: 80,
    maxGlobalGadgets: 80,
    eraserUsesPerRound: 999,
    respawnsPerRound: 10,
  };
  practiceTraps: TrapInstance[] = [];
  private practiceTrapStates = new Map<string, TrapDynamicState>();
  practiceGadgets: GadgetInstance[] = [];
  private practiceGadgetStates = new Map<string, GadgetDynamicState>();
  practiceCredits = 999;
  private practiceBoxes: PowerUpBoxState[] = [];
  private practiceTempOils: TemporaryOilPatch[] = [];
  private practiceElapsedMs = 0;
  private practiceCountdown = 0;
  onPracticeFinish?: (timeMs: number) => void;
  onBuildValidityChange?: (valid: boolean, reason?: string) => void;
  onGhostRotationChange?: (deg: number) => void;
  onLobbyInspectChange?: (playerId: string | null) => void;
  onWeatherChange?: (weather: WeatherKind, tractionMul: number) => void;
  onEraserHoverChange?: (
    target: { kind: 'trap' | 'gadget'; id: string; name: string; ownerName: string } | null
  ) => void;
  onCameraZoomChange?: (zoomScale: number) => void;
  onHudTick?: (state: {
    localVehicle: VehicleNetState | null;
    totalPlayers: number;
    timeLeftSec: number;
    postFinishSec: number;
    postFinishActive: boolean;
    nearbyTrapWarning: string | null;
    isSpectating: boolean;
    spectatorMode: SpectatorMode;
    spectatingTargetName: string | null;
    spectatorTargets: Array<{ id: string; name: string; eliminated?: boolean; finished?: boolean }>;
    fallCinematicActive: boolean;
    maxSpeedKmh: number;
  }) => void;

  private latestSnapshot: WorldSnapshot | null = null;
  private localCustomization: VehicleCustomization;
  private localDisplayName = 'Player';
  activeWeather: WeatherKind = 'sunny';
  weatherIntensity = 0.75;
  dynamicLightingEnabled = true;
  shadowsEnabled = true;
  explosionEffectsEnabled = true;
  private lastLifeStateMap = new Map<string, VehicleLifeState>();

  constructor(
    canvas: HTMLCanvasElement,
    private input: InputManager,
    private audio: AudioManager,
    private net: NetworkClient,
    initialCustomization: VehicleCustomization
  ) {
    this.localCustomization = initialCustomization;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    setTextureMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    // Warm bounce hemisphere light + crisp soft sunlight + cool sky rim fill
    this.hemiLight = new THREE.HemisphereLight('#c4ecff', '#ffd7b0', 1.08);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff5d6', 1.55);
    this.sunLight.position.set(42, 75, 36);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.camera.left = -54;
    this.sunLight.shadow.camera.right = 54;
    this.sunLight.shadow.camera.top = 54;
    this.sunLight.shadow.camera.bottom = -54;
    this.sunLight.shadow.camera.near = 8;
    this.sunLight.shadow.camera.far = 200;
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = 0.045;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#bae6fd', 0.45);
    this.rimLight.position.set(-45, 32, -55);
    this.scene.add(this.rimLight);

    this.scene.add(this.skyEnv.group);
    this.scene.add(this.trackRenderer.group);
    this.scene.add(this.particles.group);
    this.scene.add(this.showcaseGroup);
    this.scene.add(this.podiumGroup);
    this.scene.add(this.editorOverlayGroup);
    this.scene.add(this.debugRenderer.group);
    this.scene.add(this.weatherSystem.group);
    this.scene.add(this.destructionFx.group);
    this.scene.add(this.lobbyShowroom.group);
    this.scene.add(this.nameplates.group);
    this.editorOverlayGroup.add(this.editorViewport.root);
    this.editorViewport.root.visible = false;

    this.applyQuality('high');
    this.setupMouseEvents(canvas);
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.enterMenuShowcase(initialCustomization);
    this.startLoop();
  }

  applyQuality(q: GraphicsQuality): void {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    if (q === 'low') {
      this.renderer.setPixelRatio(Math.min(dpr, 1));
      this.renderer.shadowMap.enabled = false;
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.35));
      this.renderer.shadowMap.enabled = this.shadowsEnabled;
      this.sunLight.shadow.mapSize.set(1024, 1024);
    } else if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.75));
      this.renderer.shadowMap.enabled = this.shadowsEnabled;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 2));
      this.renderer.shadowMap.enabled = this.shadowsEnabled;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    }
    this.skyEnv.applyTheme(this.currentTrack?.theme ?? 'sky_islands', this.scene, q === 'low');
    this.weatherSystem.applyWeather(this.activeWeather, this.weatherIntensity, this.scene, {
      hemi: this.hemiLight,
      sun: this.sunLight,
    });
  }

  setLocalDisplayName(name: string): void {
    this.localDisplayName = (name || 'Player').trim() || 'Player';
    if (this.showcaseRig) {
      syncVehicleLights(
        this.showcaseRig,
        LIGHT_HEADLIGHTS,
        this.totalTimeSec,
        true,
        false
      );
    }
  }

  applyGraphicsPrefs(prefs: {
    weatherParticles?: boolean;
    dynamicLighting?: boolean;
    shadows?: boolean;
    explosionEffects?: boolean;
    reducedMotion?: boolean;
  }): void {
    if (typeof prefs.weatherParticles === 'boolean') {
      this.weatherSystem.particlesEnabled = prefs.weatherParticles;
    }
    if (typeof prefs.dynamicLighting === 'boolean') {
      this.dynamicLightingEnabled = prefs.dynamicLighting;
    }
    if (typeof prefs.shadows === 'boolean') {
      this.shadowsEnabled = prefs.shadows;
      this.renderer.shadowMap.enabled = prefs.shadows && this.quality !== 'low';
    }
    if (typeof prefs.explosionEffects === 'boolean') {
      this.explosionEffectsEnabled = prefs.explosionEffects;
      this.destructionFx.enabled = prefs.explosionEffects;
    }
    if (typeof prefs.reducedMotion === 'boolean') {
      this.weatherSystem.reducedMotion = prefs.reducedMotion;
    }
  }

  applyWeatherState(
    weather: WeatherKind,
    intensity = this.weatherIntensity,
    physicsEnabled = true
  ): void {
    this.activeWeather = weather;
    this.weatherIntensity = clamp(intensity, 0, 1);
    const theme = this.currentTrack?.theme ?? 'sky_islands';
    this.skyEnv.applyTheme(theme, this.scene, this.quality === 'low');
    this.skyEnv.applyWeatherTint(weather);
    this.weatherSystem.applyWeather(weather, this.weatherIntensity, this.scene, {
      hemi: this.hemiLight,
      sun: this.sunLight,
    });
    this.audio.setWeatherAmbience(weather);
    const eff = resolveWeatherPhysics(weather, physicsEnabled);
    this.onWeatherChange?.(weather, eff.tractionMul);
  }

  private setupMouseEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (e) => {
      if (this.mode === 'building' || this.mode === 'practice_build' || this.mode === 'map_editor' || this.mode === 'lobby') {
        e.preventDefault();
      }
    });

    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      const rect = canvas.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.mode === 'lobby') {
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.dragButton = e.button;
        this.isDraggingCam = true;
        return;
      }
      if (this.mode === 'map_editor') {
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.dragButton = e.button;
        if (e.button === 2 || e.button === 1) {
          this.isDraggingCam = true;
          return;
        }
        if (e.button === 0 && this.activeEditorProject) {
          const res = this.editorViewport.beginPointerDown(
            this.pointerNdc.x,
            this.pointerNdc.y,
            this.camera,
            this.activeEditorProject,
            e.shiftKey
          );
          if (!res.consumed && e.shiftKey) {
            this.isDraggingCam = true;
          }
        }
        return;
      }
      if (this.mode === 'racing' && this.camCtrl.mode === 'spectator') {
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.dragButton = e.button;
        if (e.button === 0 || e.button === 2) {
          this.isDraggingCam = true;
        }
        return;
      }
      if (this.mode !== 'building' && this.mode !== 'practice_build') return;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.dragButton = e.button;

      if (e.button === 2 || e.button === 1 || e.shiftKey) {
        this.isDraggingCam = true;
        return;
      }

      if (e.button === 0) {
        this.handleBuildLeftClick();
      }
    });

    window.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.isDraggingCam) {
        const dx = e.clientX - this.lastMouseX;
        const dy = e.clientY - this.lastMouseY;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        if (this.mode === 'lobby') {
          this.lobbyShowroom.rotateOrbit(dx, dy);
        } else if (this.camCtrl.mode === 'spectator') {
          this.camCtrl.rotateSpectatorLook(dx, dy);
        } else if (this.mode === 'building' || this.mode === 'practice_build' || this.mode === 'map_editor') {
          if (this.dragButton === 2) {
            this.camCtrl.rotateBuilding(dx, dy);
          } else {
            this.camCtrl.panBuilding(dx, dy);
          }
        }
      } else if (this.mode === 'map_editor' && this.activeEditorProject) {
        const baseOpts = this.getEditorSnapSettings?.() ?? {
          roadSnapEnabled: true,
          snapDistanceM: 7.5,
          gridSnapEnabled: false,
          gridSizeM: 2,
          angleSnapDeg: 15,
          connectedMode: 'preserve_connected',
          bypassSnap: false,
          defaultElevationY: 14,
        };
        this.editorViewport.handlePointerMove(
          this.pointerNdc.x,
          this.pointerNdc.y,
          this.camera,
          this.activeEditorProject,
          { ...baseOpts, bypassSnap: e.altKey }
        );
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (this.mode === 'lobby' && this.isDraggingCam && this.dragButton === 0) {
        const moveDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
        if (moveDist < 6) {
          const hitPid = this.lobbyShowroom.handleClick(this.pointerNdc.x, this.pointerNdc.y, this.camera);
          this.onLobbyInspectChange?.(hitPid);
        }
      }
      if (this.mode === 'map_editor') {
        this.editorViewport.finishPointerUp();
      }
      this.isDraggingCam = false;
      this.dragButton = -1;
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === 'lobby') {
          e.preventDefault();
          this.lobbyShowroom.zoomOrbit(e.deltaY);
        } else if (this.mode === 'building' || this.mode === 'practice_build' || this.mode === 'map_editor') {
          e.preventDefault();
          this.camCtrl.zoomBuilding(e.deltaY);
        } else if (
          this.mode === 'racing' ||
          this.mode === 'practice_race' ||
          this.mode === 'countdown'
        ) {
          e.preventDefault();
          const z = this.camCtrl.adjustRaceZoom(e.deltaY);
          this.onCameraZoomChange?.(z);
        }
      },
      { passive: false }
    );
  }

  // ==================== SCENE MODES ====================

  enterMenuShowcase(custom: VehicleCustomization): void {
    this.localCustomization = custom;
    this.mode = 'menu';
    this.input.gameplayActive = false;
    this.input.buildingActive = false;
    this.lobbyShowroom.group.visible = false;
    this.nameplates.clear();
    this.clearRaceEntities();
    this.trackRenderer.clear();
    this.podiumGroup.clear();
    this.currentTrack = getMapById('sky_islands');
    this.applyWeatherState('sunny', 0.5, false);
    this.audio.setMusicPhase('menu');

    this.showcaseGroup.clear();
    // Lush rounded floating showcase island
    const grass = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.5, 0.7, 28),
      new THREE.MeshStandardMaterial({ color: '#4ade80', roughness: 0.72 })
    );
    grass.position.y = -0.36;
    grass.receiveShadow = true;
    const trimRim = new THREE.Mesh(
      new THREE.TorusGeometry(3.65, 0.28, 10, 28),
      new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.7 })
    );
    trimRim.rotation.x = Math.PI / 2;
    trimRim.position.y = -0.14;
    const rock = new THREE.Mesh(
      new THREE.ConeGeometry(3.45, 3.8, 16),
      new THREE.MeshStandardMaterial({ color: '#a16207', roughness: 0.9 })
    );
    rock.rotation.x = Math.PI;
    rock.position.y = -2.4;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.75, 0.1, 10, 32),
      new THREE.MeshBasicMaterial({ color: '#fde047' })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    this.showcaseGroup.add(grass, trimRim, rock, ring);

    // Cute tiny decorative shrubs around pedestal rim
    const shrubMat = new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.7 });
    for (const [sx, sz, sr] of [[-2.6, -1.6, 0.42], [2.7, -1.4, 0.38], [2.2, 2.2, 0.35]]) {
      const sh = new THREE.Mesh(new THREE.SphereGeometry(sr, 12, 10), shrubMat);
      sh.position.set(sx, sr * 0.6, sz);
      this.showcaseGroup.add(sh);
    }

    this.sunLight.position.set(16, 28, 14);
    this.sunLight.target.position.set(0, 0, 0);

    this.showcaseRig = createVehicleMesh(custom);
    syncVehicleLights(
      this.showcaseRig,
      LIGHT_HEADLIGHTS,
      this.totalTimeSec,
      true,
      false
    );
    this.showcaseGroup.add(this.showcaseRig.root);
    this.camCtrl.mode = 'garage';
  }

  updateShowcaseVehicle(custom: VehicleCustomization): void {
    this.localCustomization = custom;
    if (this.mode !== 'menu' && this.mode !== 'garage') return;
    if (this.showcaseRig) this.showcaseGroup.remove(this.showcaseRig.root);
    this.showcaseRig = createVehicleMesh(custom);
    syncVehicleLights(
      this.showcaseRig,
      LIGHT_HEADLIGHTS,
      this.totalTimeSec,
      true,
      false
    );
    this.showcaseGroup.add(this.showcaseRig.root);
  }

  setTrack(track: TrackDefinition, weatherOverride?: WeatherKind): void {
    this.currentTrack = track;
    const showPowerUps =
      this.mode === 'map_editor'
        ? true
        : this.mode === 'practice_race' || this.mode === 'practice_build'
          ? Boolean(this.practiceSettings.powerUpsEnabled)
          : Boolean(this.roomState?.settings.powerUpsEnabled);
    this.trackRenderer.buildTrack(track, { showPowerUps });
    const w =
      weatherOverride ??
      this.roomState?.activeWeather ??
      this.roomState?.settings.weather ??
      this.practiceSettings.weather ??
      'sunny';
    const intensity = this.roomState?.settings.weatherIntensity ?? this.practiceSettings.weatherIntensity ?? 0.75;
    const physicsOn = this.roomState?.settings.weatherPhysicsEnabled ?? this.practiceSettings.weatherPhysicsEnabled ?? true;
    this.applyWeatherState(w, intensity, physicsOn);
    this.audio.setMapMusic(track.id);
  }

  enterEditorScene(
    track: TrackDefinition,
    overlay?: {
      showGrid: boolean;
      highlight?: { x: number; y: number; z: number } | null;
      handles?: { start: { x: number; y: number; z: number }; end: { x: number; y: number; z: number } } | null;
      snapPoint?: { x: number; y: number; z: number } | null;
    }
  ): void {
    this.mode = 'building';
    this.input.gameplayActive = false;
    this.input.buildingActive = true;
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.clearRaceEntities();
    this.setTrack(track);

    this.editorOverlayGroup.clear();
    if (overlay?.showGrid) {
      const grid = new THREE.GridHelper(360, 45, '#38bdf8', '#1e293b');
      grid.position.y = 13.85;
      this.editorOverlayGroup.add(grid);
    }
    if (overlay?.highlight) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(6.5, 0.28, 10, 28),
        new THREE.MeshBasicMaterial({ color: '#facc15' })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(overlay.highlight.x, overlay.highlight.y + 0.35, overlay.highlight.z);
      this.editorOverlayGroup.add(ring);
    }
    if (overlay?.handles) {
      for (const [pt, col] of [
        [overlay.handles.start, '#22c55e'],
        [overlay.handles.end, '#38bdf8'],
      ] as const) {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(1.15, 16, 12),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.45 })
        );
        orb.position.set(pt.x, pt.y + 0.9, pt.z);
        this.editorOverlayGroup.add(orb);
      }
    }
    if (overlay?.snapPoint) {
      const beacon = new THREE.Mesh(
        new THREE.ConeGeometry(1.0, 2.2, 12),
        new THREE.MeshBasicMaterial({ color: '#4ade80', wireframe: true })
      );
      beacon.rotation.x = Math.PI;
      beacon.position.set(overlay.snapPoint.x, overlay.snapPoint.y + 2.2, overlay.snapPoint.z);
      this.editorOverlayGroup.add(beacon);
    }
    this.camCtrl.mode = 'building';
  }

  clearEditorOverlay(): void {
    this.editorViewport.root.visible = false;
    for (let i = this.editorOverlayGroup.children.length - 1; i >= 0; i--) {
      const ch = this.editorOverlayGroup.children[i];
      if (ch !== this.editorViewport.root) {
        this.editorOverlayGroup.remove(ch);
      }
    }
  }

  enterCustomMapEditor(
    project: CustomMapProject,
    compiledTrack: TrackDefinition,
    preserveCamera = false
  ): void {
    this.activeEditorProject = project;
    this.mode = 'map_editor';
    this.input.gameplayActive = false;
    this.input.buildingActive = false;
    this.lobbyShowroom.group.visible = false;
    this.nameplates.clear();
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.clearRaceEntities();
    const spawnY = compiledTrack.segments[0]?.start.y ?? 14;
    this.editorViewport.root.visible = true;
    this.editorViewport.setGridElevation(spawnY);
    this.setTrack(compiledTrack, 'sunny');
    this.audio.stopEngine();
    this.audio.setMusicPhase('building');
    this.editorViewport.syncProjectVisuals(project);
    this.camCtrl.mode = 'building';
    if (!preserveCamera) {
      this.editorViewport.frameAll(project, this.camCtrl);
    }
  }

  refreshCustomMapEditor(project: CustomMapProject, compiledTrack: TrackDefinition): void {
    const spawnY = compiledTrack.segments[0]?.start.y ?? 14;
    this.activeEditorProject = project;
    this.editorViewport.root.visible = true;
    this.editorViewport.setGridElevation(spawnY);
    if (this.mode !== 'map_editor') {
      this.enterCustomMapEditor(project, compiledTrack, true);
      return;
    }
    this.setTrack(compiledTrack, 'sunny');
    this.editorViewport.syncProjectVisuals(project);
  }

  enterLobbyScene(room: RoomFullState): void {
    this.roomState = room;
    this.mode = 'lobby';
    this.input.gameplayActive = false;
    this.input.buildingActive = false;
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.trackRenderer.clear();
    this.clearRaceEntities();

    const mapTrack = getMapById(room.settings.mapId);
    this.currentTrack = room.track ?? mapTrack;
    const w = room.activeWeather ?? room.settings.weather ?? 'sunny';
    this.applyWeatherState(w, room.settings.weatherIntensity ?? 0.75, room.settings.weatherPhysicsEnabled ?? true);
    this.audio.setMapMusic(this.currentTrack.id);
    this.audio.setMusicPhase('lobby');

    this.lobbyShowroom.group.visible = true;
    this.lobbyShowroom.syncPlayers(room.players, this.net.playerId);
    this.sunLight.position.set(18, 34, 22);
    this.sunLight.target.position.set(0, 0, 0);
  }

  syncLobbyRoom(room: RoomFullState): void {
    this.roomState = room;
    if (this.mode !== 'lobby') return;
    const w = room.activeWeather ?? room.settings.weather ?? 'sunny';
    if (w !== this.activeWeather) {
      this.applyWeatherState(w, room.settings.weatherIntensity ?? 0.75, room.settings.weatherPhysicsEnabled ?? true);
    }
    this.lobbyShowroom.syncPlayers(room.players, this.net.playerId);
  }

  resetLobbyCamera(): void {
    this.lobbyShowroom.inspectPlayer(null);
    this.lobbyShowroom.orbitYaw = 0.35;
    this.lobbyShowroom.orbitPitch = 0.28;
    this.lobbyShowroom.orbitZoom = 15.5;
    this.onLobbyInspectChange?.(null);
  }

  enterDraftPhase(room: RoomFullState): void {
    this.roomState = room;
    this.mode = 'drafting';
    this.input.gameplayActive = false;
    this.input.buildingActive = false;
    this.lobbyShowroom.group.visible = false;
    this.nameplates.clear();
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.setTrack(room.track, room.activeWeather);
    this.audio.setMusicPhase('building');
    this.clearRaceEntities();
    this.syncTrapsList(room.traps, true);
    this.syncGadgetsList(room.gadgets ?? [], true);

    const midSeg = room.track.segments[Math.min(3, room.track.segments.length - 1)];
    this.camCtrl.mode = 'building';
    this.camCtrl.focusBuildingOn(midSeg.start.x, midSeg.start.y, midSeg.start.z);
    this.camCtrl.buildZoom = 78;
  }

  enterBuildingPhase(room: RoomFullState, isPractice = false): void {
    this.roomState = room;
    this.mode = isPractice ? 'practice_build' : 'building';
    this.input.gameplayActive = false;
    this.input.buildingActive = true;
    this.lobbyShowroom.group.visible = false;
    this.nameplates.clear();
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.setTrack(room.track, isPractice ? this.practiceSettings.weather : room.activeWeather);
    this.audio.setMusicPhase('building');

    // Clear vehicle rigs & rebuild trap + gadget visuals
    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();
    this.syncTrapsList(isPractice ? this.practiceTraps : room.traps, true);
    this.syncGadgetsList(isPractice ? this.practiceGadgets : room.gadgets ?? [], true);

    this.camCtrl.mode = 'building';
    const midSeg = room.track.segments[Math.min(3, room.track.segments.length - 1)];
    this.camCtrl.focusBuildingOn(midSeg.start.x, midSeg.start.y, midSeg.start.z);
    this.camCtrl.buildZoom = 62;
    this.refreshGhostMesh();
  }

  setBuildTool(tool: BuildToolKind): void {
    this.buildTool = tool;
    this.clearEraserHighlight();
    this.refreshGhostMesh();
  }

  setGhostTrap(trapId: TrapId): void {
    this.ghostTrapId = trapId;
    this.buildTool = 'trap';
    this.clearEraserHighlight();
    this.refreshGhostMesh();
  }

  setGhostGadget(gadgetId: GadgetId): void {
    this.ghostGadgetId = gadgetId;
    this.buildTool = 'gadget';
    this.clearEraserHighlight();
    this.refreshGhostMesh();
  }

  private clearEraserHighlight(): void {
    if (this.hoveredEraseTarget) {
      const rig =
        this.hoveredEraseTarget.kind === 'trap'
          ? this.trapRigs.get(this.hoveredEraseTarget.id)
          : this.gadgetRigs.get(this.hoveredEraseTarget.id);
      if (rig) setEraserHighlight(rig.root, false);
      this.hoveredEraseTarget = null;
      this.onEraserHoverChange?.(null);
    }
  }

  private refreshGhostMesh(): void {
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }
    if (this.ghostGadgetRig) {
      this.scene.remove(this.ghostGadgetRig.root);
      this.ghostGadgetRig = null;
    }
    if (this.buildTool === 'trap') {
      this.ghostRig = createTrapVisual(this.ghostTrapId, '#22c55e', { isGhost: true, showGuides: true });
      this.scene.add(this.ghostRig.root);
    } else if (this.buildTool === 'gadget') {
      this.ghostGadgetRig = createGadgetVisual(this.ghostGadgetId, '#38bdf8', { isGhost: true, showGuides: true });
      this.scene.add(this.ghostGadgetRig.root);
    }
  }

  rotateGhost(dir: number): void {
    const stepDeg = this.ghostSnapDeg > 0 ? this.ghostSnapDeg : 5;
    const rad = (dir * stepDeg * Math.PI) / 180;
    this.setGhostRotationRad(this.ghostRotY + rad);
  }

  setGhostRotationRad(rad: number): void {
    this.ghostRotY = normalizeRotationY(rad);
    const deg = Math.round(((this.ghostRotY * 180) / Math.PI) % 360);
    this.onGhostRotationChange?.(deg < 0 ? deg + 360 : deg);
  }

  setGhostRotationDeg(deg: number): void {
    const snapped =
      this.ghostSnapDeg > 0 ? Math.round(deg / this.ghostSnapDeg) * this.ghostSnapDeg : deg;
    this.setGhostRotationRad((snapped * Math.PI) / 180);
  }

  getGhostRotationDeg(): number {
    const deg = Math.round(((this.ghostRotY * 180) / Math.PI) % 360);
    return deg < 0 ? deg + 360 : deg;
  }

  toggleGhostSnap(): 0 | 15 | 45 {
    this.ghostSnapDeg = this.ghostSnapDeg === 0 ? 15 : this.ghostSnapDeg === 15 ? 45 : 0;
    return this.ghostSnapDeg;
  }

  syncTrapsList(traps: TrapInstance[], showGuides: boolean): void {
    for (const r of this.trapRigs.values()) this.scene.remove(r.root);
    this.trapRigs.clear();
    this.trapDataMap.clear();
    for (const t of traps) {
      this.addTrapVisual(t, showGuides);
    }
  }

  addTrapVisual(trap: TrapInstance, showGuides: boolean): void {
    if (this.trapRigs.has(trap.id)) return;
    const rig = createTrapVisual(trap.trapId, trap.ownerColor, { showGuides });
    rig.root.position.set(trap.position.x, trap.position.y, trap.position.z);
    rig.root.rotation.y = trap.rotationY;
    this.trapRigs.set(trap.id, rig);
    this.trapDataMap.set(trap.id, trap);
    this.scene.add(rig.root);
  }

  removeTrapVisual(trapId: string): void {
    const r = this.trapRigs.get(trapId);
    if (r) {
      this.scene.remove(r.root);
      this.trapRigs.delete(trapId);
      this.trapDataMap.delete(trapId);
    }
  }

  syncGadgetsList(gadgets: GadgetInstance[], showGuides: boolean): void {
    for (const r of this.gadgetRigs.values()) this.scene.remove(r.root);
    this.gadgetRigs.clear();
    this.gadgetDataMap.clear();
    for (const g of gadgets) {
      this.addGadgetVisual(g, showGuides);
    }
  }

  addGadgetVisual(gadget: GadgetInstance, showGuides: boolean): void {
    if (this.gadgetRigs.has(gadget.id)) return;
    const rig = createGadgetVisual(gadget.gadgetId, gadget.ownerColor, { showGuides });
    rig.root.position.set(gadget.position.x, gadget.position.y, gadget.position.z);
    rig.root.rotation.y = gadget.rotationY;
    this.gadgetRigs.set(gadget.id, rig);
    this.gadgetDataMap.set(gadget.id, gadget);
    this.scene.add(rig.root);
  }

  removeGadgetVisual(gadgetId: string): void {
    const r = this.gadgetRigs.get(gadgetId);
    if (r) {
      this.scene.remove(r.root);
      this.gadgetRigs.delete(gadgetId);
      this.gadgetDataMap.delete(gadgetId);
    }
  }

  private handleBuildLeftClick(): void {
    if (this.mode !== 'building' && this.mode !== 'practice_build') return;
    const isPractice = this.mode === 'practice_build';

    // Universal Eraser click -> remove hovered trap or gadget
    if (this.buildTool === 'eraser') {
      if (!this.hoveredEraseTarget) {
        this.audio.playError();
        this.onBuildValidityChange?.(false, 'Hover over a placed trap or gadget to erase it.');
        return;
      }
      const target = this.hoveredEraseTarget;
      if (isPractice) {
        if (target.kind === 'trap') {
          this.practiceTraps = this.practiceTraps.filter((t) => t.id !== target.id);
          this.practiceTrapStates.delete(target.id);
          this.removeTrapVisual(target.id);
        } else {
          this.practiceGadgets = this.practiceGadgets.filter((g) => g.id !== target.id);
          this.practiceGadgetStates.delete(target.id);
          this.removeGadgetVisual(target.id);
        }
        this.audio.playEraserPop();
        this.hoveredEraseTarget = null;
        this.onEraserHoverChange?.(null);
      } else {
        this.net
          .eraseItem({ targetKind: target.kind, targetId: target.id })
          .then((res) => {
            if (res.ok) {
              this.audio.playEraserPop();
            } else {
              this.audio.playError();
              this.onBuildValidityChange?.(false, res.reason);
            }
          });
      }
      return;
    }

    // Check if player clicked an owned trap/gadget to select it (for Delete)
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const myId = isPractice ? 'local' : this.net.playerId;
    for (const [id, rig] of this.trapRigs.entries()) {
      const trap = this.trapDataMap.get(id);
      if (!trap || trap.ownerId !== myId) continue;
      const intersects = this.raycaster.intersectObject(rig.root, true);
      if (intersects.length > 0 && intersects[0].distance < 220) {
        this.selectedOwnedTrapId = id;
        this.selectedOwnedGadgetId = null;
        break;
      }
    }

    if (!this.ghostValid) {
      this.audio.playError();
      return;
    }

    const pos = { x: this.ghostPos.x, y: this.ghostPos.y, z: this.ghostPos.z };
    if (this.buildTool === 'gadget') {
      if (isPractice) {
        const check = validateGadgetPlacement({
          gadgetId: this.ghostGadgetId,
          position: pos,
          rotationY: this.ghostRotY,
          track: this.currentTrack,
          existingTraps: this.practiceTraps,
          existingGadgets: this.practiceGadgets,
          settings: this.practiceSettings,
          playerCredits: this.practiceCredits,
          skipCostCheck: true,
        });
        if (!check.valid || !check.segment) {
          this.audio.playError();
          this.onBuildValidityChange?.(false, check.reason);
          return;
        }
        const g: GadgetInstance = {
          id: `pgad_${Date.now()}_${Math.random()}`,
          gadgetId: this.ghostGadgetId,
          ownerId: 'local',
          ownerName: 'You',
          ownerColor: '#38bdf8',
          roundPlaced: 1,
          segmentId: check.segment.id,
          position: { x: pos.x, y: check.resolvedY ?? pos.y, z: pos.z },
          rotationY: this.ghostRotY,
          trackProgress: check.trackProgress ?? 0.5,
          sectionIndex: check.sectionIndex ?? 0,
          phaseOffset: Math.random() * 2,
        };
        this.practiceGadgets.push(g);
        this.practiceGadgetStates.set(g.id, createGadgetRuntimeState(g));
        this.addGadgetVisual(g, true);
        this.audio.playPlaceTrap();
      } else {
        this.net
          .placeGadget({
            gadgetId: this.ghostGadgetId,
            position: pos,
            rotationY: this.ghostRotY,
          })
          .then((res) => {
            if (res.ok) {
              this.audio.playPlaceTrap();
            } else {
              this.audio.playError();
              this.onBuildValidityChange?.(false, res.reason);
            }
          });
      }
      return;
    }

    // Place trap
    if (isPractice) {
      const check = validateTrapPlacement({
        trapId: this.ghostTrapId,
        position: pos,
        rotationY: this.ghostRotY,
        track: this.currentTrack,
        existingTraps: this.practiceTraps,
        existingGadgets: this.practiceGadgets,
        settings: this.practiceSettings,
        playerCredits: this.practiceCredits,
        skipCostCheck: true,
      });
      if (!check.valid || !check.segment) {
        this.audio.playError();
        this.onBuildValidityChange?.(false, check.reason);
        return;
      }
      const t: TrapInstance = {
        id: `ptrap_${Date.now()}_${Math.random()}`,
        trapId: this.ghostTrapId,
        ownerId: 'local',
        ownerName: 'You',
        ownerColor: '#22c55e',
        roundPlaced: 1,
        segmentId: check.segment.id,
        position: { x: pos.x, y: check.resolvedY ?? pos.y, z: pos.z },
        rotationY: this.ghostRotY,
        trackProgress: check.trackProgress ?? 0.5,
        sectionIndex: check.sectionIndex ?? 0,
        phaseOffset: Math.random() * 2,
      };
      this.practiceTraps.push(t);
      this.practiceTrapStates.set(t.id, createTrapRuntimeState(t));
      this.addTrapVisual(t, true);
      this.audio.playPlaceTrap();
    } else {
      this.net
        .placeTrap({
          trapId: this.ghostTrapId,
          position: pos,
          rotationY: this.ghostRotY,
        })
        .then((res) => {
          if (res.ok) {
            this.audio.playPlaceTrap();
          } else {
            this.audio.playError();
            this.onBuildValidityChange?.(false, res.reason);
          }
        });
    }
  }

  deleteSelectedTrap(): void {
    if (this.selectedOwnedGadgetId) {
      if (this.mode === 'practice_build') {
        this.practiceGadgets = this.practiceGadgets.filter((g) => g.id !== this.selectedOwnedGadgetId);
        this.practiceGadgetStates.delete(this.selectedOwnedGadgetId);
        this.removeGadgetVisual(this.selectedOwnedGadgetId);
      } else if (this.mode === 'building') {
        this.net.removeGadget(this.selectedOwnedGadgetId);
      }
      this.selectedOwnedGadgetId = null;
      return;
    }
    if (!this.selectedOwnedTrapId) return;
    if (this.mode === 'practice_build') {
      const idx = this.practiceTraps.findIndex((t) => t.id === this.selectedOwnedTrapId);
      if (idx !== -1) {
        const removed = this.practiceTraps.splice(idx, 1)[0];
        this.removeTrapVisual(removed.id);
      }
    } else if (this.mode === 'building') {
      this.net.removeTrap(this.selectedOwnedTrapId);
    }
    this.selectedOwnedTrapId = null;
  }

  // Sandbox quick utilities
  resetPracticeVehicle(custom?: VehicleCustomization): void {
    if (custom) this.localCustomization = custom;
    if (this.mode !== 'practice_race') {
      this.startPracticeRace(this.currentTrack, this.localCustomization);
      return;
    }
    const ctx = createInitialVehicleContext('local', 0, this.currentTrack, this.localCustomization, {
      maxRespawns: 99,
      turboDurationSec: this.practiceSettings.turboDurationSec,
      turboRemainingSec: this.practiceSettings.turboDurationSec,
      turboBonusKmh: this.practiceSettings.turboSpeedBonusKmh,
    });
    this.localPredCtx = ctx;
    this.practiceCountdown = 0;
    this.sync.reset();
    this.sync.capturePreStep(ctx.state);
    this.sync.capturePostStep(ctx.state);
    this.camCtrl.skipFallCinematic();
    this.camCtrl.snapToTarget(ctx.state.position.x, ctx.state.position.y, ctx.state.position.z, ctx.state.yaw);
  }

  clearPracticeTraps(): void {
    this.practiceTraps = [];
    this.practiceTrapStates.clear();
    this.syncTrapsList([], this.mode === 'practice_build');
  }

  clearPracticeGadgets(): void {
    this.practiceGadgets = [];
    this.practiceGadgetStates.clear();
    this.syncGadgetsList([], this.mode === 'practice_build');
  }

  clearPracticeAll(): void {
    this.clearPracticeTraps();
    this.clearPracticeGadgets();
  }

  // ==================== RACING & PREDICTION ====================

  enterRacingPhase(room: RoomFullState, isCountdown: boolean): void {
    this.roomState = room;
    this.mode = isCountdown ? 'countdown' : 'racing';
    this.input.buildingActive = false;
    this.input.gameplayActive = !isCountdown;
    this.lobbyShowroom.group.visible = false;
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }
    if (this.ghostGadgetRig) {
      this.scene.remove(this.ghostGadgetRig.root);
      this.ghostGadgetRig = null;
    }
    this.clearEraserHighlight();

    this.setTrack(room.track, room.activeWeather);
    this.audio.setMusicPhase(isCountdown ? 'countdown' : 'racing');
    this.syncTrapsList(room.traps, false);
    this.syncGadgetsList(room.gadgets ?? [], false);
    this.gadgetDynMap.clear();
    for (const g of room.gadgets ?? []) {
      this.gadgetDynMap.set(g.id, createGadgetRuntimeState(g));
    }

    // Spawn vehicle rigs for all active racers
    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();
    this.sync.reset();
    this.lastRemoteRespawnCount = 0;
    this.camCtrl.skipFallCinematic();
    this.spectatingTargetId = null;

    let slot = 0;
    for (const p of room.players) {
      if (p.isSpectator) continue;
      const rig = createVehicleMesh(p.customization);
      this.vehicleRigs.set(p.id, rig);
      this.scene.add(rig.root);

      const ctx = createInitialVehicleContext(p.id, slot++, room.track, p.customization, {
        maxRespawns: room.settings.respawnsPerRound,
        spawnProtectionSec: room.settings.spawnProtectionSec,
        playerName: p.name,
        turboDurationSec: room.settings.turboDurationSec,
        turboRemainingSec: room.settings.turboDurationSec,
        turboBonusKmh: room.settings.turboSpeedBonusKmh,
      });
      rig.root.position.set(ctx.state.position.x, ctx.state.position.y, ctx.state.position.z);
      rig.root.rotation.y = ctx.state.yaw;

      if (p.id === this.net.playerId) {
        this.localPredCtx = ctx;
        this.sync.capturePreStep(ctx.state);
        this.sync.capturePostStep(ctx.state);
        this.camCtrl.snapToTarget(ctx.state.position.x, ctx.state.position.y, ctx.state.position.z, ctx.state.yaw);
      }
    }

    const me = room.players.find((p) => p.id === this.net.playerId);
    if (me?.isSpectator || me?.eliminated) {
      this.camCtrl.mode = 'spectator';
      this.pickDefaultSpectatorTarget();
    } else {
      this.camCtrl.mode = 'chase';
    }
    this.audio.startEngine();
  }

  startPracticeRace(
    track: TrackDefinition,
    custom: VehicleCustomization,
    spawnOverride?: { position: Vec3; yaw: number }
  ): void {
    this.localCustomization = custom;
    this.currentTrack = track;
    this.mode = 'practice_race';
    this.input.buildingActive = false;
    this.input.gameplayActive = true;
    this.editorViewport.root.visible = false;
    this.lobbyShowroom.group.visible = false;
    this.nameplates.clear();
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }
    if (this.ghostGadgetRig) {
      this.scene.remove(this.ghostGadgetRig.root);
      this.ghostGadgetRig = null;
    }
    this.clearEraserHighlight();

    this.setTrack(track, this.practiceSettings.weather);
    this.audio.setMusicPhase('racing');
    this.syncTrapsList(this.practiceTraps, false);
    this.practiceTrapStates.clear();
    for (const t of this.practiceTraps) {
      this.practiceTrapStates.set(t.id, createTrapRuntimeState(t));
    }
    this.syncGadgetsList(this.practiceGadgets, false);
    this.practiceGadgetStates.clear();
    for (const g of this.practiceGadgets) {
      this.practiceGadgetStates.set(g.id, createGadgetRuntimeState(g));
    }
    this.practiceBoxes = this.practiceSettings.powerUpsEnabled
      ? track.powerUpSpawns.map((pos, idx) => ({
          id: `pbox_${idx}`,
          position: { ...pos },
          active: true,
          respawnTimer: 0,
        }))
      : [];
    this.practiceTempOils = [];
    this.practiceElapsedMs = 0;
    this.practiceCountdown = 0;

    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();
    this.sync.reset();
    this.lastRemoteRespawnCount = 0;
    this.camCtrl.skipFallCinematic();

    const ctx = createInitialVehicleContext('local', 0, track, custom, {
      maxRespawns: 99,
      turboDurationSec: this.practiceSettings.turboDurationSec,
      turboRemainingSec: this.practiceSettings.turboDurationSec,
      turboBonusKmh: this.practiceSettings.turboSpeedBonusKmh,
    });
    if (spawnOverride) {
      ctx.state.position = {
        x: spawnOverride.position.x,
        y: spawnOverride.position.y + 0.55,
        z: spawnOverride.position.z,
      };
      ctx.state.yaw = spawnOverride.yaw;
      ctx.respawnPos = { ...ctx.state.position };
      ctx.respawnYaw = spawnOverride.yaw;
    }
    this.localPredCtx = ctx;
    this.sync.capturePreStep(ctx.state);
    this.sync.capturePostStep(ctx.state);
    const rig = createVehicleMesh(custom);
    this.vehicleRigs.set('local', rig);
    this.scene.add(rig.root);

    this.camCtrl.mode = 'chase';
    this.camCtrl.snapToTarget(ctx.state.position.x, ctx.state.position.y, ctx.state.position.z, ctx.state.yaw);
    this.audio.startEngine();
  }

  applyServerSnapshot(snap: WorldSnapshot): void {
    this.latestSnapshot = snap;
    for (const dyn of snap.trapStates) {
      this.trapDynMap.set(dyn.id, dyn);
    }
    if (snap.gadgetStates) {
      for (const gd of snap.gadgetStates) {
        this.gadgetDynMap.set(gd.id, gd);
      }
    }

    // Detect local void fall / elimination from authoritative snapshot
    const localSrv = snap.vehicles.find((v) => v.playerId === this.net.playerId);
    if (localSrv) {
      if (localSrv.fallsCount > this.lastRemoteRespawnCount && localSrv.position.y < this.currentTrack.fallLimitY + 3) {
        this.camCtrl.triggerFallCinematic(localSrv.position);
        this.audio.playFallWind();
      }
      this.lastRemoteRespawnCount = localSrv.fallsCount;
      if (localSrv.eliminated && this.camCtrl.mode !== 'spectator') {
        this.camCtrl.mode = 'spectator';
        this.input.gameplayActive = false;
        this.audio.playEliminated();
        this.pickDefaultSpectatorTarget();
      }
    }

    const s = this.roomState?.settings;
    const effWeather =
      this.roomState && snap
        ? resolveWeatherPhysics(
            this.roomState.activeWeather ?? s?.weather ?? 'sunny',
            s?.weatherPhysicsEnabled ?? true
          )
        : { tractionMul: 1.0, brakeMul: 1.0 };
    this.sync.ingestSnapshot(
      snap,
      this.net.playerId,
      this.localPredCtx,
      this.currentTrack,
      {
        nitroStrength: s?.nitroStrength ?? 1.0,
        nitroEnabled: s?.nitroEnabled ?? true,
        maxSpeedKmh: s?.maxSpeedKmh ?? 80,
        turboSpeedBonusKmh: s?.turboSpeedBonusKmh ?? 20,
        turboDurationSec: s?.turboDurationSec ?? 3,
        turboRechargeEnabled: s?.turboRechargeEnabled ?? false,
        maxBoostedSpeedKmh: s?.maxBoostedSpeedKmh ?? 100,
        weatherTractionMul: this.roomState?.weatherTractionMul ?? effWeather.tractionMul,
        weatherBrakeMul: this.roomState?.weatherBrakeMul ?? effWeather.brakeMul,
        jumpForce: s?.jumpForce ?? 9.2,
        jumpCooldownSec: s?.jumpCooldownSec ?? 0.85,
        respawnPenaltySec: s?.respawnPenaltySec ?? 1.4,
        spawnProtectionSec: s?.spawnProtectionSec ?? 1.2,
        raceElapsedMs: this.totalTimeSec * 1000,
        gadgets: this.roomState?.gadgets,
        gadgetStates: this.gadgetDynMap,
      },
      (pos) => {
        this.particles.emitRingBurst(pos, '#f8fafc', 8, 4.2, 0.45);
      }
    );
  }

  setSpectatorMode(m: SpectatorMode): void {
    this.camCtrl.mode = 'spectator';
    this.camCtrl.setSpectatorMode(m, this.currentTrack);
  }

  cycleSpectatorTarget(dir = 1): void {
    const targets = this.getSpectatorTargets();
    if (targets.length === 0) return;
    const idx = targets.findIndex((t) => t.id === this.spectatingTargetId);
    const nextIdx = (idx + dir + targets.length) % targets.length;
    this.spectatingTargetId = targets[nextIdx].id;
  }

  selectSpectatorTarget(playerId: string): void {
    this.spectatingTargetId = playerId;
  }

  private pickDefaultSpectatorTarget(): void {
    const targets = this.getSpectatorTargets();
    const alive = targets.find((t) => !t.eliminated && !t.finished) ?? targets[0];
    this.spectatingTargetId = alive?.id ?? null;
  }

  private getSpectatorTargets(): Array<{
    id: string;
    name: string;
    eliminated?: boolean;
    finished?: boolean;
  }> {
    if (!this.roomState) return [];
    const vehMap = new Map((this.latestSnapshot?.vehicles ?? []).map((v) => [v.playerId, v]));
    return this.roomState.players
      .filter((p) => !p.isSpectator && p.id !== this.net.playerId)
      .map((p) => {
        const v = vehMap.get(p.id);
        return {
          id: p.id,
          name: p.name,
          eliminated: v?.eliminated ?? p.eliminated,
          finished: v?.finished,
        };
      });
  }

  skipFallCinematic(): void {
    this.camCtrl.skipFallCinematic();
    this.net.socket.emit('race:skipFall');
  }

  enterPodiumScene(results: MatchResultData, room: RoomFullState): void {
    this.mode = 'podium';
    this.input.gameplayActive = false;
    this.input.buildingActive = false;
    this.lobbyShowroom.group.visible = false;
    this.audio.stopEngine();
    this.audio.setMusicPhase('victory');
    this.clearRaceEntities();
    this.trackRenderer.clear();
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.podiumNametags = [];

    this.applyWeatherState('sunny', 0.5, false);

    const heights = [2.6, 1.7, 1.1];
    const xOffsets = [0, -4.6, 4.6];
    const colors = ['#fbbf24', '#cbd5e1', '#d97706'];

    results.standings.slice(0, 3).forEach((st, idx) => {
      const ped = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, heights[idx], 4.2),
        new THREE.MeshStandardMaterial({ color: colors[idx], roughness: 0.35 })
      );
      ped.position.set(xOffsets[idx], heights[idx] * 0.5, 0);
      this.podiumGroup.add(ped);

      const player = room.players.find((p) => p.id === st.playerId);
      const rig = createVehicleMesh(player?.customization ?? this.localCustomization);
      rig.root.position.set(xOffsets[idx], heights[idx] + 0.1, 0);
      rig.root.rotation.y = 0.25 * (idx === 1 ? 1 : idx === 2 ? -1 : 0);
      syncVehicleLights(rig, LIGHT_HEADLIGHTS, this.totalTimeSec, false, false);
      this.podiumGroup.add(rig.root);
      this.podiumNametags.push({
        id: st.playerId,
        name: st.playerName,
        position: { x: xOffsets[idx], y: heights[idx] + 0.1, z: 0 },
        color: player?.avatarColor ?? player?.customization.primaryColor ?? colors[idx],
        isLocal: st.playerId === this.net.playerId,
      });
    });

    this.particles.emitConfettiBurst({ x: 0, y: 5, z: 0 });
    this.camCtrl.mode = 'podium';
  }

  private clearRaceEntities(): void {
    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();
    this.sync.reset();
    for (const r of this.trapRigs.values()) this.scene.remove(r.root);
    this.trapRigs.clear();
    this.trapDataMap.clear();
    for (const r of this.gadgetRigs.values()) this.scene.remove(r.root);
    this.gadgetRigs.clear();
    this.gadgetDataMap.clear();
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }
    if (this.ghostGadgetRig) {
      this.scene.remove(this.ghostGadgetRig.root);
      this.ghostGadgetRig = null;
    }
    this.clearEraserHighlight();
    this.particles.clear();
    this.nameplates.clear();
    this.lastLifeStateMap.clear();
    this.localPredCtx = null;
  }

  getPhysicsOverrides(): Partial<VehiclePhysicsConfig> {
    return this.localPhysicsOverrides;
  }

  setPhysicsOverride(key: keyof VehiclePhysicsConfig, value: number): void {
    (this.localPhysicsOverrides as Record<string, unknown>)[key] = value;
  }

  resetPhysicsOverrides(): void {
    this.localPhysicsOverrides = {};
  }

  getVehiclePosition(playerId: string): { x: number; y: number; z: number } | undefined {
    const r = this.vehicleRigs.get(playerId);
    if (!r) return undefined;
    return { x: r.root.position.x, y: r.root.position.y, z: r.root.position.z };
  }

  // ==================== MAIN ANIMATION LOOP ====================

  private startLoop(): void {
    const tick = (now: number) => {
      requestAnimationFrame(tick);
      const rawMs = Math.max(0.1, now - this.lastFrameTime);
      const dt = Math.min(0.05, rawMs / 1000);
      this.lastFrameTime = now;
      this.totalTimeSec += dt;

      // Track rolling frame-time distribution for live F3 telemetry
      this.lastFrameDurationMs = rawMs;
      const instFps = 1000 / Math.max(1, rawMs);
      this.fpsSmoothed = lerp(this.fpsSmoothed, instFps, 0.08);
      this.frameTimesMs.push(rawMs);
      if (this.frameTimesMs.length > 90) this.frameTimesMs.shift();
      if (this.frameTimesMs.length >= 10) {
        const sorted = [...this.frameTimesMs].sort((a, b) => a - b);
        this.p95FrameTimeMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      }

      this.stepFrame(dt);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }

  private stepFrame(dt: number): void {
    this.skyEnv.update(this.totalTimeSec, this.camera.position);

    if (this.mode === 'menu' || this.mode === 'garage') {
      if (this.showcaseRig) {
        this.showcaseRig.root.rotation.y = this.totalTimeSec * 0.25;
        this.showcaseRig.bodyGroup.position.y = Math.sin(this.totalTimeSec * 4.5) * 0.015;
        if (this.showcaseRig.propeller) this.showcaseRig.propeller.rotation.y += dt * 8;
        this.showcaseRig.flagInstance = attachOrUpdateVehicleFlag(
          this.showcaseRig.flagAnchor,
          this.showcaseRig.flagInstance,
          this.localCustomization.modelId,
          this.localCustomization.flag,
          true
        );
        this.showcaseRig.flagInstance?.update({
          dt,
          timeSec: this.totalTimeSec,
          speed: 8,
          yawDelta: 0.25 * dt,
          isBoosting: false,
          isGrounded: true,
          isBraking: false,
          distanceToCam: 6,
          windStrength: 1.4,
        });
      }
      this.camCtrl.update(this.camera, dt, this.totalTimeSec);
      return;
    }

    if (this.mode === 'podium') {
      if (Math.random() < dt * 2.2) {
        this.particles.emitConfettiBurst({
          x: (Math.random() - 0.5) * 9,
          y: 5.5,
          z: (Math.random() - 0.5) * 4,
        });
      }
      this.particles.update(dt);
      this.camCtrl.update(this.camera, dt, this.totalTimeSec);
      this.nameplates.update(this.podiumNametags, this.camera);
      return;
    }

    const visualDt = dt * this.camCtrl.getVisualTimeScale();
    this.trackRenderer.update(
      this.totalTimeSec,
      this.mode === 'practice_race' ? this.practiceBoxes : this.latestSnapshot?.powerUpBoxes
    );
    this.particles.update(visualDt);

    // Drafting & Building mode raycast ghost preview
    if (this.mode === 'drafting') {
      this.camCtrl.update(this.camera, dt, this.totalTimeSec);
      return;
    }

    if (this.mode === 'map_editor') {
      const f =
        (this.input.isKeyHeld('KeyW') || this.input.isKeyHeld('ArrowUp') ? 1 : 0) -
        (this.input.isKeyHeld('KeyS') || this.input.isKeyHeld('ArrowDown') ? 1 : 0);
      const r =
        (this.input.isKeyHeld('KeyD') || this.input.isKeyHeld('ArrowRight') ? 1 : 0) -
        (this.input.isKeyHeld('KeyA') || this.input.isKeyHeld('ArrowLeft') ? 1 : 0);
      const u =
        (this.input.isKeyHeld('Space') || this.input.isKeyHeld('KeyE') ? 1 : 0) -
        (this.input.isKeyHeld('KeyQ') || this.input.isKeyHeld('KeyC') ? 1 : 0);
      const sprint = this.input.isKeyHeld('ShiftLeft') || this.input.isKeyHeld('ShiftRight');
      this.camCtrl.moveBuildingCamera(r, u, f, sprint, dt);
      this.weatherSystem.update(dt, this.camera.position, this.totalTimeSec);
      this.camCtrl.update(this.camera, dt, this.totalTimeSec);
      return;
    }

    if (this.mode === 'building' || this.mode === 'practice_build') {
      const rotSpeed = this.input.sampleBuildRotateSpeed();
      if (rotSpeed !== 0) {
        this.setGhostRotationRad(this.ghostRotY + rotSpeed * 1.9 * dt);
      }
      this.updateBuildingGhost(dt);
      this.weatherSystem.update(dt, this.camera.position, this.totalTimeSec);
      for (const [id, rig] of this.trapRigs.entries()) {
        const t = this.trapDataMap.get(id);
        if (t) {
          updateTrapVisualAnimation(
            rig,
            t.trapId,
            undefined,
            this.totalTimeSec,
            rig.root.position,
            rig.root.rotation.y
          );
        }
      }
      for (const [id, rig] of this.gadgetRigs.entries()) {
        const g = this.gadgetDataMap.get(id);
        if (g) {
          updateGadgetVisualAnimation(rig, g.gadgetId, undefined, this.totalTimeSec, rig.root.position);
        }
      }
      this.camCtrl.update(this.camera, dt, this.totalTimeSec);
      return;
    }

    // Lobby mode (Interactive 3D Showroom)
    if (this.mode === 'lobby') {
      this.lobbyShowroom.update(dt, this.totalTimeSec, this.camera, this.quality);
      this.nameplates.update(this.lobbyShowroom.getNametagTargets(this.net.playerId), this.camera);
      this.weatherSystem.update(dt, this.camera.position, this.totalTimeSec);
      return;
    }

    // Free spectator flight WASD + Space/Ctrl + Shift
    if (this.camCtrl.mode === 'spectator' && this.camCtrl.spectatorMode === 'spec_free') {
      const f = (this.input.isKeyHeld('KeyW') || this.input.isKeyHeld('ArrowUp') ? 1 : 0) -
        (this.input.isKeyHeld('KeyS') || this.input.isKeyHeld('ArrowDown') ? 1 : 0);
      const r = (this.input.isKeyHeld('KeyD') || this.input.isKeyHeld('ArrowRight') ? 1 : 0) -
        (this.input.isKeyHeld('KeyA') || this.input.isKeyHeld('ArrowLeft') ? 1 : 0);
      const u = (this.input.isKeyHeld('Space') ? 1 : 0) -
        (this.input.isKeyHeld('ControlLeft') || this.input.isKeyHeld('KeyC') ? 1 : 0);
      const sprint = this.input.isKeyHeld('ShiftLeft') || this.input.isKeyHeld('ShiftRight');
      this.camCtrl.moveFreeSpectator(r, u, f, sprint, dt);
    }

    // Racing / Countdown / Practice Race
    const isPractice = this.mode === 'practice_race';
    this.simAccumulator += dt;
    let physicsStepsThisFrame = 0;
    const tPhysStart = performance.now();
    const s = this.roomState?.settings;
    while (this.simAccumulator >= FIXED_DT && physicsStepsThisFrame < 4) {
      this.simAccumulator -= FIXED_DT;
      physicsStepsThisFrame += 1;

      if (isPractice && this.localPredCtx) {
        this.sync.capturePreStep(this.localPredCtx.state);
        this.stepPracticeTick();
        this.sync.capturePostStep(this.localPredCtx.state);
      } else if (this.mode === 'racing' && this.localPredCtx && !this.localPredCtx.state.eliminated) {
        this.sync.capturePreStep(this.localPredCtx.state);
        const input = this.input.sampleRaceInput();
        this.sync.recordPendingInput(input);
        this.net.sendInput(input);
        const effWeather = resolveWeatherPhysics(
          this.roomState?.activeWeather ?? s?.weather ?? 'sunny',
          s?.weatherPhysicsEnabled ?? true
        );
        stepVehiclePhysics(this.localPredCtx, input, this.currentTrack, {
          dt: FIXED_DT,
          nitroStrength: s?.nitroStrength ?? 1.0,
          nitroEnabled: s?.nitroEnabled ?? true,
          maxSpeedKmh: s?.maxSpeedKmh ?? 80,
          turboSpeedBonusKmh: s?.turboSpeedBonusKmh ?? 20,
          turboDurationSec: s?.turboDurationSec ?? 3,
          turboRechargeEnabled: s?.turboRechargeEnabled ?? false,
          maxBoostedSpeedKmh: s?.maxBoostedSpeedKmh ?? 100,
          weatherTractionMul: this.roomState?.weatherTractionMul ?? effWeather.tractionMul,
          weatherBrakeMul: this.roomState?.weatherBrakeMul ?? effWeather.brakeMul,
          jumpForce: s?.jumpForce ?? 9.2,
          jumpCooldownSec: s?.jumpCooldownSec ?? 0.85,
          respawnPenaltySec: s?.respawnPenaltySec ?? 1.4,
          spawnProtectionSec: s?.spawnProtectionSec ?? 1.2,
          raceElapsedMs: this.totalTimeSec * 1000,
          allowControl: true,
          gadgets: this.roomState?.gadgets,
          gadgetStates: this.gadgetDynMap,
        });
        this.emitVehicleEventsFeedback(this.localPredCtx);
        this.sync.capturePostStep(this.localPredCtx.state);
      }
    }
    if (physicsStepsThisFrame > 0) {
      this.physicsSimMs = lerp(this.physicsSimMs, performance.now() - tPhysStart, 0.2);
    }

    this.sync.decayVisualCorrection(dt);
    this.destructionFx.update(visualDt);
    this.weatherSystem.update(dt, this.camera.position, this.totalTimeSec);
    const alpha = clamp(this.simAccumulator / FIXED_DT, 0, 1);

    // Update all trap & gadget animations
    for (const [id, rig] of this.trapRigs.entries()) {
      const t = this.trapDataMap.get(id);
      if (!t) continue;
      const dyn = isPractice ? this.practiceTrapStates.get(id) : this.trapDynMap.get(id);
      updateTrapVisualAnimation(rig, t.trapId, dyn, this.totalTimeSec, rig.root.position, rig.root.rotation.y);
    }
    for (const [id, rig] of this.gadgetRigs.entries()) {
      const g = this.gadgetDataMap.get(id);
      if (!g) continue;
      const dyn = isPractice ? this.practiceGadgetStates.get(id) : this.gadgetDynMap.get(id);
      updateGadgetVisualAnimation(rig, g.gadgetId, dyn, this.totalTimeSec, rig.root.position);
    }

    // Sync local interpolated vehicle rig + buffered remote rigs BEFORE updating camera!
    let camTarget:
      | {
          x: number;
          y: number;
          z: number;
          yaw: number;
          speed: number;
          isBoosting: boolean;
          isDrifting: boolean;
          driftAngle: number;
          steerAngle: number;
          isGrounded: boolean;
          track: TrackDefinition;
        }
      | undefined;

    let renderLocalState: VehicleNetState | null = null;
    if (this.localPredCtx) {
      const localId = isPractice ? 'local' : this.net.playerId ?? '';
      renderLocalState = this.sync.getInterpolatedLocalState(
        this.localPredCtx.state,
        alpha,
        this.renderLocalScratch ?? undefined
      );
      this.renderLocalScratch = renderLocalState;

      const rig = this.vehicleRigs.get(localId);
      const localName = isPractice
        ? this.localDisplayName
        : this.roomState?.players.find((p) => p.id === this.net.playerId)?.name ?? this.localDisplayName;
      if (rig) {
        this.applyStateToRig(rig, renderLocalState, this.localCustomization, dt, localName);
      }

      camTarget = {
        x: renderLocalState.position.x,
        y: renderLocalState.position.y,
        z: renderLocalState.position.z,
        yaw: renderLocalState.yaw,
        speed: renderLocalState.speed,
        isBoosting: renderLocalState.isBoosting,
        isDrifting: renderLocalState.isDrifting,
        driftAngle: renderLocalState.driftAngle,
        steerAngle: renderLocalState.steerAngle,
        isGrounded: renderLocalState.isGrounded,
        track: this.currentTrack,
      };
      // Smoothly move shadow frustum with interpolated player for flicker-free shadows
      this.sunLight.position.set(
        renderLocalState.position.x + 36,
        renderLocalState.position.y + 68,
        renderLocalState.position.z + 30
      );
      this.sunLight.target.position.set(
        renderLocalState.position.x,
        renderLocalState.position.y,
        renderLocalState.position.z
      );
      this.audio.updateEngineTelemetry({
        active: this.mode === 'racing' || isPractice,
        modelId: this.localCustomization.modelId,
        rpm: renderLocalState.rpm,
        throttle: renderLocalState.throttle,
        brake: renderLocalState.brake,
        speed: renderLocalState.speed,
        isGrounded: renderLocalState.isGrounded,
        isDrifting: renderLocalState.isDrifting,
        isBoosting: renderLocalState.isBoosting,
        tireSlip: renderLocalState.tireSlip,
        surfaceType: renderLocalState.surfaceType,
      });
    }

    // Remote vehicles via timestamped snapshot ring buffer interpolation
    const sampledRemotes = this.sync.sampleRemoteStates(this.remoteSampledMap);
    this.remoteEnginesScratch.length = 0;
    for (const [pid, st] of sampledRemotes.entries()) {
      const rig = this.vehicleRigs.get(pid);
      const player = this.roomState?.players.find((p) => p.id === pid);
      if (rig && player) {
        this.applyStateToRig(rig, st, player.customization, visualDt, player.name);
        this.remoteEnginesScratch.push({
          playerId: pid,
          state: st,
          modelId: player.customization.modelId,
        });
      }
    }

    // If spectating, override camTarget with followed racer!
    if (this.camCtrl.mode === 'spectator' && this.spectatingTargetId) {
      const specSt = sampledRemotes.get(this.spectatingTargetId);
      if (specSt) {
        camTarget = {
          x: specSt.position.x,
          y: specSt.position.y,
          z: specSt.position.z,
          yaw: specSt.yaw,
          speed: specSt.speed,
          isBoosting: specSt.isBoosting,
          isDrifting: specSt.isDrifting,
          driftAngle: specSt.driftAngle,
          steerAngle: specSt.steerAngle,
          isGrounded: specSt.isGrounded,
          track: this.currentTrack,
        };
      }
    }

    // Update camera AFTER interpolated vehicle transforms, then update 3D audio listener
    this.camCtrl.rearViewActive = this.input.isRearViewActive();
    this.camCtrl.update(this.camera, dt, this.totalTimeSec, camTarget);

    // Floating Cartoon Nametags (username-only, raycast obstacle occlusion & distance fade)
    const nametagTargets: NametagTarget[] = [];
    if (renderLocalState && !renderLocalState.eliminated && renderLocalState.respawnTimer <= 0) {
      const localId = isPractice ? 'local' : this.net.playerId ?? 'local';
      const localPlayer = !isPractice
        ? this.roomState?.players.find((p) => p.id === this.net.playerId)
        : undefined;
      nametagTargets.push({
        id: localId,
        name: localPlayer?.name ?? this.localDisplayName,
        position: renderLocalState.position,
        color: localPlayer?.avatarColor ?? this.localCustomization.primaryColor ?? '#38bdf8',
        isLocal: true,
      });
    }
    for (const [pid, st] of sampledRemotes.entries()) {
      if (st.eliminated || st.respawnTimer > 0) continue;
      const player = this.roomState?.players.find((p) => p.id === pid);
      if (!player) continue;
      nametagTargets.push({
        id: pid,
        name: player.name,
        position: st.position,
        color: player.avatarColor ?? player.customization.primaryColor ?? '#fb7185',
        isLocal: false,
      });
    }
    this.nameplates.update(nametagTargets, this.camera, this.trackRenderer.group.children);
    this.camera.getWorldDirection(this.scratchCamFwd);
    this.scratchCamUp.copy(this.camera.up);
    this.audio.updateListener(this.camera.position, this.scratchCamFwd, this.scratchCamUp);
    this.audio.updateRemoteEngines(this.remoteEnginesScratch, this.camera.position);

    const activeMaxSpeedKmh = isPractice
      ? this.practiceSettings.maxSpeedKmh
      : this.roomState?.settings.maxSpeedKmh ?? 80;

    // Update optional F3 debug visualizers & telemetry readout
    const debugTraps = (isPractice ? this.practiceTraps : this.roomState?.traps ?? []).map((trap) => ({
      trap,
      dyn: isPractice ? this.practiceTrapStates.get(trap.id) : this.trapDynMap.get(trap.id),
    }));
    const debugGadgets = (isPractice ? this.practiceGadgets : this.roomState?.gadgets ?? []).map((gadget) => ({
      gadget,
      dyn: isPractice ? this.practiceGadgetStates.get(gadget.id) : this.gadgetDynMap.get(gadget.id),
    }));
    this.debugRenderer.update(this.localPredCtx, this.currentTrack, debugTraps, debugGadgets);
    if (this.onDebugTick) {
      const netTel = this.sync.getTelemetry();
      this.onDebugTick({
        fps: this.fpsSmoothed,
        frameTimeMs: this.lastFrameDurationMs,
        p95FrameTimeMs: this.p95FrameTimeMs,
        physicsTickHz: 60,
        physicsSimMs: this.physicsSimMs,
        serverTickHz: isPractice ? 60 : netTel.serverTickHz,
        pingMs: isPractice ? 0 : this.net.pingMs,
        snapshotHz: isPractice ? 60 : netTel.snapshotHz,
        predictionError: isPractice ? 0 : netTel.predictionError,
        vehicle: renderLocalState ?? this.localPredCtx?.state ?? null,
        mapName: this.currentTrack.name,
        routeLengthMeters: this.currentTrack.routeLengthMeters,
        round: this.roomState?.round ?? 1,
        totalRounds: this.roomState?.totalRounds ?? 1,
        activePlayers: isPractice ? 1 : this.vehicleRigs.size,
        activeTraps: isPractice ? this.practiceTraps.length : this.roomState?.traps.length ?? 0,
        activeGadgets: isPractice ? this.practiceGadgets.length : this.roomState?.gadgets?.length ?? 0,
        maxSpeedKmh: activeMaxSpeedKmh,
        cameraZoom: this.camCtrl.getZoomScale(),
        spectatorMode: this.camCtrl.mode === 'spectator' ? this.camCtrl.spectatorMode : 'off',
      });
    }

    // Nearby trap warning for HUD
    let nearbyWarn: string | null = null;
    if (this.localPredCtx) {
      const p = this.localPredCtx.state.position;
      const trapsList = isPractice ? this.practiceTraps : this.roomState?.traps ?? [];
      for (const tr of trapsList) {
        const d = Math.hypot(tr.position.x - p.x, tr.position.z - p.z);
        if (d < 16 && Math.abs(tr.position.y - p.y) < 4) {
          nearbyWarn = TRAP_REGISTRY[tr.trapId]?.name ?? null;
          break;
        }
      }
    }

    const specTargets = this.getSpectatorTargets();
    const currentSpecName = specTargets.find((t) => t.id === this.spectatingTargetId)?.name ?? null;

    this.onHudTick?.({
      localVehicle: renderLocalState ?? this.localPredCtx?.state ?? null,
      totalPlayers: isPractice ? 1 : this.vehicleRigs.size,
      timeLeftSec: isPractice
        ? Math.floor(this.practiceElapsedMs / 1000)
        : this.latestSnapshot?.phaseTimeLeftSec ?? 0,
      postFinishSec: this.latestSnapshot?.postFinishTimeLeftSec ?? 0,
      postFinishActive: Boolean(this.latestSnapshot?.postFinishActive),
      nearbyTrapWarning: nearbyWarn,
      isSpectating: this.camCtrl.mode === 'spectator',
      spectatorMode: this.camCtrl.spectatorMode,
      spectatingTargetName: currentSpecName,
      spectatorTargets: specTargets,
      fallCinematicActive: this.camCtrl.fallCinematicActive,
      maxSpeedKmh: activeMaxSpeedKmh,
    });
  }

  private stepPracticeTick(): void {
    if (!this.localPredCtx) return;
    this.practiceElapsedMs += FIXED_DT * 1000;
    const input = this.input.sampleRaceInput();

    if (this.practiceSettings.powerUpsEnabled) {
      if (input.usePowerUp && this.localPredCtx.state.activePowerUp) {
        activateVehiclePowerUp(this.localPredCtx, [this.localPredCtx], (pos, ownerId) => {
          this.practiceTempOils.push({ id: `oil_${Date.now()}`, position: pos, ownerId, ttl: 8 });
        });
      }

      for (const box of this.practiceBoxes) {
        if (!box.active) {
          box.respawnTimer -= FIXED_DT;
          if (box.respawnTimer <= 0) box.active = true;
        } else if (
          !this.localPredCtx.state.activePowerUp &&
          Math.hypot(
            this.localPredCtx.state.position.x - box.position.x,
            this.localPredCtx.state.position.y - box.position.y,
            this.localPredCtx.state.position.z - box.position.z
          ) < 2.6
        ) {
          box.active = false;
          box.respawnTimer = 7;
          this.localPredCtx.state.activePowerUp =
            ALL_POWERUP_IDS[Math.floor(Math.random() * ALL_POWERUP_IDS.length)];
        }
      }
    }

    const jammed = new Set<string>();
    const gHits = stepGadgetsAndApplyEffects({
      gadgets: this.practiceGadgets,
      gadgetStates: this.practiceGadgetStates,
      vehicles: [this.localPredCtx],
      track: this.currentTrack,
      dt: FIXED_DT,
      turboRechargeEnabled: this.practiceSettings.turboRechargeEnabled,
      jammedTrapIdsOut: jammed,
      activeTrapPositions: this.practiceTraps.map((t) => ({ id: t.id, position: t.position })),
    });
    for (const gh of gHits) {
      this.audio.playGadgetBoost();
      this.particles.emit(gh.position, '#38bdf8', 10, 8, 0.75, 0.55);
      this.particles.spawnComicPopup(gh.position, gh.word, this.camera, '#38bdf8');
    }

    const hits = stepTrapsAndResolveHits({
      traps: this.practiceTraps,
      trapStates: this.practiceTrapStates,
      vehicles: [this.localPredCtx],
      track: this.currentTrack,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      tempOils: this.practiceTempOils,
      jammedTrapIds: jammed,
      elapsedMs: this.practiceElapsedMs,
      respawnPenaltySec: this.practiceSettings.respawnPenaltySec,
      unlimitedRespawns: true,
    });

    for (const h of hits) {
      this.audio.playTrapHit(h.hitWord);
      this.particles.emit(h.position, h.destroyed ? '#ef4444' : '#fbbf24', 10, 9, 0.85, 0.65);
      this.particles.spawnComicPopup(h.position, h.hitWord, this.camera, h.destroyed ? '#ef4444' : '#fbbf24');
      this.camCtrl.triggerShake(h.destroyed ? 0.65 : 0.45, 0.25);
    }

    const effWeather = resolveWeatherPhysics(
      this.activeWeather,
      this.practiceSettings.weatherPhysicsEnabled
    );
    stepVehiclePhysics(this.localPredCtx, input, this.currentTrack, {
      dt: FIXED_DT,
      nitroStrength: this.practiceSettings.nitroStrength,
      nitroEnabled: this.practiceSettings.nitroEnabled,
      maxSpeedKmh: this.practiceSettings.maxSpeedKmh,
      turboSpeedBonusKmh: this.practiceSettings.turboSpeedBonusKmh,
      turboDurationSec: this.practiceSettings.turboDurationSec,
      turboRechargeEnabled: this.practiceSettings.turboRechargeEnabled,
      maxBoostedSpeedKmh: this.practiceSettings.maxBoostedSpeedKmh,
      weatherTractionMul: effWeather.tractionMul,
      weatherBrakeMul: effWeather.brakeMul,
      jumpForce: this.practiceSettings.jumpForce,
      jumpCooldownSec: this.practiceSettings.jumpCooldownSec,
      respawnPenaltySec: this.practiceSettings.respawnPenaltySec,
      unlimitedRespawns: true,
      raceElapsedMs: this.practiceElapsedMs,
      allowControl: true,
      gadgets: this.practiceGadgets,
      gadgetStates: this.practiceGadgetStates,
      physicsOverrides: this.localPhysicsOverrides,
    });

    this.emitVehicleEventsFeedback(this.localPredCtx);
    if (this.localPredCtx.state.finished && this.practiceCountdown === 0) {
      this.practiceCountdown = 1;
      this.particles.emitConfettiBurst(this.localPredCtx.state.position);
      this.onPracticeFinish?.(this.localPredCtx.state.finishTimeMs);
    }
  }

  private emitVehicleEventsFeedback(ctx: VehicleSimContext): void {
    for (const ev of ctx.events) {
      if (ev.type === 'jump') {
        this.audio.playJump();
        this.particles.emitRingBurst(ctx.state.position, '#f8fafc', 10, 4.6, 0.45);
      } else if (ev.type === 'checkpoint') {
        this.audio.playCheckpoint();
        this.particles.emitRingBurst(ctx.state.position, '#38bdf8', 12, 7.5, 0.6);
      } else if (ev.type === 'finish') {
        this.audio.playFinish();
        this.particles.emitConfettiBurst(ctx.state.position);
      } else if (ev.type === 'landed') {
        this.audio.playLand(ev.intensity);
        this.particles.emitRingBurst(ctx.state.position, '#f1f5f9', 8, 4.2, 0.42);
        if (ev.stunt) {
          this.particles.spawnComicPopup(ctx.state.position, 'STUNT +5!', this.camera, '#38bdf8');
        }
      } else if (ev.type === 'nearmiss') {
        this.particles.spawnComicPopup(ctx.state.position, 'CLOSE +2!', this.camera, '#69f0ae');
      } else if (ev.type === 'collision') {
        this.audio.playCollision(ev.intensity);
        this.camCtrl.triggerShake(0.24 * ev.intensity, 0.16);
      } else if (ev.type === 'gear_shift') {
        this.audio.playGearShift(ev.upshift);
      } else if (ev.type === 'exhaust_pop') {
        this.audio.playExhaustPop(ev.intensity);
      } else if (ev.type === 'suspension_thump') {
        this.audio.playSuspensionThump(ev.intensity);
      } else if (ev.type === 'barrier_hit') {
        this.audio.playCollision(ev.intensity);
        this.camCtrl.triggerShake(0.2 * ev.intensity, 0.14);
      } else if (ev.type === 'shield_block') {
        this.audio.playShieldBlock();
        this.particles.emitRingBurst(ctx.state.position, '#38bdf8', 14, 6.2, 0.55);
        this.particles.spawnComicPopup(ctx.state.position, 'SHIELDED!', this.camera, '#38bdf8');
      } else if (ev.type === 'fall') {
        if (this.mode === 'practice_race') {
          this.camCtrl.triggerFallCinematic(ctx.state.position);
          this.audio.playFallWind();
        }
      }
    }
  }

  private applyStateToRig(
    rig: VehicleRig,
    st: VehicleNetState,
    custom: VehicleCustomization,
    dt: number,
    playerName: string
  ): void {
    const isLocalRig = st.playerId === 'local' || st.playerId === this.net.playerId;
    const prevLife = this.lastLifeStateMap.get(st.playerId);
    const currLife = st.lifeState ?? (st.respawnTimer > 0 ? 'respawning' : 'active');
    if (prevLife !== 'destroyed' && currLife === 'destroyed') {
      this.destructionFx.trigger(st.position, custom.primaryColor, custom.secondaryColor);
      this.audio.playDestruction();
      if (isLocalRig) {
        this.camCtrl.triggerShake(0.55, 0.3);
      }
    }
    this.lastLifeStateMap.set(st.playerId, currLife);

    rig.root.position.set(st.position.x, st.position.y, st.position.z);
    // Smooth quaternion orientation instead of raw Euler snapping
    this.scratchEuler.set(0, st.yaw, 0, 'YXZ');
    this.scratchQuatCurr.setFromEuler(this.scratchEuler);
    this.scratchQuatPrev.copy(rig.root.quaternion);
    this.scratchQuatOut.copy(this.scratchQuatPrev).slerp(this.scratchQuatCurr, clamp(1 - Math.exp(-26 * dt), 0, 1));
    rig.root.quaternion.copy(this.scratchQuatOut);

    rig.bodyGroup.rotation.x = st.pitch - (st.isBoosting ? 0.04 : 0);
    rig.bodyGroup.rotation.z = st.roll;

    const scale =
      st.activePowerUpEffect === 'giant'
        ? 1.45
        : st.activePowerUpEffect === 'shrink'
        ? 0.62
        : 1.0;
    const squashY = st.squashTimer > 0 ? 0.35 : 1.0;
    const jumpStretch = st.jumpAnimTimer > 0 ? 1 + Math.sin((st.jumpAnimTimer / 0.25) * Math.PI) * 0.16 : 1.0;
    const landSquash = st.landAnimTimer > 0 ? 1 - Math.sin((st.landAnimTimer / 0.22) * Math.PI) * 0.22 : 1.0;
    const idlePurr = st.isGrounded && st.speed < 2 ? Math.sin(this.totalTimeSec * 12) * 0.012 : 0;
    rig.root.scale.set(scale, scale * squashY * jumpStretch * landSquash, scale);
    rig.bodyGroup.position.y = (st.landAnimTimer > 0 ? -0.09 : 0) + idlePurr;
    rig.root.visible = st.respawnTimer <= 0 && currLife !== 'destroyed' && !st.eliminated;

    rig.shieldMesh.visible = st.activePowerUpEffect === 'shield';
    if (rig.propeller) rig.propeller.rotation.y += dt * (4 + st.speed * 0.4);
    if (rig.sirenLight) rig.sirenLight.rotation.y += dt * 10;

    for (const p of rig.frontSteerPivots) p.rotation.y = -st.steerAngle;
    for (const w of rig.wheels) w.rotation.x = st.wheelSpin;
    // Independent visual wheel suspension travel from physical compression [0..1]
    if (st.wheelCompression && rig.wheelMounts) {
      for (let i = 0; i < rig.wheelMounts.length; i++) {
        const restY = rig.wheelRestY[i] ?? 0.24;
        const comp = st.wheelCompression[i] ?? 0.3;
        rig.wheelMounts[i].position.y = restY + (comp - 0.3) * 0.24;
      }
    }

    // Headlights / Brake / Reverse / Signals
    const weatherLights =
      this.activeWeather === 'night' || this.activeWeather === 'foggy' ? LIGHT_HEADLIGHTS : 0;
    syncVehicleLights(
      rig,
      (st.lightFlags ?? 0) | weatherLights,
      this.totalTimeSec,
      isLocalRig,
      this.dynamicLightingEnabled
    );
    void playerName;

    for (const f of rig.nitroFlames) {
      f.visible = st.isBoosting;
      if (st.isBoosting) {
        f.scale.setScalar(0.85 + Math.random() * 0.45);
      }
    }

    if (st.isDrifting && st.isGrounded) {
      if (Math.random() < 0.72) {
        this.particles.emit(st.position, custom.tireSmokeColor, 1, 2.0, 0.52, 0.45, 0.8, true);
        this.particles.emitDriftSparks(st.position, st.yaw, '#fde047');
        this.particles.emitSkidMark(st.position.x, st.position.y, st.position.z, st.yaw);
      }
    }
    if (st.isBoosting && Math.random() < 0.78) {
      this.particles.emit(st.position, custom.nitroColor, 1, 2.6, 0.42, 0.34, 0, true);
    }

    rig.flagInstance = attachOrUpdateVehicleFlag(
      rig.flagAnchor,
      rig.flagInstance,
      custom.modelId,
      custom.flag,
      isLocalRig
    );
    if (rig.flagInstance) {
      const distCam = Math.hypot(
        st.position.x - this.camera.position.x,
        st.position.y - this.camera.position.y,
        st.position.z - this.camera.position.z
      );
      rig.flagInstance.update({
        dt,
        timeSec: this.totalTimeSec,
        speed: st.speed,
        yawDelta: (st.angularVelocity?.y ?? 0) * dt,
        isBoosting: st.isBoosting,
        isGrounded: st.isGrounded,
        isBraking: st.isBraking,
        distanceToCam: distCam,
      });
    }
  }

  private updateBuildingGhost(dt: number): void {
    // Keyboard camera pan in building mode
    const panSpeed = 38 * dt;
    if (this.input.isKeyHeld('KeyW') || this.input.isKeyHeld('ArrowUp')) {
      this.camCtrl.panBuilding(0, panSpeed * 12);
    }
    if (this.input.isKeyHeld('KeyS') || this.input.isKeyHeld('ArrowDown')) {
      this.camCtrl.panBuilding(0, -panSpeed * 12);
    }
    if (this.input.isKeyHeld('KeyA') || this.input.isKeyHeld('ArrowLeft')) {
      this.camCtrl.panBuilding(panSpeed * 12, 0);
    }
    if (this.input.isKeyHeld('KeyD') || this.input.isKeyHeld('ArrowRight')) {
      this.camCtrl.panBuilding(-panSpeed * 12, 0);
    }

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    // Universal Eraser raycast across placed traps and gadgets
    if (this.buildTool === 'eraser') {
      const isPractice = this.mode === 'practice_build';
      let hitTarget: { kind: 'trap' | 'gadget'; id: string; name: string; ownerName: string } | null = null;
      let bestDist = Infinity;

      for (const [id, rig] of this.trapRigs.entries()) {
        const res = this.raycaster.intersectObject(rig.root, true);
        if (res.length > 0 && res[0].distance < bestDist) {
          const data = this.trapDataMap.get(id);
          if (data) {
            bestDist = res[0].distance;
            hitTarget = {
              kind: 'trap',
              id,
              name: TRAP_REGISTRY[data.trapId]?.name ?? data.trapId,
              ownerName: data.ownerName,
            };
          }
        }
      }
      for (const [id, rig] of this.gadgetRigs.entries()) {
        const res = this.raycaster.intersectObject(rig.root, true);
        if (res.length > 0 && res[0].distance < bestDist) {
          const data = this.gadgetDataMap.get(id);
          if (data) {
            bestDist = res[0].distance;
            hitTarget = {
              kind: 'gadget',
              id,
              name: GADGET_REGISTRY[data.gadgetId]?.name ?? data.gadgetId,
              ownerName: data.ownerName,
            };
          }
        }
      }

      if (this.hoveredEraseTarget?.id !== hitTarget?.id) {
        this.clearEraserHighlight();
        this.hoveredEraseTarget = hitTarget;
        if (hitTarget) {
          const rig =
            hitTarget.kind === 'trap'
              ? this.trapRigs.get(hitTarget.id)
              : this.gadgetRigs.get(hitTarget.id);
          if (rig) setEraserHighlight(rig.root, true);
          this.onEraserHoverChange?.(hitTarget);
        }
      }
      void isPractice;
      return;
    }

    const activeGhostRoot = this.buildTool === 'gadget' ? this.ghostGadgetRig?.root : this.ghostRig?.root;
    if (!activeGhostRoot) return;

    const hits = this.raycaster.intersectObjects(this.trackRenderer.group.children, true);
    const isPractice = this.mode === 'practice_build';
    const settings = isPractice
      ? this.practiceSettings
      : this.roomState?.settings ?? createPresetSettings('casual');
    const isDraftMode = !isPractice && settings.gameMode === 'party_draft';
    const myCredits = isPractice
      ? this.practiceCredits
      : this.roomState?.players.find((p) => p.id === this.net.playerId)?.roundCredits ?? 0;

    if (hits.length > 0) {
      const pt = hits[0].point;
      const surf = queryTrackSurface(this.currentTrack, pt.x, pt.y + 1.0, pt.z, 3.0, 0.2);
      const gadDef = this.buildTool === 'gadget' ? GADGET_REGISTRY[this.ghostGadgetId] : undefined;
      const allowGap = Boolean(gadDef?.allowOffTrackGap);
      if (surf || allowGap) {
        const yPos = surf ? surf.surfaceY : pt.y;
        this.ghostPos.set(pt.x, yPos, pt.z);
        activeGhostRoot.visible = true;
        activeGhostRoot.position.copy(this.ghostPos);
        activeGhostRoot.rotation.y = this.ghostRotY;

        if (this.buildTool === 'gadget' && this.ghostGadgetRig) {
          const check = validateGadgetPlacement({
            gadgetId: this.ghostGadgetId,
            position: { x: pt.x, y: yPos, z: pt.z },
            rotationY: this.ghostRotY,
            track: this.currentTrack,
            existingTraps: isPractice ? this.practiceTraps : this.roomState?.traps ?? [],
            existingGadgets: isPractice ? this.practiceGadgets : this.roomState?.gadgets ?? [],
            settings,
            playerCredits: myCredits,
            skipCostCheck: isPractice || isDraftMode,
          });
          this.ghostValid = check.valid;
          setGadgetGhostValidity(this.ghostGadgetRig, check.valid);
          this.onBuildValidityChange?.(check.valid, check.reason);
          return;
        } else if (this.ghostRig) {
          const check = validateTrapPlacement({
            trapId: this.ghostTrapId,
            position: { x: pt.x, y: yPos, z: pt.z },
            rotationY: this.ghostRotY,
            track: this.currentTrack,
            existingTraps: isPractice ? this.practiceTraps : this.roomState?.traps ?? [],
            existingGadgets: isPractice ? this.practiceGadgets : this.roomState?.gadgets ?? [],
            settings,
            playerCredits: myCredits,
            skipCostCheck: isPractice || isDraftMode,
          });
          this.ghostValid = check.valid;
          setTrapGhostValidity(this.ghostRig, check.valid);
          this.onBuildValidityChange?.(check.valid, check.reason);
          return;
        }
      }
    }
    this.ghostValid = false;
    activeGhostRoot.visible = false;
  }

  triggerPowerUpToast(word: string, pos: { x: number; y: number; z: number }): void {
    this.particles.spawnComicPopup(pos, word, this.camera);
  }
}

export { POWERUP_REGISTRY };
