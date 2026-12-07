import './styles/main.css';
import {
  MatchResultData,
  RoomFullState,
  RoundResultData,
  TrapId,
  VehicleCustomization,
  createDefaultCustomization,
  getMapById,
} from '@rouzrun/shared';
import { AudioManager } from './audio/AudioManager.js';
import { GameEngine } from './engine/GameEngine.js';
import { InputManager } from './input/InputManager.js';
import { NetworkClient } from './network/NetworkClient.js';
import { renderBuilderUI, updateBuilderBanner } from './ui/BuilderUI.js';
import { renderGarageUI } from './ui/GarageUI.js';
import { HudUIController } from './ui/HudUI.js';
import { renderLobbyUI } from './ui/LobbyUI.js';
import { renderMainMenu } from './ui/MainMenuUI.js';
import { MapEditorController } from './ui/MapEditorUI.js';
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
  private room: RoomFullState | null = null;
  private selectedTrap: TrapId = 'rotating_hammer';
  private screen: 'menu' | 'garage' | 'editor' | 'room' | 'practice' = 'menu';

  constructor() {
    this.engine = new GameEngine(this.canvas, this.input, this.audio, this.net, this.customization);
    this.engine.particles.setPopupContainer(this.popupLayer);

    this.hud = new HudUIController(this.uiLayer, this.input, {
      onPauseExit: () => this.exitToMenu(),
      onOpenSettings: () => openSettingsModal(this.engine, this.audio, this.input),
      onTriggerTrap: (id) => this.net.socket.emit('race:triggerTrap', id),
      onSwitchCamera: () => {
        const mode = this.engine.camCtrl.cycleRaceCamera();
        showToast(`Camera: ${mode}`, 'info');
      },
      onBuildPractice: () => this.openPracticeBuilder(),
    });

    this.wireInputCallbacks();
    this.wireEngineCallbacks();
    this.wireNetworkEvents();

    this.showMainMenu();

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
  }

  private wireEngineCallbacks(): void {
    this.engine.onBuildValidityChange = (valid, reason) => {
      updateBuilderBanner(this.uiLayer, valid, reason);
    };

    this.engine.onPracticeFinish = (timeMs) => {
      showToast(`🏁 Practice Finish! Time: ${(timeMs / 1000).toFixed(2)}s`, 'success');
    };

    this.engine.onHudTick = (st) => {
      if (this.screen !== 'room' && this.screen !== 'practice') return;
      if (this.engine.mode !== 'racing' && this.engine.mode !== 'countdown' && this.engine.mode !== 'practice_race') {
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
      this.syncViewToRoomState();
    });

    sock.on('room:playerJoined', (p) => {
      if (!this.room) return;
      if (!this.room.players.some((x) => x.id === p.id)) {
        this.room.players.push(p);
      }
      if (this.room.phase === 'lobby') {
        this.engine.enterLobbyScene(this.room);
        renderLobbyUI(this.uiLayer, this.room, this.net, this.audio, () => this.exitToMenu());
      }
    });

    sock.on('room:playerLeft', (pid) => {
      if (!this.room) return;
      this.room.players = this.room.players.filter((x) => x.id !== pid);
      if (this.room.phase === 'lobby') {
        this.engine.enterLobbyScene(this.room);
        renderLobbyUI(this.uiLayer, this.room, this.net, this.audio, () => this.exitToMenu());
      }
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
      this.syncViewToRoomState();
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
      this.audio.playTrapHit(ev.hitWord);
      this.engine.particles.emit(ev.position, '#fbbf24', 10, 9, 0.85, 0.6);
      this.engine.triggerPowerUpToast(ev.hitWord, ev.position);
      this.hud.pushFeed(`💥 ${ev.victimName} hit ${ev.ownerName}'s trap!`);
      if (ev.victimId === this.net.playerId) {
        this.engine.camCtrl.triggerShake(0.45, 0.25);
      }
    });

    sock.on('race:horn', (payload) => {
      if (payload.playerId !== this.net.playerId) {
        this.audio.playHorn(payload.hornId as VehicleCustomization['hornId']);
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
        renderLobbyUI(this.uiLayer, this.room, this.net, this.audio, () => this.exitToMenu());
      }
    });

    sock.on('chat:emoji', (ev) => {
      showToast(`${ev.playerName}: ${ev.emoji}`, 'info');
    });
  }

  private syncViewToRoomState(): void {
    if (!this.room) return;
    this.screen = 'room';

    if (this.room.phase === 'lobby') {
      this.engine.enterLobbyScene(this.room);
      renderLobbyUI(this.uiLayer, this.room, this.net, this.audio, () => this.exitToMenu());
    } else if (this.room.phase === 'building') {
      this.engine.enterBuildingPhase(this.room, false);
      this.renderRoomBuilder();
      // Countdown timer UI sync
      const timerTick = setInterval(() => {
        if (!this.room || this.room.phase !== 'building') {
          clearInterval(timerTick);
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
        isSpectator: Boolean(me?.isSpectator),
        ownedTriggerTraps: ownedTriggers,
      });
    }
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
        selectedTrap: this.selectedTrap,
        enabledTraps: this.room.settings.enabledTraps,
        ready: Boolean(me?.ready),
        isPractice: false,
        validityOk: false,
      },
      this.audio,
      {
        onSelectTrap: (id) => {
          this.selectedTrap = id;
          this.engine.setGhostTrap(id);
          this.renderRoomBuilder();
        },
        onRotate: (dir) => this.engine.rotateGhost(dir),
        onUndo: () => this.net.undoBuild(),
        onRedo: () => this.net.redoBuild(),
        onDeleteSelected: () => this.engine.deleteSelectedTrap(),
        onReadyToggle: () => this.net.socket.emit('build:ready', !me?.ready),
      }
    );
  }

  private showMainMenu(): void {
    this.screen = 'menu';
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
            onCreate: async (opts) => {
              this.audio.startMusic();
              const res = await this.net.createRoom({
                playerName: this.playerName,
                roomName: opts.roomName,
                password: opts.password || undefined,
                isPublic: opts.isPublic,
                customization: this.customization,
                settings: {
                  mapId: opts.mapId,
                  rounds: opts.rounds,
                  maxPlayers: opts.maxPlayers,
                  preset: opts.preset,
                  aiOpponents: opts.aiOpponents,
                },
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
            (track) => this.startSoloPractice(track),
            () => this.showMainMenu()
          );
          ed.render(this.uiLayer);
        },
        onProfile: () => {
          openProfileAndLeaderboardModal(this.net, this.profileId, this.playerName);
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

  private startSoloPractice(track = getMapById('sky_islands')): void {
    this.screen = 'practice';
    this.engine.practiceTraps = [];
    this.engine.practiceCredits = 200;
    this.engine.startPracticeRace(track, this.customization);
    this.hud.mount({
      round: 1,
      totalRounds: 1,
      totalCheckpoints: track.checkpoints.length,
      isPractice: true,
      isSpectator: false,
      ownedTriggerTraps: [],
    });
  }

  private openPracticeBuilder(): void {
    const fakeRoom: RoomFullState = {
      roomId: 'practice',
      code: 'SOLO',
      name: 'Practice',
      hostId: 'local',
      phase: 'building',
      round: 1,
      totalRounds: 1,
      phaseTimeLeftSec: 999,
      settings: { ...this.engine.practiceSettings, unlimitedBudget: true },
      track: this.engine.currentTrack,
      players: [],
      traps: this.engine.practiceTraps,
      undoStackCount: 0,
      redoStackCount: 0,
      chat: [],
    };
    this.engine.enterBuildingPhase(fakeRoom, true);
    const drawPracticeBuild = () => {
      renderBuilderUI(
        this.uiLayer,
        {
          round: 1,
          totalRounds: 1,
          timeLeftSec: 0,
          credits: this.engine.practiceCredits,
          unlimitedBudget: true,
          selectedTrap: this.selectedTrap,
          enabledTraps: this.engine.practiceSettings.enabledTraps,
          ready: false,
          isPractice: true,
          validityOk: false,
        },
        this.audio,
        {
          onSelectTrap: (id) => {
            this.selectedTrap = id;
            this.engine.setGhostTrap(id);
            drawPracticeBuild();
          },
          onRotate: (dir) => this.engine.rotateGhost(dir),
          onUndo: () => {},
          onRedo: () => {},
          onDeleteSelected: () => this.engine.deleteSelectedTrap(),
          onReadyToggle: () => {
            this.engine.startPracticeRace(this.engine.currentTrack, this.customization);
            this.hud.mount({
              round: 1,
              totalRounds: 1,
              totalCheckpoints: this.engine.currentTrack.checkpoints.length,
              isPractice: true,
              isSpectator: false,
              ownedTriggerTraps: [],
            });
          },
        }
      );
    };
    drawPracticeBuild();
  }

  private exitToMenu(): void {
    if (this.room) {
      this.net.leaveRoom();
      this.room = null;
    }
    this.audio.updateEngine(0, false, false);
    this.showMainMenu();
  }
}

new RouzRunApp();
