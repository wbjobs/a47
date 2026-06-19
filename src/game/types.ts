export interface Vector2 {
  x: number;
  y: number;
}

export interface Entity {
  id: string;
  position: Vector2;
  radius: number;
}

export type ItemType = 'shield' | 'machinegun' | 'health' | 'speed';
export type BallType = 'normal' | 'fast' | 'big';

export interface Player extends Entity {
  health: number;
  maxHealth: number;
  speed: number;
  shieldActive: boolean;
  shieldDuration: number;
  machineGunActive: boolean;
  machineGunDuration: number;
  machineGunCooldown: number;
  exclamationMarkActive: boolean;
  exclamationMarkDuration: number;
  score: number;
  direction: Vector2;
}

export interface Ball extends Entity {
  velocity: Vector2;
  type: BallType;
  damage: number;
}

export interface Item extends Entity {
  type: ItemType;
  duration: number;
}

export interface Bullet extends Entity {
  velocity: Vector2;
  damage: number;
  lifetime: number;
}

export interface GameState {
  frame: number;
  timestamp: number;
  player: Player;
  balls: Ball[];
  items: Item[];
  bullets: Bullet[];
  gameOver: boolean;
  score: number;
  width: number;
  height: number;
  exclamationEvents: ExclamationEvent[];
}

export interface ExclamationEvent {
  id: string;
  frame: number;
  position: Vector2;
  type: 'danger' | 'bonus' | 'surprise';
  triggered: boolean;
}

export interface GameConfig {
  width: number;
  height: number;
  fps: number;
  initialBallCount: number;
  ballSpawnInterval: number;
  itemSpawnInterval: number;
  exclamationMarkChance: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  width: 800,
  height: 600,
  fps: 50,
  initialBallCount: 5,
  ballSpawnInterval: 3000,
  itemSpawnInterval: 5000,
  exclamationMarkChance: 0.1,
};
