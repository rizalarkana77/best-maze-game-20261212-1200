'use strict';
/* =====================================================================
   LANTERN OF THE SUNKEN VAULT
   An original procedural maze adventure. Vanilla JS + canvas, static
   files only, no network requests, no libraries, no assets.
   Explore five flooded vaults by lantern light: find each brass key,
   gather gems, dodge the wraiths, and escape through the golden portal.
   WASD/arrows move · mouse click pathfinds · Shift/Space dash · P pause.
   ===================================================================== */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;
const VIEW = { x: 16, y: 78, w: 928, h: 626 };       // maze viewport
const PANEL = { x: 960, y: 78, w: 304, h: 626 };     // right side panel
const TILE = 44;
const AudioFX = window.VaultAudio;

/* ---------------- deterministic RNG (seeded runs & screenshots) ------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y, s) { // stable per-tile decoration hash
  let h = (x * 374761393 + y * 668265263 + s * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (x1, y1, x2, y2) => (x1 - x2) ** 2 + (y1 - y2) ** 2;
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}

/* ---------------- difficulties & levels ------------------------------- */
const DIFFS = [
  { id: 'wanderer', name: 'Wanderer', lives: 5, wraiths: 1, wraithSpeed: 2.35, lantern: 6.4,
    blurb: '5 lives · slow wraiths · wide lantern light' },
  { id: 'explorer', name: 'Explorer', lives: 3, wraiths: 2, wraithSpeed: 2.75, lantern: 5.6,
    blurb: '3 lives · hunting wraiths · honest darkness' },
  { id: 'vaultkeeper', name: 'Vaultkeeper', lives: 2, wraiths: 3, wraithSpeed: 3.15, lantern: 4.8,
    blurb: '2 lives · relentless wraiths · a candle in the deep' },
];
const LEVELS = [ // cols, rows (odd), gems, extra wraiths, name
  { cols: 21, rows: 15, gems: 6,  extra: 0, name: 'The Drowned Stair' },
  { cols: 25, rows: 17, gems: 8,  extra: 0, name: 'Hall of Echoes' },
  { cols: 27, rows: 19, gems: 10, extra: 1, name: 'The Sunken Library' },
  { cols: 31, rows: 21, gems: 12, extra: 1, name: 'Crypt of the Tide King' },
  { cols: 35, rows: 23, gems: 14, extra: 2, name: 'Heart of the Vault' },
];

/* ---------------- maze generation (recursive backtracker) ------------- */
function generateMaze(cols, rows, rng) {
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(1)); // 1 wall, 0 floor
  const stack = [[1, 1]];
  grid[1][1] = 0;
  const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const opts = dirs.filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && grid[ny][nx] === 1;
    });
    if (!opts.length) { stack.pop(); continue; }
    const [dx, dy] = opts[(rng() * opts.length) | 0];
    grid[cy + dy / 2][cx + dx / 2] = 0;
    grid[cy + dy][cx + dx] = 0;
    stack.push([cx + dx, cy + dy]);
  }
  // Knock a few loops into the maze so chases have escape routes.
  const loops = Math.floor(cols * rows / 90);
  for (let i = 0; i < loops; i++) {
    const x = 1 + ((rng() * (cols - 2)) | 0), y = 1 + ((rng() * (rows - 2)) | 0);
    if (grid[y][x] === 1 && ((grid[y][x - 1] === 0 && grid[y][x + 1] === 0) ||
        (grid[y - 1][x] === 0 && grid[y + 1][x] === 0))) grid[y][x] = 0;
  }
  return grid;
}
function bfs(grid, sx, sy) { // distances + parents over floor tiles
  const rows = grid.length, cols = grid[0].length;
  const dist = Array.from({ length: rows }, () => new Array(cols).fill(-1));
  const prev = new Map();
  const q = [[sx, sy]]; dist[sy][sx] = 0;
  for (let head = 0; head < q.length; head++) {
    const [x, y] = q[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (grid[ny][nx] === 1 || dist[ny][nx] !== -1) continue;
      dist[ny][nx] = dist[y][x] + 1;
      prev.set(nx + ',' + ny, x + ',' + y);
      q.push([nx, ny]);
    }
  }
  return { dist, prev };
}
function pathTo(b, tx, ty) {
  if (b.dist[ty][tx] < 0) return null;
  const path = []; let cur = tx + ',' + ty;
  while (cur) { const [x, y] = cur.split(',').map(Number); path.push([x, y]); cur = b.prev.get(cur); }
  return path.reverse();
}

/* ---------------- game state ------------------------------------------ */
const S = {
  mode: 'menu',           // menu | play | pause | levelclear | gameover | victory
  diff: 1, seed: (Math.random() * 1e9) | 0,
  level: 1, grid: null, cols: 0, rows: 0,
  explored: null, torches: [], gems: [], wraiths: [],
  start: { x: 1, y: 1 }, key: null, exit: null, hasKey: false,
  player: null, cam: { x: 0, y: 0 },
  runTime: 0, levelTime: 0, steps: 0, gemsGot: 0, gemsTotal: 0,
  lives: 3, score: 0, levelsCleared: 0,
  particles: [], trail: [], floaters: [],
  banner: null, flash: 0, shake: 0, msg: '', msgT: 0,
  hover: null, clickPath: null, staged: false, t: 0,
};
const keys = {};
let mouse = { x: 0, y: 0, down: false };

function tileCenter(tx, ty) { return { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE }; }
function playerTile() {
  return { x: Math.floor(S.player.x / TILE), y: Math.floor(S.player.y / TILE) };
}

function setupLevel(levelIdx, keepRun) {
  const spec = LEVELS[levelIdx];
  const rng = mulberry32(S.seed + levelIdx * 7919);
  S.level = levelIdx + 1;
  S.cols = spec.cols; S.rows = spec.rows;
  S.grid = generateMaze(spec.cols, spec.rows, rng);
  S.explored = Array.from({ length: spec.rows }, () => new Array(spec.cols).fill(false));
  S.start = { x: 1, y: 1 };
  const fromStart = bfs(S.grid, 1, 1);
  // Exit = farthest reachable tile; key = far tile in a different direction.
  let exit = { x: 1, y: 1 }, best = -1;
  const floors = [];
  for (let y = 0; y < spec.rows; y++) for (let x = 0; x < spec.cols; x++) {
    if (S.grid[y][x] !== 0) continue;
    floors.push([x, y]);
    if (fromStart.dist[y][x] > best) { best = fromStart.dist[y][x]; exit = { x, y }; }
  }
  const fromExit = bfs(S.grid, exit.x, exit.y);
  let key = { x: 1, y: 1 }; best = -1;
  for (const [x, y] of floors) {
    const score = Math.min(fromStart.dist[y][x], fromExit.dist[y][x]) +
                  0.35 * Math.max(fromStart.dist[y][x], fromExit.dist[y][x]);
    if (score > best && !(x === exit.x && y === exit.y)) { best = score; key = { x, y }; }
  }
  S.exit = exit; S.key = key; S.hasKey = false;
  // Gems prefer dead ends and far corners.
  const deadEnds = floors.filter(([x, y]) => {
    let walls = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
      if (S.grid[y + dy][x + dx] === 1) walls++;
    return walls >= 3 && fromStart.dist[y][x] > 6;
  });
  const gemSpots = [];
  const pool = deadEnds.length >= spec.gems ? deadEnds : floors.filter(([x, y]) => fromStart.dist[y][x] > 8);
  for (let i = 0; i < spec.gems && pool.length; i++) {
    const j = (rng() * pool.length) | 0;
    const [x, y] = pool.splice(j, 1)[0];
    if ((x === key.x && y === key.y) || (x === exit.x && y === exit.y)) continue;
    gemSpots.push({ x, y, got: false, hue: [200, 275, 150, 330, 45][i % 5], phase: rng() * 6.28 });
  }
  S.gems = gemSpots;
  // Torches on wall tiles that face a corridor.
  S.torches = [];
  for (let y = 1; y < spec.rows - 1; y++) for (let x = 1; x < spec.cols - 1; x++) {
    if (S.grid[y][x] !== 1) continue;
    const facesFloor = S.grid[y + 1][x] === 0 || S.grid[y - 1][x] === 0 ||
                       S.grid[y][x + 1] === 0 || S.grid[y][x - 1] === 0;
    if (facesFloor && hash2(x, y, S.seed) > 0.86)
      S.torches.push({ x, y, phase: hash2(y, x, 7) * 6.28 });
  }
  // Wraiths spawn far from the start.
  const diff = DIFFS[S.diff];
  const count = diff.wraiths + spec.extra;
  S.wraiths = [];
  const far = floors.filter(([x, y]) => fromStart.dist[y][x] > spec.cols * 0.55);
  for (let i = 0; i < count && far.length; i++) {
    const [x, y] = far.splice((rng() * far.length) | 0, 1)[0];
    const c = tileCenter(x, y);
    S.wraiths.push({ x: c.x, y: c.y, tx: x, ty: y, path: null, repath: rng() * 0.5,
                     phase: rng() * 6.28, state: 'patrol', wailCd: 0 });
  }
  const sc = tileCenter(S.start.x, S.start.y);
  S.player = { x: sc.x, y: sc.y, vx: 0, vy: 0, face: 1, walk: 0, moving: false,
               stamina: 1, dashT: 0, dashCd: 0, invuln: 0, lastTile: '1,1' };
  S.clickPath = null; S.particles = []; S.trail = []; S.floaters = [];
  S.levelTime = 0; S.flash = 0; S.shake = 0;
  if (!keepRun) {
    S.runTime = 0; S.steps = 0; S.gemsGot = 0; S.gemsTotal = 0;
    S.score = 0; S.levelsCleared = 0; S.lives = diff.lives;
  }
  S.gemsTotal += S.gems.length;
  updateExplored();
  snapCamera();
  S.banner = { title: 'Vault ' + S.level + ' of ' + LEVELS.length, sub: spec.name, t: 2.6 };
  S.msg = 'Find the brass key, then reach the golden portal.';
  S.msgT = 5;
}
function startRun() {
  S.seed = (Math.random() * 1e9) | 0;
  setupLevel(0, false);
  S.mode = 'play';
}
function updateExplored() {
  const p = playerTile(), r = DIFFS[S.diff].lantern;
  const R = Math.ceil(r);
  for (let y = p.y - R; y <= p.y + R; y++) for (let x = p.x - R; x <= p.x + R; x++) {
    if (x < 0 || y < 0 || x >= S.cols || y >= S.rows) continue;
    if (Math.hypot(x - p.x, y - p.y) <= r) S.explored[y][x] = true;
  }
}
function snapCamera() {
  S.cam.x = clamp(S.player.x - VIEW.w / 2, 0, Math.max(0, S.cols * TILE - VIEW.w));
  S.cam.y = clamp(S.player.y - VIEW.h / 2, 0, Math.max(0, S.rows * TILE - VIEW.h));
  if (S.cols * TILE < VIEW.w) S.cam.x = (S.cols * TILE - VIEW.w) / 2;
  if (S.rows * TILE < VIEW.h) S.cam.y = (S.rows * TILE - VIEW.h) / 2;
}

/* ---------------- simulation ------------------------------------------ */
function collides(x, y, r) {
  const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
  const y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (tx < 0 || ty < 0 || tx >= S.cols || ty >= S.rows || S.grid[ty][tx] === 1) {
      const nx = clamp(x, tx * TILE, tx * TILE + TILE);
      const ny = clamp(y, ty * TILE, ty * TILE + TILE);
      if (dist2(x, y, nx, ny) < r * r) return true;
    }
  }
  return false;
}
function burst(x, y, color, n, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = speed * (0.3 + Math.random() * 0.7);
    S.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30,
                       t: 0, life: life * (0.6 + Math.random() * 0.7), color, size: size * (0.6 + Math.random()) });
  }
}
function floater(x, y, text, color) {
  S.floaters.push({ x, y, text, color, t: 0 });
}
function liveScore() {
  return Math.max(0, S.score + S.gemsGot * 250 + S.levelsCleared * 1000);
}

function update(dt) {
  S.t += dt;
  if (S.banner) { S.banner.t -= dt; if (S.banner.t <= 0) S.banner = null; }
  if (S.msgT > 0) S.msgT -= dt;
  S.flash = Math.max(0, S.flash - dt * 2.2);
  S.shake = Math.max(0, S.shake - dt * 26);
  for (const p of S.particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * dt; p.vx *= 0.98; }
  S.particles = S.particles.filter(p => p.t < p.life);
  for (const f of S.floaters) { f.t += dt; f.y -= 34 * dt; }
  S.floaters = S.floaters.filter(f => f.t < 1.5);
  for (const tr of S.trail) tr.t += dt;
  S.trail = S.trail.filter(tr => tr.t < 2.6);
  if (S.mode !== 'play') return;

  S.runTime += dt; S.levelTime += dt;
  const pl = S.player;
  pl.invuln = Math.max(0, pl.invuln - dt);
  pl.dashCd = Math.max(0, pl.dashCd - dt);
  pl.stamina = clamp(pl.stamina + dt * 0.42, 0, 1);

  // --- movement: keyboard vector, else follow click path ---
  let mx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let my = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  if (mx || my) S.clickPath = null;
  if (!mx && !my && S.clickPath && S.clickPath.length) {
    const [tx, ty] = S.clickPath[0];
    const c = tileCenter(tx, ty);
    const dx = c.x - pl.x, dy = c.y - pl.y;
    if (Math.hypot(dx, dy) < 5) S.clickPath.shift();
    else { mx = dx; my = dy; }
    if (!S.clickPath.length) S.clickPath = null;
  }
  const len = Math.hypot(mx, my);
  pl.moving = len > 0;
  let speed = 3.55 * TILE; // tiles per second * TILE
  if ((keys.dash) && pl.moving && pl.dashCd <= 0 && pl.stamina > 0.28) {
    pl.dashT = 0.2; pl.dashCd = 0.75; pl.stamina -= 0.34;
    AudioFX.dash();
    burst(pl.x, pl.y, 'rgba(150,220,255,0.8)', 10, 90, 0.4, 2.4);
  }
  if (pl.dashT > 0) { pl.dashT -= dt; speed *= 2.15; }
  if (pl.moving) {
    mx /= len; my /= len;
    if (mx) pl.face = mx > 0 ? 1 : -1;
    const r = 13;
    const nx = pl.x + mx * speed * dt, ny = pl.y + my * speed * dt;
    if (!collides(nx, pl.y, r)) pl.x = nx;
    if (!collides(pl.x, ny, r)) pl.y = ny;
    pl.walk += dt * (pl.dashT > 0 ? 15 : 10);
    const pt = playerTile(), key = pt.x + ',' + pt.y;
    if (key !== pl.lastTile) {
      pl.lastTile = key; S.steps++;
      S.trail.push({ x: pl.x, y: pl.y + 12, t: 0 });
      if (S.steps % 2 === 0) AudioFX.step();
      updateExplored();
    }
  }

  // --- camera follow ---
  const tx = clamp(pl.x - VIEW.w / 2, 0, Math.max(0, S.cols * TILE - VIEW.w));
  const ty = clamp(pl.y - VIEW.h / 2, 0, Math.max(0, S.rows * TILE - VIEW.h));
  if (!S.staged) { // staged screenshot scenes keep their composed framing
    S.cam.x = lerp(S.cam.x, S.cols * TILE < VIEW.w ? (S.cols * TILE - VIEW.w) / 2 : tx, 1 - Math.pow(0.001, dt));
    S.cam.y = lerp(S.cam.y, S.rows * TILE < VIEW.h ? (S.rows * TILE - VIEW.h) / 2 : ty, 1 - Math.pow(0.001, dt));
  }

  // --- pickups ---
  const pt = playerTile();
  if (!S.hasKey && pt.x === S.key.x && pt.y === S.key.y) {
    S.hasKey = true; S.score += 150;
    AudioFX.key();
    const c = tileCenter(pt.x, pt.y);
    burst(c.x, c.y, 'rgba(255,205,80,0.95)', 26, 130, 0.8, 3);
    floater(c.x, c.y - 26, 'BRASS KEY!  +150', '#ffd75e');
    S.msg = 'Key in hand — the golden portal will open now. Follow the gold arrow.';
    S.msgT = 5;
  }
  for (const g of S.gems) {
    if (!g.got && pt.x === g.x && pt.y === g.y) {
      g.got = true; S.gemsGot++;
      AudioFX.gem();
      const c = tileCenter(g.x, g.y);
      burst(c.x, c.y, `hsla(${g.hue},90%,72%,0.95)`, 16, 110, 0.7, 2.6);
      floater(c.x, c.y - 24, '+250', `hsl(${g.hue},90%,78%)`);
    }
  }
  // --- exit portal ---
  if (pt.x === S.exit.x && pt.y === S.exit.y) {
    if (S.hasKey) { completeLevel(); return; }
    if (!S.lockedCd || S.t > S.lockedCd) {
      S.lockedCd = S.t + 2.2;
      AudioFX.locked();
      S.msg = 'The portal is sealed. It needs the brass key — follow the pale arrow.';
      S.msgT = 3.5;
      const c = tileCenter(pt.x, pt.y);
      floater(c.x, c.y - 34, 'SEALED — FIND THE KEY', '#ffb3a0');
    }
  }

  // --- wraiths ---
  const diff = DIFFS[S.diff];
  for (const wr of S.wraiths) {
    wr.wailCd = Math.max(0, wr.wailCd - dt);
    wr.repath -= dt;
    const wTile = { x: Math.floor(wr.x / TILE), y: Math.floor(wr.y / TILE) };
    const chaseDist = Math.hypot(wr.x - pl.x, wr.y - pl.y) / TILE;
    const hunting = chaseDist < 5.2;
    if (hunting && wr.state !== 'hunt' && wr.wailCd <= 0) { AudioFX.wraith(); wr.wailCd = 6; }
    wr.state = hunting ? 'hunt' : 'patrol';
    if (wr.repath <= 0) {
      wr.repath = hunting ? 0.35 : 1.4;
      const b = bfs(S.grid, wTile.x, wTile.y);
      let target = null;
      if (hunting) target = [pt.x, pt.y];
      else {
        // patrol toward a random reachable tile a few steps away
        const opts = [];
        for (let y = 0; y < S.rows; y++) for (let x = 0; x < S.cols; x++)
          if (b.dist[y][x] >= 4 && b.dist[y][x] <= 9) opts.push([x, y]);
        if (opts.length) target = opts[(Math.random() * opts.length) | 0];
      }
      if (target) { const p = pathTo(b, target[0], target[1]); if (p) wr.path = p.slice(1); }
    }
    if (wr.path && wr.path.length) {
      const [nx2, ny2] = wr.path[0];
      const c = tileCenter(nx2, ny2);
      const dx = c.x - wr.x, dy = c.y - wr.y, d = Math.hypot(dx, dy);
      const sp = diff.wraithSpeed * TILE * (hunting ? 1.12 : 0.62);
      if (d < 4) wr.path.shift();
      else { wr.x += dx / d * sp * dt; wr.y += dy / d * sp * dt; }
    }
    if (pl.invuln <= 0 && Math.hypot(wr.x - pl.x, wr.y - pl.y) < 26) {
      S.lives--; S.flash = 1; S.shake = 9;
      AudioFX.hurt();
      burst(pl.x, pl.y, 'rgba(255,90,90,0.9)', 30, 170, 0.8, 3.2);
      if (S.lives <= 0) {
        S.mode = 'gameover'; AudioFX.gameover();
        S.msg = 'The wraiths claimed another lantern.';
      } else {
        const sc = tileCenter(S.start.x, S.start.y);
        pl.x = sc.x; pl.y = sc.y; pl.invuln = 2.5; S.clickPath = null;
        snapCamera(); updateExplored();
        S.msg = 'A wraith caught you! Back to the vault entrance — ' + S.lives +
                (S.lives === 1 ? ' life' : ' lives') + ' left.';
        S.msgT = 4;
      }
      return;
    }
  }
  // ambient portal motes
  if (Math.random() < dt * 6) {
    const c = tileCenter(S.exit.x, S.exit.y);
    S.particles.push({ x: c.x + (Math.random() - 0.5) * 40, y: c.y + 16,
      vx: (Math.random() - 0.5) * 16, vy: -26 - Math.random() * 30,
      t: 0, life: 1.4, color: 'rgba(255,210,90,0.85)', size: 2 });
  }
}
function completeLevel() {
  const c = tileCenter(S.exit.x, S.exit.y);
  burst(c.x, c.y, 'rgba(255,215,110,0.95)', 60, 220, 1.2, 3.4);
  const timeBonus = Math.max(0, 900 - Math.floor(S.levelTime) * 4);
  S.score += timeBonus;
  S.levelsCleared++;
  if (S.level >= LEVELS.length) {
    S.score += S.lives * 500;
    S.mode = 'victory';
    AudioFX.victory();
  } else {
    AudioFX.portal();
    S.mode = 'levelclear';
    S.clearInfo = { timeBonus, levelTime: S.levelTime };
  }
}
function nextLevel() {
  setupLevel(S.level, true); // S.level is 1-based; next index == S.level
  S.mode = 'play';
  AudioFX.level();
}

/* ---------------- input ------------------------------------------------ */
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'dash', ShiftRight: 'dash', Space: 'dash',
};
window.addEventListener('keydown', (e) => {
  AudioFX.unlock();
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'KeyM') { AudioFX.toggleMute(); }
  if (S.mode === 'menu') {
    if (e.code === 'Digit1') S.diff = 0;
    if (e.code === 'Digit2') S.diff = 1;
    if (e.code === 'Digit3') S.diff = 2;
    if (e.code === 'Enter' || e.code === 'Space') startRun();
  } else if (S.mode === 'play') {
    if (e.code === 'KeyP' || e.code === 'Escape') S.mode = 'pause';
  } else if (S.mode === 'pause') {
    if (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'Enter') S.mode = 'play';
    if (e.code === 'KeyQ') S.mode = 'menu';
  } else if (S.mode === 'levelclear') {
    if (e.code === 'Enter' || e.code === 'Space') nextLevel();
  } else if (S.mode === 'gameover' || S.mode === 'victory') {
    if (e.code === 'Enter' || e.code === 'Space') startRun();
    if (e.code === 'KeyQ' || e.code === 'Escape') S.mode = 'menu';
  }
});
window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
canvas.addEventListener('mousemove', (e) => { mouse = { ...canvasPos(e), down: mouse.down }; });
canvas.addEventListener('mousedown', (e) => {
  AudioFX.unlock();
  mouse = { ...canvasPos(e), down: true };
  handleClick(mouse.x, mouse.y);
});
window.addEventListener('mouseup', () => { mouse.down = false; });

/* ---------------- clicks & buttons ------------------------------------ */
function handleClick(x, y) {
  for (const b of (S.buttons || [])) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      AudioFX.click(); b.action(); return;
    }
  }
  if (S.mode !== 'play') return;
  if (x < VIEW.x || x > VIEW.x + VIEW.w || y < VIEW.y || y > VIEW.y + VIEW.h) return;
  const tx = Math.floor((x - VIEW.x + S.cam.x) / TILE);
  const ty = Math.floor((y - VIEW.y + S.cam.y) / TILE);
  if (tx < 0 || ty < 0 || tx >= S.cols || ty >= S.rows || S.grid[ty][tx] === 1) return;
  const pt = playerTile();
  const p = pathTo(bfs(S.grid, pt.x, pt.y), tx, ty);
  if (p && p.length > 1) {
    S.clickPath = p.slice(1);
    const c = tileCenter(tx, ty);
    burst(c.x, c.y, 'rgba(160,225,255,0.9)', 8, 60, 0.45, 2.2);
  }
}

/* ---------------- drawing helpers ------------------------------------- */
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align = 'left', font = 'Georgia, serif', weight = '') {
  ctx.font = `${weight} ${size}px ${font}`.trim();
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
const SANS = '"Segoe UI", system-ui, sans-serif';

function drawFloorTile(tx, ty, sx, sy) {
  const h = hash2(tx, ty, S.seed);
  const base = 38 + h * 12;
  ctx.fillStyle = `rgb(${base + 8},${base + 24},${base + 48})`;
  ctx.fillRect(sx, sy, TILE, TILE);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
  ctx.strokeRect(sx + 0.5, sy + 0.5, TILE - 1, TILE - 1);
  // worn slab sheen
  ctx.fillStyle = `rgba(180,205,235,${0.03 + h * 0.05})`;
  ctx.fillRect(sx + 3, sy + 3, TILE - 6, 10);
  const kind = hash2(tx, ty, S.seed + 31);
  if (kind > 0.90) { // puddle reflecting the lantern
    ctx.fillStyle = 'rgba(90,160,220,0.30)';
    ctx.beginPath();
    ctx.ellipse(sx + TILE / 2, sy + TILE / 2 + 4, 15, 7, 0, 0, 6.283);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,205,120,0.35)';
    ctx.beginPath();
    ctx.ellipse(sx + TILE / 2 - 4, sy + TILE / 2 + 2, 6, 2.4, 0, 0, 6.283);
    ctx.fill();
  } else if (kind > 0.80) { // cracks
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    let px = sx + 6 + h * 10, py = sy + 6;
    ctx.moveTo(px, py);
    for (let i = 0; i < 4; i++) { px += 6 + hash2(tx + i, ty, 5) * 8; py += 7; ctx.lineTo(px, py); }
    ctx.stroke();
  } else if (kind > 0.74) { // faint carved rune
    ctx.strokeStyle = 'rgba(140,220,255,0.28)'; ctx.lineWidth = 1.6;
    const cx = sx + TILE / 2, cy = sy + TILE / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx, cy + 9); ctx.lineTo(cx - 7, cy);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 2.2, 0, 6.283); ctx.stroke();
  }
  if (hash2(tx, ty, S.seed + 77) > 0.93) { // scattered pebbles / bones
    ctx.fillStyle = 'rgba(200,205,215,0.5)';
    ctx.beginPath(); ctx.arc(sx + 10 + h * 20, sy + 30, 2.4, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(sx + 16 + h * 16, sy + 34, 1.7, 0, 6.283); ctx.fill();
  }
}
function drawWallTile(tx, ty, sx, sy) {
  const h = hash2(tx, ty, S.seed + 3);
  const southFloor = ty + 1 < S.rows && S.grid[ty + 1][tx] === 0;
  // block body
  const g = ctx.createLinearGradient(sx, sy, sx, sy + TILE);
  g.addColorStop(0, `rgb(${58 + h * 14},${66 + h * 14},${92 + h * 16})`);
  g.addColorStop(1, `rgb(${34 + h * 8},${40 + h * 8},${60 + h * 10})`);
  ctx.fillStyle = g;
  ctx.fillRect(sx, sy, TILE, TILE);
  // brick courses
  ctx.strokeStyle = 'rgba(8,10,20,0.55)'; ctx.lineWidth = 1.2;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(sx, sy + i * TILE / 3); ctx.lineTo(sx + TILE, sy + i * TILE / 3); ctx.stroke();
  }
  const off = (ty % 2) * TILE / 2;
  for (let i = 0; i < 3; i++) {
    const bx = sx + ((off + i * TILE / 2) % TILE);
    ctx.beginPath(); ctx.moveTo(bx, sy + (i % 2) * TILE / 3); ctx.lineTo(bx, sy + ((i % 2) + 1) * TILE / 3); ctx.stroke();
  }
  // top light + face shadow where the wall meets a corridor
  ctx.fillStyle = 'rgba(200,220,255,0.16)';
  ctx.fillRect(sx, sy, TILE, 4);
  if (southFloor) {
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(sx, sy + TILE - 9, TILE, 9);
    ctx.fillStyle = 'rgba(255,190,110,0.10)';
    ctx.fillRect(sx, sy + TILE - 11, TILE, 2);
  }
  const kind = hash2(tx, ty, S.seed + 53);
  if (kind > 0.93) { // glowing crystal cluster
    const cx = sx + 12 + h * 20, cy = sy + TILE - 8;
    for (const [dx, hh, col] of [[-6, 13, '#67e8f9'], [0, 19, '#a5f3fc'], [6, 11, '#c4b5fd']]) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx + dx - 3.4, cy); ctx.lineTo(cx + dx, cy - hh); ctx.lineTo(cx + dx + 3.4, cy);
      ctx.closePath(); ctx.fill();
    }
    const glow = ctx.createRadialGradient(cx, cy - 8, 2, cx, cy - 8, 30);
    glow.addColorStop(0, 'rgba(120,230,255,0.30)'); glow.addColorStop(1, 'rgba(120,230,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(cx - 30, cy - 38, 60, 60);
  } else if (kind > 0.84) { // moss
    ctx.fillStyle = 'rgba(74,160,110,0.5)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(sx + 7 + hash2(tx + i, ty, 9) * 30, sy + 8 + hash2(tx, ty + i, 9) * 26, 3.4, 0, 6.283);
      ctx.fill();
    }
  }
}
function drawTorch(sx, sy, phase) {
  const cx = sx + TILE / 2, cy = sy + TILE / 2;
  const fl = Math.sin(S.t * 11 + phase) * 0.5 + Math.sin(S.t * 23 + phase * 2) * 0.3;
  // bracket + handle
  ctx.strokeStyle = '#2a1c10'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy + 13); ctx.lineTo(cx, cy - 2); ctx.stroke();
  ctx.fillStyle = '#57402a';
  ctx.fillRect(cx - 4, cy - 6, 8, 6);
  // flame
  const fh = 15 + fl * 3;
  const grad = ctx.createRadialGradient(cx, cy - 12, 1, cx, cy - 12, 17);
  grad.addColorStop(0, 'rgba(255,246,200,0.98)');
  grad.addColorStop(0.45, 'rgba(255,180,70,0.9)');
  grad.addColorStop(1, 'rgba(255,110,30,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx - 6, cy - 4);
  ctx.quadraticCurveTo(cx - 7, cy - fh, cx + fl * 2.4, cy - fh - 7);
  ctx.quadraticCurveTo(cx + 7, cy - fh, cx + 6, cy - 4);
  ctx.quadraticCurveTo(cx, cy + 1, cx - 6, cy - 4);
  ctx.fill();
}
function drawGem(sx, sy, g) {
  const cx = sx + TILE / 2, cy = sy + TILE / 2 + Math.sin(S.t * 2.6 + g.phase) * 3;
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 24);
  glow.addColorStop(0, `hsla(${g.hue},95%,70%,0.5)`); glow.addColorStop(1, 'hsla(0,0%,0%,0)');
  ctx.fillStyle = glow; ctx.fillRect(cx - 24, cy - 24, 48, 48);
  ctx.fillStyle = `hsl(${g.hue},90%,64%)`;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 11); ctx.lineTo(cx + 8, cy - 2); ctx.lineTo(cx, cy + 12); ctx.lineTo(cx - 8, cy - 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = `hsl(${g.hue},95%,84%)`;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 11); ctx.lineTo(cx + 8, cy - 2); ctx.lineTo(cx - 8, cy - 2);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - 8, cy - 2); ctx.lineTo(cx + 8, cy - 2); ctx.stroke();
}
function drawKey(sx, sy) {
  const cx = sx + TILE / 2, cy = sy + TILE / 2 + Math.sin(S.t * 2.2) * 3;
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 34);
  glow.addColorStop(0, 'rgba(255,210,90,0.55)'); glow.addColorStop(1, 'rgba(255,210,90,0)');
  ctx.fillStyle = glow; ctx.fillRect(cx - 34, cy - 34, 68, 68);
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.5 + Math.sin(S.t * 1.8) * 0.12);
  ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-9, 0, 6.4, 0, 6.283); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(15, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(10, 7); ctx.moveTo(15, 0); ctx.lineTo(15, 9); ctx.stroke();
  ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(-9, 0, 6.4, 3.4, 5.6); ctx.stroke();
  ctx.restore();
  text('KEY', cx, sy - 4, 11, '#ffd75e', 'center', SANS, 'bold');
}
function drawPortal(sx, sy) {
  const cx = sx + TILE / 2, cy = sy + TILE / 2;
  const pulse = 0.5 + 0.5 * Math.sin(S.t * 3);
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 58 + pulse * 10);
  glow.addColorStop(0, S.hasKey ? 'rgba(255,220,120,0.75)' : 'rgba(255,190,90,0.45)');
  glow.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = glow; ctx.fillRect(cx - 70, cy - 70, 140, 140);
  // stone arch
  ctx.fillStyle = '#4a4234';
  ctx.fillRect(sx + 2, sy + 6, 7, TILE - 4);
  ctx.fillRect(sx + TILE - 9, sy + 6, 7, TILE - 4);
  ctx.beginPath(); ctx.arc(cx, sy + 12, TILE / 2 - 2, Math.PI, 0); ctx.lineWidth = 8;
  ctx.strokeStyle = '#5a5040'; ctx.stroke();
  ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, sy + 12, TILE / 2 - 2, Math.PI, 0); ctx.stroke();
  // swirling doorway
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(sx + 9, sy + TILE - 2); ctx.lineTo(sx + 9, sy + 14);
  ctx.arc(cx, sy + 14, TILE / 2 - 9, Math.PI, 0);
  ctx.lineTo(sx + TILE - 9, sy + TILE - 2); ctx.closePath(); ctx.clip();
  const dg = ctx.createLinearGradient(sx, sy, sx, sy + TILE);
  if (S.hasKey) { dg.addColorStop(0, '#fff3c4'); dg.addColorStop(0.55, '#ffc94d'); dg.addColorStop(1, '#ff8a3d'); }
  else { dg.addColorStop(0, '#8a6a3a'); dg.addColorStop(1, '#4a3418'); }
  ctx.fillStyle = dg; ctx.fillRect(sx, sy, TILE, TILE);
  ctx.strokeStyle = S.hasKey ? 'rgba(255,255,240,0.85)' : 'rgba(255,220,160,0.35)';
  for (let i = 0; i < 3; i++) {
    ctx.lineWidth = 2.4 - i * 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy + 4, 5 + i * 6, S.t * (1.6 + i * 0.5) + i * 2, S.t * (1.6 + i * 0.5) + i * 2 + 4.2);
    ctx.stroke();
  }
  ctx.restore();
  if (!S.hasKey) { // chains across a sealed portal
    ctx.strokeStyle = 'rgba(30,26,20,0.9)'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(sx + 7, sy + 12); ctx.lineTo(sx + TILE - 7, sy + TILE - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx + TILE - 7, sy + 12); ctx.lineTo(sx + 7, sy + TILE - 8); ctx.stroke();
    ctx.fillStyle = '#2e2a22'; rr(cx - 7, cy - 2, 14, 12, 3); ctx.fill();
    ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy - 2, 5, Math.PI, 0); ctx.stroke();
  }
  // EXIT sign
  ctx.fillStyle = 'rgba(20,14,4,0.88)';
  rr(cx - 30, sy - 24, 60, 19, 5); ctx.fill();
  ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 1.4; rr(cx - 30, sy - 24, 60, 19, 5); ctx.stroke();
  text(S.hasKey ? '★ EXIT ★' : 'EXIT · LOCKED', cx, sy - 14, 12.5, '#ffd75e', 'center', SANS, 'bold');
}
function drawPlayer(sx, sy) {
  ctx.save(); ctx.translate(sx, sy); ctx.scale(1.22, 1.22); ctx.translate(-sx, -sy);
  const pl = S.player;
  const bob = pl.moving ? Math.abs(Math.sin(pl.walk)) * 3.2 : Math.sin(S.t * 2.2) * 0.8;
  const cx = sx, cy = sy - bob;
  if (pl.invuln > 0 && Math.floor(S.t * 12) % 2 === 0) ctx.globalAlpha = 0.45;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 17, 14, 5, 0, 0, 6.283); ctx.fill();
  // cloak
  const sway = pl.moving ? Math.sin(pl.walk) * 2.4 : 0;
  const cg = ctx.createLinearGradient(cx, cy - 20, cx, cy + 18);
  cg.addColorStop(0, '#2fa39a'); cg.addColorStop(1, '#14665e');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 21);
  ctx.quadraticCurveTo(cx + 13, cy - 14, cx + 12 + sway, cy + 15);
  ctx.quadraticCurveTo(cx + 5, cy + 11, cx, cy + 16);
  ctx.quadraticCurveTo(cx - 5, cy + 11, cx - 12 + sway, cy + 15);
  ctx.quadraticCurveTo(cx - 13, cy - 14, cx, cy - 21);
  ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.75)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(cx - 11 + sway, cy + 13); ctx.quadraticCurveTo(cx, cy + 17, cx + 11 + sway, cy + 13); ctx.stroke();
  // hood + face
  ctx.fillStyle = '#1f7a72';
  ctx.beginPath(); ctx.arc(cx, cy - 14, 10.5, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx - 6, cy - 21); ctx.quadraticCurveTo(cx + 2, cy - 31, cx + 9, cy - 22); ctx.quadraticCurveTo(cx, cy - 25, cx - 6, cy - 21); ctx.fill();
  ctx.fillStyle = '#f2c99a';
  ctx.beginPath(); ctx.arc(cx + pl.face * 1.6, cy - 12.5, 6.8, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#2a1c12';
  ctx.beginPath(); ctx.arc(cx + pl.face * 3.6 - 2.4, cy - 13, 1.25, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + pl.face * 3.6 + 2.4, cy - 13, 1.25, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(120,70,40,0.8)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(cx + pl.face * 1.6, cy - 9.6, 2.6, 0.25, Math.PI - 0.25); ctx.stroke();
  // scarf
  ctx.fillStyle = '#c94f4f';
  rr(cx - 7, cy - 6.5, 14, 4.6, 2.2); ctx.fill();
  // arm + lantern (swings as you walk)
  const lx = cx + pl.face * 15, ly = cy + 3 + Math.sin(pl.walk * 0.9 + 1) * (pl.moving ? 3 : 1.2);
  ctx.strokeStyle = '#155e57'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx + pl.face * 6, cy - 2); ctx.lineTo(lx, ly - 7); ctx.stroke();
  const lglow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 44);
  lglow.addColorStop(0, 'rgba(255,214,130,0.85)'); lglow.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = lglow; ctx.fillRect(lx - 44, ly - 44, 88, 88);
  ctx.fillStyle = '#3a2c18'; rr(lx - 5.5, ly - 8, 11, 15, 2.5); ctx.fill();
  ctx.fillStyle = '#ffd98a'; rr(lx - 3.6, ly - 5.5, 7.2, 10, 1.8); ctx.fill();
  ctx.fillStyle = '#fff6d8';
  ctx.beginPath(); ctx.ellipse(lx, ly, 2.1, 3.6 + Math.sin(S.t * 13) * 0.5, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#3a2c18'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(lx, ly - 8, 3.6, Math.PI, 0); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
}
function drawWraith(sx, sy, wr) {
  ctx.save(); ctx.translate(sx, sy); ctx.scale(1.15, 1.15); ctx.translate(-sx, -sy);
  const bob = Math.sin(S.t * 3 + wr.phase) * 3.4;
  const cy = sy + bob;
  const hunt = wr.state === 'hunt';
  const aura = ctx.createRadialGradient(sx, cy, 2, sx, cy, 42);
  aura.addColorStop(0, hunt ? 'rgba(255,80,90,0.42)' : 'rgba(150,170,255,0.34)');
  aura.addColorStop(1, 'rgba(120,140,255,0)');
  ctx.fillStyle = aura; ctx.fillRect(sx - 42, cy - 42, 84, 84);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 18, 12, 4.2, 0, 0, 6.283); ctx.fill();
  const g = ctx.createLinearGradient(sx, cy - 22, sx, cy + 20);
  g.addColorStop(0, hunt ? 'rgba(255,205,215,0.96)' : 'rgba(205,222,255,0.94)');
  g.addColorStop(1, hunt ? 'rgba(200,70,100,0.25)' : 'rgba(110,140,230,0.22)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, cy - 8, 13, Math.PI, 0);
  ctx.lineTo(sx + 13, cy + 14);
  for (let i = 0; i < 4; i++) { // tattered hem
    const x1 = sx + 13 - i * 6.5;
    ctx.lineTo(x1 - 3.25, cy + 8 + Math.sin(S.t * 6 + wr.phase + i * 1.7) * 3.4);
    ctx.lineTo(x1 - 6.5, cy + 14);
  }
  ctx.closePath(); ctx.fill();
  // hollow eyes + mouth
  ctx.fillStyle = hunt ? '#ff2e4d' : '#22335e';
  ctx.beginPath(); ctx.ellipse(sx - 5, cy - 10, 2.7, 4, 0, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.ellipse(sx + 5, cy - 10, 2.7, 4, 0, 0, 6.283); ctx.fill();
  if (hunt) {
    ctx.fillStyle = 'rgba(255,120,140,0.9)';
    ctx.beginPath(); ctx.arc(sx - 5, cy - 10, 1.2, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(sx + 5, cy - 10, 1.2, 0, 6.283); ctx.fill();
  }
  ctx.fillStyle = 'rgba(24,30,58,0.85)';
  ctx.beginPath(); ctx.ellipse(sx, cy - 1, 3, hunt ? 4.6 : 3.2, 0, 0, 6.283); ctx.fill();
  // reaching claws when hunting
  if (hunt) {
    ctx.strokeStyle = 'rgba(255,205,215,0.9)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const reach = Math.sin(S.t * 9 + wr.phase) * 3;
    ctx.beginPath(); ctx.moveTo(sx - 11, cy + 2); ctx.lineTo(sx - 19, cy + 8 + reach); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx + 11, cy + 2); ctx.lineTo(sx + 19, cy + 8 - reach); ctx.stroke();
  }
  ctx.restore();
}

const darkCanvas = document.createElement('canvas');
darkCanvas.width = VIEW.w; darkCanvas.height = VIEW.h;
function drawWorld() {
  const shakeX = S.shake ? (Math.random() - 0.5) * S.shake : 0;
  const shakeY = S.shake ? (Math.random() - 0.5) * S.shake : 0;
  ctx.save();
  rr(VIEW.x, VIEW.y, VIEW.w, VIEW.h, 12); ctx.clip();
  ctx.fillStyle = '#0a101d'; ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  const ox = VIEW.x - S.cam.x + shakeX, oy = VIEW.y - S.cam.y + shakeY;
  const x0 = Math.max(0, Math.floor(S.cam.x / TILE) - 1);
  const x1 = Math.min(S.cols - 1, Math.ceil((S.cam.x + VIEW.w) / TILE) + 1);
  const y0 = Math.max(0, Math.floor(S.cam.y / TILE) - 1);
  const y1 = Math.min(S.rows - 1, Math.ceil((S.cam.y + VIEW.h) / TILE) + 1);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const sx = ox + tx * TILE, sy = oy + ty * TILE;
    if (S.grid[ty][tx] === 1) drawWallTile(tx, ty, sx, sy);
    else drawFloorTile(tx, ty, sx, sy);
  }
  // entrance marker
  {
    const sx = ox + S.start.x * TILE, sy = oy + S.start.y * TILE;
    ctx.strokeStyle = 'rgba(140,220,255,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx + TILE / 2, sy + TILE / 2, 14, 0, 6.283); ctx.stroke();
    text('IN', sx + TILE / 2, sy + TILE / 2, 10, 'rgba(170,230,255,0.85)', 'center', SANS, 'bold');
  }
  // click path + hover preview
  const drawPath = (path, color) => {
    if (!path) return;
    ctx.fillStyle = color;
    for (const [tx, ty] of path) {
      ctx.beginPath();
      ctx.arc(ox + (tx + 0.5) * TILE, oy + (ty + 0.5) * TILE, 4, 0, 6.283);
      ctx.fill();
    }
  };
  drawPath(S.clickPath, 'rgba(150,225,255,0.85)');
  if (S.mode === 'play' && S.hoverPath) drawPath(S.hoverPath, 'rgba(150,225,255,0.30)');
  if (S.mode === 'play' && S.hover) {
    ctx.strokeStyle = 'rgba(255,225,150,0.8)'; ctx.lineWidth = 2;
    rr(ox + S.hover.x * TILE + 2, oy + S.hover.y * TILE + 2, TILE - 4, TILE - 4, 6); ctx.stroke();
  }
  // footstep trail
  for (const tr of S.trail) {
    ctx.fillStyle = `rgba(255,220,160,${0.34 * (1 - tr.t / 2.6)})`;
    ctx.beginPath(); ctx.ellipse(ox + tr.x, oy + tr.y, 4.6, 2.2, 0, 0, 6.283); ctx.fill();
  }
  for (const g of S.gems) if (!g.got) drawGem(ox + g.x * TILE, oy + g.y * TILE, g);
  if (!S.hasKey) drawKey(ox + S.key.x * TILE, oy + S.key.y * TILE);
  drawPortal(ox + S.exit.x * TILE, oy + S.exit.y * TILE);
  for (const t of S.torches) {
    if (t.x >= x0 && t.x <= x1 && t.y >= y0 && t.y <= y1)
      drawTorch(ox + t.x * TILE, oy + t.y * TILE, t.phase);
  }
  for (const wr of S.wraiths) drawWraith(ox + wr.x, oy + wr.y, wr);
  drawPlayer(ox + S.player.x, oy + S.player.y);
  for (const p of S.particles) {
    ctx.globalAlpha = 1 - p.t / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(ox + p.x, oy + p.y, p.size, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of S.floaters) {
    ctx.globalAlpha = 1 - f.t / 1.5;
    text(f.text, ox + f.x, oy + f.y, 16, f.color, 'center', SANS, 'bold');
  }
  ctx.globalAlpha = 1;

  // --- lantern darkness (fog) with light holes ---
  const dctx = darkCanvas.getContext('2d');
  dctx.clearRect(0, 0, VIEW.w, VIEW.h);
  dctx.globalCompositeOperation = 'source-over';
  dctx.fillStyle = 'rgba(3,5,14,0.66)';
  dctx.fillRect(0, 0, VIEW.w, VIEW.h);
  dctx.globalCompositeOperation = 'destination-out';
  const hole = (wx, wy, r, strength) => {
    const hx = wx - S.cam.x + shakeX, hy = wy - S.cam.y + shakeY;
    if (hx < -r || hy < -r || hx > VIEW.w + r || hy > VIEW.h + r) return;
    const g = dctx.createRadialGradient(hx, hy, r * 0.18, hx, hy, r);
    g.addColorStop(0, `rgba(0,0,0,${strength})`);
    g.addColorStop(0.62, `rgba(0,0,0,${strength * 0.72})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    dctx.fillStyle = g;
    dctx.beginPath(); dctx.arc(hx, hy, r, 0, 6.283); dctx.fill();
  };
  const lanternR = DIFFS[S.diff].lantern * TILE * (1 + Math.sin(S.t * 7.3) * 0.018);
  hole(S.player.x, S.player.y, lanternR, 0.97);
  for (const t of S.torches) hole((t.x + 0.5) * TILE, (t.y + 0.5) * TILE, TILE * 2.5, 0.8);
  const ec = tileCenter(S.exit.x, S.exit.y);
  hole(ec.x, ec.y, TILE * 2.9, 0.9);
  if (!S.hasKey) { const kc = tileCenter(S.key.x, S.key.y); hole(kc.x, kc.y, TILE * 1.9, 0.85); }
  ctx.drawImage(darkCanvas, VIEW.x, VIEW.y);
  // warm lantern tint over the lit circle
  const px = VIEW.x + S.player.x - S.cam.x, py = VIEW.y + S.player.y - S.cam.y;
  const tint = ctx.createRadialGradient(px, py, 10, px, py, lanternR);
  tint.addColorStop(0, 'rgba(255,190,100,0.13)');
  tint.addColorStop(1, 'rgba(255,190,100,0)');
  ctx.fillStyle = tint;
  ctx.beginPath(); ctx.arc(px, py, lanternR, 0, 6.283); ctx.fill();
  if (S.flash > 0) {
    ctx.fillStyle = `rgba(220,40,50,${S.flash * 0.32})`;
    ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  }
  ctx.restore();
  // frame
  ctx.strokeStyle = 'rgba(212,175,55,0.55)'; ctx.lineWidth = 2;
  rr(VIEW.x, VIEW.y, VIEW.w, VIEW.h, 12); ctx.stroke();

  // off-screen direction arrows (exit gold, key pale)
  const arrow = (tile, label, color) => {
    const wx = VIEW.x + (tile.x + 0.5) * TILE - S.cam.x;
    const wy = VIEW.y + (tile.y + 0.5) * TILE - S.cam.y;
    if (wx > VIEW.x + 34 && wx < VIEW.x + VIEW.w - 34 && wy > VIEW.y + 34 && wy < VIEW.y + VIEW.h - 34) return;
    const cx = VIEW.x + VIEW.w / 2, cy = VIEW.y + VIEW.h / 2;
    const ang = Math.atan2(wy - cy, wx - cx);
    const ax = clamp(wx, VIEW.x + 40, VIEW.x + VIEW.w - 40);
    const ay = clamp(wy, VIEW.y + 40, VIEW.y + VIEW.h - 40);
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(-7, -9); ctx.lineTo(-3, 0); ctx.lineTo(-7, 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    text(label, ax, ay + 22, 11.5, color, 'center', SANS, 'bold');
  };
  if (S.mode === 'play' || S.mode === 'pause') {
    if (!S.hasKey) arrow(S.key, 'KEY', '#ffe9a8');
    arrow(S.exit, 'EXIT', '#ffd75e');
  }
}

/* ---------------- HUD & side panel ------------------------------------ */
function pill(x, y, w, label, value, color = '#f3e9cf') {
  ctx.fillStyle = 'rgba(16,24,42,0.92)';
  rr(x, y, w, 44, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.4)'; ctx.lineWidth = 1.2;
  rr(x, y, w, 44, 9); ctx.stroke();
  text(label, x + w / 2, y + 12, 10, '#93a7c4', 'center', SANS, 'bold');
  text(value, x + w / 2, y + 31, 17, color, 'center', SANS, 'bold');
}
function drawHeart(x, y, filled) {
  ctx.fillStyle = filled ? '#ff5d73' : 'rgba(120,130,150,0.35)';
  ctx.beginPath();
  ctx.moveTo(x, y + 6);
  ctx.bezierCurveTo(x - 9, y - 3, x - 4, y - 10, x, y - 4);
  ctx.bezierCurveTo(x + 4, y - 10, x + 9, y - 3, x, y + 6);
  ctx.fill();
}
function drawTopBar() {
  ctx.fillStyle = 'rgba(10,16,30,0.96)';
  rr(16, 14, 1248, 52, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.5)'; ctx.lineWidth = 1.4;
  rr(16, 14, 1248, 52, 12); ctx.stroke();
  // lantern glyph + title
  const lx = 44, ly = 40;
  const g = ctx.createRadialGradient(lx, ly, 1, lx, ly, 26);
  g.addColorStop(0, 'rgba(255,214,130,0.9)'); g.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = g; ctx.fillRect(lx - 26, ly - 26, 52, 52);
  ctx.fillStyle = '#3a2c18'; rr(lx - 6, ly - 9, 12, 17, 3); ctx.fill();
  ctx.fillStyle = '#ffd98a'; rr(lx - 4, ly - 6, 8, 11, 2); ctx.fill();
  text('LANTERN OF THE SUNKEN VAULT', 66, 33, 19, '#f5d98b', 'left', 'Georgia, serif', 'bold');
  text(LEVELS[S.level - 1].name + '  ·  ' + DIFFS[S.diff].name, 66, 54, 12.5, '#93a7c4', 'left', SANS);
  let x = 452;
  pill(x, 18, 104, 'RUN TIME', fmtTime(S.runTime)); x += 112;
  pill(x, 18, 92, 'STEPS', String(S.steps)); x += 100;
  pill(x, 18, 92, 'VAULT', S.level + ' / ' + LEVELS.length); x += 100;
  pill(x, 18, 104, 'GEMS', S.gemsGot + ' / ' + S.gemsTotal, '#9be7ff'); x += 112;
  // lives + key pill
  ctx.fillStyle = 'rgba(16,24,42,0.92)'; rr(x, 18, 150, 44, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.4)'; rr(x, 18, 150, 44, 9); ctx.stroke();
  text('LIVES', x + 38, 30, 10, '#93a7c4', 'center', SANS, 'bold');
  for (let i = 0; i < DIFFS[S.diff].lives; i++)
    drawHeart(x + 20 + i * 19, 50, i < S.lives);
  text('KEY', x + 116, 30, 10, '#93a7c4', 'center', SANS, 'bold');
  ctx.save(); ctx.translate(x + 116, 49); ctx.rotate(-0.5);
  ctx.strokeStyle = S.hasKey ? '#f5c542' : 'rgba(140,150,170,0.4)';
  ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-6, 0, 4.6, 0, 6.283); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-1.5, 0); ctx.lineTo(11, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(7, 5); ctx.moveTo(11, 0); ctx.lineTo(11, 6.5); ctx.stroke();
  ctx.restore();
  x += 158;
  pill(x, 18, 118, 'SCORE', liveScore().toLocaleString('en-US'), '#ffd75e'); x += 126;
  pill(x, 18, 104, AudioFX.muted ? 'SOUND OFF' : 'P PAUSE · M', AudioFX.muted ? 'M = ON' : 'SOUND ON', '#b8c7de');
}
function drawPanel() {
  ctx.fillStyle = 'rgba(10,16,30,0.96)';
  rr(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.5)'; ctx.lineWidth = 1.4;
  rr(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 12); ctx.stroke();
  const px = PANEL.x + 16, pw = PANEL.w - 32;
  let y = PANEL.y + 22;
  text('VAULT MAP', px, y, 15, '#f5d98b', 'left', SANS, 'bold');
  // explored %
  let seen = 0;
  for (let yy = 0; yy < S.rows; yy++) for (let xx = 0; xx < S.cols; xx++)
    if (S.explored[yy][xx]) seen++;
  const pct = Math.round(100 * seen / (S.cols * S.rows));
  text(pct + '% charted', px + pw, y, 13, '#9be7ff', 'right', SANS, 'bold');
  y += 12;
  text('The map fills in as your lantern explores.', px, y + 6, 11.5, '#93a7c4', 'left', SANS);
  y += 22;
  // minimap
  const mapH = 196;
  const cell = Math.min(pw / S.cols, mapH / S.rows);
  const mw = cell * S.cols, mh = cell * S.rows;
  const mx = px + (pw - mw) / 2, my = y;
  ctx.fillStyle = '#05080f'; rr(mx - 5, my - 5, mw + 10, mh + 10, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.45)'; rr(mx - 5, my - 5, mw + 10, mh + 10, 8); ctx.stroke();
  for (let ty = 0; ty < S.rows; ty++) for (let tx = 0; tx < S.cols; tx++) {
    if (!S.explored[ty][tx]) continue;
    ctx.fillStyle = S.grid[ty][tx] === 1 ? '#2c3a58' : '#8fa8c8';
    ctx.fillRect(mx + tx * cell, my + ty * cell, Math.ceil(cell), Math.ceil(cell));
  }
  const dot = (tx, ty, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(mx + (tx + 0.5) * cell, my + (ty + 0.5) * cell, r, 0, 6.283); ctx.fill();
  };
  for (const g of S.gems) if (!g.got && S.explored[g.y][g.x]) dot(g.x, g.y, `hsl(${g.hue},90%,70%)`, 2.2);
  if (!S.hasKey && S.explored[S.key.y][S.key.x]) dot(S.key.x, S.key.y, '#ffe9a8', 3.4);
  if (S.explored[S.exit.y][S.exit.x]) {
    dot(S.exit.x, S.exit.y, '#ffd75e', 4.6);
    ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(mx + (S.exit.x + 0.5) * cell, my + (S.exit.y + 0.5) * cell,
      6.4 + Math.sin(S.t * 4) * 1.4, 0, 6.283); ctx.stroke();
  }
  const pt = playerTile();
  dot(pt.x, pt.y, '#ffffff', 4);
  ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(mx + (pt.x + 0.5) * cell, my + (pt.y + 0.5) * cell, 6.8, 0, 6.283); ctx.stroke();
  y = my + mh + 26;
  // objective
  ctx.fillStyle = 'rgba(24,34,56,0.95)'; rr(px, y, pw, 64, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(120,160,220,0.35)'; rr(px, y, pw, 64, 9); ctx.stroke();
  text('OBJECTIVE', px + 12, y + 15, 11, '#93a7c4', 'left', SANS, 'bold');
  const obj = S.hasKey
    ? 'Key secured — reach the golden EXIT portal!'
    : 'Find the brass KEY, then escape via the EXIT portal.';
  ctx.font = '14.5px ' + SANS; ctx.fillStyle = '#f3e9cf'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  wrapText(obj, px + 12, y + 38, pw - 24, 18);
  y += 78;
  // stamina
  text('DASH STAMINA', px, y, 11, '#93a7c4', 'left', SANS, 'bold');
  text('Shift / Space', px + pw, y, 11, '#93a7c4', 'right', SANS);
  y += 12;
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; rr(px, y, pw, 12, 6); ctx.fill();
  const st = S.player.stamina;
  const sg = ctx.createLinearGradient(px, y, px + pw, y);
  sg.addColorStop(0, '#2dd4bf'); sg.addColorStop(1, '#7dd3fc');
  ctx.fillStyle = sg;
  if (st > 0.02) { rr(px, y, pw * st, 12, 6); ctx.fill(); }
  y += 34;
  // legend
  text('LEGEND', px, y, 11, '#93a7c4', 'left', SANS, 'bold'); y += 18;
  const legend = [
    ['#ffffff', 'You — lantern explorer'], ['#ffe9a8', 'Brass key (opens the portal)'],
    ['#ffd75e', 'Golden exit portal'], ['#c4b5fd', 'Gems — +250 score each'],
    ['#ff8fa3', 'Wraith — do not let it touch you'],
  ];
  for (const [color, label] of legend) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(px + 7, y, 5, 0, 6.283); ctx.fill();
    text(label, px + 22, y, 13.5, '#dbe5f2', 'left', SANS);
    y += 21;
  }
  y += 8;
  text('CONTROLS', px, y, 11, '#93a7c4', 'left', SANS, 'bold'); y += 19;
  const controls = [
    'WASD / arrows — move', 'Mouse click a tile — pathfind there',
    'Shift / Space — dash', 'P pause · M mute · Q menu (in pause)',
  ];
  for (const c of controls) { text(c, px, y, 13.5, '#b8c7de', 'left', SANS); y += 20; }
}
function wrapText(str, x, y, maxW, lh) {
  const words = str.split(' ');
  const drawX = ctx.textAlign === 'center' ? x + maxW / 2 : x;
  let line = '', yy = y;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, drawX, yy); line = w; yy += lh; }
    else line = test;
  }
  if (line) ctx.fillText(line, drawX, yy);
}
function drawMessageAndBanner() {
  if (S.msgT > 0 && S.msg && (S.mode === 'play' || S.mode === 'pause')) {
    ctx.font = '15px ' + SANS;
    const w = Math.min(VIEW.w - 60, ctx.measureText(S.msg).width + 44);
    const x = VIEW.x + (VIEW.w - w) / 2, y = VIEW.y + VIEW.h - 48;
    ctx.fillStyle = 'rgba(8,12,24,0.88)'; rr(x, y, w, 34, 17); ctx.fill();
    ctx.strokeStyle = 'rgba(212,175,55,0.55)'; rr(x, y, w, 34, 17); ctx.stroke();
    text(S.msg, VIEW.x + VIEW.w / 2, y + 17, 15, '#f3e9cf', 'center', SANS);
  }
  if (S.banner && S.mode === 'play') {
    const a = clamp(S.banner.t, 0, 1);
    ctx.globalAlpha = a;
    const x = VIEW.x + VIEW.w / 2, y = VIEW.y + 74;
    ctx.fillStyle = 'rgba(8,12,24,0.82)'; rr(x - 230, y - 36, 460, 72, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(212,175,55,0.7)'; rr(x - 230, y - 36, 460, 72, 14); ctx.stroke();
    text(S.banner.title.toUpperCase(), x, y - 14, 15, '#93a7c4', 'center', SANS, 'bold');
    text(S.banner.sub, x, y + 14, 27, '#f5d98b', 'center', 'Georgia, serif', 'bold');
    ctx.globalAlpha = 1;
  }
}

/* ---------------- overlays -------------------------------------------- */
function button(x, y, w, h, label, action, primary = false, sub = '') {
  const hover = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  ctx.fillStyle = primary ? (hover ? '#e8b93e' : '#d4af37') : (hover ? 'rgba(52,72,110,0.98)' : 'rgba(24,34,56,0.98)');
  rr(x, y, w, h, 11); ctx.fill();
  ctx.strokeStyle = primary ? '#ffe9a8' : 'rgba(150,180,225,0.55)';
  ctx.lineWidth = hover ? 2.4 : 1.4;
  rr(x, y, w, h, 11); ctx.stroke();
  text(label, x + w / 2, y + h / 2 - (sub ? 11 : 0), primary ? 20 : 17,
       primary ? '#2a1e04' : '#f3e9cf', 'center', SANS, 'bold');
  if (sub) text(sub, x + w / 2, y + h / 2 + 15, 12.5, primary ? '#5a4308' : '#93a7c4', 'center', SANS);
  S.buttons.push({ x, y, w, h, action });
}
function overlayPanel(w, h) {
  ctx.fillStyle = 'rgba(4,7,15,0.62)';
  ctx.fillRect(0, 0, W, H);
  const x = (W - w) / 2, y = (H - h) / 2;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, 'rgba(18,28,50,0.98)'); g.addColorStop(1, 'rgba(10,16,32,0.98)');
  ctx.fillStyle = g; rr(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.8)'; ctx.lineWidth = 2;
  rr(x, y, w, h, 18); ctx.stroke();
  return { x, y, w, h };
}
function statsGrid(cx, y) {
  const rows = [
    ['Run time', fmtTime(S.runTime)], ['Steps counted', String(S.steps)],
    ['Gems gathered', S.gemsGot + ' / ' + S.gemsTotal],
    ['Vaults cleared', S.levelsCleared + ' / ' + LEVELS.length],
    ['Lives remaining', String(Math.max(0, S.lives))],
    ['Final score', liveScore().toLocaleString('en-US')],
  ];
  rows.forEach(([k, v], i) => {
    const col = i % 2, row = (i / 2) | 0;
    const x = cx - 250 + col * 262, yy = y + row * 58;
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; rr(x, yy, 238, 48, 9); ctx.fill();
    text(k.toUpperCase(), x + 16, yy + 14, 10.5, '#93a7c4', 'left', SANS, 'bold');
    text(v, x + 16, yy + 34, 20, i === 5 ? '#ffd75e' : '#f3e9cf', 'left', SANS, 'bold');
  });
  return y + 3 * 58;
}
function drawMenu() {
  const p = overlayPanel(760, 600);
  const cx = W / 2;
  let y = p.y + 58;
  text('✦  A MAZE ADVENTURE IN FIVE SUNKEN VAULTS  ✦', cx, y, 13, '#93a7c4', 'center', SANS, 'bold');
  y += 48;
  text('LANTERN OF THE', cx, y, 40, '#f5d98b', 'center', 'Georgia, serif', 'bold');
  y += 52;
  text('SUNKEN VAULT', cx, y, 58, '#ffd75e', 'center', 'Georgia, serif', 'bold');
  y += 46;
  ctx.font = '16.5px ' + SANS; ctx.fillStyle = '#dbe5f2'; ctx.textAlign = 'center';
  wrapText('The tide took the vaults, but their gold still glitters in the dark. ' +
    'Carry your lantern through five procedural mazes: find each brass key, ' +
    'gather the gems, outrun the wraiths, and escape through the golden portal. ' +
    'Your map charts itself as you explore — every run is timed and every step counted.',
    cx - 310, y, 620, 23);
  y += 100;
  text('CHOOSE YOUR DIFFICULTY  (keys 1 · 2 · 3)', cx, y, 12, '#93a7c4', 'center', SANS, 'bold');
  y += 16;
  DIFFS.forEach((d, i) => {
    const bw = 212, bx = cx - 330 + i * (bw + 12);
    const sel = S.diff === i;
    ctx.fillStyle = sel ? 'rgba(212,175,55,0.20)' : 'rgba(24,34,56,0.95)';
    rr(bx, y, bw, 76, 11); ctx.fill();
    ctx.strokeStyle = sel ? '#ffd75e' : 'rgba(150,180,225,0.4)';
    ctx.lineWidth = sel ? 2.6 : 1.3;
    rr(bx, y, bw, 76, 11); ctx.stroke();
    text((i + 1) + ' · ' + d.name, bx + bw / 2, y + 24, 18, sel ? '#ffd75e' : '#f3e9cf', 'center', SANS, 'bold');
    ctx.font = '12px ' + SANS; ctx.fillStyle = '#93a7c4'; ctx.textAlign = 'center';
    wrapText(d.blurb, bx + 12, y + 50, bw - 24, 15);
    S.buttons.push({ x: bx, y, w: bw, h: 76, action: () => { S.diff = i; } });
  });
  y += 96;
  button(cx - 170, y, 340, 58, '▶  ENTER THE VAULT', () => startRun(), true, 'or press Enter');
  y += 78;
  text('WASD / arrows move · click a tile to pathfind · Shift/Space dash · P pause · M mute',
       cx, y, 14, '#b8c7de', 'center', SANS);
}
function drawPause() {
  const p = overlayPanel(460, 340);
  const cx = W / 2;
  text('PAUSED', cx, p.y + 62, 42, '#f5d98b', 'center', 'Georgia, serif', 'bold');
  text('The lantern waits. Run time ' + fmtTime(S.runTime) + ' · ' + S.steps + ' steps',
       cx, p.y + 106, 15, '#b8c7de', 'center', SANS);
  button(cx - 140, p.y + 140, 280, 54, '▶  RESUME', () => { S.mode = 'play'; }, true);
  button(cx - 140, p.y + 208, 280, 54, 'QUIT TO MENU  (Q)', () => { S.mode = 'menu'; });
  text('P or Esc also resumes', cx, p.y + 296, 13, '#93a7c4', 'center', SANS);
}
function drawLevelClear() {
  const p = overlayPanel(620, 430);
  const cx = W / 2;
  text('★  VAULT ' + S.level + ' CLEARED  ★', cx, p.y + 58, 36, '#ffd75e', 'center', 'Georgia, serif', 'bold');
  text(LEVELS[S.level - 1].name + ' is behind you. The water rises…',
       cx, p.y + 98, 16, '#b8c7de', 'center', SANS);
  const info = S.clearInfo || { timeBonus: 0, levelTime: S.levelTime };
  const rows = [
    ['Vault time', fmtTime(info.levelTime)], ['Speed bonus', '+' + info.timeBonus],
    ['Run time so far', fmtTime(S.runTime)], ['Steps counted', String(S.steps)],
    ['Gems', S.gemsGot + ' / ' + S.gemsTotal], ['Score', liveScore().toLocaleString('en-US')],
  ];
  rows.forEach(([k, v], i) => {
    const col = i % 2, row = (i / 2) | 0;
    const x = cx - 250 + col * 262, yy = p.y + 128 + row * 56;
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; rr(x, yy, 238, 46, 9); ctx.fill();
    text(k.toUpperCase(), x + 16, yy + 13, 10.5, '#93a7c4', 'left', SANS, 'bold');
    text(v, x + 16, yy + 32, 19, '#f3e9cf', 'left', SANS, 'bold');
  });
  button(cx - 180, p.y + 312, 360, 58,
    'DESCEND TO VAULT ' + (S.level + 1) + '  ▶', () => nextLevel(), true,
    LEVELS[S.level].name + ' — larger, darker, hungrier');
}
function drawEnd(victory) {
  const p = overlayPanel(700, 520);
  const cx = W / 2;
  text(victory ? '★  THE VAULT IS YOURS  ★' : 'THE LANTERN GOES OUT',
       cx, p.y + 60, victory ? 40 : 38, victory ? '#ffd75e' : '#ff8fa3',
       'center', 'Georgia, serif', 'bold');
  ctx.font = '16px ' + SANS; ctx.fillStyle = '#dbe5f2'; ctx.textAlign = 'center';
  wrapText(victory
    ? 'Five vaults, five keys, five golden doors — and you walked out of the Heart of the Vault with your lantern still burning. The tide can keep the rest.'
    : 'Somewhere below, a wraith now wears your light. The vaults reshuffle themselves for the next explorer…',
    cx - 290, p.y + 104, 580, 22);
  const y = statsGrid(cx, p.y + 168);
  button(cx - 310, y + 16, 300, 56, '↻  PLAY AGAIN', () => startRun(), true, 'new mazes, same lantern');
  button(cx + 10, y + 16, 300, 56, 'MENU  (Q)', () => { S.mode = 'menu'; });
}

/* ---------------- staged screenshot scenes ---------------------------- */
/* ?scene=cover|mid|exit|victory renders a real, deterministic game state
   (seeded maze, travelled path charted on the map, live timer/steps) so
   screenshots show the game's own code, never a composite. */
function stageScene(scene) {
  S.diff = 1; S.staged = true;
  const conf = {
    cover:   { seed: 20261213, level: 1, frac: 0.72, hasKey: true,  time: 83,  steps: 148, gems: 4,  lives: 3 },
    mid:     { seed: 777001,   level: 2, frac: 0.44, hasKey: false, time: 147, steps: 263, gems: 7,  lives: 2 },
    exit:    { seed: 1357911,  level: 3, frac: 0.94, hasKey: true,  time: 214, steps: 391, gems: 13, lives: 3 },
    victory: { seed: 90210,    level: 4, frac: 1.0,  hasKey: true,  time: 612, steps: 1480, gems: 38, lives: 2 },
  }[scene];
  if (!conf) return false;
  S.seed = conf.seed;
  setupLevel(conf.level, false);
  // Travel the real solution path: start -> key -> exit.
  const toKey = pathTo(bfs(S.grid, S.start.x, S.start.y), S.key.x, S.key.y);
  const toExit = pathTo(bfs(S.grid, S.key.x, S.key.y), S.exit.x, S.exit.y);
  const route = toKey.concat(toExit.slice(1));
  const upto = Math.max(1, Math.floor(route.length * conf.frac));
  const r = DIFFS[S.diff].lantern * 0.62;
  for (let i = 0; i < upto; i++) {
    const [tx, ty] = route[i];
    for (let y = ty - 6; y <= ty + 6; y++) for (let x = tx - 6; x <= tx + 6; x++)
      if (x >= 0 && y >= 0 && x < S.cols && y < S.rows && Math.hypot(x - tx, y - ty) <= r)
        S.explored[y][x] = true;
    if (i % 3 === 0) S.trail.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE + 12, t: (i % 9) * 0.22 });
  }
  const [px2, py2] = route[Math.min(upto, route.length - 1)];
  const pc = tileCenter(px2, py2);
  S.player.x = pc.x; S.player.y = pc.y; S.player.face = 1;
  S.player.lastTile = px2 + ',' + py2;
  S.hasKey = conf.hasKey;
  S.runTime = conf.time; S.levelTime = conf.time % 180;
  S.steps = conf.steps; S.lives = conf.lives;
  S.gemsGot = Math.min(conf.gems, S.gems.length);
  S.gems.forEach((g, i) => { g.got = i < S.gemsGot; });
  S.gemsTotal = 50; S.score = conf.hasKey ? 150 : 0;
  S.levelsCleared = conf.level;
  S.banner = null; S.msgT = 6;
  // Park a wraith a few tiles away so the threat reads in frame.
  const near = bfs(S.grid, px2, py2);
  outer: for (let d = 4; d <= 7; d++) {
    for (let y = 0; y < S.rows; y++) for (let x = 0; x < S.cols; x++) {
      if (near.dist[y][x] === d && S.wraiths.length &&
          !(x === S.exit.x && y === S.exit.y) && !(x === S.key.x && y === S.key.y)) {
        const c = tileCenter(x, y);
        S.wraiths[0].x = c.x; S.wraiths[0].y = c.y;
        S.wraiths[0].state = scene === 'mid' ? 'hunt' : 'patrol';
        S.wraiths[0].path = null; S.wraiths[0].repath = 999;
        break outer;
      }
    }
  }
  if (scene === 'mid') { // show click-to-pathfind dots ahead of the player
    S.clickPath = route.slice(upto + 1, upto + 13);
    S.player.stamina = 0.45;
    S.msg = 'A wraith hunts by lantern-light — dash (Shift) or break its line!';
  } else if (scene === 'cover') {
    S.msg = 'Key in hand — the golden portal is open. Escape Vault 2!';
  } else if (scene === 'exit') {
    S.msg = 'The portal blazes open — step through to descend deeper.';
  }
  // Frame player + objective together.
  const focus = scene === 'cover' || scene === 'exit' ? tileCenter(S.exit.x, S.exit.y)
              : scene === 'mid' ? tileCenter(S.key.x, S.key.y) : pc;
  const midX = (pc.x + focus.x) / 2, midY = (pc.y + focus.y) / 2;
  S.cam.x = clamp(midX - VIEW.w / 2, 0, Math.max(0, S.cols * TILE - VIEW.w));
  S.cam.y = clamp(midY - VIEW.h / 2, 0, Math.max(0, S.rows * TILE - VIEW.h));
  if (S.cols * TILE < VIEW.w) S.cam.x = (S.cols * TILE - VIEW.w) / 2;
  if (S.rows * TILE < VIEW.h) S.cam.y = (S.rows * TILE - VIEW.h) / 2;
  if (scene === 'exit') S.cam.y = Math.max(0, S.cam.y - 56);
  if (scene === 'victory') { S.levelsCleared = LEVELS.length; S.gemsGot = 38; S.score = 4200; S.mode = 'victory'; }
  else S.mode = 'play';
  return true;
}

/* ---------------- main loop ------------------------------------------- */
function draw() {
  S.buttons = [];
  const bg = ctx.createRadialGradient(W / 2, H * 0.42, 80, W / 2, H * 0.42, 900);
  bg.addColorStop(0, '#16233c'); bg.addColorStop(1, '#070b14');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  drawWorld();
  drawPanel();
  drawTopBar();
  drawMessageAndBanner();
  if (S.mode === 'menu') drawMenu();
  else if (S.mode === 'pause') drawPause();
  else if (S.mode === 'levelclear') drawLevelClear();
  else if (S.mode === 'gameover') drawEnd(false);
  else if (S.mode === 'victory') drawEnd(true);
}
function updateHover() {
  S.hover = null; S.hoverPath = null;
  if (S.mode !== 'play') return;
  const { x, y } = mouse;
  if (x < VIEW.x || x > VIEW.x + VIEW.w || y < VIEW.y || y > VIEW.y + VIEW.h) return;
  const tx = Math.floor((x - VIEW.x + S.cam.x) / TILE);
  const ty = Math.floor((y - VIEW.y + S.cam.y) / TILE);
  if (tx < 0 || ty < 0 || tx >= S.cols || ty >= S.rows || S.grid[ty][tx] === 1) return;
  S.hover = { x: tx, y: ty };
  const pt = playerTile();
  const p = pathTo(bfs(S.grid, pt.x, pt.y), tx, ty);
  if (p && p.length > 1) S.hoverPath = p.slice(1);
}
const params = new URLSearchParams(location.search);
if (!stageScene(params.get('scene') || '')) {
  S.seed = 424242;
  setupLevel(0, false);
  S.banner = null; S.msgT = 0;
  S.mode = 'menu';
}
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  updateHover();
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
