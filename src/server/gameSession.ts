import { GameEngine, CollisionStats } from '../game/engine';
import { AIController, AIPerformanceStats } from '../ai/controller';
import { FrameRecorder, ReplayMetadata, FrameRecord } from './frameRecorder';
import { GameState } from '../game/types';

export interface PerformanceMetrics {
  frame: number;
  aiDecisionTime: number;
  gameUpdateTime: number;
  totalFrameTime: number;
  collisionChecks: number;
  ballCount: number;
  bulletCount: number;
  itemCount: number;
  aiTimeout: boolean;
  frameTimeout: boolean;
  aiEarlyExit: boolean;
  collisionTime: number;
}

export interface AlertEvent {
  id: string;
  frame: number;
  timestamp: number;
  type: 'ai_timeout' | 'frame_timeout' | 'performance_warning' | 'ai_takeover';
  severity: 'warning' | 'error' | 'critical';
  message: string;
  metrics?: Partial<PerformanceMetrics>;
}

export interface GameSessionOptions {
  width?: number;
  height?: number;
  sessionId: string;
  onStateUpdate?: (state: GameState, metrics: PerformanceMetrics) => void;
  onGameOver?: (state: GameState) => void;
  onAlert?: (alert: AlertEvent) => void;
}

export class GameSession {
  private engine: GameEngine;
  private ai: AIController;
  private recorder: FrameRecorder;
  private gameLoop: NodeJS.Timeout | null = null;
  private running: boolean = false;
  private frameInterval: number = 20;
  private maxFrameTime: number = 18;
  private sessionId: string;
  private aiEnabled: boolean = true;
  private clientControlled: boolean = false;
  private consecutiveTimeouts: number = 0;
  private totalFrames: number = 0;
  private totalFrameTime: number = 0;
  private lastMetrics: PerformanceMetrics | null = null;
  private alerts: AlertEvent[] = [];
  private maxAlerts: number = 100;
  private width: number;
  private height: number;

  private onStateUpdate?: (state: GameState, metrics: PerformanceMetrics) => void;
  private onGameOver?: (state: GameState) => void;
  private onAlert?: (alert: AlertEvent) => void;

  constructor(options: GameSessionOptions) {
    this.sessionId = options.sessionId;
    this.width = options.width || 800;
    this.height = options.height || 600;
    this.engine = new GameEngine({
      width: this.width,
      height: this.height,
    });
    this.ai = new AIController(this.width, this.height);
    this.recorder = new FrameRecorder(options.sessionId);
    this.onStateUpdate = options.onStateUpdate;
    this.onGameOver = options.onGameOver;
    this.onAlert = options.onAlert;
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
    const frameStartTime = performance.now();
    this.totalFrames++;

    let aiDecisionTime = 0;
    let aiTimeout = false;
    let aiEarlyExit = false;
    let aiMetrics: AIPerformanceStats | null = null;

    if (this.aiEnabled && !this.clientControlled) {
      const aiStartTime = performance.now();

      try {
        const state = this.engine.getState();
        const decision = this.ai.makeDecision(state);

        aiDecisionTime = performance.now() - aiStartTime;
        aiMetrics = this.ai.getLastPerformance();
        aiEarlyExit = aiMetrics?.earlyExit || false;

        if (aiDecisionTime > this.maxFrameTime * 0.8) {
          aiTimeout = true;
          this.consecutiveTimeouts++;
          this.addAlert({
            id: this.generateAlertId(),
            frame: state.frame,
            timestamp: Date.now(),
            type: 'ai_timeout',
            severity: aiDecisionTime > this.maxFrameTime ? 'error' : 'warning',
            message: `AI 决策耗时 ${aiDecisionTime.toFixed(1)}ms，超过阈值 ${(this.maxFrameTime * 0.8).toFixed(0)}ms`,
            metrics: {
              aiDecisionTime,
              ballCount: state.balls.length,
              aiTimeout: true,
              aiEarlyExit,
            },
          });
        } else {
          this.consecutiveTimeouts = Math.max(0, this.consecutiveTimeouts - 0.5);
        }

        if (this.consecutiveTimeouts >= 3) {
          this.clientControlled = true;
          this.addAlert({
            id: this.generateAlertId(),
            frame: state.frame,
            timestamp: Date.now(),
            type: 'ai_takeover',
            severity: 'critical',
            message: `连续 ${this.consecutiveTimeouts} 帧 AI 超时，前端强制接管`,
            metrics: {
              aiDecisionTime,
              ballCount: state.balls.length,
            },
          });
        }

        this.engine.setPlayerDirection(decision.direction);

        if (decision.activateShield) {
          this.engine.activateShield();
        }
        if (decision.activateMachineGun) {
          this.engine.activateMachineGun();
        }
      } catch (error) {
        aiDecisionTime = performance.now() - aiStartTime;
        aiTimeout = true;
        this.consecutiveTimeouts++;

        this.addAlert({
          id: this.generateAlertId(),
          frame: this.engine.getState().frame,
          timestamp: Date.now(),
          type: 'ai_timeout',
          severity: 'error',
          message: `AI 决策异常: ${error instanceof Error ? error.message : 'Unknown error'}`,
          metrics: {
            aiDecisionTime,
            aiTimeout: true,
          },
        });

        if (this.consecutiveTimeouts >= 3) {
          this.clientControlled = true;
        }
      }
    }

    const gameUpdateStartTime = performance.now();
    const state = this.engine.update();
    const gameUpdateTime = performance.now() - gameUpdateStartTime;

    const collisionStats: CollisionStats = this.engine.getCollisionStats();
    const totalFrameTime = performance.now() - frameStartTime;
    this.totalFrameTime += totalFrameTime;

    const frameTimeout = totalFrameTime > this.frameInterval;
    if (frameTimeout) {
      this.addAlert({
        id: this.generateAlertId(),
        frame: state.frame,
        timestamp: Date.now(),
        type: 'frame_timeout',
        severity: totalFrameTime > this.frameInterval * 2 ? 'error' : 'warning',
        message: `帧计算耗时 ${totalFrameTime.toFixed(1)}ms，超过 20ms 帧间隔`,
        metrics: {
          frame: state.frame,
          totalFrameTime,
          gameUpdateTime,
          aiDecisionTime,
          collisionChecks: collisionStats.playerBallChecks + collisionStats.playerItemChecks + collisionStats.bulletBallChecks,
          ballCount: state.balls.length,
          bulletCount: state.bullets.length,
          frameTimeout: true,
          collisionTime: collisionStats.totalTime,
        },
      });
    }

    if (totalFrameTime > this.frameInterval * 0.8 && totalFrameTime <= this.frameInterval) {
      this.addAlert({
        id: this.generateAlertId(),
        frame: state.frame,
        timestamp: Date.now(),
        type: 'performance_warning',
        severity: 'warning',
        message: `帧计算耗时 ${totalFrameTime.toFixed(1)}ms，接近 20ms 阈值`,
        metrics: {
          frame: state.frame,
          totalFrameTime,
          ballCount: state.balls.length,
          bulletCount: state.bullets.length,
        },
      });
    }

    this.recorder.record(state);

    const metrics: PerformanceMetrics = {
      frame: state.frame,
      aiDecisionTime,
      gameUpdateTime,
      totalFrameTime,
      collisionChecks: collisionStats.playerBallChecks + collisionStats.playerItemChecks + collisionStats.bulletBallChecks,
      ballCount: state.balls.length,
      bulletCount: state.bullets.length,
      itemCount: state.items.length,
      aiTimeout,
      frameTimeout,
      aiEarlyExit,
      collisionTime: collisionStats.totalTime,
    };

    this.lastMetrics = metrics;

    if (this.onStateUpdate) {
      this.onStateUpdate(state, metrics);
    }

    if (state.gameOver && this.onGameOver) {
      this.onGameOver(state);
      this.stop();
    }
  }

  private generateAlertId(): string {
    return `alert_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  }

  private addAlert(alert: AlertEvent): void {
    this.alerts.push(alert);
    if (this.alerts.length > this.maxAlerts) {
      this.alerts.shift();
    }
    if (this.onAlert) {
      this.onAlert(alert);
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
    if (enabled) {
      this.clientControlled = false;
      this.consecutiveTimeouts = 0;
    }
  }

  isAIEnabled(): boolean {
    return this.aiEnabled;
  }

  isClientControlled(): boolean {
    return this.clientControlled;
  }

  setClientControlled(controlled: boolean): void {
    this.clientControlled = controlled;
    if (!controlled) {
      this.consecutiveTimeouts = 0;
    }
  }

  getRecorder(): FrameRecorder {
    return this.recorder;
  }

  setPlayerDirection(x: number, y: number): void {
    this.engine.setPlayerDirection({ x, y });
  }

  getLastMetrics(): PerformanceMetrics | null {
    return this.lastMetrics ? { ...this.lastMetrics } : null;
  }

  getAlerts(): AlertEvent[] {
    return [...this.alerts];
  }

  getAverageFrameTime(): number {
    return this.totalFrames > 0 ? this.totalFrameTime / this.totalFrames : 0;
  }

  restart(): void {
    this.stop();
    this.engine = new GameEngine(this.engine.getConfig());
    this.ai = new AIController(this.width, this.height);
    this.recorder.clear();
    this.consecutiveTimeouts = 0;
    this.clientControlled = false;
    this.alerts = [];
    this.totalFrames = 0;
    this.totalFrameTime = 0;
    this.lastMetrics = null;
    this.start();
  }

  getReplayMetadata(): ReplayMetadata {
    return this.recorder.getReplayMetadata();
  }

  getReplayFrames(startFrame: number = 0, endFrame?: number, frameStep: number = 1): FrameRecord[] {
    const allRecords = this.recorder.getRecords();
    if (allRecords.length === 0) return [];

    const firstFrame = allRecords[0].state.frame;
    const adjustedStart = Math.max(0, startFrame - firstFrame);
    const adjustedEnd = endFrame !== undefined 
      ? Math.min(allRecords.length, endFrame - firstFrame)
      : allRecords.length;

    const result: FrameRecord[] = [];
    for (let i = adjustedStart; i < adjustedEnd; i += frameStep) {
      if (i >= 0 && i < allRecords.length) {
        result.push(allRecords[i]);
      }
    }
    return result;
  }

  getFrameAtIndex(index: number): FrameRecord | null {
    const allRecords = this.recorder.getRecords();
    if (index < 0 || index >= allRecords.length) return null;
    return allRecords[index];
  }

  hasRecording(): boolean {
    return this.recorder.getRecordCount() > 0;
  }
}
