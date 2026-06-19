class GameClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.gameState = null;
    this.aiEnabled = true;
    this.canvas = document.getElementById('gameCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.sessionId = null;
    this.latency = 0;
    this.lastPingTime = 0;

    this.initEventListeners();
    this.connect();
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
  }

  connect() {
    this.updateStatus('connecting', '连接中...');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;

    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      this.connected = true;
      this.updateStatus('connected', '已连接');
    };

    this.ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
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
      case 'session_started':
        this.sessionId = message.data.sessionId;
        this.aiEnabled = message.data.aiEnabled;
        this.updateAIButton();
        break;
      case 'session_stopped':
        console.log('Session stopped, frames recorded:', message.data.frameCount);
        break;
      case 'session_restarted':
        console.log('Session restarted');
        break;
      case 'game_over':
        this.handleGameOver(message.data);
        break;
      case 'ai_status':
        this.aiEnabled = message.data.enabled;
        this.updateAIButton();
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

  updatePowerups(player) {
    const shieldEl = document.getElementById('shieldStatus');
    const machineGunEl = document.getElementById('machineGunStatus');
    const exclamationEl = document.getElementById('exclamationStatus');

    if (player.shieldActive) {
      shieldEl.classList.add('active');
    } else {
      shieldEl.classList.remove('active');
    }

    if (player.machineGunActive) {
      machineGunEl.classList.add('active');
    } else {
      machineGunEl.classList.remove('active');
    }

    if (player.exclamationMarkActive) {
      exclamationEl.classList.add('active');
    } else {
      exclamationEl.classList.remove('active');
    }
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

  startGame() {
    if (!this.connected) return;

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

    if (this.sessionId) {
      this.send({ type: 'restart' });
    } else {
      this.startGame();
    }
  }

  toggleAI() {
    if (!this.connected || !this.sessionId) return;

    this.aiEnabled = !this.aiEnabled;
    this.send({
      type: 'set_ai_enabled',
      data: { enabled: this.aiEnabled },
    });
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
    gradient.addColorStop(1, '#00b894');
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
}

window.addEventListener('DOMContentLoaded', () => {
  new GameClient();
});
