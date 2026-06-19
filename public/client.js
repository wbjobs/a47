class GameClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.gameState = null;
    this.aiEnabled = true;
    this.clientControlled = false;
    this.sessionId = null;
    this.alerts = [];
    this.timeoutCount = 0;
    this.averageFrameTime = 0;
    this.lastFrameTime = 0;
    this.keys = {};
    this.localPlayerDirection = { x: 0, y: 0 };
    this.frameTimeoutThreshold = 20;
    this.serverTimedOut = false;
    this.lastServerUpdate = 0;
    this.localSimulationRunning = false;

    this.canvas = document.getElementById('gameCanvas');
    this.ctx = this.canvas.getContext('2d');

    this.initEventListeners();
    this.connect();
    this.startLocalGameLoop();
  }

  initEventListeners() {
    document.getElementById('startBtn').addEventListener('click', () => this.startGame());
    document.getElementById('pauseBtn').addEventListener('click', () => this.togglePause());
    document.getElementById('restartBtn').addEventListener('click', () => this.restartGame());
    document.getElementById('toggleAIBtn').addEventListener('click', () => this.toggleAI());
    document.getElementById('playAgainBtn').addEventListener('click', () => {
      document.getElementById('gameOverOverlay').classList.remove('active');
      this.restartGame();
    });
    document.getElementById('resumeAIBtn').addEventListener('click', () => this.resumeAIControl());

    document.addEventListener('keydown', (e) => this.handleKeyDown(e));
    document.addEventListener('keyup', (e) => this.handleKeyUp(e));

    window.addEventListener('focus', () => {
      if (this.serverTimedOut && this.connected) {
        this.send({ type: 'get_state' });
      }
    });
  }

  connect() {
    this.updateStatus('connecting', '连接中...');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;

    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      this.connected = true;
      this.serverTimedOut = false;
      this.updateStatus('connected', '已连接');
    };

    this.ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        this.lastServerUpdate = Date.now();
        this.serverTimedOut = false;
        this.handleMessage(message);
      } catch (e) {
        console.error('Failed to parse message:', e);
      }
    };

    this.ws.onclose = () => {
      this.connected = false;
      this.updateStatus('disconnected', '已断开');
      setTimeout(() => this.connect(), 3000);
    };

    this.ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };
  }

  handleMessage(message) {
    switch (message.type) {
      case 'game_state':
        this.handleGameState(message.data);
        break;
      case 'performance_metrics':
        this.handlePerformanceMetrics(message.data);
        break;
      case 'alert':
        this.handleAlert(message.data);
        break;
      case 'client_takeover':
        this.handleClientTakeover(message.data);
        break;
      case 'session_started':
        this.sessionId = message.data.sessionId;
        this.aiEnabled = message.data.aiEnabled;
        this.updateAIButton();
        break;
      case 'session_stopped':
        console.log('Session stopped, frames recorded:', message.data.frameCount);
        this.averageFrameTime = message.data.averageFrameTime;
        break;
      case 'session_restarted':
        this.clientControlled = false;
        this.timeoutCount = 0;
        this.updateControlStatus();
        break;
      case 'game_over':
        this.handleGameOver(message.data);
        break;
      case 'ai_status':
        this.aiEnabled = message.data.enabled;
        this.clientControlled = message.data.clientControlled || false;
        this.updateAIButton();
        this.updateControlStatus();
        break;
      case 'ai_control_resumed':
        this.clientControlled = false;
        this.aiEnabled = message.data.enabled;
        this.updateAIButton();
        this.updateControlStatus();
        this.addAlert({
          id: 'local_' + Date.now(),
          type: 'info',
          severity: 'info',
          message: 'AI 控制已恢复',
          timestamp: Date.now(),
        });
        break;
      case 'paused':
        document.getElementById('pauseBtn').textContent = '继续';
        break;
      case 'resumed':
        document.getElementById('pauseBtn').textContent = '暂停';
        break;
      case 'error':
        console.error('Server error:', message.data.message);
        break;
    }
  }

  handleGameState(state) {
    this.gameState = state;
    this.render();
    this.updateStats(state);
    this.updatePowerups(state.player);
  }

  handlePerformanceMetrics(metrics) {
    this.lastFrameTime = metrics.totalFrameTime;
    this.averageFrameTime = metrics.totalFrameTime * 0.1 + this.averageFrameTime * 0.9;

    if (metrics.aiTimeout || metrics.frameTimeout) {
      this.timeoutCount++;
    }

    this.updatePerformanceMetrics(metrics);
    this.updateFrameTimeBar(metrics.totalFrameTime);
  }

  handleAlert(alert) {
    this.addAlert(alert);

    if (alert.severity === 'critical') {
      console.warn('CRITICAL ALERT:', alert.message);
    }
  }

  handleClientTakeover(data) {
    this.clientControlled = true;
    this.updateControlStatus();

    this.addAlert({
      id: 'takeover_' + Date.now(),
      type: 'ai_takeover',
      severity: 'critical',
      message: `AI 连续 ${data.consecutiveTimeouts} 帧超时，已切换到本地控制模式。使用 WASD 或方向键移动。`,
      timestamp: Date.now(),
    });
  }

  handleGameOver(data) {
    document.getElementById('finalScore').textContent = data.score;
    document.getElementById('gameOverOverlay').classList.add('active');
  }

  updateStats(state) {
    document.getElementById('score').textContent = state.score;
    document.getElementById('health').textContent = Math.max(0, Math.round(state.player.health));
    document.getElementById('healthFill').style.width = `${Math.max(0, state.player.health)}%`;
    document.getElementById('frame').textContent = state.frame;
    document.getElementById('ballCount').textContent = state.balls.length;
  }

  updatePerformanceMetrics(metrics) {
    const frameTimeEl = document.getElementById('metricFrameTime');
    const aiTimeEl = document.getElementById('metricAITime');
    const collisionTimeEl = document.getElementById('metricCollisionTime');
    const collisionChecksEl = document.getElementById('metricCollisionChecks');
    const bulletCountEl = document.getElementById('metricBulletCount');
    const itemCountEl = document.getElementById('metricItemCount');
    const avgFrameTimeEl = document.getElementById('metricAvgFrameTime');
    const timeoutCountEl = document.getElementById('metricTimeoutCount');

    frameTimeEl.textContent = `${metrics.totalFrameTime.toFixed(1)}ms`;
    frameTimeEl.className = 'metric-value';
    if (metrics.totalFrameTime > 20) frameTimeEl.classList.add('danger');
    else if (metrics.totalFrameTime > 16) frameTimeEl.classList.add('warning');

    aiTimeEl.textContent = `${metrics.aiDecisionTime.toFixed(1)}ms`;
    aiTimeEl.className = 'metric-value';
    if (metrics.aiDecisionTime > 15) aiTimeEl.classList.add('danger');
    else if (metrics.aiDecisionTime > 12) aiTimeEl.classList.add('warning');

    collisionTimeEl.textContent = `${metrics.collisionTime.toFixed(1)}ms`;
    collisionChecksEl.textContent = metrics.collisionChecks;
    bulletCountEl.textContent = metrics.bulletCount;
    itemCountEl.textContent = metrics.itemCount;

    avgFrameTimeEl.textContent = `${this.averageFrameTime.toFixed(1)}ms`;
    avgFrameTimeEl.className = 'metric-value';
    if (this.averageFrameTime > 20) avgFrameTimeEl.classList.add('danger');
    else if (this.averageFrameTime > 16) avgFrameTimeEl.classList.add('warning');

    timeoutCountEl.textContent = this.timeoutCount;
    if (this.timeoutCount > 0) timeoutCountEl.classList.add('warning');
    if (this.timeoutCount > 10) {
      timeoutCountEl.classList.remove('warning');
      timeoutCountEl.classList.add('danger');
    }
  }

  updateFrameTimeBar(frameTime) {
    const fill = document.getElementById('frameTimeFill');
    const percentage = Math.min(100, (frameTime / 20) * 100);
    fill.style.width = `${percentage}%`;

    fill.className = 'time-fill';
    if (frameTime > 20) fill.classList.add('danger');
    else if (frameTime > 16) fill.classList.add('warning');
  }

  updatePowerups(player) {
    const shieldEl = document.getElementById('shieldStatus');
    const machineGunEl = document.getElementById('machineGunStatus');
    const exclamationEl = document.getElementById('exclamationStatus');

    shieldEl.classList.toggle('active', player.shieldActive);
    machineGunEl.classList.toggle('active', player.machineGunActive);
    exclamationEl.classList.toggle('active', player.exclamationMarkActive);
  }

  updateStatus(status, text) {
    const dot = document.getElementById('statusDot');
    const textEl = document.getElementById('statusText');

    dot.className = 'connection-status';
    dot.classList.add(`status-${status}`);
    textEl.textContent = text;
  }

  updateAIButton() {
    const btn = document.getElementById('toggleAIBtn');
    btn.textContent = `AI: ${this.aiEnabled ? '开启' : '关闭'}`;
    btn.className = this.aiEnabled ? 'btn-success' : 'btn-secondary';
  }

  updateControlStatus() {
    const statusEl = document.getElementById('controlStatus');
    const statusTextEl = document.getElementById('controlStatusText');
    const hintEl = document.getElementById('controlHint');
    const resumeBtn = document.getElementById('resumeAIBtn');

    if (this.clientControlled) {
      statusEl.className = 'control-status client';
      statusTextEl.textContent = '🎮 本地控制';
      hintEl.textContent = '使用 WASD 或方向键移动';
      resumeBtn.style.display = 'block';
    } else if (this.aiEnabled) {
      statusEl.className = 'control-status ai';
      statusTextEl.textContent = '🤖 AI 控制中';
      hintEl.textContent = 'AI 正在自动决策';
      resumeBtn.style.display = 'none';
    } else {
      statusEl.className = 'control-status';
      statusTextEl.textContent = '⏸️ 已暂停';
      hintEl.textContent = 'AI 已关闭';
      resumeBtn.style.display = 'none';
    }
  }

  addAlert(alert) {
    this.alerts.unshift(alert);
    if (this.alerts.length > 50) {
      this.alerts.pop();
    }
    this.renderAlerts();
  }

  renderAlerts() {
    const container = document.getElementById('alertsContainer');

    if (this.alerts.length === 0) {
      container.innerHTML = '<div class="no-alerts">暂无告警</div>';
      return;
    }

    container.innerHTML = this.alerts.map(alert => {
      const time = new Date(alert.timestamp || Date.now());
      const timeStr = time.toLocaleTimeString();

      let typeLabel = 'INFO';
      switch (alert.type) {
        case 'ai_timeout': typeLabel = 'AI 超时'; break;
        case 'frame_timeout': typeLabel = '帧超时'; break;
        case 'performance_warning': typeLabel = '性能警告'; break;
        case 'ai_takeover': typeLabel = '强制接管'; break;
        default: typeLabel = alert.type;
      }

      return `
        <div class="alert-item ${alert.severity || 'info'}">
          <div class="alert-header">
            <span class="alert-type">${typeLabel}</span>
            <span class="alert-time">${timeStr}</span>
          </div>
          <div class="alert-message">${alert.message}</div>
        </div>
      `;
    }).join('');
  }

  handleKeyDown(e) {
    this.keys[e.key.toLowerCase()] = true;
    this.updateLocalDirection();

    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) {
      e.preventDefault();
    }
  }

  handleKeyUp(e) {
    this.keys[e.key.toLowerCase()] = false;
    this.updateLocalDirection();
  }

  updateLocalDirection() {
    let dx = 0;
    let dy = 0;

    if (this.keys['w'] || this.keys['arrowup']) dy -= 1;
    if (this.keys['s'] || this.keys['arrowdown']) dy += 1;
    if (this.keys['a'] || this.keys['arrowleft']) dx -= 1;
    if (this.keys['d'] || this.keys['arrowright']) dx += 1;

    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) {
      dx /= len;
      dy /= len;
    }

    this.localPlayerDirection = { x: dx, y: dy };

    if (this.clientControlled && this.connected) {
      this.send({
        type: 'player_input',
        data: { x: dx, y: dy },
      });
    }
  }

  startLocalGameLoop() {
    const loop = () => {
      if (!this.gameState || !this.connected) {
        requestAnimationFrame(loop);
        return;
      }

      const now = Date.now();
      const timeSinceLastUpdate = now - this.lastServerUpdate;

      if (timeSinceLastUpdate > 100 && !this.serverTimedOut) {
        this.serverTimedOut = true;
        this.addAlert({
          id: 'server_timeout_' + now,
          type: 'performance_warning',
          severity: 'warning',
          message: `服务器响应延迟 ${timeSinceLastUpdate}ms，可能出现网络问题`,
          timestamp: now,
        });
      }

      if (this.clientControlled || this.serverTimedOut) {
        this.localSimulation();
      }

      this.render();
      requestAnimationFrame(loop);
    };

    requestAnimationFrame(loop);
  }

  localSimulation() {
    if (!this.gameState || this.gameState.gameOver) return;

    const state = this.gameState;
    const player = state.player;
    const speed = player.speed;
    const dir = this.clientControlled ? this.localPlayerDirection : player.direction;

    let newX = player.position.x + dir.x * speed;
    let newY = player.position.y + dir.y * speed;

    newX = Math.max(player.radius, Math.min(state.width - player.radius, newX));
    newY = Math.max(player.radius, Math.min(state.height - player.radius, newY));

    player.position.x = newX;
    player.position.y = newY;
  }

  startGame() {
    if (!this.connected) return;

    this.alerts = [];
    this.timeoutCount = 0;
    this.clientControlled = false;
    this.renderAlerts();
    this.updateControlStatus();

    this.send({
      type: 'start',
      data: {
        width: this.canvas.width,
        height: this.canvas.height,
      },
    });
  }

  togglePause() {
    if (!this.connected || !this.sessionId) return;

 const btn = document.getElementById('pauseBtn');
    if (btn.textContent === '暂停') {
      this.send({ type: 'pause' });
    } else {
      this.send({ type: 'resume' });
    }
  }

  restartGame() {
    if (!this.connected) {
      this.connect();
      return;
    }

    this.alerts = [];
    this.timeoutCount = 0;
    this.clientControlled = false;
    this.renderAlerts();
    this.updateControlStatus();

    if (this.sessionId) {
      this.send({ type: 'restart' });
    } else {
      this.startGame();
    }
  }

  toggleAI() {
    if (!this.connected || !this.sessionId) return;

    this.aiEnabled = !this.aiEnabled;
    if (this.aiEnabled) {
      this.clientControlled = false;
    }

    this.send({
      type: 'set_ai_enabled',
      data: { enabled: this.aiEnabled },
    });
  }

  resumeAIControl() {
    if (!this.connected || !this.sessionId) return;

    this.send({ type: 'request_ai_control' });
  }

  send(message) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  render() {
    if (!this.gameState) return;

    const ctx = this.ctx;
    const state = this.gameState;

    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    this.drawGrid();
    this.drawItems(state.items);
    this.drawExclamationEvents(state.exclamationEvents);
    this.drawBullets(state.bullets);
    this.drawBalls(state.balls);
    this.drawPlayer(state.player);

    if (this.clientControlled) {
      this.drawControlHint();
    }
  }

  drawGrid() {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;

    const gridSize = 40;
    for (let x = 0; x < this.canvas.width; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < this.canvas.height; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.canvas.width, y);
      ctx.stroke();
    }
  }

  drawPlayer(player) {
    const ctx = this.ctx;
    const { x, y } = player.position;

    if (player.shieldActive) {
      const gradient = ctx.createRadialGradient(x, y, player.radius, x, y, player.radius + 10);
      gradient.addColorStop(0, 'rgba(116, 185, 255, 0.3)');
      gradient.addColorStop(1, 'rgba(9, 132, 227, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, player.radius + 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#74b9ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, player.radius + 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    const gradient = ctx.createRadialGradient(x - 3, y - 3, 0, x, y, player.radius);
    gradient.addColorStop(0, '#55efc4');
    gradient.addColorStop(1, this.clientControlled ? '#fdcb6e' : '#00b894');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, player.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.arc(x + 3, y + 3, player.radius, 0, Math.PI * 2);
    ctx.fill();

    if (player.exclamationMarkActive) {
      ctx.fillStyle = '#a29bfe';
      ctx.font = 'bold 24px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('❗', x, y - player.radius - 10);
    }
  }

  drawBalls(balls) {
    const ctx = this.ctx;

    for (const ball of balls) {
      const { x, y } = ball.position;
      let color = '#e94560';
      let glowColor = 'rgba(233, 69, 96, 0.3)';

      switch (ball.type) {
        case 'fast':
          color = '#fdcb6e';
          glowColor = 'rgba(253, 203, 110, 0.3)';
          break;
        case 'big':
          color = '#e84393';
          glowColor = 'rgba(232, 67, 147, 0.3)';
          break;
      }

      const gradient = ctx.createRadialGradient(x, y, 0, x, y, ball.radius + 5);
      gradient.addColorStop(0, glowColor);
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, ball.radius + 5, 0, Math.PI * 2);
      ctx.fill();

      const ballGradient = ctx.createRadialGradient(x - 2, y - 2, 0, x, y, ball.radius);
      ballGradient.addColorStop(0, '#ff6b6b');
      ballGradient.addColorStop(1, color);
      ctx.fillStyle = ballGradient;
      ctx.beginPath();
      ctx.arc(x, y, ball.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawItems(items) {
    const ctx = this.ctx;

    for (const item of items) {
      const { x, y } = item.position;

      let color = '#6c5ce7';
      let emoji = '✨';

      switch (item.type) {
        case 'shield':
          color = '#0984e3';
          emoji = '🛡️';
          break;
        case 'machinegun':
          color = '#e17055';
          emoji = '🔫';
          break;
        case 'health':
          color = '#00b894';
          emoji = '❤️';
          break;
        case 'speed':
          color = '#fdcb6e';
          emoji = '⚡';
          break;
      }

      const gradient = ctx.createRadialGradient(x, y, 0, x, y, item.radius + 8);
      gradient.addColorStop(0, color + '40');
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, item.radius + 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '20px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(emoji, x, y);
    }
  }

  drawExclamationEvents(events) {
    const ctx = this.ctx;

    for (const event of events) {
      if (event.triggered) continue;

      const { x, y } = event.position;
      let color = '#6c5ce7';

      switch (event.type) {
        case 'danger':
          color = '#e94560';
          break;
        case 'bonus':
          color = '#00b894';
          break;
        case 'surprise':
          color = '#fdcb6e';
          break;
      }

      const pulse = Math.sin(Date.now() * 0.005) * 0.3 + 1;

      const gradient = ctx.createRadialGradient(x, y, 0, x, y, 25 * pulse);
      gradient.addColorStop(0, color + '60');
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, 25 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = 'bold 28px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('❗', x, y);
    }
  }

  drawBullets(bullets) {
    const ctx = this.ctx;

    for (const bullet of bullets) {
      const { x, y } = bullet.position;

      const gradient = ctx.createRadialGradient(x, y, 0, x, y, bullet.radius + 3);
      gradient.addColorStop(0, 'rgba(253, 203, 110, 0.6)');
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, bullet.radius + 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fdcb6e';
      ctx.beginPath();
      ctx.arc(x, y, bullet.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawControlHint() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(233, 69, 96, 0.8)';
    ctx.font = 'bold 16px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('⚠️ AI 超时 - 使用 WASD/方向键控制', this.canvas.width / 2, 30);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new GameClient();
});
