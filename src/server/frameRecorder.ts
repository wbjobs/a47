import { GameState, ItemType, Player } from '../game/types';
import * as fs from 'fs';
import * as path from 'path';

export interface FrameRecord {
  frame: number;
  timestamp: number;
  state: GameState;
}

export type ReplayEventType = 
  | 'shield_activated'
  | 'shield_deactivated'
  | 'machinegun_activated'
  | 'machinegun_deactivated'
  | 'exclamation_triggered'
  | 'item_picked_up'
  | 'player_damaged'
  | 'game_over'
  | 'ball_destroyed'
  | 'bullet_fired';

export interface ReplayEvent {
  frame: number;
  time: number;
  type: ReplayEventType;
  description: string;
  position?: { x: number; y: number };
  itemType?: ItemType;
  exclamationType?: 'danger' | 'bonus' | 'surprise';
  damage?: number;
  score?: number;
}

export interface ReplayHeatmapCell {
  x: number;
  y: number;
  count: number;
  normalized: number;
}

export interface ReplayMetadata {
  sessionId: string;
  totalFrames: number;
  duration: number;
  fps: number;
  startTimestamp: number;
  endTimestamp: number;
  finalScore: number;
  finalHealth: number;
  width: number;
  height: number;
  events: ReplayEvent[];
  heatmap: ReplayHeatmapCell[];
  maxHeatmapValue: number;
  totalDistanceTraveled: number;
  itemsPickedUp: number;
  ballsDestroyed: number;
  damageDealt: number;
  damageTaken: number;
}

export class FrameRecorder {
  private records: FrameRecord[] = [];
  private maxRecords: number = 10000;
  private sessionId: string;
  private recording: boolean = false;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  start(): void {
    this.recording = true;
    this.records = [];
  }

  stop(): void {
    this.recording = false;
  }

  record(state: GameState): void {
    if (!this.recording) return;

    const record: FrameRecord = {
      frame: state.frame,
      timestamp: Date.now(),
      state: JSON.parse(JSON.stringify(state)),
    };

    this.records.push(record);

    if (this.records.length > this.maxRecords) {
      this.records.shift();
    }
  }

  getRecords(): FrameRecord[] {
    return [...this.records];
  }

  getRecordCount(): number {
    return this.records.length;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  saveToFile(filePath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const data = JSON.stringify({
        sessionId: this.sessionId,
        recordCount: this.records.length,
        records: this.records,
      }, null, 2);

      fs.writeFile(filePath, data, 'utf8', (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  clear(): void {
    this.records = [];
  }

  getReplayMetadata(): ReplayMetadata {
    if (this.records.length === 0) {
      return {
        sessionId: this.sessionId,
        totalFrames: 0,
        duration: 0,
        fps: 50,
        startTimestamp: 0,
        endTimestamp: 0,
        finalScore: 0,
        finalHealth: 0,
        width: 800,
        height: 600,
        events: [],
        heatmap: [],
        maxHeatmapValue: 0,
        totalDistanceTraveled: 0,
        itemsPickedUp: 0,
        ballsDestroyed: 0,
        damageDealt: 0,
        damageTaken: 0,
      };
    }

    const startRecord = this.records[0];
    const endRecord = this.records[this.records.length - 1];
    const fps = 50;
    const frameInterval = 1000 / fps;

    const events: ReplayEvent[] = [];
    let prevPlayerState: Player | null = null;
    let prevBallsCount: number = 0;
    let prevItemsCount: number = 0;
    let prevTriggeredExclamations: Set<string> = new Set();
    let prevBulletCount: number = 0;

    const heatmapGridSize = 20;
    const width = startRecord.state.width;
    const height = startRecord.state.height;
    const gridCols = Math.ceil(width / heatmapGridSize);
    const gridRows = Math.ceil(height / heatmapGridSize);
    const heatmapGrid: number[][] = Array(gridRows).fill(null).map(() => Array(gridCols).fill(0));

    let totalDistance = 0;
    let prevPosition: { x: number; y: number } | null = null;
    let itemsPickedUp = 0;
    let ballsDestroyed = 0;
    let damageTaken = 0;
    let damageDealt = 0;

    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i];
      const state = record.state;
      const player = state.player;
      const time = (record.frame - startRecord.frame) * frameInterval;

      if (prevPosition) {
        const dx = player.position.x - prevPosition.x;
        const dy = player.position.y - prevPosition.y;
        totalDistance += Math.sqrt(dx * dx + dy * dy);
      }
      prevPosition = { ...player.position };

      const gridX = Math.floor(player.position.x / heatmapGridSize);
      const gridY = Math.floor(player.position.y / heatmapGridSize);
      if (gridX >= 0 && gridX < gridCols && gridY >= 0 && gridY < gridRows) {
        heatmapGrid[gridY][gridX]++;
      }

      if (prevPlayerState) {
        if (!prevPlayerState.shieldActive && player.shieldActive) {
          events.push({
            frame: record.frame,
            time,
            type: 'shield_activated',
            description: '🛡️ 激活防护罩',
            position: { ...player.position },
          });
        }
        if (prevPlayerState.shieldActive && !player.shieldActive) {
          events.push({
            frame: record.frame,
            time,
            type: 'shield_deactivated',
            description: '防护罩结束',
            position: { ...player.position },
          });
        }
        if (!prevPlayerState.machineGunActive && player.machineGunActive) {
          events.push({
            frame: record.frame,
            time,
            type: 'machinegun_activated',
            description: '🔫 激活机关枪',
            position: { ...player.position },
          });
        }
        if (prevPlayerState.machineGunActive && !player.machineGunActive) {
          events.push({
            frame: record.frame,
            time,
            type: 'machinegun_deactivated',
            description: '机关枪结束',
            position: { ...player.position },
          });
        }

        if (prevPlayerState.health > player.health) {
          const dmg = prevPlayerState.health - player.health;
          damageTaken += dmg;
          events.push({
            frame: record.frame,
            time,
            type: 'player_damaged',
            description: `💥 受到 ${Math.round(dmg)} 点伤害`,
            position: { ...player.position },
            damage: dmg,
          });
        }

        if (state.items.length < prevItemsCount) {
          itemsPickedUp += prevItemsCount - state.items.length;
          const newItemTypes = new Set(state.items.map(it => it.id));
          for (const prevItem of (this.records[Math.max(0, i - 1)].state.items)) {
            if (!newItemTypes.has(prevItem.id)) {
              events.push({
                frame: record.frame,
                time,
                type: 'item_picked_up',
                description: `✨ 拾取道具: ${this.getItemTypeName(prevItem.type)}`,
                position: { ...prevItem.position },
                itemType: prevItem.type,
              });
            }
          }
        }

        if (state.balls.length < prevBallsCount) {
          const destroyed = prevBallsCount - state.balls.length;
          ballsDestroyed += destroyed;
          damageDealt += destroyed * 10;
        }

        if (state.bullets.length > prevBulletCount) {
          if (events.length === 0 || events[events.length - 1].type !== 'bullet_fired' || 
              events[events.length - 1].frame !== record.frame) {
            events.push({
              frame: record.frame,
              time,
              type: 'bullet_fired',
              description: '💨 机关枪发射',
              position: { ...player.position },
            });
          }
        }
      }

      for (const event of state.exclamationEvents) {
        if (event.triggered && !prevTriggeredExclamations.has(event.id)) {
          prevTriggeredExclamations.add(event.id);
          let desc = '';
          switch (event.type) {
            case 'danger': desc = '❗ 危险惊叹号 - 大量小球来袭！'; break;
            case 'bonus': desc = '❗ 奖励惊叹号 - 获得分数与生命！'; break;
            case 'surprise': desc = '❗ 惊喜惊叹号 - 全屏道具！'; break;
          }
          events.push({
            frame: record.frame,
            time,
            type: 'exclamation_triggered',
            description: desc,
            position: { ...event.position },
            exclamationType: event.type,
          });
        }
      }

      if (state.gameOver && (i === this.records.length - 1 || !this.records[i + 1].state.gameOver)) {
        events.push({
          frame: record.frame,
          time,
          type: 'game_over',
          description: `🏁 游戏结束！最终得分：${state.score}`,
          position: { ...player.position },
          score: state.score,
        });
      }

      prevPlayerState = JSON.parse(JSON.stringify(player));
      prevBallsCount = state.balls.length;
      prevItemsCount = state.items.length;
      prevBulletCount = state.bullets.length;
    }

    const heatmap: ReplayHeatmapCell[] = [];
    let maxHeatmapValue = 0;

    for (let y = 0; y < gridRows; y++) {
      for (let x = 0; x < gridCols; x++) {
        const count = heatmapGrid[y][x];
        if (count > 0) {
          heatmap.push({
            x: x * heatmapGridSize + heatmapGridSize / 2,
            y: y * heatmapGridSize + heatmapGridSize / 2,
            count,
            normalized: 0,
          });
          if (count > maxHeatmapValue) {
            maxHeatmapValue = count;
          }
        }
      }
    }

    for (const cell of heatmap) {
      cell.normalized = maxHeatmapValue > 0 ? cell.count / maxHeatmapValue : 0;
    }

    return {
      sessionId: this.sessionId,
      totalFrames: this.records.length,
      duration: (endRecord.frame - startRecord.frame) * frameInterval,
      fps,
      startTimestamp: startRecord.timestamp,
      endTimestamp: endRecord.timestamp,
      finalScore: endRecord.state.score,
      finalHealth: endRecord.state.player.health,
      width,
      height,
      events: events.sort((a, b) => a.frame - b.frame),
      heatmap,
      maxHeatmapValue,
      totalDistanceTraveled: Math.round(totalDistance),
      itemsPickedUp,
      ballsDestroyed,
      damageDealt,
      damageTaken: Math.round(damageTaken),
    };
  }

  private getItemTypeName(type: ItemType): string {
    switch (type) {
      case 'shield': return '🛡️ 防护罩';
      case 'machinegun': return '🔫 机关枪';
      case 'health': return '❤️ 生命恢复';
      case 'speed': return '⚡ 速度提升';
      default: return type;
    }
  }
}
