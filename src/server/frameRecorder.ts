import { GameState } from '../game/types';
import * as fs from 'fs';
import * as path from 'path';

export interface FrameRecord {
  frame: number;
  timestamp: number;
  state: GameState;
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
}
