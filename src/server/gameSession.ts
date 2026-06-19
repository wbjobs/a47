import { GameEngine } from '../game/engine';
import { AIController } from '../ai/controller';
import { FrameRecorder } from './frameRecorder';
import { GameState } from '../game/types';

export interface GameSessionOptions {
  width?: number;
  height?: number;
  sessionId: string;
  onStateUpdate?: (state: GameState) => void;
  onGameOver?: (state: GameState) => void;
}

export class GameSession {
  private engine: GameEngine;
  private ai: AIController;
  private recorder: FrameRecorder;
  private gameLoop: NodeJS.Timeout | null = null;
  private running: boolean = false;
  private frameInterval: number = 20;
  private sessionId: string;
  private aiEnabled: boolean = true;
  private onStateUpdate?: (state: GameState) => void;
  private onGameOver?: (state: GameState) => void;

  constructor(options: GameSessionOptions) {
    this.sessionId = options.sessionId;
    this.engine = new GameEngine({
      width: options.width || 800,
      height: options.height || 600,
    });
    this.ai = new AIController();
    this.recorder = new FrameRecorder(options.sessionId);
    this.onStateUpdate = options.onStateUpdate;
    this.onGameOver = options.onGameOver;
  }

  start(): void {
    if (this.running) return;

    this.running = true;
    this.recorder.start();
    this.gameLoop = setInterval(() => this.tick(), this.frameInterval);
  }

  stop(): void {
    if (!this.running) return;

    this.running = false;
    if (this.gameLoop) {
      clearInterval(this.gameLoop);
      this.gameLoop = null;
    }
    this.recorder.stop();
  }

  private tick(): void {
    if (this.aiEnabled) {
      const state = this.engine.getState();
      const decision = this.ai.makeDecision(state);
      this.engine.setPlayerDirection(decision.direction);

      if (decision.activateShield) {
        this.engine.activateShield();
      }
      if (decision.activateMachineGun) {
        this.engine.activateMachineGun();
      }
    }

    const state = this.engine.update();
    this.recorder.record(state);

    if (this.onStateUpdate) {
      this.onStateUpdate(state);
    }

    if (state.gameOver && this.onGameOver) {
      this.onGameOver(state);
      this.stop();
    }
  }

  getState(): GameState {
    return this.engine.getState();
  }

  getSessionId(): string {
    return this.sessionId;
  }

  isRunning(): boolean {
    return this.running;
  }

  isGameOver(): boolean {
    return this.engine.getState().gameOver;
  }

  setAIEnabled(enabled: boolean): void {
    this.aiEnabled = enabled;
  }

  isAIEnabled(): boolean {
    return this.aiEnabled;
  }

  getRecorder(): FrameRecorder {
    return this.recorder;
  }

  setPlayerDirection(x: number, y: number): void {
    this.engine.setPlayerDirection({ x, y });
  }

  restart(): void {
    this.stop();
    this.engine = new GameEngine(this.engine.getConfig());
    this.ai = new AIController();
    this.recorder.clear();
    this.start();
  }
}
