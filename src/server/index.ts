import * as WebSocket from 'ws';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { GameSession, PerformanceMetrics, AlertEvent } from './gameSession';
import { FrameRecord, ReplayMetadata } from './frameRecorder';
import { GameState } from '../game/types';

interface ClientMessage {
  type: string;
  data?: any;
}

interface ServerMessage {
  type: string;
  data?: any;
}

export class AIServer {
  private wss: WebSocket.Server;
  private httpServer: http.Server;
  private sessions: Map<string, GameSession> = new Map();
  private clientSessions: Map<WebSocket, string> = new Map();
  private port: number;

  constructor(port: number = 8080) {
    this.port = port;
    this.httpServer = this.createHttpServer();
    this.wss = new WebSocket.Server({ server: this.httpServer });
    this.setupWebSocketHandlers();
  }

  private createHttpServer(): http.Server {
    return http.createServer((req, res) => {
      const url = req.url || '/';
      let filePath = path.join(__dirname, '../../public', url === '/' ? 'index.html' : url);

      const extname = path.extname(filePath);
      let contentType = 'text/html';
      switch (extname) {
        case '.js':
          contentType = 'text/javascript';
          break;
        case '.css':
          contentType = 'text/css';
          break;
        case '.json':
          contentType = 'application/json';
          break;
      }

      fs.readFile(filePath, (err, content) => {
        if (err) {
          res.writeHead(404);
          res.end('Not Found');
        } else {
          res.writeHead(200, { 'Content-Type': contentType });
          res.end(content);
        }
      });
    });
  }

  private setupWebSocketHandlers(): void {
    this.wss.on('connection', (ws: WebSocket) => {
      console.log('New client connected');

      if (!this.clientSessions.has(ws) && this.sessions.size === 1) {
        const sessionId = Array.from(this.sessions.keys())[0];
        this.clientSessions.set(ws, sessionId);
        this.sendMessage(ws, {
          type: 'session_started',
          data: { sessionId },
        });
        console.log(`Auto-associated client to existing session: ${sessionId.substring(0, 15)}...`);
      }

      ws.on('message', (message: string) => {
        try {
          const msg: ClientMessage = JSON.parse(message);
          this.handleMessage(ws, msg);
        } catch (err) {
          console.error('Error parsing message:', err);
          this.sendError(ws, 'Invalid message format');
        }
      });

      ws.on('close', () => {
        console.log('Client disconnected');
        this.handleDisconnect(ws);
      });

      ws.on('error', (err) => {
        console.error('WebSocket error:', err);
      });
    });
  }

  private handleMessage(ws: WebSocket, msg: ClientMessage): void {
    switch (msg.type) {
      case 'start':
        this.handleStart(ws, msg.data);
        break;
      case 'stop':
        this.handleStop(ws);
        break;
      case 'restart':
        this.handleRestart(ws);
        break;
      case 'pause':
        this.handlePause(ws);
        break;
      case 'resume':
        this.handleResume(ws);
        break;
      case 'set_ai_enabled':
        this.handleSetAIEnabled(ws, msg.data);
        break;
      case 'get_state':
        this.handleGetState(ws);
        break;
      case 'get_recording':
        this.handleGetRecording(ws);
        break;
      case 'player_input':
        this.handlePlayerInput(ws, msg.data);
        break;
      case 'request_ai_control':
        this.handleRequestAIControl(ws);
        break;
      case 'get_metrics':
        this.handleGetMetrics(ws);
        break;
      case 'get_alerts':
        this.handleGetAlerts(ws);
        break;
      case 'get_replay_metadata':
        this.handleGetReplayMetadata(ws);
        break;
      case 'get_replay_frames':
        this.handleGetReplayFrames(ws, msg.data);
        break;
      case 'get_frame_at_index':
        this.handleGetFrameAtIndex(ws, msg.data);
        break;
      default:
        this.sendError(ws, `Unknown message type: ${msg.type}`);
    }
  }

  private generateSessionId(): string {
    return 'session_' + Math.random().toString(36).substring(2, 11);
  }

  private handleStart(ws: WebSocket, data?: any): void {
    const existingSessionId = this.clientSessions.get(ws);
    if (existingSessionId) {
      const existingSession = this.sessions.get(existingSessionId);
      if (existingSession && existingSession.isRunning()) {
        this.sendError(ws, 'Session already running');
        return;
      }
    }

    const sessionId = data?.sessionId || this.generateSessionId();
    const width = data?.width || 800;
    const height = data?.height || 600;

    const session = new GameSession({
      sessionId,
      width,
      height,
      onStateUpdate: (state: GameState, metrics: PerformanceMetrics) => {
        if (ws.readyState === WebSocket.OPEN) {
          this.sendState(ws, state);
          this.sendMetrics(ws, metrics);

          const clientControlled = session.isClientControlled();
          if (clientControlled) {
            this.sendClientTakeover(ws, metrics);
          }
        }
      },
      onGameOver: (state: GameState) => {
        if (ws.readyState === WebSocket.OPEN) {
          this.sendGameOver(ws, state);
        }
      },
      onAlert: (alert: AlertEvent) => {
        if (ws.readyState === WebSocket.OPEN) {
          this.sendAlert(ws, alert);
        }
      },
    });

    this.sessions.set(sessionId, session);
    this.clientSessions.set(ws, sessionId);

    session.start();

    this.sendMessage(ws, {
      type: 'session_started',
      data: {
        sessionId,
        aiEnabled: session.isAIEnabled(),
        frameInterval: 20,
      },
    });

    console.log(`Session ${sessionId} started`);
  }

  private handleStop(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      session.stop();
      this.sendMessage(ws, {
        type: 'session_stopped',
        data: {
          sessionId,
          frameCount: session.getRecorder().getRecordCount(),
          averageFrameTime: session.getAverageFrameTime(),
        },
      });
    }
  }

  private handleRestart(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      session.restart();
      this.sendMessage(ws, {
        type: 'session_restarted',
        data: { sessionId },
      });
    }
  }

  private handlePause(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) return;

    const session = this.sessions.get(sessionId);
    if (session) {
      session.stop();
      this.sendMessage(ws, { type: 'paused' });
    }
  }

  private handleResume(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) return;

    const session = this.sessions.get(sessionId);
    if (session && !session.isGameOver()) {
      session.start();
      this.sendMessage(ws, { type: 'resumed' });
    }
  }

  private handleSetAIEnabled(ws: WebSocket, data: any): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) return;

    const session = this.sessions.get(sessionId);
    if (session) {
      session.setAIEnabled(data?.enabled ?? true);
      this.sendMessage(ws, {
        type: 'ai_status',
        data: {
          enabled: session.isAIEnabled(),
          clientControlled: session.isClientControlled(),
        },
      });
    }
  }

  private handleRequestAIControl(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) return;

    const session = this.sessions.get(sessionId);
    if (session) {
      session.setClientControlled(false);
      session.setAIEnabled(true);
      this.sendMessage(ws, {
        type: 'ai_control_resumed',
        data: {
          enabled: true,
          clientControlled: false,
        },
      });
      console.log(`AI control resumed for session ${sessionId}`);
    }
  }

  private handleGetMetrics(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      const metrics = session.getLastMetrics();
      this.sendMessage(ws, {
        type: 'metrics_data',
        data: {
          current: metrics,
          averageFrameTime: session.getAverageFrameTime(),
          clientControlled: session.isClientControlled(),
        },
      });
    }
  }

  private handleGetAlerts(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      const alerts = session.getAlerts();
      this.sendMessage(ws, {
        type: 'alerts_data',
        data: {
          alerts: alerts.slice(-20),
          total: alerts.length,
        },
      });
    }
  }

  private handleGetState(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      this.sendState(ws, session.getState());
    }
  }

  private handleGetRecording(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      const records = session.getRecorder().getRecords();
      this.sendMessage(ws, {
        type: 'recording_data',
        data: {
          sessionId,
          frameCount: records.length,
          records: records.slice(0, 100),
        },
      });
    }
  }

  private handlePlayerInput(ws: WebSocket, data: any): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) return;

    const session = this.sessions.get(sessionId);
    if (session) {
      session.setPlayerDirection(data?.x || 0, data?.y || 0);
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (sessionId) {
      const session = this.sessions.get(sessionId);
      if (session) {
        session.stop();
        this.sessions.delete(sessionId);
      }
      this.clientSessions.delete(ws);
      console.log(`Session ${sessionId} cleaned up`);
    }
  }

  private sendMessage(ws: WebSocket, message: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  private sendState(ws: WebSocket, state: GameState): void {
    this.sendMessage(ws, {
      type: 'game_state',
      data: state,
    });
  }

  private sendMetrics(ws: WebSocket, metrics: PerformanceMetrics): void {
    this.sendMessage(ws, {
      type: 'performance_metrics',
      data: metrics,
    });
  }

  private sendAlert(ws: WebSocket, alert: AlertEvent): void {
    this.sendMessage(ws, {
      type: 'alert',
      data: alert,
    });
  }

  private sendClientTakeover(ws: WebSocket, metrics: PerformanceMetrics): void {
    this.sendMessage(ws, {
      type: 'client_takeover',
      data: {
        reason: 'ai_timeout',
        consecutiveTimeouts: 3,
        metrics,
      },
    });
  }

  private sendGameOver(ws: WebSocket, state: GameState): void {
    this.sendMessage(ws, {
      type: 'game_over',
      data: {
        score: state.score,
        frame: state.frame,
        player: state.player,
      },
    });
  }

  private sendError(ws: WebSocket, message: string): void {
    this.sendMessage(ws, {
      type: 'error',
      data: { message },
    });
  }

  private handleGetReplayMetadata(ws: WebSocket): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      const metadata = session.getReplayMetadata();
      this.sendMessage(ws, {
        type: 'replay_metadata',
        data: metadata,
      });
    }
  }

  private handleGetReplayFrames(ws: WebSocket, data: any): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      const startFrame = data?.startFrame || 0;
      const endFrame = data?.endFrame;
      const frameStep = data?.frameStep || 1;
      const frames = session.getReplayFrames(startFrame, endFrame, frameStep);
      
      this.sendMessage(ws, {
        type: 'replay_frames',
        data: {
          sessionId,
          frameCount: frames.length,
          startFrame,
          endFrame,
          frameStep,
          frames,
        },
      });
    }
  }

  private handleGetFrameAtIndex(ws: WebSocket, data: any): void {
    const sessionId = this.clientSessions.get(ws);
    if (!sessionId) {
      this.sendError(ws, 'No active session');
      return;
    }

    const session = this.sessions.get(sessionId);
    if (session) {
      const index = data?.index || 0;
      const frame = session.getFrameAtIndex(index);
      this.sendMessage(ws, {
        type: 'replay_frame',
        data: {
          sessionId,
          index,
          frame,
        },
      });
    }
  }

  start(): void {
    this.httpServer.listen(this.port, () => {
      console.log(`AI Server running on http://localhost:${this.port}`);
      console.log(`WebSocket server ready`);
    });
  }

  stop(): void {
    for (const session of this.sessions.values()) {
      session.stop();
    }
    this.sessions.clear();
    this.wss.close();
    this.httpServer.close();
  }
}

const server = new AIServer(8080);
server.start();
