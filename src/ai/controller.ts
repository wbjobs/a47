import { Vector2, GameState, Ball, Item, ExclamationEvent } from '../game/types';

function distance(a: Vector2, b: Vector2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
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

export class AIController {
  private decision: AIDecision;
  private lastDecisionTime: number = 0;
  private decisionInterval: number = 100;

  constructor() {
    this.decision = {
      direction: { x: 0, y: 0 },
      activateShield: false,
      activateMachineGun: false,
      targetExclamationId: null,
    };
  }

  makeDecision(state: GameState): AIDecision {
    const now = Date.now();
    if (now - this.lastDecisionTime < this.decisionInterval) {
      return this.decision;
    }
    this.lastDecisionTime = now;

    const player = state.player;
    const playerPos = player.position;

    const avoidanceVector = this.calculateAvoidanceVector(state.balls, playerPos, state.width, state.height);
    const itemVector = this.calculateItemTargetVector(state.items, playerPos, player.health, player.shieldActive, player.machineGunActive);
    const exclamationVector = this.calculateExclamationVector(state.exclamationEvents, playerPos);

    let moveVector = { x: 0, y: 0 };

    const dangerLevel = this.calculateDangerLevel(state.balls, playerPos);

    if (dangerLevel > 0.7) {
      moveVector = addVectors(moveVector, scaleVector(avoidanceVector, 2.5));
    } else if (dangerLevel > 0.3) {
      moveVector = addVectors(moveVector, scaleVector(avoidanceVector, 1.5));
    }

    if (dangerLevel < 0.6 && itemVector.x !== 0 || itemVector.y !== 0) {
      moveVector = addVectors(moveVector, scaleVector(itemVector, 1.0));
    }

    if (dangerLevel < 0.4 && exclamationVector.x !== 0 || exclamationVector.y !== 0) {
      moveVector = addVectors(moveVector, scaleVector(exclamationVector, 1.2));
    }

    if (moveVector.x === 0 && moveVector.y === 0) {
      const wanderAngle = Math.sin(now * 0.001) * 0.5 + Math.cos(now * 0.0013) * 0.5;
      moveVector = { x: Math.cos(wanderAngle), y: Math.sin(wanderAngle) };
    }

    moveVector = this.boundaryRepulsion(moveVector, playerPos, state.width, state.height);
    this.decision.direction = normalize(moveVector);

    this.decision.activateShield = this.shouldActivateShield(state);
    this.decision.activateMachineGun = this.shouldActivateMachineGun(state);

    const nearestExclamation = this.findNearestExclamation(state.exclamationEvents, playerPos);
    this.decision.targetExclamationId = nearestExclamation ? nearestExclamation.id : null;

    return this.decision;
  }

  private calculateAvoidanceVector(balls: Ball[], playerPos: Vector2, width: number, height: number): Vector2 {
    let avoidance = { x: 0, y: 0 };

    for (const ball of balls) {
      const dist = distance(playerPos, ball.position);
      const threatRadius = 150;

      if (dist < threatRadius) {
        const dangerWeight = Math.pow(1 - dist / threatRadius, 2);

        const toPlayer = {
          x: playerPos.x - ball.position.x,
          y: playerPos.y - ball.position.y,
        };
        const normalized = normalize(toPlayer);

        const speedFactor = Math.sqrt(ball.velocity.x ** 2 + ball.velocity.y ** 2) / 2;

        const futureDist = this.predictFutureDistance(playerPos, ball, 30);
        const futureWeight = futureDist < dist ? 1.5 : 1.0;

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

  private predictFutureDistance(playerPos: Vector2, ball: Ball, steps: number): number {
    const futureBallPos = {
      x: ball.position.x + ball.velocity.x * steps,
      y: ball.position.y + ball.velocity.y * steps,
    };
    return distance(playerPos, futureBallPos);
  }

  private calculateItemTargetVector(
    items: Item[],
    playerPos: Vector2,
    health: number,
    hasShield: boolean,
    hasMachineGun: boolean
  ): Vector2 {
    let bestItem: Item | null = null;
    let bestScore = -Infinity;

    for (const item of items) {
      const dist = distance(playerPos, item.position);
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

  private calculateExclamationVector(events: ExclamationEvent[], playerPos: Vector2): Vector2 {
    let bestEvent: ExclamationEvent | null = null;
    let bestScore = -Infinity;

    for (const event of events) {
      if (event.triggered) continue;

      const dist = distance(playerPos, event.position);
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

  private findNearestExclamation(events: ExclamationEvent[], playerPos: Vector2): ExclamationEvent | null {
    let nearest: ExclamationEvent | null = null;
    let minDist = Infinity;

    for (const event of events) {
      if (event.triggered) continue;
      const dist = distance(playerPos, event.position);
      if (dist < minDist) {
        minDist = dist;
        nearest = event;
      }
    }

    return nearest;
  }

  private calculateDangerLevel(balls: Ball[], playerPos: Vector2): number {
    let danger = 0;

    for (const ball of balls) {
      const dist = distance(playerPos, ball.position);
      const threatRadius = 200;

      if (dist < threatRadius) {
        danger += Math.pow(1 - dist / threatRadius, 2);
      }
    }

    return Math.min(1, danger / 3);
  }

  private boundaryRepulsion(vector: Vector2, pos: Vector2, width: number, height: number): Vector2 {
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

  private shouldActivateShield(state: GameState): boolean {
    const player = state.player;
    if (player.shieldActive) return false;

    const dangerLevel = this.calculateDangerLevel(state.balls, player.position);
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
