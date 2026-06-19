import { Vector2, Player, Ball, Item, Bullet, GameState, GameConfig, DEFAULT_CONFIG, ExclamationEvent, ItemType, BallType } from './types';

function generateId(): string {
  return Math.random().toString(36).substring(2, 11);
}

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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createPlayer(x: number, y: number): Player {
  return {
    id: generateId(),
    position: { x, y },
    radius: 15,
    health: 100,
    maxHealth: 100,
    speed: 3,
    shieldActive: false,
    shieldDuration: 0,
    machineGunActive: false,
    machineGunDuration: 0,
    machineGunCooldown: 0,
    exclamationMarkActive: false,
    exclamationMarkDuration: 0,
    score: 0,
    direction: { x: 0, y: 0 },
  };
}

function createBall(config: GameConfig): Ball {
  const types: BallType[] = ['normal', 'fast', 'big'];
  const typeWeights = [0.7, 0.2, 0.1];
  let rand = Math.random();
  let type: BallType = 'normal';
  for (let i = 0; i < types.length; i++) {
    rand -= typeWeights[i];
    if (rand <= 0) {
      type = types[i];
      break;
    }
  }

  let radius = 10;
  let speed = 2;
  let damage = 10;

  switch (type) {
    case 'fast':
      radius = 8;
      speed = 4;
      damage = 8;
      break;
    case 'big':
      radius = 20;
      speed = 1.2;
      damage = 25;
      break;
  }

  const side = Math.floor(Math.random() * 4);
  let x: number, y: number, vx: number, vy: number;

  switch (side) {
    case 0:
      x = Math.random() * config.width;
      y = -radius;
      vx = (Math.random() - 0.5) * speed;
      vy = speed;
      break;
    case 1:
      x = config.width + radius;
      y = Math.random() * config.height;
      vx = -speed;
      vy = (Math.random() - 0.5) * speed;
      break;
    case 2:
      x = Math.random() * config.width;
      y = config.height + radius;
      vx = (Math.random() - 0.5) * speed;
      vy = -speed;
      break;
    default:
      x = -radius;
      y = Math.random() * config.height;
      vx = speed;
      vy = (Math.random() - 0.5) * speed;
  }

  return {
    id: generateId(),
    position: { x, y },
    radius,
    velocity: { x: vx, y: vy },
    type,
    damage,
  };
}

function createItem(config: GameConfig): Item {
  const types: ItemType[] = ['shield', 'machinegun', 'health', 'speed'];
  const type = types[Math.floor(Math.random() * types.length)];

  let duration = 10000;
  let radius = 12;

  switch (type) {
    case 'shield':
      duration = 8000;
      break;
    case 'machinegun':
      duration = 6000;
      break;
    case 'health':
      duration = 0;
      break;
    case 'speed':
      duration = 5000;
      break;
  }

  return {
    id: generateId(),
    position: {
      x: 50 + Math.random() * (config.width - 100),
      y: 50 + Math.random() * (config.height - 100),
    },
    radius,
    type,
    duration,
  };
}

function createExclamationEvent(config: GameConfig, frame: number): ExclamationEvent {
  const types: Array<'danger' | 'bonus' | 'surprise'> = ['danger', 'bonus', 'surprise'];
  const type = types[Math.floor(Math.random() * types.length)];

  return {
    id: generateId(),
    frame,
    position: {
      x: 100 + Math.random() * (config.width - 200),
      y: 100 + Math.random() * (config.height - 200),
    },
    type,
    triggered: false,
  };
}

export class GameEngine {
  private config: GameConfig;
  private state: GameState;
  private lastBallSpawn: number = 0;
  private lastItemSpawn: number = 0;
  private lastExclamation: number = 0;
  private frameCount: number = 0;
  private frameInterval: number;

  constructor(config: Partial<GameConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.frameInterval = 1000 / this.config.fps;
    this.state = this.createInitialState();
  }

  private createInitialState(): GameState {
    const player = createPlayer(this.config.width / 2, this.config.height / 2);
    const balls: Ball[] = [];

    for (let i = 0; i < this.config.initialBallCount; i++) {
      balls.push(createBall(this.config));
    }

    return {
      frame: 0,
      timestamp: Date.now(),
      player,
      balls,
      items: [],
      bullets: [],
      gameOver: false,
      score: 0,
      width: this.config.width,
      height: this.config.height,
      exclamationEvents: [],
    };
  }

  getState(): GameState {
    return JSON.parse(JSON.stringify(this.state));
  }

  getConfig(): GameConfig {
    return { ...this.config };
  }

  setPlayerDirection(direction: Vector2): void {
    const normalized = normalize(direction);
    this.state.player.direction = normalized;
  }

  activateShield(): void {
    if (this.state.player.shieldActive) return;
    this.state.player.shieldActive = true;
    this.state.player.shieldDuration = 8000;
  }

  activateMachineGun(): void {
    if (this.state.player.machineGunActive) return;
    this.state.player.machineGunActive = true;
    this.state.player.machineGunDuration = 6000;
    this.state.player.machineGunCooldown = 0;
  }

  update(): GameState {
    if (this.state.gameOver) return this.getState();

    this.frameCount++;
    this.state.frame = this.frameCount;
    this.state.timestamp = Date.now();
    const dt = this.frameInterval;

    this.updatePlayer(dt);
    this.updateBalls(dt);
    this.updateBullets(dt);
    this.updateItems();
    this.updatePowerups(dt);
    this.checkCollisions();
    this.spawnEntities();
    this.updateExclamationEvents();

    if (this.state.player.health <= 0) {
      this.state.gameOver = true;
    }

    return this.getState();
  }

  private updatePlayer(dt: number): void {
    const player = this.state.player;
    const speed = player.speed;
    const dir = player.direction;

    let newX = player.position.x + dir.x * speed;
    let newY = player.position.y + dir.y * speed;

    newX = clamp(newX, player.radius, this.config.width - player.radius);
    newY = clamp(newY, player.radius, this.config.height - player.radius);

    player.position.x = newX;
    player.position.y = newY;

    if (player.machineGunActive && player.machineGunCooldown <= 0) {
      this.fireMachineGun();
      player.machineGunCooldown = 100;
    }
  }

  private fireMachineGun(): void {
    const player = this.state.player;
    const directions = [
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
    ];

    for (const dir of directions) {
      this.state.bullets.push({
        id: generateId(),
        position: { ...player.position },
        radius: 4,
        velocity: { x: dir.x * 8, y: dir.y * 8 },
        damage: 10,
        lifetime: 2000,
      });
    }
  }

  private updateBalls(dt: number): void {
    for (const ball of this.state.balls) {
      ball.position.x += ball.velocity.x;
      ball.position.y += ball.velocity.y;

      if (ball.position.x - ball.radius < 0 || ball.position.x + ball.radius > this.config.width) {
        ball.velocity.x *= -1;
        ball.position.x = clamp(ball.position.x, ball.radius, this.config.width - ball.radius);
      }
      if (ball.position.y - ball.radius < 0 || ball.position.y + ball.radius > this.config.height) {
        ball.velocity.y *= -1;
        ball.position.y = clamp(ball.position.y, ball.radius, this.config.height - ball.radius);
      }
    }
  }

  private updateBullets(dt: number): void {
    const bullets = this.state.bullets;
    for (let i = bullets.length - 1; i >= 0; i--) {
      const bullet = bullets[i];
      bullet.position.x += bullet.velocity.x;
      bullet.position.y += bullet.velocity.y;
      bullet.lifetime -= dt;

      if (
        bullet.lifetime <= 0 ||
        bullet.position.x < -50 ||
        bullet.position.x > this.config.width + 50 ||
        bullet.position.y < -50 ||
        bullet.position.y > this.config.height + 50
      ) {
        bullets.splice(i, 1);
      }
    }
  }

  private updateItems(): void {
  }

  private updatePowerups(dt: number): void {
    const player = this.state.player;

    if (player.shieldActive) {
      player.shieldDuration -= dt;
      if (player.shieldDuration <= 0) {
        player.shieldActive = false;
        player.shieldDuration = 0;
      }
    }

    if (player.machineGunActive) {
      player.machineGunDuration -= dt;
      player.machineGunCooldown -= dt;
      if (player.machineGunDuration <= 0) {
        player.machineGunActive = false;
        player.machineGunDuration = 0;
        player.machineGunCooldown = 0;
      }
    }

    if (player.exclamationMarkActive) {
      player.exclamationMarkDuration -= dt;
      if (player.exclamationMarkDuration <= 0) {
        player.exclamationMarkActive = false;
        player.exclamationMarkDuration = 0;
      }
    }
  }

  private checkCollisions(): void {
    const player = this.state.player;

    for (let i = this.state.balls.length - 1; i >= 0; i--) {
      const ball = this.state.balls[i];
      const dist = distance(player.position, ball.position);

      if (dist < player.radius + ball.radius) {
        if (!player.shieldActive) {
          player.health -= ball.damage;
        }
        this.state.balls.splice(i, 1);
        this.state.score += 5;
        player.score = this.state.score;
      }
    }

    for (let i = this.state.items.length - 1; i >= 0; i--) {
      const item = this.state.items[i];
      const dist = distance(player.position, item.position);

      if (dist < player.radius + item.radius) {
        this.applyItem(item);
        this.state.items.splice(i, 1);
        this.state.score += 20;
        player.score = this.state.score;
      }
    }

    for (let bi = this.state.bullets.length - 1; bi >= 0; bi--) {
      const bullet = this.state.bullets[bi];
      for (let bai = this.state.balls.length - 1; bai >= 0; bai--) {
        const ball = this.state.balls[bai];
        const dist = distance(bullet.position, ball.position);

        if (dist < bullet.radius + ball.radius) {
          this.state.bullets.splice(bi, 1);
          this.state.balls.splice(bai, 1);
          this.state.score += 10;
          player.score = this.state.score;
          break;
        }
      }
    }
  }

  private applyItem(item: Item): void {
    const player = this.state.player;

    switch (item.type) {
      case 'shield':
        this.activateShield();
        break;
      case 'machinegun':
        this.activateMachineGun();
        break;
      case 'health':
        player.health = Math.min(player.maxHealth, player.health + 30);
        break;
      case 'speed':
        player.speed = 5;
        setTimeout(() => {
          player.speed = 3;
        }, item.duration);
        break;
    }
  }

  private spawnEntities(): void {
    const now = this.state.timestamp;

    if (now - this.lastBallSpawn > this.config.ballSpawnInterval) {
      this.state.balls.push(createBall(this.config));
      this.lastBallSpawn = now;
    }

    if (now - this.lastItemSpawn > this.config.itemSpawnInterval && this.state.items.length < 3) {
      this.state.items.push(createItem(this.config));
      this.lastItemSpawn = now;
    }
  }

  private updateExclamationEvents(): void {
    const player = this.state.player;

    if (Math.random() < this.config.exclamationMarkChance * 0.01 && this.state.exclamationEvents.length < 2) {
      this.state.exclamationEvents.push(createExclamationEvent(this.config, this.state.frame));
    }

    for (let i = this.state.exclamationEvents.length - 1; i >= 0; i--) {
      const event = this.state.exclamationEvents[i];
      const dist = distance(player.position, event.position);

      if (dist < player.radius + 20 && !event.triggered) {
        event.triggered = true;
        this.triggerExclamation(event);
        this.state.exclamationEvents.splice(i, 1);
      } else if (this.state.frame - event.frame > 180) {
        this.state.exclamationEvents.splice(i, 1);
      }
    }
  }

  private triggerExclamation(event: ExclamationEvent): void {
    const player = this.state.player;
    player.exclamationMarkActive = true;
    player.exclamationMarkDuration = 3000;

    switch (event.type) {
      case 'danger':
        for (let i = 0; i < 8; i++) {
          this.state.balls.push(createBall(this.config));
        }
        break;
      case 'bonus':
        this.state.score += 100;
        player.score = this.state.score;
        player.health = Math.min(player.maxHealth, player.health + 20);
        break;
      case 'surprise':
        this.activateShield();
        this.activateMachineGun();
        break;
    }
  }
}
