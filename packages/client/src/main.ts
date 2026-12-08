import './styles/main.css';
import {
  GADGET_REGISTRY,
  GadgetCategory,
  GadgetId,
  LIGHT_HAZARD,
  LIGHT_HEADLIGHTS,
  LIGHT_LEFT,
  LIGHT_RIGHT,
  MatchResultData,
  RoomFullState,
  RoundResultData,
  TRAP_REGISTRY,
  TrapId,
  TrapTier,
  VehicleCustomization,
  createDefaultCustomization,
  getMapById,
} from '@rouzrun/shared';
import { AudioManager } from './audio/AudioManager.js';
import { BuildToolKind, GameEngine } from './engine/GameEngine.js';
import { getLocale, onLocaleChange, setLocale } from './i18n/i18n.js';
import { InputManager } from './input/InputManager.js';
import { NetworkClient } from './network/NetworkClient.js';
import { bootstrapClientConfigAndAuth, openAccountModal } from './ui/AccountModal.js';
import {
  BuilderTab,
  renderBuilderUI,
  updateBuilderBanner,
  updateBuilderRotationBadge,
} from './ui/BuilderUI.js';
import { renderDraftUI } from './ui/DraftUI.js';
import { renderGarageUI } from './ui/GarageUI.js';
import { HudUIController } from './ui/HudUI.js';
import { ItemPreviewModal } from './ui/ItemPreviewModal.js';
import { renderLobbyUI } from './ui/LobbyUI.js';
import { renderMainMenu } from './ui/MainMenuUI.js';
import { MapEditorController } from './ui/MapEditorUI.js';
import { MapRecordsModal } from './ui/MapRecordsModal.js';
import { MapSelectorModal } from './ui/MapSelectorModal.js';
import { PhysicsDebugUI } from './ui/PhysicsDebugUI.js';
import {
  openCreateRoomModal,
  openHowToPlayModal,
  openProfileAndLeaderboardModal,
  openRoomBrowserModal,
  openSettingsModal,
} from './ui/ModalsUI.js';
import { renderMatchResultsUI, renderRoundResultsUI } from './ui/ResultsUI.js';
import { showToast } from './ui/Toast.js';

const STORAGE_CUSTOM_KEY = 'rouzrun_custom_v1';
const STORAGE_NAME_KEY = 'rouzrun_name_v1';
const STORAGE_PID_KEY = 'rouzrun_pid_v1';

function loadCustomization(): VehicleCustomization {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_KEY);
    if (raw) return { ...createDefaultCustomization(0), ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return createDefaultCustomization(0);
}

function getOrCreatePlayerId(): string {
  let pid = localStorage.getItem(STORAGE_PID_KEY);
  if (!pid) {
    pid = `p_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(STORAGE_PID_KEY, pid);
  }
  return pid;
}

class RouzRunApp {
  private uiLayer = document.getElementById('ui-layer')!;
  private popupLayer = document.getElementById('popup-layer')!;
  private canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

  private audio = new AudioManager();
  private input = new InputManager();
  private net = new NetworkClient();
  private customization: VehicleCustomization = loadCustomization();
  private playerName: string = localStorage.getItem(STORAGE_NAME_KEY) || `Racer${Math.floor(Math.random() * 90 + 10)}`;
  private profileId = getOrCreatePlayerId();

  private engine: GameEngine;
  private hud: HudUIController;
  private debugUI: PhysicsDebugUI;
  private previewModal = new ItemPreviewModal(this.audio);
  private mapSelectorModal = new MapSelectorModal(this.audio);
  private mapRecordsModal = new MapRecordsModal(this.audio, this.net.apiBase);

  private room: RoomFullState | null = null;
  private selectedTrap: TrapId = 'rotating_hammer';
  private selectedGadget: GadgetId = 'mini_ramp';
  private builderTab: BuilderTab = 'traps';
  private builderTool: BuildToolKind = 'trap';
  private trapTierFilter: 'all' | TrapTier = 'all';
  private trapLethalityFilter: 'all' | 'deadly' | 'disruption' = 'all';
  private gadgetCatFilter: 'all' | GadgetCategory = 'all';
  private builderSearch = '';
  private draftTickTimer: ReturnType<typeof setInterval> | null = null;
  private buildTickTimer: ReturnType<typeof setInterval> | null = null;
  private inspectedLobbyPlayerId: string | null = null;
  private screen: 'menu' | 'garage' | 'editor' | 'room' | 'practice' = 'menu';

  constructor() {
    this.engine = new GameEngine(this.canvas, this.input, this.audio, this.net, this.customization);
    this.engine.setLocalDisplayName(this.playerName);
    this.engine.particles.setPopupContainer(this.popupLayer);

    this.hud = new HudUIController(this.uiLayer, this.input, {
      onPauseExit: () => this.exitToMenu(),
      onOpenSettings: () => openSettingsModal(this.engine, this.audio, this.input),
      onTriggerTrap: (id) => this.net.socket.emit('race:triggerTrap', id),
      onSwitchCamera: () => {
        const mode = this.engine.camCtrl.cycleRaceCamera();
        showToast(`Camera: ${mode}`, 'info');
      },
      onSkipFall: () => this.engine.skipFallCinematic(),
      onSpectatorMode: (mode) => this.engine.setSpectatorMode(mode),
      onSpectatorTargetDelta: (dir) => this.engine.cycleSpectatorTarget(dir),
      onBuildPractice: () => this.openPracticeBuilder(),
      onPracticeResetCar: () => {
        this.engine.resetPracticeVehicle(this.customization);
        showToast('Car reset to start line!', 'info');
      },
      onPracticeChangeMap: () => {
        this.mapSelectorModal.open(
          this.engine.currentTrack.id,
          (mapId) => {
            this.startSoloPractice(getMapById(mapId));
          },
          (mapId) => this.mapRecordsModal.open(mapId)
        );
      },
      onPracticeMaxSpeed: (kmh) => {
        this.engine.practiceSettings.maxSpeedKmh = kmh;
        this.engine.practiceSettings.maxBoostedSpeedKmh =
          kmh + (this.engine.practiceSettings.turboSpeedBonusKmh ?? 20);
        showToast(`Sandbox Max Speed: ${kmh} km/h`, 'info');
      },
      onPracticeClearAll: () => {
        this.engine.clearPracticeAll();
        showToast('Cleared all Sandbox traps & gadgets.', 'info');
      },
    });

    this.debugUI = new PhysicsDebugUI({
      getVisualFlags: () => this.engine.debugRenderer.flags,
      onToggleVisualizer: (k, enabled) => {
        this.engine.debugRenderer.flags[k] = enabled;
      },
      getPhysicsOverrides: () => this.engine.getPhysicsOverrides(),
      onChangePhysicsParam: (k, val) => this.engine.setPhysicsOverride(k, val),
      onResetPhysics: () => this.engine.resetPhysicsOverrides(),
      onLoadTestArena: () => {
        this.startSoloPractice(getMapById('dev_test_arena'));
        showToast('Loaded Dev Proving Grounds!', 'info');
      },
    });

    this.wireInputCallbacks();
    this.wireEngineCallbacks();
    this.wireNetworkEvents();

    // Local Space/Enter skips active cinematic fall cleanly
    window.addEventListener('keydown', (e) => {
      if (this.engine.camCtrl.fallCinematicActive && (e.code === 'Space' || e.code === 'Enter')) {
        this.engine.skipFallCinematic();
      }
    });

    this.showMainMenu();

    onLocaleChange(() => {
      if (this.screen === 'menu') {
        this.showMainMenu();
      } else if (this.screen === 'room' && this.room) {
        this.syncViewToRoomState();
      }
    });

    bootstrapClientConfigAndAuth(this.net).then(({ auth }) => {
      if (auth.authenticated && auth.account) {
        this.profileId = auth.account.accountId;
        this.playerName = auth.account.displayName;
        this.engine.setLocalDisplayName(this.playerName);
      }
      if (this.screen === 'menu') this.showMainMenu();
    });

    // Auto-join if ?join=CODE is in URL
    const joinCode = new URLSearchParams(window.location.search).get('join');
    if (joinCode) {
      this.net.socket.once('connect', () => {
        this.joinRoomByCode(joinCode);
      });
    }
  }

  private wireInputCallbacks(): void {
    this.input.onCameraToggle = () => {
      const mode = this.engine.camCtrl.cycleRaceCamera();
      showToast(`Camera: ${mode}`, 'info');
    };
    this.input.onHorn = () => {
      this.audio.playHorn(this.customization.hornId);
      if (this.room) this.net.socket.emit('race:horn');
    };
    this.input.onPause = () => {
      if (this.screen === 'room' || this.screen === 'practice') {
        this.hud.togglePause();
      }
    };
    this.input.onScoreboardToggle = (show) => {
      if (this.room && (this.room.phase === 'racing' || this.room.phase === 'countdown')) {
        this.hud.setScoreboardVisible(show, this.room.players);
      }
    };
    this.input.onBuildRotate = (dir) => this.engine.rotateGhost(dir);
    this.input.onBuildDelete = () => this.engine.deleteSelectedTrap();
    this.input.onBuildUndo = () => {
      if (this.screen === 'room') this.net.undoBuild();
    };
    this.input.onBuildRedo = () => {
      if (this.screen === 'room') this.net.redoBuild();
    };
    this.input.onDebugToggle = () => {
      const open = this.debugUI.toggle();
      this.engine.debugRenderer.setVisible(open);
    };
    this.input.onToggleHeadlights = () => {
      this.input.manualLightFlags ^= LIGHT_HEADLIGHTS;
      const on = Boolean(this.input.manualLightFlags & LIGHT_HEADLIGHTS);
      showToast(on ? '💡 Headlights ON' : '💡 Headlights OFF', 'info');
    };
    this.input.onToggleLeftSignal = () => {
      const nextOn = !(this.input.manualLightFlags & LIGHT_LEFT);
      this.input.manualLightFlags =
        (this.input.manualLightFlags & ~(LIGHT_LEFT | LIGHT_RIGHT | LIGHT_HAZARD)) |
        (nextOn ? LIGHT_LEFT : 0);
    };
    this.input.onToggleRightSignal = () => {
      const nextOn = !(this.input.manualLightFlags & LIGHT_RIGHT);
      this.input.manualLightFlags =
        (this.input.manualLightFlags & ~(LIGHT_LEFT | LIGHT_RIGHT | LIGHT_HAZARD)) |
        (nextOn ? LIGHT_RIGHT : 0);
    };
    this.input.onToggleHazardLights = () => {
      const nextOn = !(this.input.manualLightFlags & LIGHT_HAZARD);
      this.input.manualLightFlags =
        (this.input.manualLightFlags & ~(LIGHT_LEFT | LIGHT_RIGHT | LIGHT_HAZARD)) |
        (nextOn ? LIGHT_HAZARD : 0);
    };
    this.input.onRearViewToggleKey = () => {
      showToast(this.input.rearViewToggled ? '🪞 Rear-View ON' : '🪞 Rear-View OFF', 'info');
    };
  }

  private wireEngineCallbacks(): void {
    this.engine.onDebugTick = (snap) => {
      this.debugUI.update(snap);
    };
    this.engine.onBuildValidityChange = (valid, reason) => {
      if (this.engine.buildTool !== 'eraser') {
        updateBuilderBanner(this.uiLayer, valid, reason);
      }
    };
    this.engine.onGhostRotationChange = (deg) => {
      updateBuilderRotationBadge(this.uiLayer, deg);
    };
    this.engine.onLobbyInspectChange = (pid) => {
      this.inspectedLobbyPlayerId = pid;
      if (this.room?.phase === 'lobby') {
        this.renderLobby();
      }
    };
    this.engine.onEraserHoverChange = (target) => {
      if (this.engine.buildTool === 'eraser') {
        const msg = target
          ? `🧹 Erase ${target.kind === 'trap' ? 'Trap' : 'Gadget'}: ${target.name} (by ${target.ownerName}) — Click to remove!`
          : '🧹 Hover over any placed Trap or Gadget to erase it';
        updateBuilderBanner(this.uiLayer, Boolean(target), msg);
      }
    };
    this.engine.onCameraZoomChange = (scale) => {
      showToast(`Camera Zoom: ${scale.toFixed(2)}x`, 'info');
    };

    this.engine.onPracticeFinish = (timeMs) => {
      showToast(`🏁 Practice Finish! Time: ${(timeMs / 1000).toFixed(2)}s`, 'success');
    };

    this.engine.onHudTick = (st) => {
      if (this.screen !== 'room' && this.screen !== 'practice') return;
      if (
        this.engine.mode !== 'racing' &&
        this.engine.mode !== 'countdown' &&
        this.engine.mode !== 'practice_race'
      ) {
        return;
      }
      const me = this.room?.players.find((p) => p.id === this.net.playerId);
      this.hud.update({
        localVehicle: st.localVehicle,
        totalPlayers: st.totalPlayers,
        timeLeftSec: st.timeLeftSec,
        postFinishActive: st.postFinishActive,
        postFinishSec: st.postFinishSec,
        nearbyTrapWarning: st.nearbyTrapWarning,
        track: this.engine.currentTrack,
        localScore: me?.totalScore ?? 0,
        isPractice: this.screen === 'practice',
        isSpectating: st.isSpectating,
        spectatorMode: st.spectatorMode,
        spectatingTargetName: st.spectatingTargetName,
        fallCinematicActive: st.fallCinematicActive,
        maxSpeedKmh: st.maxSpeedKmh,
      });
    };
  }

  private wireNetworkEvents(): void {
    const sock = this.net.socket;

    sock.on('connect', () => {
      if (this.screen === 'menu') this.showMainMenu();
    });

    sock.on('room:state', (state) => {
      this.room = state;
      if (state.phase === 'lobby' && this.engine.mode === 'lobby') {
        this.engine.syncLobbyRoom(state);
        this.renderLobby();
      } else if (state.phase === 'building') {
        this.renderRoomBuilder();
      } else {
        this.syncViewToRoomState();
      }
    });

    sock.on('room:playerJoined', (p) => {
      if (!this.room) return;
      if (!this.room.players.some((x) => x.id === p.id)) {
        this.room.players.push(p);
      }
      if (this.room.phase === 'lobby') {
        this.engine.syncLobbyRoom(this.room);
        this.renderLobby();
      }
    });

    sock.on('room:playerLeft', (pid) => {
      if (!this.room) return;
      this.room.players = this.room.players.filter((x) => x.id !== pid);
      if (this.inspectedLobbyPlayerId === pid) this.inspectedLobbyPlayerId = null;
      if (this.room.phase === 'lobby') {
        this.engine.syncLobbyRoom(this.room);
        this.renderLobby();
      }
    });

    sock.on('record:newPb', (ev) => {
      this.audio.playFinish();
      showToast(
        `🏆 NEW PERSONAL BEST on ${ev.mapName}: ${(ev.timeMs / 1000).toFixed(2)}s${ev.isSessionOnly ? ' (Session)' : ''}!`,
        'success'
      );
    });

    sock.on('room:kicked', (reason) => {
      showToast(reason, 'error');
      this.exitToMenu();
    });

    sock.on('room:phaseChanged', (payload) => {
      if (!this.room) return;
      this.room.phase = payload.phase;
      this.room.round = payload.round;
      this.room.totalRounds = payload.totalRounds;
      this.room.phaseTimeLeftSec = payload.phaseTimeLeftSec;
      this.room.players = payload.players;
      this.room.traps = payload.traps;
      this.room.gadgets = payload.gadgets ?? [];
      this.room.draftState = payload.draftState ?? null;
      this.syncViewToRoomState();
    });

    sock.on('draft:updated', (draftState) => {
      if (!this.room) return;
      this.room.draftState = draftState;
      this.room.phaseTimeLeftSec = Math.ceil(draftState.waveTimeLeftSec);
      if (this.room.phase === 'drafting') {
        this.renderRoomDraft();
      }
    });

    sock.on('build:trapAdded', (trap) => {
      if (!this.room) return;
      this.room.traps.push(trap);
      this.engine.addTrapVisual(trap, this.room.phase === 'building');
    });

    sock.on('build:trapRemoved', (trapId) => {
      if (!this.room) return;
      this.room.traps = this.room.traps.filter((t) => t.id !== trapId);
      this.engine.removeTrapVisual(trapId);
    });

    sock.on('build:gadgetAdded', (gadget) => {
      if (!this.room) return;
      if (!this.room.gadgets) this.room.gadgets = [];
      this.room.gadgets.push(gadget);
      this.engine.addGadgetVisual(gadget, this.room.phase === 'building');
    });

    sock.on('build:gadgetRemoved', (gadgetId) => {
      if (!this.room) return;
      this.room.gadgets = (this.room.gadgets ?? []).filter((g) => g.id !== gadgetId);
      this.engine.removeGadgetVisual(gadgetId);
    });

    sock.on('build:itemErased', (ev) => {
      this.audio.playEraserPop();
      showToast(`🧹 ${ev.eraserOwnerName} erased ${ev.ownerName}'s ${ev.targetName}!`, 'info');
    });

    sock.on('build:creditsUpdated', ({ playerId, credits }) => {
      if (!this.room) return;
      const p = this.room.players.find((x) => x.id === playerId);
      if (p) p.roundCredits = credits;
      if (playerId === this.net.playerId && this.room.phase === 'building') {
        this.renderRoomBuilder();
      }
    });

    sock.on('race:countdownTick', (count) => {
      this.audio.playCountdown(count);
      if (count > 0) {
        this.hud.setCountdown(String(count));
      } else {
        this.hud.setCountdown('GO!');
        this.engine.mode = 'racing';
        this.input.gameplayActive = true;
        setTimeout(() => this.hud.setCountdown(''), 900);
      }
    });

    sock.on('race:snapshot', (snap) => {
      this.engine.applyServerSnapshot(snap);
    });

    sock.on('race:trapEvent', (ev) => {
      this.audio.playTrapHit(ev.hitWord, ev.position);
      this.engine.particles.emit(ev.position, '#fbbf24', 10, 9, 0.85, 0.6);
      this.engine.triggerPowerUpToast(ev.hitWord, ev.position);
      this.hud.pushFeed(`💥 ${ev.victimName} hit ${ev.ownerName}'s trap!`);
      if (ev.victimId === this.net.playerId) {
        this.engine.camCtrl.triggerShake(0.45, 0.25);
      }
    });

    sock.on('race:gadgetEvent', (ev) => {
      this.audio.playGadgetBoost();
      this.engine.particles.emit(ev.position, '#38bdf8', 8, 7, 0.7, 0.5);
      this.engine.triggerPowerUpToast(ev.word, ev.position);
    });

    sock.on('race:deathEvent', (ev) => {
      this.hud.pushDeathEvent(ev);
      if (ev.victimId === this.net.playerId) {
        if (ev.eliminated) {
          showToast(`💀 Out of respawns! Watching as Spectator.`, 'error');
        } else {
          showToast(ev.message, 'info');
        }
      }
    });

    sock.on('race:horn', (payload) => {
      if (payload.playerId !== this.net.playerId) {
        const pos = this.engine.getVehiclePosition(payload.playerId);
        this.audio.playHorn(payload.hornId as VehicleCustomization['hornId'], pos);
      }
    });

    sock.on('round:results', (res: RoundResultData) => {
      renderRoundResultsUI(this.uiLayer, res);
    });

    sock.on('match:results', (res: MatchResultData) => {
      if (this.room) {
        this.engine.enterPodiumScene(res, this.room);
      }
      renderMatchResultsUI(this.uiLayer, res, () => this.exitToMenu());
    });

    sock.on('chat:message', (msg) => {
      if (!this.room) return;
      this.room.chat.push(msg);
      if (this.room.phase === 'lobby') {
        this.renderLobby();
      }
    });

    sock.on('chat:emoji', (ev) => {
      showToast(`${ev.playerName}: ${ev.emoji}`, 'info');
    });
  }

  private renderLobby(): void {
    if (!this.room) return;
    renderLobbyUI(
      this.uiLayer,
      this.room,
      this.net,
      this.audio,
      () => this.exitToMenu(),
      (curMapId, onSelect) =>
        this.mapSelectorModal.open(curMapId, onSelect, (recMapId) =>
          this.mapRecordsModal.open(recMapId)
        ),
      (pid) => {
        this.inspectedLobbyPlayerId = pid;
        if (pid === null) {
          this.engine.resetLobbyCamera();
        } else {
          this.engine.lobbyShowroom.inspectPlayer(pid);
        }
        this.renderLobby();
      },
      this.inspectedLobbyPlayerId,
      (mapId) => this.mapRecordsModal.open(mapId)
    );
  }

  private clearPhaseTickTimers(): void {
    if (this.draftTickTimer) {
      clearInterval(this.draftTickTimer);
      this.draftTickTimer = null;
    }
    if (this.buildTickTimer) {
      clearInterval(this.buildTickTimer);
      this.buildTickTimer = null;
    }
  }

  private syncViewToRoomState(): void {
    if (!this.room) return;
    this.screen = 'room';
    this.clearPhaseTickTimers();

    if (this.room.phase === 'lobby') {
      this.engine.enterLobbyScene(this.room);
      this.renderLobby();
    } else if (this.room.phase === 'drafting') {
      this.engine.enterDraftPhase(this.room);
      this.renderRoomDraft();
      this.draftTickTimer = setInterval(() => {
        if (!this.room || this.room.phase !== 'drafting' || !this.room.draftState) {
          this.clearPhaseTickTimers();
          return;
        }
        this.room.draftState.waveTimeLeftSec = Math.max(0, this.room.draftState.waveTimeLeftSec - 1);
        const el = this.uiLayer.querySelector('#draft-timer');
        if (el) el.textContent = `⏱ ${Math.ceil(this.room.draftState.waveTimeLeftSec)}s`;
      }, 1000);
    } else if (this.room.phase === 'building') {
      this.syncDefaultToolToDraftHand();
      this.engine.enterBuildingPhase(this.room, false);
      this.renderRoomBuilder();
      this.buildTickTimer = setInterval(() => {
        if (!this.room || this.room.phase !== 'building') {
          this.clearPhaseTickTimers();
          return;
        }
        this.room.phaseTimeLeftSec = Math.max(0, this.room.phaseTimeLeftSec - 1);
        const el = this.uiLayer.querySelector('#bld-timer');
        if (el) el.textContent = `⏱ ${this.room.phaseTimeLeftSec}s`;
      }, 1000);
    } else if (this.room.phase === 'countdown' || this.room.phase === 'racing') {
      this.engine.enterRacingPhase(this.room, this.room.phase === 'countdown');
      const me = this.room.players.find((p) => p.id === this.net.playerId);
      const ownedTriggers = this.room.traps.filter((t) => t.ownerId === this.net.playerId);
      this.hud.mount({
        round: this.room.round,
        totalRounds: this.room.totalRounds,
        totalCheckpoints: this.room.track.checkpoints.length,
        isPractice: false,
        isSpectator: Boolean(me?.isSpectator || me?.eliminated),
        maxSpeedKmh: this.room.settings.maxSpeedKmh,
        ownedTriggerTraps: ownedTriggers,
      });
    }
  }

  private syncDefaultToolToDraftHand(): void {
    if (!this.room || this.room.settings.gameMode !== 'party_draft') return;
    const me = this.room.players.find((p) => p.id === this.net.playerId);
    const first = me?.draftInventory?.[0];
    if (!first) return;
    if (first.kind === 'eraser') {
      this.builderTool = 'eraser';
      this.engine.setBuildTool('eraser');
    } else if (first.kind === 'gadget') {
      this.selectedGadget = first.itemId as GadgetId;
      this.builderTool = 'gadget';
      this.engine.setGhostGadget(this.selectedGadget);
    } else {
      this.selectedTrap = first.itemId as TrapId;
      this.builderTool = 'trap';
      this.engine.setGhostTrap(this.selectedTrap);
    }
  }

  private renderRoomDraft(): void {
    if (!this.room || !this.room.draftState) return;
    renderDraftUI(
      this.uiLayer,
      this.room.draftState,
      this.room.players,
      this.net.playerId,
      this.audio,
      {
        onClaimCard: async (idx) => {
          const res = await this.net.claimDraftCard(idx);
          if (!res.ok && res.reason) showToast(res.reason, 'error');
        },
        onPreviewTrap: (id) => this.previewModal.openTrap(id),
        onPreviewGadget: (id) => this.previewModal.openGadget(id),
      }
    );
  }

  private renderRoomBuilder(): void {
    if (!this.room) return;
    const me = this.room.players.find((p) => p.id === this.net.playerId);
    renderBuilderUI(
      this.uiLayer,
      {
        round: this.room.round,
        totalRounds: this.room.totalRounds,
        timeLeftSec: this.room.phaseTimeLeftSec,
        credits: me?.roundCredits ?? 0,
        unlimitedBudget: this.room.settings.unlimitedBudget,
        gameMode: this.room.settings.gameMode,
        activeTab: this.builderTab,
        activeTool: this.builderTool,
        trapTierFilter: this.trapTierFilter,
        trapLethalityFilter: this.trapLethalityFilter,
        gadgetCategoryFilter: this.gadgetCatFilter,
        searchQuery: this.builderSearch,
        selectedTrap: this.selectedTrap,
        selectedGadget: this.selectedGadget,
        ghostRotDeg: this.engine.getGhostRotationDeg(),
        ghostSnapDeg: this.engine.ghostSnapDeg,
        enabledTraps: this.room.settings.enabledTraps,
        enabledGadgets: this.room.settings.enabledGadgets,
        draftInventory: me?.draftInventory ?? [],
        ready: Boolean(me?.ready),
        isPractice: false,
        practiceMaxSpeedKmh: this.room.settings.maxSpeedKmh,
        validityOk: false,
      },
      this.audio,
      {
        onSelectTab: (tab) => {
          this.builderTab = tab;
          if (tab === 'eraser') {
            this.builderTool = 'eraser';
            this.engine.setBuildTool('eraser');
          } else if (tab === 'gadgets') {
            this.builderTool = 'gadget';
            this.engine.setGhostGadget(this.selectedGadget);
          } else if (tab === 'traps') {
            this.builderTool = 'trap';
            this.engine.setGhostTrap(this.selectedTrap);
          }
          this.renderRoomBuilder();
        },
        onSelectTrap: (id) => {
          this.selectedTrap = id;
          this.builderTool = 'trap';
          this.engine.setGhostTrap(id);
          this.renderRoomBuilder();
        },
        onSelectGadget: (id) => {
          this.selectedGadget = id;
          this.builderTool = 'gadget';
          this.engine.setGhostGadget(id);
          this.renderRoomBuilder();
        },
        onSelectEraser: () => {
          this.builderTool = 'eraser';
          this.engine.setBuildTool('eraser');
          this.renderRoomBuilder();
        },
        onDiscardDraftItem: (uid) => {
          this.net.discardDraftItem(uid);
        },
        onPreviewTrap: (id) => this.previewModal.openTrap(id),
        onPreviewGadget: (id) => this.previewModal.openGadget(id),
        onFilterChange: (patch) => {
          if (patch.trapTierFilter !== undefined) this.trapTierFilter = patch.trapTierFilter;
          if (patch.trapLethalityFilter !== undefined) this.trapLethalityFilter = patch.trapLethalityFilter;
          if (patch.gadgetCategoryFilter !== undefined) this.gadgetCatFilter = patch.gadgetCategoryFilter;
          if (patch.searchQuery !== undefined) this.builderSearch = patch.searchQuery;
          this.renderRoomBuilder();
        },
        onRotate: (dir) => this.engine.rotateGhost(dir),
        onSetRotationDeg: (deg) => this.engine.setGhostRotationDeg(deg),
        onToggleSnap: () => {
          this.engine.toggleGhostSnap();
          this.renderRoomBuilder();
        },
        onUndo: () => this.net.undoBuild(),
        onRedo: () => this.net.redoBuild(),
        onDeleteSelected: () => this.engine.deleteSelectedTrap(),
        onReadyToggle: () => this.net.socket.emit('build:ready', !me?.ready),
      }
    );
  }

  private showMainMenu(): void {
    document.getElementById('btn-return-to-editor')?.remove();
    this.screen = 'menu';
    this.clearPhaseTickTimers();
    this.engine.enterMenuShowcase(this.customization);
    renderMainMenu(
      this.uiLayer,
      {
        playerName: this.playerName,
        customization: this.customization,
        connected: this.net.socket.connected,
      },
      this.audio,
      {
        onNameChange: (name) => {
          this.playerName = name.slice(0, 18) || 'Racer';
          localStorage.setItem(STORAGE_NAME_KEY, this.playerName);
          this.engine.setLocalDisplayName(this.playerName);
        },
        onQuickMatch: async () => {
          this.audio.startMusic();
          const res = await this.net.quickMatch({
            playerName: this.playerName,
            customization: this.customization,
          });
          if (!res.ok || !res.room) {
            showToast(res.error ?? 'Could not join Quick Match', 'error');
            return;
          }
          this.room = res.room;
          this.syncViewToRoomState();
        },
        onCreateRoom: () => {
          openCreateRoomModal({
            playerName: this.playerName,
            audio: this.audio,
            onCreate: async (opts) => {
              this.audio.startMusic();
              const res = await this.net.createRoom({
                playerName: this.playerName,
                roomName: opts.roomName,
                password: opts.password || undefined,
                isPublic: opts.isPublic,
                customization: this.customization,
                settings: opts.settings,
              });
              if (!res.ok || !res.room) {
                showToast(res.error ?? 'Failed to create room', 'error');
                return;
              }
              this.room = res.room;
              this.syncViewToRoomState();
            },
          });
        },
        onRoomBrowser: () => {
          openRoomBrowserModal(this.net, (code, pw) => this.joinRoomByCode(code, pw));
        },
        onJoinCode: (code) => {
          if (!code) return showToast('Enter a room invite code!', 'error');
          this.joinRoomByCode(code);
        },
        onPractice: (mapId) => {
          this.audio.startMusic();
          this.startSoloPractice(getMapById(mapId));
        },
        onGarage: () => {
          this.screen = 'garage';
          this.engine.mode = 'garage';
          renderGarageUI(
            this.uiLayer,
            this.customization,
            this.audio,
            (next) => {
              this.customization = next;
              localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(next));
              this.engine.updateShowcaseVehicle(next);
            },
            () => this.showMainMenu()
          );
        },
        onMapEditor: () => {
          this.screen = 'editor';
          const ed = new MapEditorController(
            this.engine,
            this.audio,
            this.net,
            (track, spawnOverride, returnToEditor) =>
              this.startSoloPractice(track, spawnOverride, returnToEditor),
            () => this.showMainMenu()
          );
          ed.render(this.uiLayer);
        },
        onProfile: () => {
          openProfileAndLeaderboardModal(this.net, this.profileId, this.playerName);
        },
        onAccount: () => {
          openAccountModal(this.net, () => {
            this.showMainMenu();
          });
        },
        onToggleLang: () => {
          setLocale(getLocale() === 'en' ? 'fa' : 'en');
        },
        onSettings: () => {
          openSettingsModal(this.engine, this.audio, this.input);
        },
        onHowToPlay: () => {
          openHowToPlayModal();
        },
      }
    );
  }

  private async joinRoomByCode(code: string, password?: string): Promise<void> {
    this.audio.startMusic();
    const res = await this.net.joinRoom({
      codeOrId: code,
      playerName: this.playerName,
      password,
      customization: this.customization,
    });
    if (!res.ok || !res.room) {
      showToast(res.error ?? 'Could not join room', 'error');
      return;
    }
    this.room = res.room;
    this.syncViewToRoomState();
  }

  private startSoloPractice(
    track = getMapById('sky_islands'),
    spawnOverride?: { position: { x: number; y: number; z: number }; yaw: number },
    returnToEditor?: () => void
  ): void {
    document.getElementById('btn-return-to-editor')?.remove();
    this.screen = 'practice';
    this.engine.clearPracticeAll();
    this.engine.practiceCredits = 999;
    this.engine.startPracticeRace(track, this.customization, spawnOverride);
    this.hud.mount({
      round: 1,
      totalRounds: 1,
      totalCheckpoints: track.checkpoints.length,
      isPractice: true,
      isSpectator: false,
      maxSpeedKmh: this.engine.practiceSettings.maxSpeedKmh,
      ownedTriggerTraps: [],
    });
    if (returnToEditor) {
      const btn = document.createElement('button');
      btn.id = 'btn-return-to-editor';
      btn.textContent = '← Return to Editor';
      btn.style.cssText =
        'position:fixed;bottom:18px;left:18px;z-index:60;padding:9px 18px;border-radius:999px;border:2px solid #38bdf8;background:rgba(15,23,42,0.92);color:#f8fafc;font-weight:800;font-size:13px;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,0.45);';
      btn.addEventListener('click', () => {
        btn.remove();
        this.screen = 'editor';
        this.engine.clearPracticeAll();
        returnToEditor();
      });
      document.body.appendChild(btn);
    }
  }

  private openPracticeBuilder(): void {
    const fakeRoom: RoomFullState = {
      roomId: 'practice',
      code: 'SANDBOX',
      name: 'Unlimited Sandbox',
      hostId: 'local',
      phase: 'building',
      round: 1,
      totalRounds: 1,
      phaseTimeLeftSec: 999,
      settings: { ...this.engine.practiceSettings, unlimitedBudget: true, gameMode: 'free_build' },
      track: this.engine.currentTrack,
      players: [],
      traps: this.engine.practiceTraps,
      gadgets: this.engine.practiceGadgets,
      draftState: null,
      undoStackCount: 0,
      redoStackCount: 0,
      chat: [],
    };
    this.engine.enterBuildingPhase(fakeRoom, true);
    if (this.builderTool === 'gadget') this.engine.setGhostGadget(this.selectedGadget);
    else if (this.builderTool === 'eraser') this.engine.setBuildTool('eraser');
    else this.engine.setGhostTrap(this.selectedTrap);

    const drawPracticeBuild = () => {
      renderBuilderUI(
        this.uiLayer,
        {
          round: 1,
          totalRounds: 1,
          timeLeftSec: 0,
          credits: this.engine.practiceCredits,
          unlimitedBudget: true,
          gameMode: 'free_build',
          activeTab: this.builderTab,
          activeTool: this.builderTool,
          trapTierFilter: this.trapTierFilter,
          trapLethalityFilter: this.trapLethalityFilter,
          gadgetCategoryFilter: this.gadgetCatFilter,
          searchQuery: this.builderSearch,
          selectedTrap: this.selectedTrap,
          selectedGadget: this.selectedGadget,
          ghostRotDeg: this.engine.getGhostRotationDeg(),
          ghostSnapDeg: this.engine.ghostSnapDeg,
          enabledTraps: this.engine.practiceSettings.enabledTraps,
          enabledGadgets: this.engine.practiceSettings.enabledGadgets,
          draftInventory: [],
          ready: false,
          isPractice: true,
          practiceMaxSpeedKmh: this.engine.practiceSettings.maxSpeedKmh,
          practiceWeather: this.engine.activeWeather,
          validityOk: false,
        },
        this.audio,
        {
          onSelectTab: (tab) => {
            this.builderTab = tab;
            if (tab === 'eraser') {
              this.builderTool = 'eraser';
              this.engine.setBuildTool('eraser');
            } else if (tab === 'gadgets') {
              this.builderTool = 'gadget';
              this.engine.setGhostGadget(this.selectedGadget);
            } else {
              this.builderTool = 'trap';
              this.engine.setGhostTrap(this.selectedTrap);
            }
            drawPracticeBuild();
          },
          onSelectTrap: (id) => {
            this.selectedTrap = id;
            this.builderTool = 'trap';
            this.engine.setGhostTrap(id);
            drawPracticeBuild();
          },
          onSelectGadget: (id) => {
            this.selectedGadget = id;
            this.builderTool = 'gadget';
            this.engine.setGhostGadget(id);
            drawPracticeBuild();
          },
          onSelectEraser: () => {
            this.builderTool = 'eraser';
            this.engine.setBuildTool('eraser');
            drawPracticeBuild();
          },
          onDiscardDraftItem: () => {},
          onPreviewTrap: (id) => this.previewModal.openTrap(id),
          onPreviewGadget: (id) => this.previewModal.openGadget(id),
          onFilterChange: (patch) => {
            if (patch.trapTierFilter !== undefined) this.trapTierFilter = patch.trapTierFilter;
            if (patch.trapLethalityFilter !== undefined) this.trapLethalityFilter = patch.trapLethalityFilter;
            if (patch.gadgetCategoryFilter !== undefined) this.gadgetCatFilter = patch.gadgetCategoryFilter;
            if (patch.searchQuery !== undefined) this.builderSearch = patch.searchQuery;
            drawPracticeBuild();
          },
          onRotate: (dir) => this.engine.rotateGhost(dir),
          onSetRotationDeg: (deg) => this.engine.setGhostRotationDeg(deg),
          onToggleSnap: () => {
            this.engine.toggleGhostSnap();
            drawPracticeBuild();
          },
          onUndo: () => {},
          onRedo: () => {},
          onDeleteSelected: () => this.engine.deleteSelectedTrap(),
          onSandboxChangeMap: () => {
            this.mapSelectorModal.open(
              this.engine.currentTrack.id,
              (mapId) => {
                this.startSoloPractice(getMapById(mapId));
                this.openPracticeBuilder();
              },
              (mapId) => this.mapRecordsModal.open(mapId)
            );
          },
          onSandboxMaxSpeed: (kmh) => {
            this.engine.practiceSettings.maxSpeedKmh = kmh;
            this.engine.practiceSettings.maxBoostedSpeedKmh =
              kmh + (this.engine.practiceSettings.turboSpeedBonusKmh ?? 20);
            drawPracticeBuild();
          },
          onSandboxWeather: (w) => {
            this.engine.practiceSettings.weather = w;
            this.engine.applyWeatherState(
              w,
              this.engine.practiceSettings.weatherIntensity,
              this.engine.practiceSettings.weatherPhysicsEnabled
            );
            drawPracticeBuild();
          },
          onSandboxOpenRecords: () => this.mapRecordsModal.open(this.engine.currentTrack.id),
          onSandboxClearTraps: () => {
            this.engine.clearPracticeTraps();
            showToast('Cleared Sandbox traps', 'info');
          },
          onSandboxClearGadgets: () => {
            this.engine.clearPracticeGadgets();
            showToast('Cleared Sandbox gadgets', 'info');
          },
          onSandboxClearAll: () => {
            this.engine.clearPracticeAll();
            showToast('Cleared all traps & gadgets', 'info');
          },
          onExitPractice: () => this.exitToMenu(),
          onReadyToggle: () => {
            this.engine.startPracticeRace(this.engine.currentTrack, this.customization);
            this.hud.mount({
              round: 1,
              totalRounds: 1,
              totalCheckpoints: this.engine.currentTrack.checkpoints.length,
              isPractice: true,
              isSpectator: false,
              maxSpeedKmh: this.engine.practiceSettings.maxSpeedKmh,
              ownedTriggerTraps: [],
            });
          },
        }
      );
    };
    drawPracticeBuild();
    void TRAP_REGISTRY;
    void GADGET_REGISTRY;
  }

  private exitToMenu(): void {
    this.clearPhaseTickTimers();
    if (this.room) {
      this.net.leaveRoom();
      this.room = null;
    }
    this.audio.updateEngine(0, false, false);
    this.showMainMenu();
  }
}

new RouzRunApp();
