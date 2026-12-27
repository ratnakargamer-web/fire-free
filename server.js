const express = require('express');
const http = require('http');
const https = require('https');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 8080;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '110274727809-vosu08kedjdt5rio7ujslhrolocn1p5e.apps.googleusercontent.com';
const BUNDLES_PATH = path.join(__dirname, 'server', 'bundles.json');
const DATA_DIR = path.join(__dirname, 'data');
const USERS_PATH = path.join(DATA_DIR, 'users.json');

const MAP_SIZE = 2400;
const PLAYER_RADIUS = 18;
const MAX_HP = 100;
const MAX_LEVEL = 100;
const BOT_TARGET = 8;
const TICK_MS = 50; // 20 Hz server tick
const BULLET_SPEED = 980;
const BULLET_DAMAGE = 22;
const FIRE_COOLDOWN_MS = 160;
const MAX_AMMO = 30;
const RELOAD_MS = 1100;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Ensure local data dir
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// Password hashing (scrypt with random salt — zero plaintext passwords)
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

// Level 1 -> 100 progression (hard-capped at Level 100)
const LEVEL_REWARDS = [
  { level: 1, reward: 'Golden Hip-Hop Bundle + 500 💎', diamonds: 500 },
  { level: 5, reward: '100 💎 Bonus', diamonds: 100 },
  { level: 10, reward: '150 💎 + Pro Badge', diamonds: 150 },
  { level: 20, reward: '200 💎 + Ice Phantom Discount', diamonds: 200 },
  { level: 30, reward: '250 💎 + Veteran Frame', diamonds: 250 },
  { level: 50, reward: '500 💎 + Master Crest', diamonds: 500 },
  { level: 75, reward: '750 💎 + Heroic Banner', diamonds: 750 },
  { level: 100, reward: '1500 💎 + Fire Free Legend Crown', diamonds: 1500 }
];
function xpForNextLevel(level) {
  if (level >= MAX_LEVEL) return 0;
  return 100 + (level - 1) * 40;
}

// Persistent account store (local JSON, gitignored)
function loadUsers() {
  try {
    if (!fs.existsSync(USERS_PATH)) return { nextUid: 100001, users: [] };
    return JSON.parse(fs.readFileSync(USERS_PATH, 'utf8'));
  } catch {
    return { nextUid: 100001, users: [] };
  }
}
function saveUsers(db) {
  fs.writeFileSync(USERS_PATH, JSON.stringify(db, null, 2), 'utf8');
}
function publicUser(u) {
  return {
    uid: u.uid,
    username: u.username,
    name: u.name,
    level: u.level,
    xp: u.xp,
    nextXp: xpForNextLevel(u.level),
    diamonds: u.diamonds,
    kills: u.kills || 0,
    matches: u.matches || 0,
    owned: u.owned || ['golden-hiphop'],
    equipped: u.equipped || 'golden-hiphop',
    customColors: u.customColors || null,
    mode: u.mode || 'SOLO',
    lastDaily: u.lastDaily || ''
  };
}

// In-memory session tokens -> uid
const sessions = new Map();
function makeSession(uid) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, uid);
  return token;
}
function authUser(req, res) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const uid = sessions.get(token);
  if (!uid) {
    res.status(401).json({ error: 'Unauthorized. Please login again.' });
    return null;
  }
  const db = loadUsers();
  const user = db.users.find((u) => u.uid === uid);
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return null;
  }
  return { db, user, token };
}

function loadBundles() {
  try {
    return JSON.parse(fs.readFileSync(BUNDLES_PATH, 'utf8'));
  } catch (err) {
    console.error('Failed to read bundles.json:', err.message);
    return { week: 1, updatedAt: new Date().toISOString(), bundles: [] };
  }
}

function grantXp(uid, xpGain, diamondGain = 0, killInc = 0) {
  const db = loadUsers();
  const user = db.users.find((u) => u.uid === uid);
  if (!user) return null;
  let leveledUp = false;
  let milestoneRewards = [];
  user.diamonds = (user.diamonds || 0) + diamondGain;
  if (killInc) user.kills = (user.kills || 0) + killInc;

  if (user.level < MAX_LEVEL) {
    user.xp = (user.xp || 0) + xpGain;
    while (user.level < MAX_LEVEL && user.xp >= xpForNextLevel(user.level)) {
      user.xp -= xpForNextLevel(user.level);
      user.level += 1;
      leveledUp = true;
      user.diamonds += 25;
      const m = LEVEL_REWARDS.find((r) => r.level === user.level);
      if (m) {
        user.diamonds += m.diamonds;
        milestoneRewards.push(m.reward);
      }
    }
    if (user.level >= MAX_LEVEL) {
      user.level = MAX_LEVEL;
      user.xp = 0;
    }
  }
  saveUsers(db);
  return { user: publicUser(user), leveledUp, milestoneRewards };
}

function sanitizeColors(colors) {
  const hex = /^#[0-9a-fA-F]{6}$/;
  const d = { primary: '#f5b82e', secondary: '#1a1408', accent: '#ffe680', cap: '#f5b82e', chain: '#fff0a8' };
  if (!colors || typeof colors !== 'object') return d;
  return {
    primary: hex.test(colors.primary) ? colors.primary : d.primary,
    secondary: hex.test(colors.secondary) ? colors.secondary : d.secondary,
    accent: hex.test(colors.accent) ? colors.accent : d.accent,
    cap: hex.test(colors.cap) ? colors.cap : d.cap,
    chain: hex.test(colors.chain) ? colors.chain : d.chain
  };
}

// REST Endpoints
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', game: 'Fire Free', players: players.size, uptime: process.uptime() });
});
app.get('/api/bundles', (_req, res) => res.json(loadBundles()));
app.get('/api/rewards', (_req, res) => res.json({ maxLevel: MAX_LEVEL, rewards: LEVEL_REWARDS }));
app.get('/api/config', (_req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID }));

function verifyGoogleIdToken(idToken) {
  return new Promise((resolve, reject) => {
    if (!idToken || typeof idToken !== 'string') return reject(new Error('Missing Google credential.'));
    const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
    const req = https.get(url, { timeout: 8000 }, (resp) => {
      let body = '';
      resp.on('data', (chunk) => { body += chunk; });
      resp.on('end', () => {
        try {
          const data = JSON.parse(body || '{}');
          if (resp.statusCode !== 200 || data.error_description || data.error) {
            return reject(new Error('Invalid Google token.'));
          }
          if (data.aud !== GOOGLE_CLIENT_ID) {
            return reject(new Error('Google token audience mismatch.'));
          }
          if (data.email_verified !== 'true' && data.email_verified !== true) {
            return reject(new Error('Google email is not verified.'));
          }
          if (!data.sub || !data.email) {
            return reject(new Error('Incomplete Google profile.'));
          }
          resolve({
            sub: String(data.sub),
            email: String(data.email).toLowerCase(),
            name: String(data.name || data.email.split('@')[0] || 'PRC Player').trim().slice(0, 18)
          });
        } catch {
          reject(new Error('Failed to verify Google token.'));
        }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Google verification timed out.')); });
    req.on('error', () => reject(new Error('Could not reach Google verification service.')));
  });
}

app.post('/api/auth/google', async (req, res) => {
  try {
    const profile = await verifyGoogleIdToken(req.body?.credential);
    const db = loadUsers();
    let user = db.users.find((u) => u.googleSub === profile.sub || u.email === profile.email);
    if (!user) {
      const base = profile.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 14) || 'player';
      let username = base;
      let suffix = 1;
      while (db.users.some((u) => u.username === username)) {
        username = `${base.slice(0, 12)}${suffix++}`;
      }
      user = {
        uid: String(db.nextUid++),
        username,
        email: profile.email,
        googleSub: profile.sub,
        name: profile.name || username,
        passwordHash: '',
        level: 1,
        xp: 0,
        diamonds: 500,
        kills: 0,
        matches: 0,
        owned: ['golden-hiphop'],
        equipped: 'golden-hiphop',
        customColors: null,
        mode: 'SOLO',
        lastDaily: '',
        createdAt: new Date().toISOString()
      };
      db.users.push(user);
      saveUsers(db);
    } else if (!user.googleSub) {
      user.googleSub = profile.sub;
      user.email = profile.email;
      saveUsers(db);
    }
    const token = makeSession(user.uid);
    res.json({ token, user: publicUser(user) });
  } catch (err) {
    res.status(401).json({ error: err.message || 'Google login failed.' });
  }
});

app.post('/api/auth/register', (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 20);
  const name = String(req.body?.name || username || 'PRC Player').trim().slice(0, 18);
  const password = String(req.body?.password || '');
  if (username.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  if (password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters.' });

  const db = loadUsers();
  if (db.users.some((u) => u.username === username)) {
    return res.status(409).json({ error: 'Username already exists. Please login.' });
  }
  const user = {
    uid: String(db.nextUid++),
    username,
    name: name || username,
    passwordHash: hashPassword(password),
    level: 1,
    xp: 0,
    diamonds: 500,
    kills: 0,
    matches: 0,
    owned: ['golden-hiphop'],
    equipped: 'golden-hiphop',
    customColors: null,
    mode: 'SOLO',
    lastDaily: '',
    createdAt: new Date().toISOString()
  };
  db.users.push(user);
  saveUsers(db);
  const token = makeSession(user.uid);
  res.json({ token, user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const db = loadUsers();
  const user = db.users.find((u) => u.username === username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  const token = makeSession(user.uid);
  res.json({ token, user: publicUser(user) });
});

app.post('/api/auth/guest', (_req, res) => {
  const db = loadUsers();
  const uid = String(db.nextUid++);
  const suffix = uid.slice(-4);
  const user = {
    uid,
    username: `guest_${uid}`,
    name: `Guest_${suffix}`,
    isGuest: true,
    passwordHash: '',
    level: 1,
    xp: 0,
    diamonds: 500,
    kills: 0,
    matches: 0,
    owned: ['golden-hiphop'],
    equipped: 'golden-hiphop',
    customColors: null,
    mode: 'SOLO',
    lastDaily: '',
    createdAt: new Date().toISOString()
  };
  db.users.push(user);
  saveUsers(db);
  const token = makeSession(user.uid);
  res.json({ token, user: publicUser(user) });
});

app.get('/api/profile', (req, res) => {
  const ctx = authUser(req, res);
  if (!ctx) return;
  res.json({ user: publicUser(ctx.user) });
});

app.patch('/api/profile/name', (req, res) => {
  const ctx = authUser(req, res);
  if (!ctx) return;
  const newName = String(req.body?.name || '').trim().slice(0, 18);
  if (newName.length < 2) return res.status(400).json({ error: 'Name must be at least 2 characters.' });
  ctx.user.name = newName;
  saveUsers(ctx.db);
  res.json({ user: publicUser(ctx.user) });
});

app.patch('/api/profile/mode', (req, res) => {
  const ctx = authUser(req, res);
  if (!ctx) return;
  const m = String(req.body?.mode || 'SOLO').toUpperCase();
  if (!['SOLO', 'DUO', 'SQUAD'].includes(m)) return res.status(400).json({ error: 'Invalid mode.' });
  ctx.user.mode = m;
  saveUsers(ctx.db);
  res.json({ user: publicUser(ctx.user) });
});

app.post('/api/profile/daily', (req, res) => {
  const ctx = authUser(req, res);
  if (!ctx) return;
  const today = new Date().toISOString().slice(0, 10);
  if (ctx.user.lastDaily === today) return res.status(400).json({ error: 'Daily 100 Diamonds already claimed today.' });
  ctx.user.diamonds += 100;
  ctx.user.lastDaily = today;
  saveUsers(ctx.db);
  res.json({ user: publicUser(ctx.user) });
});

app.post('/api/profile/bundle', (req, res) => {
  const ctx = authUser(req, res);
  if (!ctx) return;
  const bundleId = String(req.body?.bundleId || '');
  const catalog = loadBundles().bundles || [];
  const bundle = catalog.find((b) => b.id === bundleId);
  if (!bundle) return res.status(404).json({ error: 'Bundle not found.' });
  if (!ctx.user.owned) ctx.user.owned = ['golden-hiphop'];
  const isOwned = ctx.user.owned.includes(bundle.id) || bundle.defaultOwned;
  if (!isOwned) {
    if (ctx.user.diamonds < bundle.priceDiamonds) return res.status(400).json({ error: 'Not enough Diamonds.' });
    ctx.user.diamonds -= bundle.priceDiamonds;
    ctx.user.owned.push(bundle.id);
  }
  ctx.user.equipped = bundle.id;
  ctx.user.customColors = null;
  saveUsers(ctx.db);
  res.json({ user: publicUser(ctx.user) });
});

app.patch('/api/profile/colors', (req, res) => {
  const ctx = authUser(req, res);
  if (!ctx) return;
  ctx.user.customColors = req.body?.colors ? sanitizeColors(req.body.colors) : null;
  saveUsers(ctx.db);
  res.json({ user: publicUser(ctx.user) });
});

app.delete('/api/profile', (req, res) => {
  const ctx = authUser(req, res);
  if (!ctx) return;
  ctx.db.users = ctx.db.users.filter((u) => u.uid !== ctx.user.uid);
  saveUsers(ctx.db);
  sessions.delete(ctx.token);
  res.json({ deleted: true });
});

// INDIA MAP — Major Indian City Landmarks (Cover zones)
const OBSTACLES = [
  { x: 1080, y: 310, w: 220, h: 120, label: 'KASHMIR' },
  { x: 960, y: 690, w: 200, h: 110, label: 'DELHI' },
  { x: 640, y: 920, w: 170, h: 120, label: 'JAIPUR' },
  { x: 460, y: 1240, w: 160, h: 160, label: 'MUMBAI' },
  { x: 1600, y: 920, w: 200, h: 120, label: 'KOLKATA' },
  { x: 1080, y: 1140, w: 240, h: 130, label: 'HYDERABAD' },
  { x: 560, y: 1620, w: 150, h: 110, label: 'GOA' },
  { x: 1040, y: 1680, w: 210, h: 120, label: 'BENGALURU' },
  { x: 1380, y: 1860, w: 170, h: 110, label: 'CHENNAI' },
  { x: 830, y: 520, w: 80, h: 80, label: '' },
  { x: 1420, y: 620, w: 85, h: 75, label: '' },
  { x: 840, y: 1420, w: 90, h: 70, label: '' },
  { x: 1460, y: 1460, w: 75, h: 90, label: '' }
];

const BOT_NAMES = ['ShadowBot', 'ViperAI', 'ApexUnit', 'BlazeBot', 'GhostAI', 'StormBot', 'TitanAI', 'NeonBot'];
const BOT_COLORS = [
  { primary: '#ff2d55', secondary: '#180a0f', accent: '#ff8fa3', cap: '#ff2d55', chain: '#ffd1dc' },
  { primary: '#22d3ee', secondary: '#082028', accent: '#a5f3fc', cap: '#06b6d4', chain: '#e0f2fe' },
  { primary: '#10b981', secondary: '#062118', accent: '#6ee7b7', cap: '#059669', chain: '#fde047' },
  { primary: '#a855f7', secondary: '#150924', accent: '#f5d0fe', cap: '#7e22ce', chain: '#facc15' }
];

const players = new Map();
const bullets = [];
const loot = [];
let matchKills = [];

let zone = { x: MAP_SIZE / 2, y: MAP_SIZE / 2, radius: MAP_SIZE * 0.62, targetRadius: 240, shrinkRate: 14 };

function uid() { return crypto.randomBytes(6).toString('hex'); }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function collidesObstacle(x, y, r) {
  for (const o of OBSTACLES) {
    const cx = clamp(x, o.x, o.x + o.w);
    const cy = clamp(y, o.y, o.y + o.h);
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}
function randomSpawn(nearCenter = false) {
  for (let i = 0; i < 40; i++) {
    const spread = nearCenter ? Math.min(zone.radius * 0.75, 680) : MAP_SIZE * 0.4;
    const x = clamp(MAP_SIZE / 2 + (Math.random() - 0.5) * spread * 2, 100, MAP_SIZE - 100);
    const y = clamp(MAP_SIZE / 2 + (Math.random() - 0.5) * spread * 2, 100, MAP_SIZE - 100);
    if (!collidesObstacle(x, y, PLAYER_RADIUS + 16)) return { x, y };
  }
  return { x: MAP_SIZE / 2, y: MAP_SIZE / 2 - 220 };
}
function spawnLoot(count = 18) {
  while (loot.length < count) {
    const pos = randomSpawn(false);
    loot.push({ id: uid(), x: pos.x, y: pos.y, type: Math.random() < 0.55 ? 'medkit' : 'diamond' });
  }
}
function addBot(index) {
  const id = 'bot-' + uid();
  const pos = randomSpawn(false);
  players.set(id, {
    id, uid: 'BOT', name: BOT_NAMES[index % BOT_NAMES.length], isBot: true, ws: null,
    x: pos.x, y: pos.y, angle: Math.random() * Math.PI * 2, hp: MAX_HP, alive: true, kills: 0,
    ammo: MAX_AMMO, reloadingUntil: 0, lastFire: 0, medkits: 1, level: Math.floor(Math.random() * 45) + 1,
    bundleId: 'bot', colors: BOT_COLORS[index % BOT_COLORS.length],
    input: { dx: 0, dy: 0, fire: false, angle: 0 }, aiTimer: 0, aiDir: Math.random() * Math.PI * 2
  });
}
function ensureBots() {
  const botCount = [...players.values()].filter((p) => p.isBot && p.alive).length;
  const humanAlive = [...players.values()].filter((p) => !p.isBot && p.alive).length;
  const desired = humanAlive > 0 ? BOT_TARGET : 4;
  for (let i = botCount; i < desired; i++) addBot(Math.floor(Math.random() * BOT_NAMES.length));
}
function resetZoneIfNeeded() {
  if (zone.radius <= zone.targetRadius + 5) {
    zone.radius = MAP_SIZE * 0.62;
    zone.x = MAP_SIZE / 2 + (Math.random() - 0.5) * 260;
    zone.y = MAP_SIZE / 2 + (Math.random() - 0.5) * 260;
  }
}
function pushKill(killerName, victimName, isHeadshot) {
  matchKills.unshift({ killer: killerName, victim: victimName, headshot: isHeadshot, at: Date.now() });
  matchKills = matchKills.slice(0, 5);
}
function fireBullet(p, now) {
  if (!p.alive || now < p.reloadingUntil || now - p.lastFire < FIRE_COOLDOWN_MS) return;
  if (p.ammo <= 0) { p.reloadingUntil = now + RELOAD_MS; return; }
  p.ammo -= 1;
  p.lastFire = now;
  const spread = (Math.random() - 0.5) * (p.isBot ? 0.22 : 0.05);
  const angle = p.angle + spread;
  bullets.push({
    id: uid(), ownerId: p.id,
    x: p.x + Math.cos(angle) * (PLAYER_RADIUS + 8),
    y: p.y + Math.sin(angle) * (PLAYER_RADIUS + 8),
    vx: Math.cos(angle) * BULLET_SPEED, vy: Math.sin(angle) * BULLET_SPEED,
    color: p.colors?.accent || '#ffe680', life: 1.15
  });
  if (p.ammo === 0) p.reloadingUntil = now + RELOAD_MS;
}
function broadcast(payload) {
  const raw = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(raw);
  }
}
function sendTo(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

wss.on('connection', (ws) => {
  const id = uid();
  let player = null;

  sendTo(ws, { type: 'init', id, mapSize: MAP_SIZE, mapName: 'INDIA', obstacles: OBSTACLES });

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }

    if (msg.type === 'join') {
      const accountUid = sessions.get(String(msg.token || ''));
      const db = loadUsers();
      const account = accountUid ? db.users.find((u) => u.uid === accountUid) : null;
      const pos = randomSpawn(true);
      if (account) { account.matches = (account.matches || 0) + 1; saveUsers(db); }
      player = {
        id,
        accountUid: account ? account.uid : null,
        uid: account ? account.uid : 'GUEST',
        name: account ? account.name : (String(msg.name || 'PRC Player').slice(0, 18).trim() || 'PRC Player'),
        level: account ? account.level : 1,
        isBot: false,
        ws, x: pos.x, y: pos.y, angle: 0, hp: MAX_HP, alive: true, kills: 0,
        ammo: MAX_AMMO, reloadingUntil: 0, lastFire: 0, medkits: 2,
        bundleId: account ? account.equipped : String(msg.bundleId || 'golden-hiphop'),
        colors: sanitizeColors(account?.customColors || msg.colors),
        input: { dx: 0, dy: 0, fire: false, angle: 0 }
      };
      players.set(id, player);
      ensureBots();
      sendTo(ws, { type: 'joined', id, name: player.name, uid: player.uid });
      return;
    }

    if (!player) return;

    if (msg.type === 'input') {
      player.input.dx = clamp(Number(msg.dx) || 0, -1, 1);
      player.input.dy = clamp(Number(msg.dy) || 0, -1, 1);
      player.input.fire = Boolean(msg.fire);
      if (Number.isFinite(msg.angle)) player.angle = msg.angle;
    } else if (msg.type === 'reload' && player.alive) {
      if (player.ammo < MAX_AMMO && Date.now() >= player.reloadingUntil) player.reloadingUntil = Date.now() + RELOAD_MS;
    } else if (msg.type === 'heal' && player.alive && player.medkits > 0 && player.hp < MAX_HP) {
      player.medkits -= 1;
      player.hp = Math.min(MAX_HP, player.hp + 45);
    } else if (msg.type === 'respawn') {
      const pos = randomSpawn(true);
      player.x = pos.x; player.y = pos.y; player.hp = MAX_HP; player.alive = true;
      player.ammo = MAX_AMMO; player.reloadingUntil = 0; player.medkits = 2;
      if (msg.colors) player.colors = sanitizeColors(msg.colors);
      ensureBots();
    } else if (msg.type === 'emote') {
      if (player.alive) {
        const em = String(msg.emote || '').slice(0, 12);
        if (em) {
          player.emote = em;
          player.emoteUntil = Date.now() + 2600;
        }
      }
    } else if (msg.type === 'rtc_signal' && msg.targetId) {
      const target = players.get(String(msg.targetId));
      if (target && !target.isBot && target.ws) {
        sendTo(target.ws, {
          type: 'rtc_signal',
          fromId: id,
          fromName: player.name,
          signal: msg.signal
        });
      }
    }
  });

  ws.on('close', () => { players.delete(id); });
});

spawnLoot(18);
ensureBots();

let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - lastTick) / 1000, 0.1);
  lastTick = now;
  zone.radius = Math.max(zone.targetRadius, zone.radius - zone.shrinkRate * dt);
  resetZoneIfNeeded();

  for (const p of players.values()) {
    if (!p.alive) continue;
    if (p.reloadingUntil > 0 && now >= p.reloadingUntil) { p.ammo = MAX_AMMO; p.reloadingUntil = 0; }

    if (p.isBot) {
      p.aiTimer -= dt;
      let nearest = null; let nearestDist = 520;
      for (const other of players.values()) {
        if (other.id === p.id || !other.alive) continue;
        const d = Math.hypot(other.x - p.x, other.y - p.y);
        if (d < nearestDist) { nearestDist = d; nearest = other; }
      }
      const distZone = Math.hypot(p.x - zone.x, p.y - zone.y);
      if (distZone > zone.radius - 70) p.aiDir = Math.atan2(zone.y - p.y, zone.x - p.x);
      else if (p.aiTimer <= 0) {
        p.aiTimer = 0.8 + Math.random() * 1.4;
        p.aiDir = nearest ? Math.atan2(nearest.y - p.y, nearest.x - p.x) + (Math.random() - 0.5) * 1.1 : Math.random() * Math.PI * 2;
      }
      p.input.dx = Math.cos(p.aiDir) * 0.72;
      p.input.dy = Math.sin(p.aiDir) * 0.72;
      if (nearest && nearestDist < 420) {
        p.angle = Math.atan2(nearest.y - p.y, nearest.x - p.x);
        p.input.fire = nearestDist < 360;
      } else { p.angle = p.aiDir; p.input.fire = false; }
    }

    const mag = Math.hypot(p.input.dx, p.input.dy);
    const speed = p.isBot ? 180 : 285;
    const nx = mag > 0 ? p.x + (p.input.dx / Math.max(mag, 1)) * speed * dt : p.x;
    const ny = mag > 0 ? p.y + (p.input.dy / Math.max(mag, 1)) * speed * dt : p.y;
    const cx = clamp(nx, PLAYER_RADIUS, MAP_SIZE - PLAYER_RADIUS);
    const cy = clamp(ny, PLAYER_RADIUS, MAP_SIZE - PLAYER_RADIUS);
    if (!collidesObstacle(cx, p.y, PLAYER_RADIUS)) p.x = cx;
    if (!collidesObstacle(p.x, cy, PLAYER_RADIUS)) p.y = cy;
    if (p.input.fire) fireBullet(p, now);

    if (Math.hypot(p.x - zone.x, p.y - zone.y) > zone.radius) {
      p.hp -= 5 * dt;
      if (p.hp <= 0) {
        p.hp = 0; p.alive = false;
        pushKill('SAFE ZONE', p.name, false);
        if (!p.isBot) sendTo(p.ws, { type: 'eliminated', by: 'SAFE ZONE', kills: p.kills });
      }
    }

    for (let i = loot.length - 1; i >= 0; i--) {
      const item = loot[i];
      if (Math.hypot(item.x - p.x, item.y - p.y) < PLAYER_RADIUS + 16) {
        loot.splice(i, 1);
        if (item.type === 'medkit') p.medkits = Math.min(5, p.medkits + 1);
        else if (!p.isBot) {
          const reward = p.accountUid ? grantXp(p.accountUid, 25, 20, 0) : null;
          if (reward) p.level = reward.user.level;
          sendTo(p.ws, { type: 'reward', diamonds: 20, xp: 25, reason: 'Diamond Crate', user: reward?.user, leveledUp: reward?.leveledUp });
        }
      }
    }
  }

  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life <= 0 || b.x < 0 || b.x > MAP_SIZE || b.y < 0 || b.y > MAP_SIZE || collidesObstacle(b.x, b.y, 4)) {
      bullets.splice(i, 1); continue;
    }
    let hit = false;
    for (const p of players.values()) {
      if (!p.alive || p.id === b.ownerId) continue;
      if (Math.hypot(p.x - b.x, p.y - b.y) < PLAYER_RADIUS + 4) {
        const isCrit = Math.random() < 0.24;
        const dmg = isCrit ? Math.round(BULLET_DAMAGE * 1.45) : BULLET_DAMAGE;
        p.hp -= dmg; hit = true;
        const owner = players.get(b.ownerId);
        if (owner && !owner.isBot) sendTo(owner.ws, { type: 'hitmarker', crit: isCrit, dmg });
        if (p.hp <= 0) {
          p.hp = 0; p.alive = false;
          const killerName = owner ? owner.name : 'Unknown';
          pushKill(killerName, p.name, isCrit);
          if (owner) {
            owner.kills += 1;
            if (!owner.isBot) {
              const d = isCrit ? 45 : 30;
              const xp = isCrit ? 80 : 55;
              const reward = owner.accountUid ? grantXp(owner.accountUid, xp, d, 1) : null;
              if (reward) owner.level = reward.user.level;
              sendTo(owner.ws, {
                type: 'reward', diamonds: d, xp,
                reason: isCrit ? 'Headshot Elim!' : 'Elimination!',
                user: reward?.user, leveledUp: reward?.leveledUp, milestoneRewards: reward?.milestoneRewards
              });
            }
          }
          if (!p.isBot) sendTo(p.ws, { type: 'eliminated', by: killerName, kills: p.kills });
        }
        break;
      }
    }
    if (hit) bullets.splice(i, 1);
  }

  ensureBots();
  spawnLoot(18);
  for (const [id, p] of players.entries()) { if (p.isBot && !p.alive) players.delete(id); }

  if (wss.clients.size > 0) {
    broadcast({
      type: 'state',
      players: [...players.values()].map((p) => ({
        id: p.id, uid: p.uid, name: p.name, level: p.level, isBot: p.isBot,
        x: Math.round(p.x), y: Math.round(p.y), angle: Number(p.angle.toFixed(2)),
        hp: Math.round(p.hp), alive: p.alive, kills: p.kills, ammo: p.ammo,
        reloading: p.reloadingUntil > now, medkits: p.medkits, colors: p.colors,
        emote: p.emoteUntil > now ? p.emote : ''
      })),
      bullets: bullets.map((b) => ({ x: Math.round(b.x), y: Math.round(b.y), color: b.color })),
      loot,
      zone: { x: Math.round(zone.x), y: Math.round(zone.y), radius: Math.round(zone.radius) },
      kills: matchKills
    });
  }
}, TICK_MS);

server.listen(PORT, () => {
  console.log(`Fire Free online server running on http://localhost:${PORT}`);
});
