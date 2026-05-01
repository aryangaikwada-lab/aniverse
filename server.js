/**
 * AniVerse Backend API Server — Zero npm dependencies · Pure Node.js
 *
 * Auth    : PBKDF2 password hashing + signed JWTs (HS256)
 * Storage : JSON flat-file database  (data/db.json)
 * Static  : Serves /public directory
 *
 * Endpoints:
 *  POST   /api/auth/register
 *  POST   /api/auth/login
 *  POST   /api/auth/logout
 *  GET    /api/auth/me
 *  GET    /api/platforms[?category=anime|movies|music|manga]
 *  GET    /api/favourites          (auth required)
 *  POST   /api/favourites          (auth required)
 *  DELETE /api/favourites/:id      (auth required)
 *  GET    /api/activity            (auth required)
 *  POST   /api/activity            (auth required)
 *  GET    /api/stats
 *  GET    /api/health
 */

'use strict';

const http   = require('http');
const crypto = require('crypto');
const fs     = require('fs');
const path   = require('path');
const url    = require('url');

const PORT       = process.env.PORT || 3000;
const DB_DIR     = path.join(__dirname, 'data');
const DB_FILE    = path.join(DB_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const JWT_SECRET = process.env.JWT_SECRET || 'aniverse-secret-key-change-in-prod';

// Ensure dirs exist
[DB_DIR, PUBLIC_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// ── Database ────────────────────────────────────────────────
function loadDB() {
  if (!fs.existsSync(DB_FILE)) return { users:{}, tokens:{}, favourites:{}, activity:[], stats:{} };
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { users:{}, tokens:{}, favourites:{}, activity:[], stats:{} }; }
}
function saveDB(db) { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }
let DB = loadDB();

// ── Crypto helpers ──────────────────────────────────────────
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(pw, salt, 100_000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const attempt = crypto.pbkdf2Sync(pw, salt, 100_000, 64, 'sha512').toString('hex');
  try { return crypto.timingSafeEqual(Buffer.from(hash,'hex'), Buffer.from(attempt,'hex')); }
  catch { return false; }
}
function b64u(s) { return Buffer.from(s).toString('base64url'); }
function signToken(payload) {
  const h = b64u(JSON.stringify({ alg:'HS256', typ:'JWT' }));
  const b = b64u(JSON.stringify({ ...payload, iat: Date.now(), exp: Date.now() + 7*86_400_000 }));
  const s = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${b}`).digest('base64url');
  return `${h}.${b}.${s}`;
}
function verifyToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, s] = parts;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${b}`).digest('base64url');
  if (expected !== s) return null;
  try {
    const p = JSON.parse(Buffer.from(b, 'base64url').toString());
    if (p.exp < Date.now()) return null;
    if (DB.tokens[p.email] !== token) return null;
    return p;
  } catch { return null; }
}

// ── Platform list ───────────────────────────────────────────
const PLATFORMS = [
  { id:'crunchyroll', name:'Crunchyroll',       category:'anime',  url:'https://www.crunchyroll.com',               emoji:'🟠', color:'#f47521', desc:"World's #1 anime streaming — 40,000+ episodes & simulcasts." },
  { id:'funimation',  name:'Funimation',         category:'anime',  url:'https://www.funimation.com',                emoji:'💜', color:'#6d28d9', desc:'Largest selection of English dubbed anime anywhere.' },
  { id:'hidive',      name:'HiDive',             category:'anime',  url:'https://www.hidive.com',                    emoji:'🔵', color:'#00b4d8', desc:'Exclusive simulcasts and rare anime titles.' },
  { id:'netflix',     name:'Netflix Anime',      category:'anime',  url:'https://www.netflix.com/browse/genre/7424', emoji:'🔴', color:'#e50914', desc:'Originals like Cyberpunk: Edgerunners & Castlevania.' },
  { id:'netflix-m',   name:'Netflix',            category:'movies', url:'https://www.netflix.com',                   emoji:'🎥', color:'#e50914', desc:'Billions of hours of movies, TV shows & originals.' },
  { id:'disney',      name:'Disney+',            category:'movies', url:'https://www.disneyplus.com',                emoji:'✨', color:'#006e99', desc:'Marvel, Star Wars, Pixar & Disney classics.' },
  { id:'prime',       name:'Amazon Prime Video', category:'movies', url:'https://www.primevideo.com',                emoji:'🎞️', color:'#00a8e0', desc:'Award-winning originals, exclusive movies & live sports.' },
  { id:'spotify',     name:'Spotify',            category:'music',  url:'https://open.spotify.com',                  emoji:'🎵', color:'#1db954', desc:'100M+ songs, anime soundtracks & podcasts.' },
  { id:'applemusic',  name:'Apple Music',        category:'music',  url:'https://music.apple.com',                   emoji:'🍎', color:'#fc3c44', desc:'Lossless audio, Dolby Atmos & massive J-Pop catalog.' },
  { id:'ytmusic',     name:'YouTube Music',      category:'music',  url:'https://music.youtube.com',                 emoji:'▶️', color:'#ff0000', desc:'Music videos, anime openings & rare live recordings.' },
  { id:'mangadex',    name:'MangaDex',           category:'manga',  url:'https://mangadex.org',                      emoji:'📖', color:'#ff6740', desc:'100,000+ manga titles in dozens of languages. Free.' },
  { id:'viz',         name:'Viz Media',          category:'manga',  url:'https://www.viz.com/shonenjump',            emoji:'⚡', color:'#ff0066', desc:'Official Shonen Jump — One Piece, Naruto & new chapters.' },
  { id:'webtoon',     name:'LINE Webtoon',       category:'manga',  url:'https://www.webtoons.com',                  emoji:'🎨', color:'#00d2ff', desc:'Vertical-scroll comics & original webcomics worldwide.' },
  { id:'sj+',         name:'Shonen Jump+',       category:'manga',  url:'https://shonenjumpplus.com',                emoji:'⚔️', color:'#ffd700', desc:'Straight from Shueisha — JJK, Chainsaw Man & new series.' },
];

// ── HTTP helpers ────────────────────────────────────────────
const MIME = { '.html':'text/html;charset=utf-8', '.css':'text/css', '.js':'application/javascript', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.ico':'image/x-icon' };

function readBody(req) {
  return new Promise((res, rej) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 1e6) req.destroy(); });
    req.on('end', () => { try { res(JSON.parse(d || '{}')); } catch { res({}); } });
    req.on('error', rej);
  });
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  });
  res.end(body);
}

function serveFile(res, fp) {
  const ext = path.extname(fp).toLowerCase();
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain', 'Content-Length': data.length });
    res.end(data);
  });
}

function getToken(req) {
  const a = req.headers['authorization'] || '';
  if (a.startsWith('Bearer ')) return a.slice(7);
  const m = (req.headers['cookie'] || '').match(/aniverse_token=([^;]+)/);
  return m ? m[1] : null;
}

function requireAuth(req, res) {
  const u = verifyToken(getToken(req));
  if (!u) { json(res, 401, { error: 'Unauthorized. Please sign in.' }); return null; }
  return u;
}

// In-memory rate limiter
const RL = {};
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  RL[key] = (RL[key] || []).filter(t => now - t < windowMs);
  if (RL[key].length >= max) return false;
  RL[key].push(now); return true;
}

// ── Router ──────────────────────────────────────────────────
async function router(req, res) {
  const parsed   = url.parse(req.url, true);
  const pathname = parsed.pathname;
  const method   = req.method.toUpperCase();

  if (method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'Content-Type,Authorization', 'Access-Control-Allow-Methods':'GET,POST,DELETE,OPTIONS' });
    return res.end();
  }

  if (pathname.startsWith('/api/')) {
    // Health
    if (pathname === '/api/health')
      return json(res, 200, { status:'ok', uptime: process.uptime().toFixed(1)+'s', ts: new Date().toISOString() });

    // Platforms
    if (pathname === '/api/platforms' && method === 'GET') {
      const cat = parsed.query.category;
      const data = cat ? PLATFORMS.filter(p => p.category === cat) : PLATFORMS;
      return json(res, 200, { platforms: data, total: data.length });
    }

    // Register
    if (pathname === '/api/auth/register' && method === 'POST') {
      const ip = req.socket.remoteAddress;
      if (!rateLimit(`reg:${ip}`, 10, 60_000)) return json(res, 429, { error: 'Too many attempts.' });
      const { name, email, password } = await readBody(req);
      if (!name || !email || !password)       return json(res, 400, { error: 'All fields are required.' });
      if (name.trim().length < 3 || name.trim().length > 24) return json(res, 400, { error: 'Username must be 3–24 characters.' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))        return json(res, 400, { error: 'Invalid email address.' });
      if (password.length < 6)               return json(res, 400, { error: 'Password must be at least 6 characters.' });
      DB = loadDB();
      const key = email.toLowerCase();
      if (DB.users[key]) return json(res, 409, { error: 'Email already registered.' });
      const user = { name: name.trim(), email: key, passwordHash: hashPassword(password), joined: new Date().toISOString(), role: 'user' };
      DB.users[key] = user;
      DB.favourites[key] = [];
      const token = signToken({ email: key, name: user.name });
      DB.tokens[key] = token;
      saveDB(DB);
      return json(res, 201, { token, user: { name: user.name, email: key, joined: user.joined, role: 'user' } });
    }

    // Login
    if (pathname === '/api/auth/login' && method === 'POST') {
      const ip = req.socket.remoteAddress;
      if (!rateLimit(`login:${ip}`, 20, 60_000)) return json(res, 429, { error: 'Too many attempts.' });
      const { email, password } = await readBody(req);
      // Demo login
      if (!email || email.toLowerCase() === 'demo@aniverse.io') {
        DB = loadDB();
        const de = 'demo@aniverse.io';
        DB.users[de] = DB.users[de] || { name:'AniGuest', email:de, joined:new Date().toISOString(), role:'demo' };
        const token = signToken({ email:de, name:'AniGuest' });
        DB.tokens[de] = token;
        saveDB(DB);
        return json(res, 200, { token, user: { name:'AniGuest', email:de, role:'demo', joined:DB.users[de].joined } });
      }
      if (!password) return json(res, 400, { error: 'Password is required.' });
      DB = loadDB();
      const u = DB.users[email.toLowerCase()];
      if (!u || !verifyPassword(password, u.passwordHash)) return json(res, 401, { error: 'Invalid email or password.' });
      const token = signToken({ email: u.email, name: u.name });
      DB.tokens[u.email] = token;
      saveDB(DB);
      return json(res, 200, { token, user: { name:u.name, email:u.email, joined:u.joined, role:u.role } });
    }

    // Logout
    if (pathname === '/api/auth/logout' && method === 'POST') {
      const u = requireAuth(req, res); if (!u) return;
      DB = loadDB(); delete DB.tokens[u.email]; saveDB(DB);
      return json(res, 200, { message: 'Logged out successfully.' });
    }

    // Me
    if (pathname === '/api/auth/me' && method === 'GET') {
      const p = requireAuth(req, res); if (!p) return;
      DB = loadDB();
      const u = DB.users[p.email];
      if (!u) return json(res, 404, { error: 'User not found.' });
      return json(res, 200, { name:u.name, email:u.email, joined:u.joined, role:u.role });
    }

    // Favourites GET
    if (pathname === '/api/favourites' && method === 'GET') {
      const u = requireAuth(req, res); if (!u) return;
      DB = loadDB();
      const ids = DB.favourites[u.email] || [];
      return json(res, 200, { favourites: PLATFORMS.filter(p => ids.includes(p.id)) });
    }

    // Favourites POST
    if (pathname === '/api/favourites' && method === 'POST') {
      const u = requireAuth(req, res); if (!u) return;
      const { platformId } = await readBody(req);
      if (!PLATFORMS.find(p => p.id === platformId)) return json(res, 404, { error: 'Platform not found.' });
      DB = loadDB();
      DB.favourites[u.email] = DB.favourites[u.email] || [];
      if (!DB.favourites[u.email].includes(platformId)) DB.favourites[u.email].push(platformId);
      saveDB(DB);
      return json(res, 200, { message: 'Added to favourites.', favourites: DB.favourites[u.email] });
    }

    // Favourites DELETE
    if (pathname.startsWith('/api/favourites/') && method === 'DELETE') {
      const u = requireAuth(req, res); if (!u) return;
      const pid = pathname.split('/').pop();
      DB = loadDB();
      DB.favourites[u.email] = (DB.favourites[u.email] || []).filter(id => id !== pid);
      saveDB(DB);
      return json(res, 200, { message: 'Removed from favourites.', favourites: DB.favourites[u.email] });
    }

    // Activity POST
    if (pathname === '/api/activity' && method === 'POST') {
      const u = requireAuth(req, res); if (!u) return;
      const { platformId } = await readBody(req);
      const pl = PLATFORMS.find(p => p.id === platformId);
      if (!pl) return json(res, 404, { error: 'Platform not found.' });
      DB = loadDB();
      DB.activity = DB.activity || [];
      DB.activity.unshift({ user:u.email, userName:u.name, platformId, platformName:pl.name, at:new Date().toISOString() });
      DB.activity = DB.activity.slice(0, 500);
      DB.stats = DB.stats || {};
      DB.stats[platformId] = (DB.stats[platformId] || 0) + 1;
      saveDB(DB);
      return json(res, 200, { message: 'Activity logged.' });
    }

    // Activity GET
    if (pathname === '/api/activity' && method === 'GET') {
      const u = requireAuth(req, res); if (!u) return;
      DB = loadDB();
      return json(res, 200, { activity: (DB.activity || []).filter(a => a.user === u.email).slice(0, 20) });
    }

    // Stats
    if (pathname === '/api/stats' && method === 'GET') {
      DB = loadDB();
      const s = DB.stats || {};
      return json(res, 200, { stats: PLATFORMS.map(p => ({ ...p, visits: s[p.id] || 0 })).sort((a,b) => b.visits - a.visits) });
    }

    return json(res, 404, { error: 'API endpoint not found.' });
  }

  // Static files
  let fp = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!fp.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return serveFile(res, fp);
  serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
}

const server = http.createServer(async (req, res) => {
  try { await router(req, res); }
  catch (err) { console.error('[ERROR]', err.message); try { json(res, 500, { error: 'Internal server error.' }); } catch {} }
});

server.listen(PORT, () => {
  console.log(`\n╔══════════════════════════════════════════╗
║    AniVerse Backend Server  ⚡          ║
╠══════════════════════════════════════════╣
║  http://localhost:${PORT}                  ║
╚══════════════════════════════════════════╝
  Open public/index.html in browser, or visit http://localhost:${PORT}\n`);
});

module.exports = server;
