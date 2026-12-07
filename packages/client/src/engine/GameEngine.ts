import * as THREE from 'three';
import {
  ALL_POWERUP_IDS,
  FIXED_DT,
  InputFrame,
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
  VehicleCustomization,
  VehicleNetState,
  VehicleSimContext,
  WorldSnapshot,
  activateVehiclePowerUp,
  createInitialVehicleContext,
  createPresetSettings,
  createTrapRuntimeState,
  getMapById,
  lerp,
  normalizeAngle,
  queryTrackSurface,
  stepTrapsAndResolveHits,
  stepVehiclePhysics,
  validateTrapPlacement,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { CameraController } from '../graphics/CameraController.js';
import { ParticleSystem } from '../graphics/ParticleSystem.js';
import { TrackRenderer } from '../graphics/TrackRenderer.js';
import {
  TrapVisualRig,
  createTrapVisual,
  setTrapGhostValidity,
  updateTrapVisualAnimation,
} from '../graphics/TrapMeshFactory.js';
import { VehicleRig, createVehicleMesh } from '../graphics/VehicleMeshFactory.js';
import { InputManager } from '../input/InputManager.js';
import { NetworkClient } from '../network/NetworkClient.js';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type EngineMode =
  | 'menu'
  | 'garage'
  | 'lobby'
  | 'building'
  | 'countdown'
  | 'racing'
  | 'podium'
  | 'practice_build'
  | 'practice_race';

export class GameEngine {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.4, 900);
  readonly renderer: THREE.WebGLRenderer;
  readonly trackRenderer = new TrackRenderer();
  readonly particles = new ParticleSystem(260);
  readonly camCtrl = new CameraController();

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private showcaseGroup = new THREE.Group();
  private showcaseRig: VehicleRig | null = null;
  private podiumGroup = new THREE.Group();

  private vehicleRigs = new Map<string, VehicleRig>();
  private vehicleInterp = new Map<
    string,
    { prev: VehicleNetState; curr: VehicleNetState; alpha: number }
  >();
  private trapRigs = new Map<string, TrapVisualRig>();
  private trapDataMap = new Map<string, TrapInstance>();
  private trapDynMap = new Map<string, TrapDynamicState>();

  // Ghost preview during building
  private ghostRig: TrapVisualRig | null = null;
  private ghostTrapId: TrapId = 'rotating_hammer';
  private ghostValid = false;
  private ghostPos = new THREE.Vector3();
  private ghostRotY = 0;
  private selectedOwnedTrapId: string | null = null;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private isDraggingCam = false;
  private dragButton = -1;
  private lastMouseX = 0;
  private lastMouseY = 0;

  // Mode & state
  mode: EngineMode = 'menu';
  quality: GraphicsQuality = 'high';
  currentTrack: TrackDefinition = getMapById('sky_islands');
  roomState: RoomFullState | null = null;

  // Local simulation / prediction
  private localPredCtx: VehicleSimContext | null = null;
  private pendingInputs: InputFrame[] = [];
  private simAccumulator = 0;
  private lastFrameTime = performance.now();
  private totalTimeSec = 0;

  // Solo practice mode state
  practiceSettings: RoomSettings = createPresetSettings('casual', 'sky_islands');
  practiceTraps: TrapInstance[] = [];
  practiceCredits = 150;
  private practiceTrapStates = new Map<string, TrapDynamicState>();
  private practiceBoxes: PowerUpBoxState[] = [];
  private practiceTempOils: TemporaryOilPatch[] = [];
  private practiceElapsedMs = 0;
  private practiceCountdown = 0;
  onPracticeFinish?: (timeMs: number) => void;
  onBuildValidityChange?: (valid: boolean, reason?: string) => void;
  onHudTick?: (state: {
    localVehicle: VehicleNetState | null;
    totalPlayers: number;
    timeLeftSec: number;
    postFinishSec: number;
    postFinishActive: boolean;
    nearbyTrapWarning: string | null;
  }) => void;

  private latestSnapshot: WorldSnapshot | null = null;
  private localCustomization: VehicleCustomization;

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
    this.renderer.toneMappingExposure = 1.08;

    this.hemiLight = new THREE.HemisphereLight('#e0f2fe', '#64748b', 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fffbeb', 1.45);
    this.sunLight.position.set(55, 95, 45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.camera.left = -120;
    this.sunLight.shadow.camera.right = 120;
    this.sunLight.shadow.camera.top = 120;
    this.sunLight.shadow.camera.bottom = -120;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.scene.add(this.trackRenderer.group);
    this.scene.add(this.particles.group);
    this.scene.add(this.showcaseGroup);
    this.scene.add(this.podiumGroup);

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
      this.renderer.setPixelRatio(Math.min(dpr, 1.25));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
    } else if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 2));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    }
  }

  private setupMouseEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (e) => {
      if (this.mode === 'building' || this.mode === 'practice_build') e.preventDefault();
    });

    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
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

      if (this.isDraggingCam && (this.mode === 'building' || this.mode === 'practice_build')) {
        const dx = e.clientX - this.lastMouseX;
        const dy = e.clientY - this.lastMouseY;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        if (this.dragButton === 2) {
          this.camCtrl.rotateBuilding(dx, dy);
        } else {
          this.camCtrl.panBuilding(dx, dy);
        }
      }
    });

    window.addEventListener('pointerup', () => {
      this.isDraggingCam = false;
      this.dragButton = -1;
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === 'building' || this.mode === 'practice_build') {
          e.preventDefault();
          this.camCtrl.zoomBuilding(e.deltaY);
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
    this.clearRaceEntities();
    this.trackRenderer.clear();
    this.podiumGroup.clear();
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.FogExp2('#93c5fd', 0.008);

    this.showcaseGroup.clear();
    // Floating cartoon pedestal island
    const grass = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.1, 0.65, 24),
      new THREE.MeshStandardMaterial({ color: '#4ade80', roughness: 0.7 })
    );
    grass.position.y = -0.35;
    grass.receiveShadow = true;
    const rock = new THREE.Mesh(
      new THREE.ConeGeometry(4.0, 4.2, 12),
      new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.9 })
    );
    rock.rotation.x = Math.PI;
    rock.position.y = -2.6;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.8, 0.14, 10, 32),
      new THREE.MeshBasicMaterial({ color: '#fde047' })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    this.showcaseGroup.add(grass, rock, ring);

    this.showcaseRig = createVehicleMesh(custom);
    this.showcaseGroup.add(this.showcaseRig.root);
    this.camCtrl.mode = 'garage';
  }

  updateShowcaseVehicle(custom: VehicleCustomization): void {
    this.localCustomization = custom;
    if (this.mode !== 'menu' && this.mode !== 'garage') return;
    if (this.showcaseRig) this.showcaseGroup.remove(this.showcaseRig.root);
    this.showcaseRig = createVehicleMesh(custom);
    this.showcaseGroup.add(this.showcaseRig.root);
  }

  setTrack(track: TrackDefinition): void {
    this.currentTrack = track;
    this.trackRenderer.buildTrack(track, this.scene);
  }

  enterLobbyScene(room: RoomFullState): void {
    this.roomState = room;
    this.mode = 'lobby';
    this.input.gameplayActive = false;
    this.input.buildingActive = false;
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.setTrack(room.track);
    this.clearRaceEntities();

    // Show all connected players' vehicles lined up on the starting grid!
    let slot = 0;
    for (const p of room.players) {
      if (p.isSpectator) continue;
      const ctx = createInitialVehicleContext(p.id, slot++, room.track, p.customization);
      const rig = createVehicleMesh(p.customization);
      rig.root.position.set(ctx.state.position.x, ctx.state.position.y, ctx.state.position.z);
      rig.root.rotation.y = ctx.state.yaw;
      this.vehicleRigs.set(p.id, rig);
      this.scene.add(rig.root);
    }

    const firstSeg = room.track.segments[0];
    this.camCtrl.mode = 'building';
    this.camCtrl.focusBuildingOn(firstSeg.start.x, firstSeg.start.y + 1, firstSeg.start.z + 14);
    this.camCtrl.buildZoom = 26;
  }

  enterBuildingPhase(room: RoomFullState, isPractice = false): void {
    this.roomState = room;
    this.mode = isPractice ? 'practice_build' : 'building';
    this.input.gameplayActive = false;
    this.input.buildingActive = true;
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    this.setTrack(room.track);

    // Clear vehicle rigs & rebuild trap visuals
    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();
    this.syncTrapsList(isPractice ? this.practiceTraps : room.traps, true);

    this.camCtrl.mode = 'building';
    const midSeg = room.track.segments[Math.min(3, room.track.segments.length - 1)];
    this.camCtrl.focusBuildingOn(midSeg.start.x, midSeg.start.y, midSeg.start.z);
    this.camCtrl.buildZoom = 62;
    this.setGhostTrap(this.ghostTrapId);
  }

  setGhostTrap(trapId: TrapId): void {
    this.ghostTrapId = trapId;
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
    }
    this.ghostRig = createTrapVisual(trapId, '#22c55e', { isGhost: true, showGuides: true });
    this.scene.add(this.ghostRig.root);
  }

  rotateGhost(dir: number): void {
    this.ghostRotY += dir * (Math.PI / 4);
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

  private handleBuildLeftClick(): void {
    if (this.mode !== 'building' && this.mode !== 'practice_build') return;

    // Check if player clicked an owned trap to select it (for Delete)
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const myId = this.mode === 'practice_build' ? 'local' : this.net.playerId;
    for (const [id, rig] of this.trapRigs.entries()) {
      const trap = this.trapDataMap.get(id);
      if (!trap || trap.ownerId !== myId) continue;
      const intersects = this.raycaster.intersectObject(rig.root, true);
      if (intersects.length > 0 && intersects[0].distance < 220) {
        this.selectedOwnedTrapId = id;
        break;
      }
    }

    if (!this.ghostValid) {
      this.audio.playError();
      return;
    }

    const pos = { x: this.ghostPos.x, y: this.ghostPos.y, z: this.ghostPos.z };
    if (this.mode === 'practice_build') {
      const check = validateTrapPlacement({
        trapId: this.ghostTrapId,
        position: pos,
        rotationY: this.ghostRotY,
        track: this.currentTrack,
        existingTraps: this.practiceTraps,
        settings: this.practiceSettings,
        playerCredits: this.practiceCredits,
      });
      if (!check.valid || !check.segment) {
        this.audio.playError();
        this.onBuildValidityChange?.(false, check.reason);
        return;
      }
      const def = TRAP_REGISTRY[this.ghostTrapId];
      this.practiceCredits = Math.max(0, this.practiceCredits - def.cost);
      const t: TrapInstance = {
        id: `ptrap_${Date.now()}_${Math.random()}`,
        trapId: this.ghostTrapId,
        ownerId: 'local',
        ownerName: 'You',
        ownerColor: '#22c55e',
        roundPlaced: 1,
        segmentId: check.segment.id,
        position: pos,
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
    if (!this.selectedOwnedTrapId) return;
    if (this.mode === 'practice_build') {
      const idx = this.practiceTraps.findIndex((t) => t.id === this.selectedOwnedTrapId);
      if (idx !== -1) {
        const removed = this.practiceTraps.splice(idx, 1)[0];
        this.practiceCredits += TRAP_REGISTRY[removed.trapId].cost;
        this.removeTrapVisual(removed.id);
      }
    } else if (this.mode === 'building') {
      this.net.removeTrap(this.selectedOwnedTrapId);
    }
    this.selectedOwnedTrapId = null;
  }

  // ==================== RACING & PREDICTION ====================

  enterRacingPhase(room: RoomFullState, isCountdown: boolean): void {
    this.roomState = room;
    this.mode = isCountdown ? 'countdown' : 'racing';
    this.input.buildingActive = false;
    this.input.gameplayActive = !isCountdown;
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }

    this.setTrack(room.track);
    this.syncTrapsList(room.traps, false);

    // Spawn vehicle rigs for all active racers
    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();
    this.vehicleInterp.clear();
    this.pendingInputs = [];

    let slot = 0;
    for (const p of room.players) {
      if (p.isSpectator) continue;
      const rig = createVehicleMesh(p.customization);
      this.vehicleRigs.set(p.id, rig);
      this.scene.add(rig.root);

      const ctx = createInitialVehicleContext(p.id, slot++, room.track, p.customization);
      rig.root.position.set(ctx.state.position.x, ctx.state.position.y, ctx.state.position.z);
      rig.root.rotation.y = ctx.state.yaw;

      if (p.id === this.net.playerId) {
        this.localPredCtx = ctx;
      }
    }

    const me = room.players.find((p) => p.id === this.net.playerId);
    this.camCtrl.mode = me?.isSpectator ? 'spectator' : 'chase';
    this.audio.startEngine();
  }

  startPracticeRace(track: TrackDefinition, custom: VehicleCustomization): void {
    this.localCustomization = custom;
    this.currentTrack = track;
    this.mode = 'practice_race';
    this.input.buildingActive = false;
    this.input.gameplayActive = true;
    this.showcaseGroup.clear();
    this.podiumGroup.clear();
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }

    this.setTrack(track);
    this.syncTrapsList(this.practiceTraps, false);
    this.practiceTrapStates.clear();
    for (const t of this.practiceTraps) {
      this.practiceTrapStates.set(t.id, createTrapRuntimeState(t));
    }
    this.practiceBoxes = track.powerUpSpawns.map((pos, idx) => ({
      id: `pbox_${idx}`,
      position: { ...pos },
      active: true,
      respawnTimer: 0,
    }));
    this.practiceTempOils = [];
    this.practiceElapsedMs = 0;
    this.practiceCountdown = 0;

    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();

    const ctx = createInitialVehicleContext('local', 0, track, custom);
    this.localPredCtx = ctx;
    const rig = createVehicleMesh(custom);
    this.vehicleRigs.set('local', rig);
    this.scene.add(rig.root);

    this.camCtrl.mode = 'chase';
    this.audio.startEngine();
  }

  applyServerSnapshot(snap: WorldSnapshot): void {
    this.latestSnapshot = snap;
    for (const dyn of snap.trapStates) {
      this.trapDynMap.set(dyn.id, dyn);
    }

    for (const vs of snap.vehicles) {
      if (vs.playerId === this.net.playerId && this.localPredCtx) {
        // Reconcile local predicted vehicle smoothly with authoritative server state
        this.pendingInputs = this.pendingInputs.filter((i) => i.seq > vs.lastProcessedInputSeq);

        const dx = vs.position.x - this.localPredCtx.state.position.x;
        const dy = vs.position.y - this.localPredCtx.state.position.y;
        const dz = vs.position.z - this.localPredCtx.state.position.z;
        const err = Math.hypot(dx, dy, dz);

        // Copy authoritative counters & flags
        this.localPredCtx.state.checkpointIndex = vs.checkpointIndex;
        this.localPredCtx.state.racePosition = vs.racePosition;
        this.localPredCtx.state.finished = vs.finished;
        this.localPredCtx.state.finishTimeMs = vs.finishTimeMs;
        this.localPredCtx.state.activePowerUp = vs.activePowerUp;
        this.localPredCtx.state.activePowerUpEffect = vs.activePowerUpEffect;
        this.localPredCtx.state.effectTimer = vs.effectTimer;
        this.localPredCtx.state.respawnTimer = vs.respawnTimer;
        this.localPredCtx.state.stunTimer = vs.stunTimer;
        this.localPredCtx.state.squashTimer = vs.squashTimer;
        this.localPredCtx.state.jumpCooldown = vs.jumpCooldown;
        this.localPredCtx.state.jumpAnimTimer = vs.jumpAnimTimer;
        this.localPredCtx.state.landAnimTimer = vs.landAnimTimer;
        this.localPredCtx.state.jumpCount = vs.jumpCount;
        this.localPredCtx.state.fallsCount = vs.fallsCount;
        this.localPredCtx.state.crashesCount = vs.crashesCount;
        this.localPredCtx.state.stuntsCount = vs.stuntsCount;

        if (err > 3.2 || vs.respawnTimer > 0 || vs.stunTimer > 0) {
          // Hard snap on big divergence, trap knock, or respawn
          this.localPredCtx.state.position = { ...vs.position };
          this.localPredCtx.state.velocity = { ...vs.velocity };
          this.localPredCtx.state.yaw = vs.yaw;
          this.localPredCtx.state.nitro = vs.nitro;
        } else if (err > 0.12) {
          // Gentle correction blend
          this.localPredCtx.state.position.x = lerp(this.localPredCtx.state.position.x, vs.position.x, 0.25);
          this.localPredCtx.state.position.y = lerp(this.localPredCtx.state.position.y, vs.position.y, 0.25);
          this.localPredCtx.state.position.z = lerp(this.localPredCtx.state.position.z, vs.position.z, 0.25);
        }
      } else {
        const existing = this.vehicleInterp.get(vs.playerId);
        if (existing) {
          if (vs.jumpCount > existing.curr.jumpCount) {
            this.particles.emit(vs.position, '#e2e8f0', 6, 4.5, 0.45, 0.4, -2);
          }
          existing.prev = existing.curr;
          existing.curr = vs;
          existing.alpha = 0;
        } else {
          this.vehicleInterp.set(vs.playerId, { prev: vs, curr: vs, alpha: 1 });
        }
      }
    }
  }

  enterPodiumScene(results: MatchResultData, room: RoomFullState): void {
    this.mode = 'podium';
    this.input.gameplayActive = false;
    this.input.buildingActive = false;
    this.audio.updateEngine(0, false, false);
    this.clearRaceEntities();
    this.trackRenderer.clear();
    this.showcaseGroup.clear();
    this.podiumGroup.clear();

    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.FogExp2('#93c5fd', 0.008);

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
      this.podiumGroup.add(rig.root);
    });

    this.particles.emitConfettiBurst({ x: 0, y: 5, z: 0 });
    this.camCtrl.mode = 'podium';
  }

  private clearRaceEntities(): void {
    for (const r of this.vehicleRigs.values()) this.scene.remove(r.root);
    this.vehicleRigs.clear();
    this.vehicleInterp.clear();
    for (const r of this.trapRigs.values()) this.scene.remove(r.root);
    this.trapRigs.clear();
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }
    this.particles.clear();
    this.localPredCtx = null;
  }

  // ==================== MAIN ANIMATION LOOP ====================

  private startLoop(): void {
    const tick = (now: number) => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.totalTimeSec += dt;

      this.stepFrame(dt);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }

  private stepFrame(dt: number): void {
    if (this.mode === 'menu' || this.mode === 'garage') {
      if (this.showcaseRig) {
        this.showcaseRig.root.rotation.y = this.totalTimeSec * 0.25;
        if (this.showcaseRig.propeller) this.showcaseRig.propeller.rotation.y += dt * 8;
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
      return;
    }

    this.trackRenderer.update(
      this.totalTimeSec,
      this.mode === 'practice_race' ? this.practiceBoxes : this.latestSnapshot?.powerUpBoxes
    );
    this.particles.update(dt);

    // Building mode raycast ghost preview
    if (this.mode === 'building' || this.mode === 'practice_build') {
      this.updateBuildingGhost(dt);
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
      this.camCtrl.update(this.camera, dt, this.totalTimeSec);
      return;
    }

    // Lobby mode
    if (this.mode === 'lobby') {
      this.camCtrl.update(this.camera, dt, this.totalTimeSec);
      return;
    }

    // Racing / Countdown / Practice Race
    const isPractice = this.mode === 'practice_race';
    this.simAccumulator += dt;
    while (this.simAccumulator >= FIXED_DT) {
      this.simAccumulator -= FIXED_DT;

      if (isPractice && this.localPredCtx) {
        this.stepPracticeTick();
      } else if (this.mode === 'racing' && this.localPredCtx) {
        const input = this.input.sampleRaceInput();
        this.pendingInputs.push(input);
        this.net.sendInput(input);
        stepVehiclePhysics(this.localPredCtx, input, this.currentTrack, {
          dt: FIXED_DT,
          nitroStrength: this.roomState?.settings.nitroStrength ?? 1.0,
          jumpForce: this.roomState?.settings.jumpForce ?? 9.2,
          jumpCooldownSec: this.roomState?.settings.jumpCooldownSec ?? 0.85,
          respawnPenaltySec: this.roomState?.settings.respawnPenaltySec ?? 1.4,
          raceElapsedMs: this.totalTimeSec * 1000,
          allowControl: true,
        });
        this.emitVehicleEventsFeedback(this.localPredCtx);
      }
    }

    // Update all trap animations
    for (const [id, rig] of this.trapRigs.entries()) {
      const t = this.trapDataMap.get(id);
      if (!t) continue;
      const dyn = isPractice ? this.practiceTrapStates.get(id) : this.trapDynMap.get(id);
      updateTrapVisualAnimation(rig, t.trapId, dyn, this.totalTimeSec, rig.root.position, rig.root.rotation.y);
    }

    // Sync local vehicle rig + remote interpolated rigs
    let camTarget: { x: number; y: number; z: number; yaw: number; speed: number; isBoosting: boolean } | undefined;

    if (this.localPredCtx) {
      const localId = isPractice ? 'local' : this.net.playerId ?? '';
      const rig = this.vehicleRigs.get(localId);
      if (rig) {
        this.applyStateToRig(rig, this.localPredCtx.state, this.localCustomization, dt);
      }
      const st = this.localPredCtx.state;
      camTarget = {
        x: st.position.x,
        y: st.position.y,
        z: st.position.z,
        yaw: st.yaw,
        speed: st.speed,
        isBoosting: st.isBoosting,
      };
      this.audio.updateEngine(st.speed, st.isBoosting, this.mode === 'racing' || isPractice);
    }

    for (const [pid, interp] of this.vehicleInterp.entries()) {
      interp.alpha = Math.min(1, interp.alpha + dt * 20);
      const rig = this.vehicleRigs.get(pid);
      if (!rig) continue;
      const blended: VehicleNetState = {
        ...interp.curr,
        position: {
          x: lerp(interp.prev.position.x, interp.curr.position.x, interp.alpha),
          y: lerp(interp.prev.position.y, interp.curr.position.y, interp.alpha),
          z: lerp(interp.prev.position.z, interp.curr.position.z, interp.alpha),
        },
        yaw: interp.prev.yaw + normalizeAngle(interp.curr.yaw - interp.prev.yaw) * interp.alpha,
      };
      const player = this.roomState?.players.find((p) => p.id === pid);
      if (player) this.applyStateToRig(rig, blended, player.customization, dt);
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

    this.onHudTick?.({
      localVehicle: this.localPredCtx?.state ?? null,
      totalPlayers: isPractice ? 1 : this.vehicleRigs.size,
      timeLeftSec: isPractice
        ? Math.floor(this.practiceElapsedMs / 1000)
        : this.latestSnapshot?.phaseTimeLeftSec ?? 0,
      postFinishSec: this.latestSnapshot?.postFinishTimeLeftSec ?? 0,
      postFinishActive: Boolean(this.latestSnapshot?.postFinishActive),
      nearbyTrapWarning: nearbyWarn,
    });

    this.camCtrl.update(this.camera, dt, this.totalTimeSec, camTarget);
  }

  private stepPracticeTick(): void {
    if (!this.localPredCtx) return;
    this.practiceElapsedMs += FIXED_DT * 1000;
    const input = this.input.sampleRaceInput();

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

    const hits = stepTrapsAndResolveHits({
      traps: this.practiceTraps,
      trapStates: this.practiceTrapStates,
      vehicles: [this.localPredCtx],
      track: this.currentTrack,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      tempOils: this.practiceTempOils,
    });

    for (const h of hits) {
      this.audio.playTrapHit(h.hitWord);
      this.particles.emit(h.position, '#fbbf24', 10, 9, 0.85, 0.65);
      this.particles.spawnComicPopup(h.position, h.hitWord, this.camera);
      this.camCtrl.triggerShake(0.45, 0.25);
    }

    stepVehiclePhysics(this.localPredCtx, input, this.currentTrack, {
      dt: FIXED_DT,
      nitroStrength: this.practiceSettings.nitroStrength,
      jumpForce: this.practiceSettings.jumpForce,
      jumpCooldownSec: this.practiceSettings.jumpCooldownSec,
      respawnPenaltySec: this.practiceSettings.respawnPenaltySec,
      raceElapsedMs: this.practiceElapsedMs,
      allowControl: true,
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
        this.particles.emit(ctx.state.position, '#e2e8f0', 6, 4.5, 0.45, 0.4, -2);
      } else if (ev.type === 'checkpoint') {
        this.audio.playCheckpoint();
        this.particles.emit(ctx.state.position, '#38bdf8', 10, 8, 0.6, 0.6);
      } else if (ev.type === 'finish') {
        this.audio.playFinish();
        this.particles.emitConfettiBurst(ctx.state.position);
      } else if (ev.type === 'landed') {
        this.audio.playLand();
        this.particles.emit(ctx.state.position, '#e2e8f0', 6, 3.8, 0.45, 0.35);
        if (ev.stunt) {
          this.particles.spawnComicPopup(ctx.state.position, 'STUNT +5!', this.camera, '#38bdf8');
        }
      } else if (ev.type === 'nearmiss') {
        this.particles.spawnComicPopup(ctx.state.position, 'CLOSE +2!', this.camera, '#69f0ae');
      } else if (ev.type === 'collision') {
        this.audio.playCollision(ev.intensity);
        this.camCtrl.triggerShake(0.3 * ev.intensity, 0.18);
      }
    }
  }

  private applyStateToRig(
    rig: VehicleRig,
    st: VehicleNetState,
    custom: VehicleCustomization,
    dt: number
  ): void {
    rig.root.position.set(st.position.x, st.position.y, st.position.z);
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.y = st.yaw;
    rig.bodyGroup.rotation.x = st.pitch;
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
    rig.root.scale.set(scale, scale * squashY * jumpStretch * landSquash, scale);
    rig.bodyGroup.position.y = st.landAnimTimer > 0 ? -0.08 : 0;
    rig.root.visible = st.respawnTimer <= 0;

    rig.shieldMesh.visible = st.activePowerUpEffect === 'shield';
    if (rig.propeller) rig.propeller.rotation.y += dt * (4 + st.speed * 0.4);
    if (rig.sirenLight) rig.sirenLight.rotation.y += dt * 10;

    for (const p of rig.frontSteerPivots) p.rotation.y = -st.steerAngle;
    for (const w of rig.wheels) w.rotation.x = st.wheelSpin;
    for (const f of rig.nitroFlames) {
      f.visible = st.isBoosting;
      if (st.isBoosting) {
        f.scale.setScalar(0.85 + Math.random() * 0.4);
      }
    }

    if (st.isDrifting && st.isGrounded) {
      if (Math.random() < 0.55) {
        this.particles.emit(st.position, custom.tireSmokeColor, 1, 2.2, 0.65, 0.45, 0.5);
        this.particles.emitSkidMark(st.position.x, st.position.y, st.position.z, st.yaw);
      }
    }
    if (st.isBoosting && Math.random() < 0.65) {
      this.particles.emit(st.position, custom.nitroColor, 1, 3.0, 0.5, 0.35, 0);
    }
  }

  private updateBuildingGhost(dt: number): void {
    if (!this.ghostRig) return;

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
    const hits = this.raycaster.intersectObjects(this.trackRenderer.group.children, true);
    if (hits.length > 0) {
      const pt = hits[0].point;
      const surf = queryTrackSurface(this.currentTrack, pt.x, pt.y + 1.0, pt.z, 3.0, 0.2);
      if (surf) {
        this.ghostPos.set(pt.x, surf.surfaceY, pt.z);
        this.ghostRig.root.visible = true;
        this.ghostRig.root.position.copy(this.ghostPos);
        this.ghostRig.root.rotation.y = this.ghostRotY;

        const isPractice = this.mode === 'practice_build';
        const myCredits = isPractice
          ? this.practiceCredits
          : this.roomState?.players.find((p) => p.id === this.net.playerId)?.roundCredits ?? 0;

        const check = validateTrapPlacement({
          trapId: this.ghostTrapId,
          position: { x: pt.x, y: surf.surfaceY, z: pt.z },
          rotationY: this.ghostRotY,
          track: this.currentTrack,
          existingTraps: isPractice ? this.practiceTraps : this.roomState?.traps ?? [],
          settings: isPractice
            ? this.practiceSettings
            : this.roomState?.settings ?? createPresetSettings('casual'),
          playerCredits: myCredits,
        });

        this.ghostValid = check.valid;
        setTrapGhostValidity(this.ghostRig, check.valid);
        this.onBuildValidityChange?.(check.valid, check.reason);
        return;
      }
    }
    this.ghostValid = false;
    this.ghostRig.root.visible = false;
  }

  triggerPowerUpToast(word: string, pos: { x: number; y: number; z: number }): void {
    this.particles.spawnComicPopup(pos, word, this.camera);
  }
}

export { POWERUP_REGISTRY };
