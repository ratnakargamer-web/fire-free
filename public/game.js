// Fire Free — Canvas 2.5D Battle Royale Engine
window.FireFreeGame = (() => {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  let ws = null;
  let myId = null;
  let mapSize = 2400;
  let obstacles = [];
  let state = { players: [], bullets: [], loot: [], zone: { x: 1200, y: 1200, radius: 1400 }, kills: [] };
  let running = false;
  let shake = 0;
  let hitmarkerTimer = 0;
  let hitmarkerCrit = false;

  const keys = {};
  const mouse = { x: 0, y: 0, down: false };
  const touchMove = { dx: 0, dy: 0 };
  let touchFire = false;
  let callbacks = {};

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  window.addEventListener('keydown', (e) => {
    keys[e.key.toLowerCase()] = true;
    if (!running || !ws || ws.readyState !== 1) return;
    if (e.key.toLowerCase() === 'r') ws.send(JSON.stringify({ type: 'reload' }));
    if (e.key.toLowerCase() === 'e') ws.send(JSON.stringify({ type: 'heal' }));
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

  canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
  canvas.addEventListener('mousedown', () => { mouse.down = true; });
  window.addEventListener('mouseup', () => { mouse.down = false; });

  // Touch joystick
  const stick = document.getElementById('stick-move');
  const knob = stick.querySelector('.knob');
  let stickOrigin = null;
  stick.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    const rect = stick.getBoundingClientRect();
    stickOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateStick(t);
  }, { passive: true });
  stick.addEventListener('touchmove', (e) => { if (stickOrigin) updateStick(e.touches[0]); }, { passive: true });
  stick.addEventListener('touchend', () => {
    stickOrigin = null;
    touchMove.dx = 0; touchMove.dy = 0;
    knob.style.transform = 'translate(0px, 0px)';
  });
  function updateStick(t) {
    const dx = t.clientX - stickOrigin.x;
    const dy = t.clientY - stickOrigin.y;
    const dist = Math.min(34, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    touchMove.dx = Math.cos(ang) * (dist / 34);
    touchMove.dy = Math.sin(ang) * (dist / 34);
    knob.style.transform = `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px)`;
  }
  const btnFire = document.getElementById('btn-fire');
  btnFire.addEventListener('touchstart', (e) => { e.preventDefault(); touchFire = true; });
  btnFire.addEventListener('touchend', () => { touchFire = false; });

  function connect({ name, token, bundleId, colors, onReward, onEliminated, onHud, onPeersChange }) {
    callbacks = { onReward, onEliminated, onHud, onPeersChange };
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    if (ws) ws.close();
    ws = new WebSocket(`${proto}//${location.host}`);

    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'init') {
        myId = msg.id;
        mapSize = msg.mapSize;
        obstacles = msg.obstacles;
        ws.send(JSON.stringify({ type: 'join', name, token, bundleId, colors }));
      } else if (msg.type === 'state') {
        state = msg;
        if (window.FireFreeVoice) window.FireFreeVoice.syncPlayers(state.players || []);
        if (callbacks.onHud) callbacks.onHud(state, myId);
      } else if (msg.type === 'rtc_signal') {
        if (window.FireFreeVoice) window.FireFreeVoice.handleSignal(msg.fromId, msg.fromName, msg.signal);
      } else if (msg.type === 'joined') {
        if (window.FireFreeVoice) window.FireFreeVoice.attach(ws, myId, callbacks.onPeersChange);
      } else if (msg.type === 'hitmarker') {
        hitmarkerTimer = 0.16;
        hitmarkerCrit = msg.crit;
        shake = Math.max(shake, msg.crit ? 6 : 3);
      } else if (msg.type === 'reward') {
        if (callbacks.onReward) callbacks.onReward(msg.diamonds, msg.reason, msg.user, msg.leveledUp);
      } else if (msg.type === 'eliminated') {
        if (callbacks.onEliminated) callbacks.onEliminated(msg.by, msg.kills);
      }
    };

    running = true;
    requestAnimationFrame(loop);
  }

  function respawn(bundleId, colors) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'respawn', bundleId, colors }));
    }
  }
  function heal() { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'heal' })); }
  function reload() { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'reload' })); }
  function sendEmote(emote) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'emote', emote }));
  }
  function stop() {
    running = false;
    if (window.FireFreeVoice) window.FireFreeVoice.stop();
    if (ws) { ws.close(); ws = null; }
  }

  function drawCharacter(x, y, angle, colors, name, hp, isMe, emote) {
    const c = colors || { primary: '#f5b82e', secondary: '#1a1408', accent: '#ffe680', cap: '#f5b82e', chain: '#fff0a8' };
    ctx.save();
    ctx.translate(x, y);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(0, 12, 18, 10, 0, 0, Math.PI * 2); ctx.fill();

    // Rotate body toward aim
    ctx.save();
    ctx.rotate(angle);

    // Shoulders / hoodie jacket
    ctx.fillStyle = c.primary;
    ctx.strokeStyle = c.secondary;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(-14, -17, 24, 34, 9); ctx.fill(); ctx.stroke();

    // Accent stripes
    ctx.fillStyle = c.accent;
    ctx.fillRect(-10, -14, 5, 28);

    // Weapon barrel
    ctx.fillStyle = '#202636';
    ctx.fillRect(6, 4, 24, 6);
    ctx.fillStyle = c.accent;
    ctx.fillRect(14, 4, 6, 6);

    // Head + Hip-Hop cap
    ctx.fillStyle = '#f1c27d';
    ctx.beginPath(); ctx.arc(0, 0, 10.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c.cap;
    ctx.beginPath(); ctx.arc(-1, 0, 11, Math.PI * 0.45, Math.PI * 1.55); ctx.fill();
    ctx.fillRect(0, -8, 11, 16);

    // Golden Chain glint
    ctx.strokeStyle = c.chain;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(2, 0, 8.5, -0.7, 0.7); ctx.stroke();

    ctx.restore();

    // Nameplate & HP bar
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = isMe ? '#ffe680' : '#ffffff';
    ctx.fillText(name, 0, -28);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(-18, -24, 36, 4);
    ctx.fillStyle = hp > 45 ? '#22c55e' : '#ff3b5c';
    ctx.fillRect(-18, -24, 36 * Math.max(0, hp / 100), 4);
    if (emote) {
      ctx.font = 'bold 14px system-ui';
      ctx.fillStyle = '#ffe680';
      ctx.fillText(emote, 0, -44);
    }
    ctx.restore();
  }

  let lastSend = 0;
  function loop(ts) {
    if (!running) return;
    const me = state.players.find((p) => p.id === myId);

    // Send input
    if (ws && ws.readyState === 1 && ts - lastSend > 33) {
      lastSend = ts;
      let dx = touchMove.dx + (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
      let dy = touchMove.dy + (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
      const angle = Math.atan2(mouse.y - canvas.height / 2, mouse.x - canvas.width / 2);
      ws.send(JSON.stringify({ type: 'input', dx, dy, fire: mouse.down || touchFire, angle }));
    }

    const camX = me ? me.x : mapSize / 2;
    const camY = me ? me.y : mapSize / 2;
    const sx = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;
    shake *= 0.85;
    if (hitmarkerTimer > 0) hitmarkerTimer -= 0.016;

    // Background grass/tactical grid
    ctx.fillStyle = '#18241d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(canvas.width / 2 - camX + sx, canvas.height / 2 - camY + sy);

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= mapSize; x += 120) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, mapSize); ctx.stroke();
    }
    for (let y = 0; y <= mapSize; y += 120) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(mapSize, y); ctx.stroke();
    }

    // Map border
    ctx.strokeStyle = '#f5b82e';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, mapSize, mapSize);

    // Safe Zone ring
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 5;
    ctx.setLineDash([16, 10]);
    ctx.beginPath();
    ctx.arc(state.zone.x, state.zone.y, state.zone.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Obstacles / Buildings
    for (const o of obstacles) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(o.x + 8, o.y + 10, o.w, o.h);
      ctx.fillStyle = '#252f3f';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
      if (o.label) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = 'bold 13px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(o.label, o.x + o.w / 2, o.y + o.h / 2 + 5);
      }
    }

    // Loot
    for (const item of state.loot) {
      ctx.save();
      ctx.translate(item.x, item.y);
      if (item.type === 'medkit') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-10, -10, 20, 20);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(-3, -7, 6, 14);
        ctx.fillRect(-7, -3, 14, 6);
      } else {
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.moveTo(0, -12); ctx.lineTo(10, 0); ctx.lineTo(0, 12); ctx.lineTo(-10, 0); ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Players
    for (const p of state.players) {
      if (!p.alive) continue;
      drawCharacter(p.x, p.y, p.angle, p.colors, p.name, p.hp, p.id === myId, p.emote);
    }

    // Bullets
    for (const b of state.bullets) {
      ctx.fillStyle = b.color || '#ffe680';
      ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fill();
    }

    ctx.restore();

    // Minimap (top-right)
    const mm = 112;
    const mx = canvas.width - mm - 14;
    const my = 140;
    ctx.fillStyle = 'rgba(7,9,15,0.78)';
    ctx.fillRect(mx, my, mm, mm);
    ctx.strokeStyle = 'rgba(245,184,46,0.6)';
    ctx.strokeRect(mx, my, mm, mm);
    const scale = mm / mapSize;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mx + state.zone.x * scale, my + state.zone.y * scale, state.zone.radius * scale, 0, Math.PI * 2);
    ctx.stroke();
    for (const p of state.players) {
      if (!p.alive) continue;
      ctx.fillStyle = p.id === myId ? '#f5b82e' : '#ff3b5c';
      ctx.beginPath(); ctx.arc(mx + p.x * scale, my + p.y * scale, p.id === myId ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
    }

    // Crosshair hitmarker
    if (hitmarkerTimer > 0) {
      ctx.strokeStyle = hitmarkerCrit ? '#f5b82e' : '#ffffff';
      ctx.lineWidth = 3;
      const cx = mouse.x || canvas.width / 2;
      const cy = mouse.y || canvas.height / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - 10); ctx.lineTo(cx - 4, cy - 4);
      ctx.moveTo(cx + 10, cy - 10); ctx.lineTo(cx + 4, cy - 4);
      ctx.moveTo(cx - 10, cy + 10); ctx.lineTo(cx - 4, cy + 4);
      ctx.moveTo(cx + 10, cy + 10); ctx.lineTo(cx + 4, cy + 4);
      ctx.stroke();
    }

    requestAnimationFrame(loop);
  }

  return { connect, respawn, heal, reload, sendEmote, stop };
})();
