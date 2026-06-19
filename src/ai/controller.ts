import { Vector2, GameState, Ball, Item, ExclamationEvent } from '../game/types';
import { QuadTree } from '../game/quadTree';

function distanceSq(a: Vector2, b: Vector2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function distance(a: Vector2, b: Vector2): number {
  return Math.sqrt(distanceSq(a, b));
}

function normalize(v: Vector2): Vector2 {
  const len = Math.sqrt(v.x * v.x + v.y * v.y);
  if (len === 0) return { x: 0, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

function addVectors(a: Vector2, b: Vector2): Vector2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

function scaleVector(v: Vector2, s: number): Vector2 {
  return { x: v.x * s, y: v.y * s };
}

export interface AIDecision {
  direction: Vector2;
  activateShield: boolean;
  activateMachineGun: boolean;
  targetExclamationId: string | null;
}

export interface AIPerformanceStats {
  decisionTime: number;
  timeoutCount: number;
  totalDecisions: number;
  ballCount: number;
  checksPerformed: number;
  earlyExit: boolean;
}

export class AIController {
  private decision: AIDecision;
  private lastDecisionTime: number = 0;
  private decisionInterval: number = 20;
  private maxDecisionTime: number = 15;
  private timeoutCount: number = 0;
  private totalDecisions: number = 0;
  private lastPerformance: AIPerformanceStats | null = null;
  private ballQuadTree: QuadTree<Ball>;
  private fallbackDirection: Vector2 = { x: 0, y: 0 };

  constructor(width: number = 800, height: number = 600) {
    this.decision = {
      direction: { x: 0, y: 0 },
      activateShield: false,
      activateMachineGun: false,
      targetExclamationId: null,
    };
    this.ballQuadTree = new QuadTree<Ball>({
      x: 0,
      y: 0,
      width,
      height,
    });
  }

  makeDecision(state: GameState): AIDecision {
    const startTime = performance.now();
    this.totalDecisions++;

    const now = Date.now();
    if (now - this.lastDecisionTime < this.decisionInterval) {
      return this.decision;
    }
    this.lastDecisionTime = now;

    const player = state.player;
    const playerPos = player.position;

    let earlyExit = false;
    let checksPerformed = 0;

    try {
      this.ballQuadTree.clear();
      this.ballQuadTree.insertAll(state.balls);

      const elapsed1 = performance.now() - startTime;
      if (elapsed1 > this.maxDecisionTime) {
        throw new Error('Timeout during quad tree build');
      }

      const dangerLevel = this.calculateDangerLevelFast(state.balls, playerPos, checksPerformed, startTime);
      checksPerformed++;

      const elapsed2 = performance.now() - startTime;
      if (elapsed2 > this.maxDecisionTime) {
        return this.createFallbackDecision(dangerLevel, state, startTime);
      }

      let moveVector: Vector2;

      if (dangerLevel > 0.7) {
        const avoidanceVector = this.calculateAvoidanceVectorFast(
          state.balls,
          playerPos,
          state.width,
          state.height,
          checksPerformed,
          startTime
        );
        moveVector = scaleVector(avoidanceVector, 2.5);
      } else {
        const avoidanceVector = this.calculateAvoidanceVectorFast(
          state.balls,
          playerPos,
          state.width,
          state.height,
          checksPerformed,
          startTime
        );
        checksPerformed++;

        const elapsed3 = performance.now() - startTime;
        if (elapsed3 > this.maxDecisionTime) {
          moveVector = dangerLevel > 0.3
            ? scaleVector(avoidanceVector, 1.5)
            : avoidanceVector;
          earlyExit = true;
        } else {
          moveVector = dangerLevel > 0.3
            ? scaleVector(avoidanceVector, 1.5)
            : avoidanceVector;

          if (dangerLevel < 0.6) {
            const itemVector = this.calculateItemTargetVectorFast(
              state.items,
              playerPos,
              player.health,
              player.shieldActive,
              player.machineGunActive,
              checksPerformed,
              startTime
            );
            checksPerformed++;

            if (itemVector.x !== 0 || itemVector.y !== 0) {
              moveVector = addVectors(moveVector, scaleVector(itemVector, 1.0));
            }
          }

          const elapsed4 = performance.now() - startTime;
          if (dangerLevel < 0.4 && elapsed4 <= this.maxDecisionTime * 0.8) {
            const exclamationVector = this.calculateExclamationVectorFast(
              state.exclamationEvents,
              playerPos,
              checksPerformed,
              startTime
            );
            checksPerformed++;

            if (exclamationVector.x !== 0 || exclamationVector.y !== 0) {
              moveVector = addVectors(moveVector, scaleVector(exclamationVector, 1.2));
            }
          }
        }
      }

      const elapsed5 = performance.now() - startTime;
      if (elapsed5 > this.maxDecisionTime) {
        moveVector = this.boundaryRepulsionFast(moveVector, playerPos, state.width, state.height);
        this.decision.direction = normalize(moveVector);
        this.fallbackDirection = this.decision.direction;
        this.recordPerformance(startTime, state, checksPerformed, true);
        return this.decision;
      }

      if (moveVector.x === 0 && moveVector.y === 0) {
        const wanderAngle = Math.sin(now * 0.001) * 0.5 + Math.cos(now * 0.0013) * 0.5;
        moveVector = { x: Math.cos(wanderAngle), y: Math.sin(wanderAngle) };
      }

      moveVector = this.boundaryRepulsionFast(moveVector, playerPos, state.width, state.height);
      this.decision.direction = normalize(moveVector);
      this.fallbackDirection = this.decision.direction;

      const elapsed6 = performance.now() - startTime;
      if (elapsed6 <= this.maxDecisionTime * 0.9) {
        this.decision.activateShield = this.shouldActivateShield(state, dangerLevel);
        this.decision.activateMachineGun = this.shouldActivateMachineGun(state);

        const nearestExclamation = this.findNearestExclamationFast(
          state.exclamationEvents,
          playerPos
        );
        this.decision.targetExclamationId = nearestExclamation ? nearestExclamation.id : null;
      }

      this.recordPerformance(startTime, state, checksPerformed, earlyExit);
      return this.decision;

    } catch (error) {
      this.timeoutCount++;
      this.decision.direction = this.fallbackDirection;
      this.decision.activateShield = this.shouldActivateShield(state, 0.8);
      this.decision.activateMachineGun = this.shouldActivateMachineGun(state);
      this.recordPerformance(startTime, state, checksPerformed, true);
      return this.decision;
    }
  }

  private createFallbackDecision(
    dangerLevel: number,
    state: GameState,
    startTime: number
  ): AIDecision {
    this.timeoutCount++;

    if (dangerLevel > 0.5) {
      const player = state.player;
      const center = { x: state.width / 2, y: state.height / 2 };
      const toCenter = normalize({
        x: center.x - player.position.x,
        y: center.y - player.position.y,
      });
      this.decision.direction = toCenter;
    } else {
      this.decision.direction = this.fallbackDirection;
    }

    this.decision.activateShield = this.shouldActivateShield(state, dangerLevel);
    this.decision.activateMachineGun = this.shouldActivateMachineGun(state);
    this.decision.targetExclamationId = null;

    this.recordPerformance(startTime, state, 0, true);
    return this.decision;
  }

  private recordPerformance(
    startTime: number,
    state: GameState,
    checksPerformed: number,
    earlyExit: boolean
  ): void {
    this.lastPerformance = {
      decisionTime: performance.now() - startTime,
      timeoutCount: this.timeoutCount,
      totalDecisions: this.totalDecisions,
      ballCount: state.balls.length,
      checksPerformed,
      earlyExit,
    };
  }

  getLastPerformance(): AIPerformanceStats | null {
    return this.lastPerformance ? { ...this.lastPerformance } : null;
  }

  getTimeoutCount(): number {
    return this.timeoutCount;
  }

  private checkTimeout(startTime: number, checks: number, maxChecks: number = 100): boolean {
    if (checks > maxChecks) return true;
    return performance.now() - startTime > this.maxDecisionTime;
  }

  private calculateAvoidanceVectorFast(
    balls: Ball[],
    playerPos: Vector2,
    width: number,
    height: number,
    checksPerformed: number,
    startTime: number
  ): Vector2 {
    let avoidance = { x: 0, y: 0 };
    const threatRadiusSq = 150 * 150;

    const nearbyBalls = this.ballQuadTree.retrieveInRadius(playerPos, 150);
    const ballsToCheck = nearbyBalls.length > 0 ? nearbyBalls : balls;

    let checks = 0;
    for (const ball of ballsToCheck) {
      checks++;
      if (this.checkTimeout(startTime, checksPerformed + checks, 30)) break;

      const distSq = distanceSq(playerPos, ball.position);

      if (distSq < threatRadiusSq) {
        const dist = Math.sqrt(distSq);
        const threatRadius = 150;
        const dangerWeight = Math.pow(1 - dist / threatRadius, 2);

        const toPlayer = {
          x: playerPos.x - ball.position.x,
          y: playerPos.y - ball.position.y,
        };
        const normalized = normalize(toPlayer);

        const speedFactor = Math.sqrt(ball.velocity.x ** 2 + ball.velocity.y ** 2) / 2;
        const futureDistSq = this.predictFutureDistanceSq(playerPos, ball, 30);
        const futureWeight = futureDistSq < distSq ? 1.5 : 1.0;

        avoidance.x += normalized.x * dangerWeight * speedFactor * futureWeight;
        avoidance.y += normalized.y * dangerWeight * speedFactor * futureWeight;

        const perp = { x: -normalized.y, y: normalized.x };
        const sideFactor = ball.velocity.x * perp.x + ball.velocity.y * perp.y > 0 ? 1 : -1;
        avoidance.x += perp.x * dangerWeight * 0.3 * sideFactor;
        avoidance.y += perp.y * dangerWeight * 0.3 * sideFactor;
      }
    }

    return avoidance;
  }

  private predictFutureDistanceSq(playerPos: Vector2, ball: Ball, steps: number): number {
    const futureBallPos = {
      x: ball.position.x + ball.velocity.x * steps,
      y: ball.position.y + ball.velocity.y * steps,
    };
    return distanceSq(playerPos, futureBallPos);
  }

  private calculateDangerLevelFast(
    balls: Ball[],
    playerPos: Vector2,
    checksPerformed: number,
    startTime: number
  ): number {
    let danger = 0;
    const threatRadiusSq = 200 * 200;

    const nearbyBalls = this.ballQuadTree.retrieveInRadius(playerPos, 200);
    const ballsToCheck = nearbyBalls.length > 0 ? nearbyBalls : balls.slice(0, 20);

    let checks = 0;
    for (const ball of ballsToCheck) {
      checks++;
      if (this.checkTimeout(startTime, checksPerformed + checks, 20)) break;

      const distSq = distanceSq(playerPos, ball.position);

      if (distSq < threatRadiusSq) {
        const dist = Math.sqrt(distSq);
        const threatRadius = 200;
        danger += Math.pow(1 - dist / threatRadius, 2);
      }
    }

    return Math.min(1, danger / 3);
  }

  private calculateItemTargetVectorFast(
    items: Item[],
    playerPos: Vector2,
    health: number,
    hasShield: boolean,
    hasMachineGun: boolean,
    checksPerformed: number,
    startTime: number
  ): Vector2 {
    let bestItem: Item | null = null;
    let bestScore = -Infinity;

    let checks = 0;
    for (const item of items) {
      checks++;
      if (this.checkTimeout(startTime, checksPerformed + checks, 10)) break;

      const distSq = distanceSq(playerPos, item.position);
      const dist = Math.sqrt(distSq);
      let value = 0;

      switch (item.type) {
        case 'health':
          value = (1 - health / 100) * 100 + 30;
          break;
        case 'shield':
          value = hasShield ? 10 : 60;
          break;
        case 'machinegun':
          value = hasMachineGun ? 10 : 50;
          break;
        case 'speed':
          value = 30;
          break;
      }

      const score = value - dist * 0.1;

      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!bestItem) return { x: 0, y: 0 };

    return normalize({
      x: bestItem.position.x - playerPos.x,
      y: bestItem.position.y - playerPos.y,
    });
  }

  private calculateExclamationVectorFast(
    events: ExclamationEvent[],
    playerPos: Vector2,
    checksPerformed: number,
    startTime: number
  ): Vector2 {
    let bestEvent: ExclamationEvent | null = null;
    let bestScore = -Infinity;

    let checks = 0;
    for (const event of events) {
      checks++;
      if (this.checkTimeout(startTime, checksPerformed + checks, 5)) break;

      if (event.triggered) continue;

      const distSq = distanceSq(playerPos, event.position);
      const dist = Math.sqrt(distSq);
      let value = 0;

      switch (event.type) {
        case 'bonus':
          value = 80;
          break;
        case 'surprise':
          value = 70;
          break;
        case 'danger':
          value = -30;
          break;
      }

      const score = value - dist * 0.05;

      if (score > bestScore) {
        bestScore = score;
        bestEvent = event;
      }
    }

    if (!bestEvent || bestScore < 0) return { x: 0, y: 0 };

    return normalize({
      x: bestEvent.position.x - playerPos.x,
      y: bestEvent.position.y - playerPos.y,
    });
  }

  private findNearestExclamationFast(
    events: ExclamationEvent[],
    playerPos: Vector2
  ): ExclamationEvent | null {
    let nearest: ExclamationEvent | null = null;
    let minDistSq = Infinity;

    for (const event of events) {
      if (event.triggered) continue;
      const distSq = distanceSq(playerPos, event.position);
      if (distSq < minDistSq) {
        minDistSq = distSq;
        nearest = event;
      }
    }

    return nearest;
  }

  private boundaryRepulsionFast(
    vector: Vector2,
    pos: Vector2,
    width: number,
    height: number
  ): Vector2 {
    const margin = 60;
    const repulsionStrength = 1.5;
    let result = { ...vector };

    if (pos.x < margin) {
      result.x += (margin - pos.x) / margin * repulsionStrength;
    } else if (pos.x > width - margin) {
      result.x -= (pos.x - (width - margin)) / margin * repulsionStrength;
    }

    if (pos.y < margin) {
      result.y += (margin - pos.y) / margin * repulsionStrength;
    } else if (pos.y > height - margin) {
      result.y -= (pos.y - (height - margin)) / margin * repulsionStrength;
    }

    return result;
  }

  private shouldActivateShield(state: GameState, dangerLevel: number): boolean {
    const player = state.player;
    if (player.shieldActive) return false;

    const lowHealth = player.health < 35;

    return dangerLevel > 0.7 || lowHealth;
  }

  private shouldActivateMachineGun(state: GameState): boolean {
    const player = state.player;
    if (player.machineGunActive) return false;

    const ballCount = state.balls.length;
    const hasShield = player.shieldActive;

    return ballCount > 6 || (hasShield && ballCount > 3);
  }
}
