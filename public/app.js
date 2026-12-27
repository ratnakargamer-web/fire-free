// Fire Free — Auth, UID, Level 1-100, Solo/Duo/Squad, Characters & Bundles
(async function () {
  const TOKEN_KEY = 'fire_free_token_v1';
  const CHAR_KEY = 'fire_free_char_v1';

  const CHARACTERS = {
    'PRC Live': { perk: 'All-Rounder Leader', aura: '#f5b82e', line: 'Fire Free! Squad ready!' },
    'PRC Vexas': { perk: 'Rapid Assault', aura: '#ff2d55', line: 'Are gaadi nikaal, gaadi nikaal!' },
    'PRC Sonic': { perk: 'High Speed Runner', aura: '#22d3ee', line: 'Ab to bol de, ab to sach bol de!' },
    'PRC Thor': { perk: 'Heavy Armor', aura: '#a855f7', line: 'Ab to bol de, ab to sach bol de!' },
    'PRC SP': { perk: 'Sniper Precision', aura: '#10b981', line: 'One shot, one elimination!' }
  };

  function speakCharLine(charName) {
    try {
      const line = CHARACTERS[charName]?.line;
      if (!line || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(line);
      u.lang = 'hi-IN';
      u.rate = 1.05;
      window.speechSynthesis.speak(u);
    } catch { /* ignore speech errors */ }
  }

  let token = localStorage.getItem(TOKEN_KEY) || '';
  let user = null;
  let bundleData = { week: 1, bundles: [] };
  let rewardData = { maxLevel: 100, rewards: [] };
  let authMode = 'login';
  let activeChar = localStorage.getItem(CHAR_KEY) || 'PRC Live';

  async function api(url, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(url, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(showToast._tm);
    showToast._tm = setTimeout(() => t.classList.add('hidden'), 2000);
  }

  function getActiveBundle() {
    return bundleData.bundles.find((b) => b.id === (user?.equipped || 'golden-hiphop')) || bundleData.bundles[0];
  }
  function getActiveColors() {
    const b = getActiveBundle();
    return user?.customColors || (b ? b.colors : {
      primary: '#f5b82e', secondary: '#1a1408', accent: '#ffe680', cap: '#f5b82e', chain: '#fff0a8'
    });
  }

  function updateUI() {
    if (!user) return;
    document.getElementById('user-uid').textContent = user.uid;
    document.getElementById('user-level').textContent = user.level;
    document.getElementById('hud-level').textContent = user.level;
    document.getElementById('diamond-count').textContent = user.diamonds;
    document.getElementById('hud-diamonds').textContent = user.diamonds;
    document.getElementById('lobby-player-name').textContent = user.name;
    document.getElementById('lobby-kills').textContent = user.kills || 0;
    document.getElementById('acc-uid').textContent = user.uid;
    document.getElementById('acc-username').textContent = user.username;
    document.getElementById('rename-input').value = user.name;

    const pct = user.level >= 100 ? 100 : Math.min(100, Math.round((user.xp / Math.max(1, user.nextXp)) * 100));
    document.getElementById('xp-fill').style.width = pct + '%';
    document.getElementById('xp-text').textContent = user.level >= 100
      ? 'LVL 100 MAX • FIRE FREE LEGEND'
      : `LVL ${user.level} • ${user.xp} / ${user.nextXp} XP`;

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === (user.mode || 'SOLO'));
    });
    document.querySelectorAll('.char-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.char === activeChar);
    });

    syncColorInputs();
    renderPreview();
    renderBundles();
    renderRewards();
  }

  function drawLobbyCharacter(ctx, x, y, scale, c, label, auraColor) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    const g = ctx.createRadialGradient(0, 60, 10, 0, 60, 95);
    g.addColorStop(0, (auraColor || c.primary) + '66');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 94, 88, 22, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = c.secondary;
    ctx.fillRect(-32, 34, 24, 54); ctx.fillRect(8, 34, 24, 54);
    ctx.fillStyle = c.primary;
    ctx.fillRect(-36, 82, 32, 13); ctx.fillRect(6, 82, 32, 13);

    ctx.fillStyle = c.primary; ctx.strokeStyle = c.secondary; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(-48, -44, 96, 84, 20); ctx.fill(); ctx.stroke();
    ctx.fillStyle = c.accent; ctx.fillRect(-9, -42, 18, 80);

    ctx.strokeStyle = c.chain; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, -16, 24, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = c.chain; ctx.beginPath(); ctx.arc(0, 12, 8, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#f1c27d'; ctx.beginPath(); ctx.arc(0, -74, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c.secondary; ctx.fillRect(-22, -82, 44, 11);
    ctx.fillStyle = c.accent; ctx.fillRect(-18, -79, 14, 4); ctx.fillRect(4, -79, 14, 4);

    ctx.fillStyle = c.cap; ctx.beginPath(); ctx.arc(0, -86, 32, Math.PI, 0); ctx.fill();
    ctx.fillRect(-40, -90, 80, 9);

    ctx.fillStyle = '#ffe680';
    ctx.font = 'bold 18px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, -110);
    ctx.restore();
  }

  function renderPreview() {
    const canvas = document.getElementById('preview-canvas');
    const ctx = canvas.getContext('2d');
    const c = getActiveColors();
    const b = getActiveBundle();
    if (b) {
      document.getElementById('active-bundle-name').textContent = `${b.name} • ${activeChar}`;
      const rEl = document.getElementById('active-rarity');
      rEl.textContent = b.rarity;
      rEl.className = 'rarity ' + b.rarity.toLowerCase();
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const mode = user?.mode || 'SOLO';
    const mateColors = [
      { primary: '#22d3ee', secondary: '#082028', accent: '#a5f3fc', cap: '#06b6d4', chain: '#e0f2fe' },
      { primary: '#ff2d55', secondary: '#180a0f', accent: '#ff8fa3', cap: '#ff2d55', chain: '#ffd1dc' },
      { primary: '#a855f7', secondary: '#150924', accent: '#f5d0fe', cap: '#7e22ce', chain: '#facc15' }
    ];
    const squadNames = Object.keys(CHARACTERS).filter((n) => n !== activeChar);

    if (mode === 'DUO') {
      drawLobbyCharacter(ctx, 255, 162, 0.72, mateColors[0], squadNames[0], mateColors[0].primary);
      drawLobbyCharacter(ctx, 145, 152, 0.92, c, activeChar, CHARACTERS[activeChar]?.aura);
    } else if (mode === 'SQUAD') {
      drawLobbyCharacter(ctx, 72, 168, 0.62, mateColors[0], squadNames[0], mateColors[0].primary);
      drawLobbyCharacter(ctx, 308, 168, 0.62, mateColors[1], squadNames[1], mateColors[1].primary);
      drawLobbyCharacter(ctx, 245, 156, 0.72, mateColors[2], squadNames[2], mateColors[2].primary);
      drawLobbyCharacter(ctx, 160, 152, 0.92, c, activeChar, CHARACTERS[activeChar]?.aura);
    } else {
      drawLobbyCharacter(ctx, canvas.width / 2, 154, 1.0, c, activeChar, CHARACTERS[activeChar]?.aura);
    }
  }

  function syncColorInputs() {
    const c = getActiveColors();
    ['primary', 'secondary', 'accent', 'cap', 'chain'].forEach((k) => {
      document.getElementById('col-' + k).value = c[k];
    });
  }

  function renderBundles() {
    const list = document.getElementById('bundle-list');
    list.innerHTML = '';
    for (const b of bundleData.bundles) {
      const owned = (user?.owned || []).includes(b.id) || b.defaultOwned;
      const equipped = user?.equipped === b.id;
      const card = document.createElement('div');
      card.className = 'bundle-item' + (equipped ? ' equipped' : '');
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="rarity ${b.rarity.toLowerCase()}">${b.rarity}</span>
          <small style="color:#9aa4b8">Week ${b.week}</small>
        </div>
        <h3>${b.name}</h3>
        <p>${b.description}</p>
        <div class="swatch-row">${Object.values(b.colors).map((col) => `<span class="swatch" style="background:${col}"></span>`).join('')}</div>
        <button class="bundle-btn ${equipped ? 'active' : owned ? 'owned' : ''}">
          ${equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `UNLOCK 💎 ${b.priceDiamonds}`}
        </button>`;
      card.querySelector('button').onclick = async () => {
        try {
          const data = await api('/api/profile/bundle', { method: 'POST', body: JSON.stringify({ bundleId: b.id }) });
          user = data.user;
          updateUI();
        } catch (err) { alert(err.message); }
      };
      list.appendChild(card);
    }
  }

  function renderRewards() {
    const el = document.getElementById('rewards-list');
    el.innerHTML = '';
    for (const r of rewardData.rewards) {
      const unlocked = (user?.level || 1) >= r.level;
      const row = document.createElement('div');
      row.className = 'reward-row' + (unlocked ? ' unlocked' : '');
      row.innerHTML = `<b>LVL ${r.level}</b><span>${r.reward}</span><span>${unlocked ? '✅' : '🔒'}</span>`;
      el.appendChild(row);
    }
  }

  function enterLobby() {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('lobby').classList.remove('hidden');
    updateUI();
  }

  // Load public catalogs
  [bundleData, rewardData] = await Promise.all([
    fetch('/api/bundles').then((r) => r.json()),
    fetch('/api/rewards').then((r) => r.json())
  ]);
  document.getElementById('week-badge').textContent = `INDIA MAP • WEEK ${bundleData.week} DROP`;

  // Restore session if valid
  if (token) {
    try {
      const data = await api('/api/profile');
      user = data.user;
      enterLobby();
    } catch {
      token = '';
      localStorage.removeItem(TOKEN_KEY);
    }
  }

  // Auth tabs & submit
  document.querySelectorAll('[data-auth]').forEach((btn) => {
    btn.onclick = () => {
      authMode = btn.dataset.auth;
      document.querySelectorAll('[data-auth]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('auth-name').classList.toggle('hidden', authMode !== 'register');
      document.getElementById('auth-submit').textContent = authMode === 'register' ? '🔥 CREATE ID & PLAY' : '🔥 LOGIN & PLAY';
    };
  });
  document.getElementById('auth-submit').onclick = async () => {
    const errEl = document.getElementById('auth-error');
    errEl.classList.add('hidden');
    try {
      const payload = {
        username: document.getElementById('auth-username').value,
        password: document.getElementById('auth-password').value,
        name: document.getElementById('auth-name').value
      };
      const data = await api(authMode === 'register' ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST', body: JSON.stringify(payload)
      });
      token = data.token;
      localStorage.setItem(TOKEN_KEY, token);
      user = data.user;
      enterLobby();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  };

  // One-tap Guest Play (works instantly on APK & Web)
  const guestBtn = document.getElementById('guest-btn');
  if (guestBtn) {
    guestBtn.onclick = async () => {
      const errEl = document.getElementById('auth-error');
      errEl.classList.add('hidden');
      guestBtn.disabled = true;
      guestBtn.textContent = '⏳ STARTING GUEST...';
      try {
        const data = await api('/api/auth/guest', { method: 'POST' });
        token = data.token;
        localStorage.setItem(TOKEN_KEY, token);
        user = data.user;
        enterLobby();
      } catch (err) {
        errEl.textContent = err.message || 'Guest login failed.';
        errEl.classList.remove('hidden');
      } finally {
        guestBtn.disabled = false;
        guestBtn.textContent = '🎮 PLAY AS GUEST';
      }
    };
  }

  // Google Sign-In (direct Gmail account picker)
  async function handleGoogleCredential(response) {
    const errEl = document.getElementById('auth-error');
    errEl.classList.add('hidden');
    try {
      const data = await api('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential: response.credential })
      });
      token = data.token;
      localStorage.setItem(TOKEN_KEY, token);
      user = data.user;
      enterLobby();
    } catch (err) {
      errEl.textContent = err.message || 'Google login failed.';
      errEl.classList.remove('hidden');
    }
  }
  async function initGoogleSignIn() {
    const mount = document.getElementById('google-signin-btn');
    if (!mount) return;
    if (window.AndroidAuth && typeof window.AndroidAuth.signInWithGoogle === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'play-btn';
      btn.style.cssText = 'background:#ffffff;color:#111827;border:1px solid #d1d5db;display:flex;align-items:center;justify-content:center;gap:8px;width:280px;font-weight:700;';
      btn.textContent = 'G  Continue with Google';
      btn.onclick = () => {
        document.getElementById('auth-error').classList.add('hidden');
        window.AndroidAuth.signInWithGoogle();
      };
      mount.innerHTML = '';
      mount.appendChild(btn);
      window.onNativeGoogleToken = (credential) => handleGoogleCredential({ credential });
      window.onNativeGoogleError = (msg) => {
        const errEl = document.getElementById('auth-error');
        errEl.textContent = msg || 'Google Sign-In failed.';
        errEl.classList.remove('hidden');
      };
      return;
    }
    let clientId = '';
    try {
      const cfg = await api('/api/config');
      clientId = cfg.googleClientId || '';
    } catch { return; }
    if (!clientId) return;
    const tryRender = (tries = 0) => {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleGoogleCredential,
          ux_mode: 'popup'
        });
        window.google.accounts.id.renderButton(mount, {
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width: 280
        });
      } else if (tries < 20) {
        setTimeout(() => tryRender(tries + 1), 250);
      }
    };
    tryRender();
  }
  initGoogleSignIn();

  // Lobby tabs
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('[data-tab], .tab-content').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    };
  });

  // Solo / Duo / Squad
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const data = await api('/api/profile/mode', { method: 'PATCH', body: JSON.stringify({ mode: btn.dataset.mode }) });
        user = data.user;
        updateUI();
      } catch (err) { alert(err.message); }
    };
  });

  // Character selector (PRC Live, PRC Vexas, PRC Sonic, PRC Thor, PRC SP)
  document.querySelectorAll('.char-btn').forEach((btn) => {
    btn.onclick = () => {
      activeChar = btn.dataset.char;
      localStorage.setItem(CHAR_KEY, activeChar);
      speakCharLine(activeChar);
      updateUI();
    };
  });

  // Voice Chat & 8 Emotes UI
  document.getElementById('mic-btn').onclick = async (e) => {
    if (!window.FireFreeVoice) return;
    const on = await window.FireFreeVoice.toggleMic();
    e.currentTarget.textContent = on ? '🎙️ ON' : '🎙️ OFF';
    e.currentTarget.classList.toggle('voice-on', on);
  };
  document.getElementById('spk-btn').onclick = (e) => {
    if (!window.FireFreeVoice) return;
    const muted = window.FireFreeVoice.toggleSpeakerMute();
    e.currentTarget.textContent = muted ? '🔇 OFF' : '🔊 ON';
    e.currentTarget.classList.toggle('voice-muted', muted);
  };
  document.getElementById('emote-toggle-btn').onclick = () => {
    document.getElementById('emote-bar').classList.toggle('hidden');
  };
  document.querySelectorAll('.emote-btn').forEach((btn) => {
    btn.onclick = () => {
      window.FireFreeGame.sendEmote(btn.dataset.emote);
      document.getElementById('emote-bar').classList.add('hidden');
    };
  });

  // Daily diamonds
  document.getElementById('claim-daily-btn').onclick = async () => {
    try {
      const data = await api('/api/profile/daily', { method: 'POST' });
      user = data.user;
      updateUI();
    } catch (err) { alert(err.message); }
  };

  // Color customizer
  ['primary', 'secondary', 'accent', 'cap', 'chain'].forEach((key) => {
    document.getElementById('col-' + key).addEventListener('input', async (e) => {
      const updated = { ...getActiveColors(), [key]: e.target.value };
      user.customColors = updated;
      renderPreview();
      try {
        const data = await api('/api/profile/colors', { method: 'PATCH', body: JSON.stringify({ colors: updated }) });
        user = data.user;
      } catch { /* ignore transient input errors */ }
    });
  });
  document.getElementById('reset-colors-btn').onclick = async () => {
    const data = await api('/api/profile/colors', { method: 'PATCH', body: JSON.stringify({ colors: null }) });
    user = data.user;
    updateUI();
  };

  // Account actions (Name Change, Logout, Delete Account)
  document.getElementById('rename-btn').onclick = async () => {
    try {
      const data = await api('/api/profile/name', { method: 'PATCH', body: JSON.stringify({ name: document.getElementById('rename-input').value }) });
      user = data.user;
      updateUI();
      alert('Display name updated!');
    } catch (err) { alert(err.message); }
  };
  document.getElementById('logout-btn').onclick = () => {
    token = ''; user = null; localStorage.removeItem(TOKEN_KEY);
    document.getElementById('lobby').classList.add('hidden');
    document.getElementById('auth-screen').classList.remove('hidden');
  };
  document.getElementById('delete-acc-btn').onclick = async () => {
    if (!confirm('Delete your Fire Free account permanently?')) return;
    await api('/api/profile', { method: 'DELETE' });
    token = ''; user = null; localStorage.removeItem(TOKEN_KEY);
    document.getElementById('lobby').classList.add('hidden');
    document.getElementById('auth-screen').classList.remove('hidden');
  };

  // Play Online
  document.getElementById('play-btn').onclick = () => {
    document.getElementById('lobby').classList.add('hidden');
    document.getElementById('game-screen').classList.remove('hidden');
    document.getElementById('elim-overlay').classList.add('hidden');

    window.FireFreeGame.connect({
      name: user.name,
      token,
      bundleId: user.equipped,
      colors: getActiveColors(),
      onReward: (amount, reason) => {
        showToast(`+${amount} 💎 ${reason}`);
      },
      onPeersChange: (peers) => {
        const list = document.getElementById('teammate-mute-list');
        if (!list) return;
        list.innerHTML = peers.map((p) =>
          `<button class="peer-mute-btn ${p.muted ? 'voice-muted' : ''}" data-peer="${p.id}">${p.muted ? '🔇' : '🔊'} ${p.name}</button>`
        ).join('');
        list.querySelectorAll('.peer-mute-btn').forEach((btn) => {
          btn.onclick = () => window.FireFreeVoice && window.FireFreeVoice.togglePeerMute(btn.dataset.peer);
        });
      },
      onEliminated: (by, kills) => {
        document.getElementById('elim-info').textContent = `Eliminated by ${by} • Kills: ${kills}`;
        document.getElementById('elim-overlay').classList.remove('hidden');
      },
      onHud: (state, myId) => {
        document.getElementById('hud-alive').textContent = state.players.filter((p) => p.alive).length;
        const me = state.players.find((p) => p.id === myId);
        if (me) {
          document.getElementById('hud-kills').textContent = me.kills;
          document.getElementById('hud-level').textContent = me.level || user.level;
          document.getElementById('hp-fill').style.width = `${Math.max(0, me.hp)}%`;
          document.getElementById('hp-text').textContent = `${me.hp} HP`;
          document.getElementById('hud-ammo').textContent = me.reloading ? 'RLD' : me.ammo;
          document.getElementById('hud-meds').textContent = me.medkits;
        }
        document.getElementById('kill-feed').innerHTML = (state.kills || []).slice(0, 4).map(
          (k) => `<div class="kill-line">${k.killer} ${k.headshot ? '🎯' : '🔫'} ${k.victim}</div>`
        ).join('');
      }
    });
  };

  document.getElementById('medkit-btn').onclick = () => window.FireFreeGame.heal();
  document.getElementById('reload-btn').onclick = () => window.FireFreeGame.reload();
  document.getElementById('respawn-btn').onclick = () => {
    document.getElementById('elim-overlay').classList.add('hidden');
    window.FireFreeGame.respawn(user.equipped, getActiveColors());
  };
  async function backToLobby() {
    window.FireFreeGame.stop();
    document.getElementById('game-screen').classList.add('hidden');
    document.getElementById('lobby').classList.remove('hidden');
    try { const d = await api('/api/profile'); user = d.user; updateUI(); } catch {}
  }
  document.getElementById('exit-btn').onclick = backToLobby;
  document.getElementById('back-lobby-btn').onclick = backToLobby;
})();
