class ReplayClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.sessionId = null;
    this.metadata = null;
    this.frames = [];
    this.currentFrameIndex = 0;
    this.isPlaying = false;
    this.playbackSpeed = 1;
    this.animationFrameId = null;
    this.lastFrameTime = 0;
    this.accumulatedTime = 0;
    this.showHeatmap = true;
    this.showPath = false;
    this.playerPath = [];

    this.canvas = document.getElementById('replayCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.heatmapCanvas = document.getElementById('heatmapCanvas');
    this.heatmapCtx = this.heatmapCanvas.getContext('2d');

    this.initEventListeners();
    this.connect();
  }

  initEventListeners() {
    document.getElementById('loadReplayBtn').addEventListener('click', () => this.loadReplay());
    document.getElementById('playPauseBtn').addEventListener('click', () => this.togglePlay());
    document.getElementById('skipBackBtn').addEventListener('click', () => this.skipFrames(-100));
    document.getElementById('skipForwardBtn').addEventListener('click', () => this.skipFrames(100));

    document.querySelectorAll('.speed[data-speed]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const speed = parseFloat(e.target.dataset.speed);
        this.setPlaybackSpeed(speed);
      });
    });

    const progressBar = document.getElementById('progressBar');
    let isDragging = false;

    const handleSeek = (e) => {
      const rect = progressBar.getBoundingClientRect();
      const x = (e.clientX !== undefined ? e.clientX : e.touches[0].clientX) - rect.left;
      const percentage = Math.max(0, Math.min(1, x / rect.width));
      this.seekToPercentage(percentage);
    };

    progressBar.addEventListener('mousedown', (e) => {
      isDragging = true;
      handleSeek(e);
    });

    document.addEventListener('mousemove', (e) => {
      if (isDragging) handleSeek(e);
    });

    document.addEventListener('mouseup', () => {
      isDragging = false;
    });

    progressBar.addEventListener('touchstart', (e) => {
      isDragging = true;
      handleSeek(e);
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
      if (isDragging) handleSeek(e);
    }, { passive: true });

    document.addEventListener('touchend', () => {
      isDragging = false;
    });

    document.getElementById('toggleHeatmap').addEventListener('click', () => {
      this.showHeatmap = !this.showHeatmap;
      this.updateToggleButtons();
      this.renderHeatmap();
    });

    document.getElementById('togglePath').addEventListener('click', () => {
      this.showPath = !this.showPath;
      this.updateToggleButtons();
      this.renderHeatmap();
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        this.togglePlay();
      } else if (e.code === 'ArrowLeft') {
        this.skipFrames(-10);
      } else if (e.code === 'ArrowRight') {
        this.skipFrames(10);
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
      this.updateStatus('connected', '已连接，请点击“加载回放数据”');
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
      case 'session_started':
        this.sessionId = message.data.sessionId;
        document.getElementById('sessionIdDisplay').textContent = this.sessionId;
        this.updateStatus('connected', `已连接到会话: ${this.sessionId.substring(0, 15)}...`);
        break;
      case 'replay_metadata':
        this.handleReplayMetadata(message.data);
        break;
      case 'replay_frames':
        this.handleReplayFrames(message.data);
        break;
      case 'replay_frame':
        this.handleReplayFrame(message.data);
        break;
      case 'error':
        console.error('Server error:', message.data.message);
        break;
    }
  }

  handleReplayMetadata(metadata) {
    this.metadata = metadata;
    document.getElementById('sessionIdDisplay').textContent = metadata.sessionId;
    this.updateStatus('connected', `回放元数据已加载，正在加载帧数据...`);
    
    this.updateReplayStats();
    
    if (metadata.totalFrames > 0) {
      this.send({ type: 'get_replay_frames', data: {} });
    } else {
      this.updateStatus('disconnected', '会话中没有回放数据，请先在主页面开始游戏');
    }
  }

  handleReplayFrames(data) {
    this.frames = data.frames;
    
    if (this.frames.length === 0) {
      this.updateStatus('disconnected', '没有帧数据，请先完成一局游戏');
      return;
    }

    document.getElementById('recordCountDisplay').textContent = `已记录帧数: ${this.frames.length}`;
    
    this.playerPath = this.frames.map(f => ({
      x: f.state.player.position.x,
      y: f.state.player.position.y
    }));

    this.currentFrameIndex = 0;
    this.showReplayUI();
    this.renderCurrentFrame();
    this.renderEventMarkers();
    this.renderEventList();
    this.renderHeatmap();

    this.updateStatus('connected', `回放数据已加载！共 ${this.frames.length} 帧`);
  }

  handleReplayFrame(data) {
    if (data.frame) {
      this.renderState(data.frame.state);
    }
  }

  loadReplay() {
    if (!this.connected) {
      this.connect();
      return;
    }
    this.updateStatus('connecting', '请求回放数据...');
    this.send({ type: 'get_replay_metadata' });
  }

  showReplayUI() {
    document.getElementById('loadingContainer').style.display = 'none';
    document.getElementById('replayContainer').style.display = 'block';

    const totalTime = this.metadata?.duration || 0;
    document.getElementById('totalTimeDisplay').textContent = `/ ${this.formatTime(totalTime)}`;
  }

  renderCurrentFrame() {
    if (this.frames.length === 0) return;
    if (this.currentFrameIndex < 0) this.currentFrameIndex = 0;
    if (this.currentFrameIndex >= this.frames.length) {
      this.currentFrameIndex = this.frames.length - 1;
      if (this.isPlaying) this.togglePlay();
    }

    const frame = this.frames[this.currentFrameIndex];
    this.renderState(frame.state);
    this.updateProgressBar();
    this.updateStats(frame.state);
  }

  renderState(state) {
    const ctx = this.ctx;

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

  togglePlay() {
    if (this.frames.length === 0) return;
    
    this.isPlaying = !this.isPlaying;
    const btn = document.getElementById('playPauseBtn');
    
    if (this.isPlaying) {
      btn.textContent = '⏸ 暂停';
      this.startPlaybackLoop();
    } else {
      btn.textContent = '▶ 播放';
      this.stopPlaybackLoop();
    }
  }

  startPlaybackLoop() {
    const fps = this.metadata?.fps || 50;
    const frameIntervalMs = 1000 / fps;
    
    const loop = (timestamp) => {
      if (!this.isPlaying) return;

      if (!this.lastFrameTime) {
        this.lastFrameTime = timestamp;
      }

      const deltaTime = (timestamp - this.lastFrameTime) * this.playbackSpeed;
      this.lastFrameTime = timestamp;
      this.accumulatedTime += deltaTime;

      while (this.accumulatedTime >= frameIntervalMs && this.currentFrameIndex < this.frames.length - 1) {
        this.currentFrameIndex++;
        this.accumulatedTime -= frameIntervalMs;
      }

      this.renderCurrentFrame();

      if (this.currentFrameIndex >= this.frames.length - 1) {
        this.isPlaying = false;
        document.getElementById('playPauseBtn').textContent = '▶ 播放';
        return;
      }

      this.animationFrameId = requestAnimationFrame(loop);
    };

    this.animationFrameId = requestAnimationFrame(loop);
  }

  stopPlaybackLoop() {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    this.lastFrameTime = 0;
    this.accumulatedTime = 0;
  }

  setPlaybackSpeed(speed) {
    this.playbackSpeed = speed;
    
    document.querySelectorAll('.speed[data-speed]').forEach(btn => {
      const btnSpeed = parseFloat(btn.dataset.speed);
      btn.classList.toggle('active', btnSpeed === speed);
    });
  }

  skipFrames(count) {
    if (this.frames.length === 0) return;
    this.currentFrameIndex += count;
    this.renderCurrentFrame();
  }

  seekToPercentage(percentage) {
    if (this.frames.length === 0) return;
    this.currentFrameIndex = Math.floor(percentage * (this.frames.length - 1));
    this.renderCurrentFrame();
  }

  seekToEvent(eventFrame) {
    if (!this.frames.length) return;
    
    const startFrame = this.frames[0].frame;
    const targetIndex = eventFrame - startFrame;
    
    if (targetIndex >= 0 && targetIndex < this.frames.length) {
      this.currentFrameIndex = targetIndex;
      this.renderCurrentFrame();
      if (this.isPlaying) {
        this.stopPlaybackLoop();
        this.isPlaying = false;
        document.getElementById('playPauseBtn').textContent = '▶ 播放';
      }
    }
  }

  updateProgressBar() {
    const percentage = this.frames.length > 1
      ? (this.currentFrameIndex / (this.frames.length - 1)) * 100
      : 0;

    document.getElementById('progressFill').style.width = `${percentage}%`;
    document.getElementById('progressHandle').style.left = `${percentage}%`;

    const currentTime = this.metadata
      ? (this.currentFrameIndex / this.metadata.totalFrames) * this.metadata.duration
      : 0;
    
    document.getElementById('currentTimeDisplay').textContent = this.formatTime(currentTime);
  }

  updateStats(state) {
    document.getElementById('score').textContent = state.score;
    document.getElementById('health').textContent = Math.max(0, Math.round(state.player.health));
    document.getElementById('healthFill').style.width = `${Math.max(0, state.player.health)}%`;
    document.getElementById('frame').textContent = state.frame;
    document.getElementById('ballCount').textContent = state.balls.length;

    const shieldEl = document.getElementById('shieldStatus');
    const machineGunEl = document.getElementById('machineGunStatus');
    const exclamationEl = document.getElementById('exclamationStatus');

    shieldEl.classList.toggle('active', state.player.shieldActive);
    machineGunEl.classList.toggle('active', state.player.machineGunActive);
    exclamationEl.classList.toggle('active', state.player.exclamationMarkActive);
  }

  updateReplayStats() {
    if (!this.metadata) return;

    document.getElementById('statDuration').textContent = this.formatDuration(this.metadata.duration);
    document.getElementById('statFrames').textContent = this.metadata.totalFrames;
    document.getElementById('statScore').textContent = this.metadata.finalScore;
    document.getElementById('statDistance').textContent = `${this.metadata.totalDistanceTraveled.toLocaleString()}px`;
    document.getElementById('statItems').textContent = this.metadata.itemsPickedUp;
    document.getElementById('statBalls').textContent = this.metadata.ballsDestroyed;
    document.getElementById('statDealt').textContent = this.metadata.damageDealt;
    document.getElementById('statTaken').textContent = this.metadata.damageTaken;
  }

  renderEventMarkers() {
    const container = document.getElementById('eventMarkers');
    container.innerHTML = '';

    if (!this.metadata?.events?.length || !this.frames.length) return;

    const startFrame = this.frames[0].frame;
    const endFrame = this.frames[this.frames.length - 1].frame;
    const frameRange = endFrame - startFrame;

    for (const event of this.metadata.events) {
      const percentage = ((event.frame - startFrame) / frameRange) * 100;
      if (percentage < 0 || percentage > 100) continue;

      const markerClass = this.getEventClass(event.type);
      const marker = document.createElement('div');
      marker.className = `event-marker ${markerClass}`;
      marker.style.left = `${percentage}%`;
      marker.title = `${this.formatTime(event.time)} - ${event.description}`;
      marker.addEventListener('click', () => this.seekToEvent(event.frame));
      container.appendChild(marker);
    }
  }

  renderEventList() {
    const container = document.getElementById('eventList');

    if (!this.metadata?.events?.length) {
      container.innerHTML = '<div class="no-data">暂无事件数据</div>';
      return;
    }

    container.innerHTML = this.metadata.events.slice().reverse().map(event => {
      const eventClass = this.getEventClass(event.type);
      const typeLabel = this.getEventTypeLabel(event.type);
      
      return `
        <div class="event-item ${eventClass}" data-frame="${event.frame}">
          <div class="event-header">
            <span class="event-type">${typeLabel}</span>
            <span class="event-time">${this.formatTime(event.time)}</span>
          </div>
          <div class="event-description">${event.description}</div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.event-item').forEach(item => {
      item.addEventListener('click', () => {
        const frame = parseInt(item.dataset.frame);
        this.seekToEvent(frame);
      });
    });
  }

  getEventClass(type) {
    switch (type) {
      case 'shield_activated':
      case 'shield_deactivated':
        return 'shield';
      case 'machinegun_activated':
      case 'machinegun_deactivated':
      case 'bullet_fired':
        return 'machinegun';
      case 'exclamation_triggered':
        return 'exclamation';
      case 'item_picked_up':
        return 'item';
      case 'player_damaged':
        return 'damage';
      case 'game_over':
        return 'gameover';
      default:
        return '';
    }
  }

  getEventTypeLabel(type) {
    switch (type) {
      case 'shield_activated': return '🛡️ 护盾';
      case 'shield_deactivated': return '护盾结束';
      case 'machinegun_activated': return '🔫 机枪';
      case 'machinegun_deactivated': return '机枪结束';
      case 'bullet_fired': return '💨 子弹';
      case 'exclamation_triggered': return '❗ 惊叹号';
      case 'item_picked_up': return '✨ 道具';
      case 'player_damaged': return '💥 受伤';
      case 'game_over': return '🏁 结束';
      default: return type;
    }
  }

  renderHeatmap() {
    const ctx = this.heatmapCtx;
    const canvas = this.heatmapCanvas;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, w, h);

    const gameW = this.metadata?.width || 800;
    const gameH = this.metadata?.height || 600;
    const scaleX = w / gameW;
    const scaleY = h / gameH;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 40 * scaleX) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 40 * scaleY) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (this.showHeatmap && this.metadata?.heatmap?.length > 0) {
      for (const cell of this.metadata.heatmap) {
        const { x, y, normalized, count } = cell;
        const drawX = x * scaleX;
        const drawY = y * scaleY;
        const radius = 20 * scaleX;

        const alpha = Math.min(1, normalized * 1.5);
        
        let color;
        if (normalized < 0.2) {
          color = `rgba(0, 184, 148, ${alpha * 0.6})`;
        } else if (normalized < 0.5) {
          color = `rgba(253, 203, 110, ${alpha * 0.8})`;
        } else if (normalized < 0.8) {
          color = `rgba(233, 69, 96, ${alpha})`;
        } else {
          color = `rgba(255, 0, 0, ${alpha})`;
        }

        const gradient = ctx.createRadialGradient(drawX, drawY, 0, drawX, drawY, radius);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, 'transparent');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(drawX, drawY, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (this.showPath && this.playerPath.length > 1) {
      ctx.strokeStyle = 'rgba(108, 92, 231, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(this.playerPath[0].x * scaleX, this.playerPath[0].y * scaleY);

      for (let i = 1; i < this.playerPath.length; i += 2) {
        ctx.lineTo(this.playerPath[i].x * scaleX, this.playerPath[i].y * scaleY);
      }
      ctx.stroke();

      if (this.playerPath.length > 0) {
        const start = this.playerPath[0];
        const end = this.playerPath[this.playerPath.length - 1];

        ctx.fillStyle = '#00b894';
        ctx.beginPath();
        ctx.arc(start.x * scaleX, start.y * scaleY, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#e94560';
        ctx.beginPath();
        ctx.arc(end.x * scaleX, end.y * scaleY, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff';
        ctx.font = '8px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('起', start.x * scaleX, start.y * scaleY + 1);
        ctx.fillText('终', end.x * scaleX, end.y * scaleY + 1);
      }
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, w, h);

    const legendY = h - 18;
    const legendGradient = ctx.createLinearGradient(10, 0, w - 10, 0);
    legendGradient.addColorStop(0, 'rgba(0, 184, 148, 0.6)');
    legendGradient.addColorStop(0.33, 'rgba(253, 203, 110, 0.8)');
    legendGradient.addColorStop(0.66, 'rgba(233, 69, 96, 0.9)');
    legendGradient.addColorStop(1, 'rgba(255, 0, 0, 1)');
    ctx.fillStyle = legendGradient;
    ctx.fillRect(10, legendY, w - 20, 8);

    ctx.fillStyle = '#888';
    ctx.font = '9px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('低频', 10, legendY - 2);
    ctx.textAlign = 'right';
    ctx.fillText('高频', w - 10, legendY - 2);
  }

  updateToggleButtons() {
    document.getElementById('toggleHeatmap').classList.toggle('active', this.showHeatmap);
    document.getElementById('togglePath').classList.toggle('active', this.showPath);
  }

  formatTime(ms) {
    const totalSeconds = ms / 1000;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const milliseconds = Math.floor(ms % 1000);
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}`;
  }

  formatDuration(ms) {
    const totalSeconds = ms / 1000;
    if (totalSeconds < 60) {
      return `${totalSeconds.toFixed(1)}s`;
    }
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    return `${minutes}m ${seconds}s`;
  }

  updateStatus(status, text) {
    const dot = document.getElementById('statusDot');
    const textEl = document.getElementById('statusText');

    dot.className = 'connection-status';
    dot.classList.add(`status-${status}`);
    textEl.textContent = text;
  }

  send(message) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new ReplayClient();
});
