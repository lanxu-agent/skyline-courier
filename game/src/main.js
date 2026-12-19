'use strict';
/* Skyline Courier — an original ring-running flight game.
   Pilot a little mail plane down a dawn valley: thread the glowing rings,
   scoop up stars, dodge balloons and radio towers, and beat the clock.
   Pure static Canvas 2D, no assets, no network. Written from scratch. */

// ---------------------------------------------------------------- pure logic
// These helpers have no DOM dependency so a Node test can require this file.
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// How a ring crossing is judged: distance from ring centre in world units.
function ringVerdict(dx, dy, radius) {
  const d = Math.hypot(dx, dy);
  if (d <= radius * 0.38) return 'bullseye';
  if (d <= radius) return 'through';
  if (d <= radius * 1.45) return 'graze'; // clipped the rim: no ring, combo dies
  return 'miss';
}
function ringScore(verdict, combo) {
  if (verdict === 'bullseye') return 300 + combo * 25;
  if (verdict === 'through') return 150 + combo * 25;
  return 0;
}
function levelConfig(level) {
  const l = Math.max(1, level | 0);
  return {
    level: l,
    ringsNeeded: 7 + l * 2,                    // 9, 11, 13, ...
    timeLimit: 44 + l * 5,                     // seconds on the clock
    ringTimeBonus: Math.max(0.8, 1.75 - l * 0.15),
    speedFactor: 1 + (l - 1) * 0.09,           // the valley rushes faster
    obstacleRate: Math.min(0.52, 0.16 + l * 0.055),
    wind: l < 2 ? 0 : Math.min(0.34, (l - 1) * 0.075), // crosswind strength
    ringRadius: Math.max(0.21, 0.315 - l * 0.014),
    palette: (l - 1) % 5,
  };
}
// Perspective projection. World: x in [-1,1], y altitude in [0,1], z ahead.
const FOCAL = 120;
function project(obj, camX, camY, W, H) {
  const s = FOCAL / (FOCAL + Math.max(0, obj.z));
  return {
    x: W / 2 + (obj.x - camX) * 980 * s,
    y: H * 0.7625 + (camY - obj.y) * 620 * s,
    s,
  };
}
// One physics step for the plane, factored out so tests can fly it headless.
// state: {x,y,vx,vy,throttle,airspeed}; input: {roll,pitch,throttleDelta,boost,brake}
function stepPlane(st, input, dt, wind) {
  st.throttle = clamp(st.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  const targetSpeed = 52 + st.throttle * 96 + (input.boost ? 26 : 0) - (input.brake ? 30 : 0)
    - st.vy * 46; // climbing bleeds speed, diving gains it
  st.airspeed += (targetSpeed - st.airspeed) * Math.min(1, dt * 1.6);
  const authority = clamp(st.airspeed / 95, 0.35, 1.25); // sluggish when slow
  st.vx += ((input.roll || 0) * 1.55 * authority - st.vx * 2.6 + (wind || 0)) * dt;
  st.vy += ((input.pitch || 0) * 0.95 * authority - st.vy * 2.9) * dt;
  if (st.airspeed < 62) st.vy -= (62 - st.airspeed) * 0.006 * dt * 10; // stall sink
  st.x = clamp(st.x + st.vx * dt, -1.05, 1.05);
  st.y = clamp(st.y + st.vy * dt, -0.05, 1.02);
  st.bank = lerp(st.bank || 0, clamp(st.vx * 0.85, -1, 1), Math.min(1, dt * 7));
  return st;
}
function zSpeedOf(st, cfg) {
  return (15 + st.airspeed * 0.24) * (cfg ? cfg.speedFactor : 1);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { clamp, lerp, mulberry32, ringVerdict, ringScore, levelConfig, project, stepPlane, zSpeedOf };
}
if (typeof document === 'undefined') {
  // Node (logic tests): nothing else to do.
} else {

// ------------------------------------------------------------------- setup
const W = 1280, H = 800;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seedParam = parseInt(params.get('seed') || '', 10);

const PALETTES = [
  { name: 'Dawn',   sky: ['#2b3a7d', '#7d6bb8', '#f2a56b', '#ffd9a0'], sun: '#ffe9b8', far: '#5a5f9e', near: '#3d4a7a', ground: ['#7fae56', '#679a45', '#55853a'], fog: 'rgba(255,205,160,', stars: 0 },
  { name: 'Morning',sky: ['#3a7bd5', '#7db9e8', '#cfeaf7', '#eaf7ff'], sun: '#fff6d8', far: '#7d9cc4', near: '#55779f', ground: ['#8fbf5f', '#74a84c', '#5d8f3e'], fog: 'rgba(220,240,255,', stars: 0 },
  { name: 'Golden', sky: ['#4a4e8f', '#b5658f', '#f08a4b', '#ffc46b'], sun: '#ffd27a', far: '#6e5583', near: '#4c3f63', ground: ['#a8a04e', '#8f873f', '#756e33'], fog: 'rgba(255,190,130,', stars: 0.25 },
  { name: 'Dusk',   sky: ['#141b45', '#3c2f6e', '#8a4a7d', '#e07a5f'], sun: '#ffb08a', far: '#37305e', near: '#272248', ground: ['#4e6e42', '#3f5c36', '#31492b'], fog: 'rgba(190,140,190,', stars: 0.7 },
  { name: 'Night',  sky: ['#05081f', '#101736', '#1d2a55', '#2c3d6e'], sun: '#e8ecff', far: '#1c2447', near: '#141b36', ground: ['#33513a', '#29422f', '#1f3525'], fog: 'rgba(120,140,200,', stars: 1 },
];

let rng = mulberry32(Number.isFinite(seedParam) ? seedParam : (Date.now() % 2147483647));
let best = 0;
try { best = parseInt(localStorage.getItem('skyline-courier-best') || '0', 10) || 0; } catch (e) { /* file:// may deny */ }

const G = {
  mode: 'menu', // menu | help | flying | paused | levelclear | crashed | victory
  time: 0, level: 1, cfg: levelConfig(1),
  score: 0, combo: 0, bestCombo: 0, rings: 0, starsGot: 0, nearMisses: 0,
  hull: 3, clock: 0, distance: 0, spawnAcc: 0, windPhase: 0, windNow: 0,
  shake: 0, flash: 0, flashColor: '#fff', message: '', messageT: 0,
  plane: null, objects: [], particles: [], floaters: [], buttons: [],
  invuln: 0, lowWarned: false, muted: false, endless: false, totalRings: 0,
};
function freshPlane() {
  return { x: 0, y: 0.46, vx: 0, vy: 0, throttle: 0.55, airspeed: 105, bank: 0, prop: 0 };
}
G.plane = freshPlane();

const keys = {};
let pointer = null; // {x,y,down} in logical coords
let audio = null;

function resetRun(level, keepScore) {
  G.level = level;
  G.cfg = levelConfig(level);
  if (!keepScore) { G.score = 0; G.totalRings = 0; }
  G.combo = 0; G.bestCombo = 0; G.rings = 0; G.starsGot = 0; G.nearMisses = 0;
  G.hull = 3; G.clock = G.cfg.timeLimit; G.distance = 0; G.spawnAcc = 30;
  G.objects = []; G.particles = []; G.floaters = [];
  G.plane = freshPlane(); G.invuln = 0; G.shake = 0; G.message = ''; G.messageT = 0;
  // Seed the course so the first rings are already on the horizon.
  for (let z = 70; z <= 280; z += 52) spawnCourse(z, true);
}
function say(text, color) { G.message = text; G.messageT = 2.2; G.messageColor = color || '#fff'; }
function floater(x, y, text, color, big) {
  G.floaters.push({ x, y, text, color: color || '#fff', t: 0, big: !!big });
}
function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, v = (0.3 + rng() * 0.7) * (speed || 160);
    G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, t: 0, life: 0.5 + rng() * 0.7, color, r: 2 + rng() * 3.5 });
  }
}

// ------------------------------------------------------------------- audio
function ensureAudio() {
  if (audio || shotName) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const master = ac.createGain(); master.gain.value = G.muted ? 0 : 0.5; master.connect(ac.destination);
    const eng = ac.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 70;
    const engFilter = ac.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 420;
    const engGain = ac.createGain(); engGain.gain.value = 0;
    eng.connect(engFilter); engFilter.connect(engGain); engGain.connect(master); eng.start();
    audio = { ac, master, eng, engGain };
  } catch (e) { audio = null; }
}
function tone(freq, dur, type, vol, slideTo) {
  if (!audio || G.muted) return;
  const { ac, master } = audio, t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.16, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  ring(combo) { tone(660 + combo * 40, 0.22, 'sine', 0.2); tone(990 + combo * 40, 0.3, 'sine', 0.14); },
  bullseye(combo) { [880, 1174, 1568].forEach((f, i) => setTimeout(() => tone(f + combo * 30, 0.28, 'triangle', 0.18), i * 55)); },
  star() { tone(1318, 0.16, 'triangle', 0.14, 1760); },
  graze() { tone(220, 0.2, 'square', 0.07, 160); },
  hit() { tone(140, 0.4, 'sawtooth', 0.22, 55); tone(70, 0.5, 'square', 0.16, 40); },
  clear() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.34, 'triangle', 0.18), i * 110)); },
  crash() { tone(320, 0.9, 'sawtooth', 0.2, 40); },
  click() { tone(740, 0.07, 'triangle', 0.1); },
};

// ------------------------------------------------------------------ course
function spawnCourse(z, gentle) {
  const cfg = G.cfg, r = rng();
  const ringX = clamp((rng() * 2 - 1) * 0.72, -0.8, 0.8);
  const ringY = 0.24 + rng() * 0.56;
  if (gentle || r > cfg.obstacleRate) {
    G.objects.push({ kind: 'ring', x: ringX, y: ringY, z, radius: cfg.ringRadius, passed: false, seed: rng() * 10 });
    // A short arc of stars sometimes leads the eye to the ring.
    if (rng() < 0.55) {
      for (let i = 1; i <= 3; i++) {
        G.objects.push({ kind: 'star', x: clamp(ringX + (rng() - 0.5) * 0.22, -0.9, 0.9),
          y: clamp(ringY + (rng() - 0.5) * 0.2, 0.1, 0.92), z: z + i * 13, passed: false, seed: rng() * 10 });
      }
    }
  } else if (r < cfg.obstacleRate * 0.55) {
    G.objects.push({ kind: 'balloon', x: clamp((rng() * 2 - 1) * 0.8, -0.88, 0.88),
      y: 0.3 + rng() * 0.5, z, radius: 0.17, passed: false, seed: rng() * 10, hue: Math.floor(rng() * 5) });
    // Still give the pilot something to aim at nearby.
    G.objects.push({ kind: 'ring', x: ringX, y: ringY, z: z + 30, radius: cfg.ringRadius, passed: false, seed: rng() * 10 });
  } else {
    G.objects.push({ kind: 'tower', x: clamp((rng() * 2 - 1) * 0.85, -0.9, 0.9),
      y: 0, z, height: 0.3 + rng() * 0.34, passed: false, seed: rng() * 10 });
    G.objects.push({ kind: 'ring', x: ringX, y: Math.max(ringY, 0.45), z: z + 30, radius: cfg.ringRadius, passed: false, seed: rng() * 10 });
  }
  if (rng() < 0.7) {
    G.objects.push({ kind: 'cloud', x: (rng() * 2 - 1) * 1.15, y: 0.55 + rng() * 0.5,
      z: z + rng() * 40, passed: false, seed: rng() * 10, size: 0.7 + rng() * 0.9 });
  }
}

function nextRing() {
  let bestR = null;
  for (const o of G.objects) if (o.kind === 'ring' && !o.passed && o.z > -4 && (!bestR || o.z < bestR.z)) bestR = o;
  return bestR;
}

function damage(why) {
  if (G.invuln > 0 || G.mode !== 'flying') return;
  G.hull -= 1; G.combo = 0; G.invuln = 1.6; G.shake = 16; G.flash = 0.5; G.flashColor = '#ff5348';
  const p = planeScreen();
  burst(p.x, p.y, '#ffb03a', 26, 260); burst(p.x, p.y, '#5a5a66', 16, 150);
  sfx.hit();
  if (G.hull <= 0) crash(why || 'The little plane gave up.');
  else say(why + '  Hull ' + G.hull + ' left!', '#ffb3ab');
}
function crash(reason) {
  G.mode = 'crashed'; G.crashReason = reason; G.shake = 22; sfx.crash();
  saveBest();
}
function saveBest() {
  if (G.score > best) { best = G.score; try { localStorage.setItem('skyline-courier-best', String(best)); } catch (e) {} }
}
function levelClear() {
  const timeBonus = Math.round(G.clock) * 15, hullBonus = G.hull * 200;
  G.clearBonus = { timeBonus, hullBonus };
  G.score += timeBonus + hullBonus;
  G.totalRings += G.rings;
  saveBest(); sfx.clear();
  G.mode = (G.level >= 5 && !G.endless) ? 'victory' : 'levelclear';
}

// ------------------------------------------------------------------ update
function readInput() {
  const inp = { roll: 0, pitch: 0, throttleDelta: 0, boost: false, brake: false };
  if (keys.ArrowLeft || keys.KeyA) inp.roll -= 1;
  if (keys.ArrowRight || keys.KeyD) inp.roll += 1;
  if (keys.ArrowUp || keys.KeyW) inp.pitch += 1;
  if (keys.ArrowDown || keys.KeyS) inp.pitch -= 1;
  if (keys.ShiftLeft || keys.ShiftRight) inp.boost = true;
  if (keys.Space) inp.brake = true;
  if (keys.Equal || keys.NumpadAdd) inp.throttleDelta += 0.55;
  if (keys.Minus || keys.NumpadSubtract) inp.throttleDelta -= 0.55;
  if (pointer && pointer.down) {
    // Steer toward the pointer: its position is where you want the plane.
    const tx = clamp((pointer.x - W / 2) / 430, -1, 1);
    const ty = clamp((610 - pointer.y) / 310, 0.05, 0.98);
    inp.roll += clamp((tx - G.plane.x) * 2.4, -1, 1);
    inp.pitch += clamp((ty - G.plane.y) * 2.6, -1, 1);
    inp.roll = clamp(inp.roll, -1, 1); inp.pitch = clamp(inp.pitch, -1, 1);
  }
  return inp;
}

function update(dt) {
  G.time += dt;
  if (G.messageT > 0) G.messageT -= dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 42);
  if (G.flash > 0) G.flash = Math.max(0, G.flash - dt * 1.8);
  for (const p of G.particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
  G.particles = G.particles.filter(p => p.t < p.life);
  for (const f of G.floaters) { f.t += dt; f.y -= dt * 46; }
  G.floaters = G.floaters.filter(f => f.t < 1.25);
  if (G.mode !== 'flying') { updateEngineSound(0); return; }

  const inp = readInput();
  G.windPhase += dt;
  G.windNow = G.cfg.wind * Math.sin(G.windPhase * 0.55) * (0.6 + 0.4 * Math.sin(G.windPhase * 0.23));
  stepPlane(G.plane, inp, dt, G.windNow * 0.55);
  G.plane.prop += dt * (14 + G.plane.throttle * 46);
  if (G.invuln > 0) G.invuln -= dt;

  const zs = zSpeedOf(G.plane, G.cfg);
  G.distance += zs * dt;
  G.spawnAcc -= zs * dt;
  if (G.spawnAcc <= 0) { spawnCourse(285, false); G.spawnAcc += 63; }

  G.clock -= dt;
  if (G.clock <= 0) { G.clock = 0; crash('Out of time — the mail is late.'); return; }
  if (G.plane.y <= 0.015) { crash('You kissed the valley floor.'); return; }
  if (G.plane.y < 0.14 && !G.lowWarned) { say('Pull up!', '#ffd27a'); G.lowWarned = true; }
  if (G.plane.y > 0.25) G.lowWarned = false;

  const p = G.plane;
  for (const o of G.objects) {
    const prevZ = o.z;
    o.z -= zs * dt;
    if (o.kind === 'balloon') o.y += Math.sin(G.time * 1.3 + o.seed) * 0.012 * dt * 10;
    if (o.passed || prevZ <= 0 || o.z > 0) continue;
    // The object just crossed the plane's z-plane: judge it.
    o.passed = true;
    const dx = p.x - o.x, dy = p.y - o.y;
    if (o.kind === 'ring') {
      const verdict = ringVerdict(dx, dy, o.radius);
      const ps = planeScreen();
      if (verdict === 'bullseye' || verdict === 'through') {
        G.combo += 1; G.bestCombo = Math.max(G.bestCombo, G.combo);
        const pts = ringScore(verdict, G.combo);
        G.score += pts; G.rings += 1; G.clock += G.cfg.ringTimeBonus;
        o.hit = verdict;
        burst(ps.x, ps.y, verdict === 'bullseye' ? '#ffe066' : '#7bf1c8', verdict === 'bullseye' ? 30 : 18, 220);
        floater(ps.x, ps.y - 90, (verdict === 'bullseye' ? 'BULLSEYE +' : '+') + pts, verdict === 'bullseye' ? '#ffe066' : '#a7f3d0', verdict === 'bullseye');
        if (G.combo >= 3) floater(ps.x, ps.y - 128, 'Combo x' + G.combo, '#ffd9a0', false);
        if (verdict === 'bullseye') sfx.bullseye(G.combo); else sfx.ring(G.combo);
        if (G.rings >= G.cfg.ringsNeeded) { levelClear(); return; }
      } else {
        if (verdict === 'graze') { floater(ps.x, ps.y - 90, 'Clipped the rim!', '#ffb3ab', false); sfx.graze(); G.shake = Math.max(G.shake, 5); }
        else floater(ps.x, ps.y - 90, 'Missed the ring', '#c9d4ff', false);
        G.combo = 0; o.hit = 'miss';
      }
    } else if (o.kind === 'star') {
      if (Math.hypot(dx, dy) < 0.17) {
        G.starsGot += 1; G.score += 60; o.hit = 'got';
        const ps = planeScreen();
        burst(ps.x, ps.y - 30, '#ffe066', 12, 140);
        floater(ps.x, ps.y - 80, '+60', '#ffe066', false);
        sfx.star();
      }
    } else if (o.kind === 'balloon') {
      const d = Math.hypot(dx, dy);
      if (d < 0.21) damage('Balloon strike!');
      else if (d < 0.34) { G.nearMisses += 1; G.score += 40; floater(planeScreen().x, planeScreen().y - 90, 'Near miss +40', '#ffd9a0', false); }
    } else if (o.kind === 'tower') {
      if (Math.abs(dx) < 0.13 && p.y < o.height) damage('Tower scrape!');
      else if (Math.abs(dx) < 0.24 && p.y < o.height + 0.1) { G.nearMisses += 1; G.score += 40; floater(planeScreen().x, planeScreen().y - 90, 'Near miss +40', '#ffd9a0', false); }
    }
  }
  G.objects = G.objects.filter(o => o.z > -26);
  // Wingtip trail
  if (rng() < 0.75) {
    const ps = planeScreen();
    G.particles.push({ x: ps.x - 92 * Math.cos(p.bank), y: ps.y + 16 - 92 * Math.sin(p.bank) * 0.4,
      vx: -p.vx * 30, vy: 26, t: 0, life: 0.55, color: 'rgba(255,255,255,0.75)', r: 2.4 });
    G.particles.push({ x: ps.x + 92 * Math.cos(p.bank), y: ps.y + 16 + 92 * Math.sin(p.bank) * 0.4,
      vx: -p.vx * 30, vy: 26, t: 0, life: 0.55, color: 'rgba(255,255,255,0.75)', r: 2.4 });
  }
  updateEngineSound(1);
}
function updateEngineSound(on) {
  if (!audio) return;
  const t = audio.ac.currentTime;
  audio.eng.frequency.setTargetAtTime(52 + G.plane.throttle * 74 + G.plane.airspeed * 0.12, t, 0.08);
  audio.engGain.gain.setTargetAtTime(on && !G.muted ? 0.028 + G.plane.throttle * 0.03 : 0, t, 0.12);
}

// ------------------------------------------------------------------- draw
function planeScreen() {
  const p = G.plane;
  return { x: W / 2 + p.x * 431, y: 610 - p.y * 310 };
}
function cam() { return { x: G.plane.x * 0.56, y: G.plane.y * 0.5 }; }
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(10,16,38,0.55)'; rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; rr(x, y, w, h, 12); ctx.stroke();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 700) + ' ' + size + 'px "Trebuchet MS","Segoe UI",system-ui,sans-serif';
  ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(6,10,26,0.55)'; ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color || '#fff'; ctx.fillText(str, x, y);
}

function drawSky(pal) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  pal.sky.forEach((c, i) => g.addColorStop(i / (pal.sky.length - 1), c));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (pal.stars > 0) {
    const sr = mulberry32(777);
    for (let i = 0; i < 130; i++) {
      const sx = sr() * W, sy = sr() * H * 0.55, tw = 0.35 + 0.65 * Math.abs(Math.sin(G.time * 1.4 + i));
      ctx.fillStyle = 'rgba(255,255,255,' + (pal.stars * tw * 0.85).toFixed(3) + ')';
      ctx.fillRect(sx, sy, sr() < 0.12 ? 2.4 : 1.4, 1.4);
    }
  }
  // Sun / moon with a soft halo, drifting slightly against the camera.
  const sunX = W * 0.74 - cam().x * 60, sunY = H * 0.30 - (G.plane.y - 0.46) * 46;
  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 190);
  halo.addColorStop(0, pal.fog + '0.55)'); halo.addColorStop(1, pal.fog + '0)');
  ctx.fillStyle = halo; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = pal.sun; ctx.beginPath(); ctx.arc(sunX, sunY, 40, 0, Math.PI * 2); ctx.fill();
  if (pal.stars > 0.8) { // crescent shadow for the night moon
    ctx.fillStyle = pal.sky[1]; ctx.beginPath(); ctx.arc(sunX + 18, sunY - 8, 34, 0, Math.PI * 2); ctx.fill();
  }
  drawRidge(pal.far, H * 0.565, 118, 0.16, 1234);
  drawRidge(pal.near, H * 0.625, 86, 0.34, 987);
}
function drawRidge(color, baseY, amp, parallax, seed) {
  const off = (G.distance * parallax + cam().x * 240 * parallax) % 256;
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-10, H);
  for (let x = -10; x <= W + 10; x += 14) {
    const i = Math.floor((x + off) / 72);
    const n = mulberry32(seed + ((i % 512) + 512) % 512)();
    const n2 = mulberry32(seed + (((i + 1) % 512) + 512) % 512)();
    const f = ((x + off) % 72) / 72;
    const hgt = lerp(n, n2, f * f * (3 - 2 * f));
    ctx.lineTo(x, baseY - hgt * amp - Math.sin((x + off) * 0.004 + seed) * amp * 0.22);
  }
  ctx.lineTo(W + 10, H); ctx.closePath(); ctx.fill();
}
function drawGround(pal) {
  const horizon = H * 0.635, c = cam();
  const g = ctx.createLinearGradient(0, horizon, 0, H);
  g.addColorStop(0, pal.ground[0]); g.addColorStop(0.5, pal.ground[1]); g.addColorStop(1, pal.ground[2]);
  ctx.fillStyle = g; ctx.fillRect(0, horizon, W, H - horizon);
  // Field stripes rushing toward the viewer (perspective bands).
  const phase = (G.distance % 26) / 26;
  for (let i = 0; i < 15; i++) {
    const t = (i + phase) / 15, t2 = (i + 1 + phase) / 15;
    const y1 = horizon + Math.pow(t, 2.5) * (H - horizon);
    const y2 = horizon + Math.pow(t2, 2.5) * (H - horizon);
    if (i % 2 === 0) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(0, y1, W, Math.max(1, y2 - y1)); }
  }
  // Converging field lines.
  ctx.strokeStyle = 'rgba(20,40,18,0.28)'; ctx.lineWidth = 2;
  for (let i = -9; i <= 9; i++) {
    const topX = W / 2 + (i * 0.24 - c.x) * 150;
    const botX = W / 2 + (i * 0.24 - c.x) * 1500;
    ctx.beginPath(); ctx.moveTo(topX, horizon); ctx.lineTo(botX, H); ctx.stroke();
  }
  // A winding river.
  ctx.strokeStyle = 'rgba(140,205,255,0.75)'; ctx.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const t1 = i / 22, t2 = (i + 1) / 22;
    const y1 = horizon + Math.pow(t1, 2.4) * (H - horizon);
    const y2 = horizon + Math.pow(t2, 2.4) * (H - horizon);
    const x1 = W / 2 + (Math.sin((G.distance * 0.02) + t1 * 4.4) * 0.34 - c.x) * (140 + t1 * 1250);
    const x2 = W / 2 + (Math.sin((G.distance * 0.02) + t2 * 4.4) * 0.34 - c.x) * (140 + t2 * 1250);
    ctx.lineWidth = 2 + t1 * 26;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  // Horizon haze.
  const haze = ctx.createLinearGradient(0, horizon - 60, 0, horizon + 90);
  haze.addColorStop(0, pal.fog + '0)'); haze.addColorStop(0.55, pal.fog + '0.4)'); haze.addColorStop(1, pal.fog + '0)');
  ctx.fillStyle = haze; ctx.fillRect(0, horizon - 60, W, 150);
}

function drawCloudShape(x, y, s, alpha) {
  ctx.fillStyle = 'rgba(255,255,255,' + alpha + ')';
  const blobs = [[0, 0, 46], [-44, 8, 32], [44, 9, 34], [-18, -16, 30], [20, -13, 27], [0, 14, 38]];
  ctx.beginPath();
  for (const b of blobs) { ctx.moveTo(x + (b[0] + b[2]) * s, y + b[1] * s); ctx.arc(x + b[0] * s, y + b[1] * s, b[2] * s, 0, Math.PI * 2); }
  ctx.fill();
  ctx.fillStyle = 'rgba(190,205,235,' + alpha * 0.55 + ')';
  ctx.beginPath(); ctx.ellipse(x, y + 20 * s, 62 * s, 15 * s, 0, 0, Math.PI * 2); ctx.fill();
}
function drawStarShape(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.46, a = rot + i * Math.PI / 5 - Math.PI / 2;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}
const BALLOON_COLORS = [['#e84a5f', '#ffd166'], ['#2a9d8f', '#f4f1de'], ['#4361ee', '#ff8fab'], ['#f77f00', '#fcbf49'], ['#7b2cbf', '#e0aaff']];

function drawObject(o, pal) {
  const c = cam(), pr = project(o, c.x, c.y, W, H);
  const fogA = clamp(1 - o.z / 300, 0.25, 1);
  if (o.kind === 'cloud') {
    drawCloudShape(pr.x, pr.y, pr.s * 1.9 * o.size, 0.3 * fogA + 0.1);
    return;
  }
  if (o.kind === 'ring') {
    const R = o.radius * 620 * pr.s;
    const isNext = nextRing() === o;
    const pulse = 1 + Math.sin(G.time * 4 + o.seed) * 0.025;
    ctx.save(); ctx.translate(pr.x, pr.y);
    if (o.hit === 'bullseye' || o.hit === 'through') ctx.globalAlpha = clamp(1 + o.z / 22, 0, 1);
    else ctx.globalAlpha = fogA;
    // glow
    const glow = ctx.createRadialGradient(0, 0, R * 0.7, 0, 0, R * 1.5);
    glow.addColorStop(0, isNext ? 'rgba(255,214,90,0.30)' : 'rgba(110,230,200,0.18)');
    glow.addColorStop(1, 'rgba(110,230,200,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, R * 1.5 * pulse, 0, Math.PI * 2); ctx.fill();
    // hoop: segmented so it reads as a gate, not a bubble
    const base = o.hit === 'miss' ? '#8d99b8' : isNext ? '#ffd65a' : '#3fe0c0';
    ctx.lineWidth = Math.max(3, R * 0.13);
    for (let i = 0; i < 12; i++) {
      ctx.strokeStyle = i % 2 ? base : '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, R * pulse, (i / 12) * Math.PI * 2 + G.time * 0.5, ((i + 0.82) / 12) * Math.PI * 2 + G.time * 0.5);
      ctx.stroke();
    }
    // bullseye marker
    ctx.fillStyle = isNext ? 'rgba(255,214,90,0.9)' : 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(0, 0, Math.max(2, R * 0.045), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  if (o.kind === 'star') {
    if (o.hit === 'got') return;
    const r = 30 * pr.s * (1 + Math.sin(G.time * 5 + o.seed * 3) * 0.12);
    ctx.save(); ctx.globalAlpha = fogA;
    const glow = ctx.createRadialGradient(pr.x, pr.y, 2, pr.x, pr.y, r * 2.4);
    glow.addColorStop(0, 'rgba(255,224,102,0.5)'); glow.addColorStop(1, 'rgba(255,224,102,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(pr.x, pr.y, r * 2.4, 0, Math.PI * 2); ctx.fill();
    drawStarShape(pr.x, pr.y, Math.max(3, r), G.time * 1.6 + o.seed);
    ctx.fillStyle = '#ffd93b'; ctx.fill();
    ctx.strokeStyle = '#e09f1f'; ctx.lineWidth = Math.max(1, r * 0.09); ctx.stroke();
    ctx.restore();
    return;
  }
  if (o.kind === 'balloon') {
    const cols = BALLOON_COLORS[o.hue % BALLOON_COLORS.length];
    const R = 108 * pr.s;
    ctx.save(); ctx.translate(pr.x, pr.y); ctx.globalAlpha = fogA;
    ctx.rotate(Math.sin(G.time * 0.9 + o.seed) * 0.05);
    // envelope with stripes
    for (let i = -3; i <= 3; i++) {
      ctx.fillStyle = i % 2 ? cols[0] : cols[1];
      ctx.beginPath();
      ctx.ellipse(i * R * 0.24, 0, R * 0.26, R * 1.08, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(40,30,60,0.35)'; ctx.lineWidth = Math.max(1, R * 0.03);
    ctx.beginPath(); ctx.ellipse(0, 0, R * 0.86, R * 1.08, 0, 0, Math.PI * 2); ctx.stroke();
    // rigging + basket
    ctx.strokeStyle = 'rgba(60,45,30,0.8)'; ctx.lineWidth = Math.max(1, R * 0.035);
    ctx.beginPath();
    ctx.moveTo(-R * 0.4, R * 0.85); ctx.lineTo(-R * 0.22, R * 1.5);
    ctx.moveTo(R * 0.4, R * 0.85); ctx.lineTo(R * 0.22, R * 1.5);
    ctx.stroke();
    ctx.fillStyle = '#9a6a3f';
    rr(-R * 0.3, R * 1.5, R * 0.6, R * 0.42, R * 0.08); ctx.fill();
    ctx.fillStyle = '#7c5327'; ctx.fillRect(-R * 0.3, R * 1.62, R * 0.6, R * 0.07);
    ctx.restore();
    return;
  }
  if (o.kind === 'tower') {
    const base = project({ x: o.x, y: 0, z: o.z }, c.x, c.y, W, H);
    const top = project({ x: o.x, y: o.height, z: o.z }, c.x, c.y, W, H);
    const halfW = Math.max(2, 46 * pr.s);
    ctx.save(); ctx.globalAlpha = fogA;
    ctx.strokeStyle = '#4a4460'; ctx.lineWidth = Math.max(1.5, 5 * pr.s);
    ctx.beginPath();
    ctx.moveTo(base.x - halfW, base.y); ctx.lineTo(top.x - halfW * 0.24, top.y);
    ctx.moveTo(base.x + halfW, base.y); ctx.lineTo(top.x + halfW * 0.24, top.y);
    const rungs = 6;
    for (let i = 0; i <= rungs; i++) {
      const t = i / rungs, y = lerp(base.y, top.y, t), hw = lerp(halfW, halfW * 0.24, t);
      ctx.moveTo(base.x - hw, y); ctx.lineTo(base.x + hw, y);
      if (i < rungs) {
        const t2 = (i + 1) / rungs, y2 = lerp(base.y, top.y, t2), hw2 = lerp(halfW, halfW * 0.24, t2);
        ctx.moveTo(base.x - hw, y); ctx.lineTo(base.x + hw2, y2);
        ctx.moveTo(base.x + hw, y); ctx.lineTo(base.x - hw2, y2);
      }
    }
    ctx.stroke();
    // blinking beacon + antenna
    ctx.strokeStyle = '#4a4460'; ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(top.x, top.y - 34 * pr.s); ctx.stroke();
    const blink = Math.sin(G.time * 3.4 + o.seed * 4) > 0;
    if (blink) {
      const bg = ctx.createRadialGradient(top.x, top.y - 36 * pr.s, 1, top.x, top.y - 36 * pr.s, 26 * pr.s);
      bg.addColorStop(0, 'rgba(255,70,60,0.85)'); bg.addColorStop(1, 'rgba(255,70,60,0)');
      ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(top.x, top.y - 36 * pr.s, 26 * pr.s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = blink ? '#ff463c' : '#7a2a26';
    ctx.beginPath(); ctx.arc(top.x, top.y - 36 * pr.s, Math.max(2, 6 * pr.s), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function drawPlane(x, y, scale, bank, pitchVis, alpha) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.rotate(bank * 0.62);
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  const squash = 1 - Math.abs(pitchVis || 0) * 0.16;
  ctx.scale(1, squash);
  // tail fin + stabiliser (nearest the viewer)
  ctx.fillStyle = '#d64550';
  ctx.beginPath(); ctx.moveTo(-8, 52); ctx.lineTo(0, 18); ctx.lineTo(8, 52); ctx.lineTo(4, 66); ctx.lineTo(-4, 66); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2f4f8';
  ctx.beginPath(); ctx.moveTo(-52, 62); ctx.lineTo(-14, 50); ctx.lineTo(14, 50); ctx.lineTo(52, 62); ctx.lineTo(46, 72); ctx.lineTo(-46, 72); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d64550'; ctx.fillRect(-52, 60, 12, 11); ctx.fillRect(40, 60, 12, 11);
  // main wing
  const wingGrad = ctx.createLinearGradient(-110, 0, 110, 0);
  wingGrad.addColorStop(0, '#d64550'); wingGrad.addColorStop(0.18, '#f7f8fc');
  wingGrad.addColorStop(0.5, '#ffffff'); wingGrad.addColorStop(0.82, '#f7f8fc'); wingGrad.addColorStop(1, '#d64550');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-112, 26); ctx.quadraticCurveTo(-60, 2, -16, -2); ctx.lineTo(16, -2);
  ctx.quadraticCurveTo(60, 2, 112, 26); ctx.quadraticCurveTo(60, 34, 16, 30); ctx.lineTo(-16, 30);
  ctx.quadraticCurveTo(-60, 34, -112, 26); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,100,140,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
  // roundels
  for (const sx of [-74, 74]) {
    ctx.fillStyle = '#2a6fdb'; ctx.beginPath(); ctx.arc(sx, 17, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, 17, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d64550'; ctx.beginPath(); ctx.arc(sx, 17, 3, 0, Math.PI * 2); ctx.fill();
  }
  // fuselage, nose away from viewer (up-screen)
  const bodyGrad = ctx.createLinearGradient(-20, 0, 20, 0);
  bodyGrad.addColorStop(0, '#c9d2e4'); bodyGrad.addColorStop(0.5, '#ffffff'); bodyGrad.addColorStop(1, '#c9d2e4');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(0, -78);
  ctx.bezierCurveTo(17, -70, 20, -34, 17, 6);
  ctx.bezierCurveTo(15, 38, 9, 60, 0, 68);
  ctx.bezierCurveTo(-9, 60, -15, 38, -17, 6);
  ctx.bezierCurveTo(-20, -34, -17, -70, 0, -78);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,100,140,0.4)'; ctx.stroke();
  // racing stripe + mail satchel band
  ctx.fillStyle = '#d64550'; ctx.fillRect(-16.5, 26, 33, 8);
  ctx.fillStyle = '#ffb03a'; ctx.fillRect(-17.5, 36, 35, 5);
  // canopy with a hint of the pilot
  const canGrad = ctx.createLinearGradient(0, -52, 0, -8);
  canGrad.addColorStop(0, '#bfe6ff'); canGrad.addColorStop(1, '#4a90c4');
  ctx.fillStyle = canGrad;
  ctx.beginPath(); ctx.ellipse(0, -30, 11.5, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(40,70,110,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#f4c99b'; ctx.beginPath(); ctx.arc(0, -24, 5.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7a4a2b'; ctx.beginPath(); ctx.arc(0, -27.5, 5.8, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath(); ctx.ellipse(-4.5, -40, 3.4, 10, 0.25, 0, Math.PI * 2); ctx.fill();
  // propeller blur disc at the nose
  ctx.save(); ctx.translate(0, -80);
  ctx.fillStyle = 'rgba(230,238,250,0.20)';
  ctx.beginPath(); ctx.ellipse(0, 0, 52, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(70,80,105,0.5)'; ctx.lineWidth = 2.4;
  const pa = G.plane.prop;
  ctx.beginPath();
  ctx.moveTo(Math.cos(pa) * -50, Math.sin(pa) * 7); ctx.lineTo(Math.cos(pa) * 50, Math.sin(pa) * -7);
  ctx.stroke();
  ctx.fillStyle = '#d64550'; ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawHUD() {
  const cfg = G.cfg, p = G.plane;
  // top-left: score block
  panel(18, 16, 248, 92);
  text('SCORE', 38, 40, 15, '#9fb6e8', 'left');
  text(String(G.score), 38, 72, 36, '#ffffff', 'left');
  text('BEST ' + Math.max(best, G.score), 38, 96, 14, '#c9d4ff', 'left', 600);
  if (G.combo >= 2) text('COMBO x' + G.combo, 252, 40, 17, '#ffd65a', 'right');
  // top-centre: level + ring progress + clock
  panel(W / 2 - 215, 16, 430, 92);
  text('LEVEL ' + G.level + ' · ' + PALETTES[cfg.palette].name.toUpperCase(), W / 2, 38, 16, '#9fb6e8');
  const pipGap = Math.min(30, 372 / cfg.ringsNeeded);
  const pipR = Math.min(10, pipGap * 0.37);
  for (let i = 0; i < cfg.ringsNeeded; i++) {
    const px = W / 2 + (i - (cfg.ringsNeeded - 1) / 2) * pipGap;
    ctx.beginPath(); ctx.arc(px, 64, pipR, 0, Math.PI * 2);
    if (i < G.rings) { ctx.fillStyle = '#3fe0c0'; ctx.fill(); }
    ctx.strokeStyle = i < G.rings ? '#3fe0c0' : 'rgba(255,255,255,0.45)'; ctx.lineWidth = 3; ctx.stroke();
  }
  const tFrac = clamp(G.clock / cfg.timeLimit, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(W / 2 - 185, 86, 370, 10, 5); ctx.fill();
  ctx.fillStyle = G.clock < 10 ? '#ff5348' : '#ffd65a';
  if (tFrac > 0) { rr(W / 2 - 185, 86, 370 * tFrac, 10, 5); ctx.fill(); }
  text(Math.ceil(G.clock) + 's', W / 2 + 198, 91, 17, G.clock < 10 ? '#ff8a80' : '#fff', 'left');
  // top-right: hull + stars + wind
  panel(W - 266, 16, 248, 92);
  text('HULL', W - 246, 40, 15, '#9fb6e8', 'left');
  for (let i = 0; i < 3; i++) {
    const hx = W - 150 + i * 44, hy = 40;
    ctx.fillStyle = i < G.hull ? '#ff6b7a' : 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(hx, hy + 11);
    ctx.bezierCurveTo(hx - 16, hy - 2, hx - 9, hy - 15, hx, hy - 6);
    ctx.bezierCurveTo(hx + 9, hy - 15, hx + 16, hy - 2, hx, hy + 11);
    ctx.fill();
  }
  drawStarShape(W - 232, 76, 12, 0.3); ctx.fillStyle = '#ffd93b'; ctx.fill();
  text('x ' + G.starsGot, W - 212, 77, 19, '#fff', 'left');
  if (cfg.wind > 0) {
    const wx = W - 116, wy = 77, dir = Math.sign(G.windNow) || 1, mag = Math.abs(G.windNow) / 0.34;
    text('WIND', wx - 8, wy, 14, '#9fb6e8', 'right');
    ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx + dir * (12 + mag * 26), wy); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx + dir * (20 + mag * 26), wy);
    ctx.lineTo(wx + dir * (10 + mag * 26), wy - 7);
    ctx.lineTo(wx + dir * (10 + mag * 26), wy + 7);
    ctx.closePath(); ctx.fillStyle = '#9fd8ff'; ctx.fill();
  }
  // left speed tape
  panel(18, H / 2 - 118, 96, 236);
  text('SPEED', 66, H / 2 - 96, 13, '#9fb6e8');
  text(String(Math.round(p.airspeed)), 66, H / 2 - 62, 34, p.airspeed < 62 ? '#ff8a80' : '#fff');
  text('knots', 66, H / 2 - 34, 13, '#c9d4ff', 'center', 600);
  const sFrac = clamp((p.airspeed - 30) / 170, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(46, H / 2 - 12, 40, 96, 6); ctx.fill();
  ctx.fillStyle = p.airspeed < 62 ? '#ff5348' : '#3fe0c0';
  rr(46, H / 2 - 12 + 96 * (1 - sFrac), 40, 96 * sFrac, 6); ctx.fill();
  if (p.airspeed < 62) text('STALL', 66, H / 2 + 104, 15, '#ff8a80');
  // right altitude tape
  panel(W - 114, H / 2 - 118, 96, 236);
  text('ALT', W - 66, H / 2 - 96, 13, '#9fb6e8');
  text(String(Math.round(p.y * 2400)), W - 66, H / 2 - 62, 30, '#fff');
  text('feet', W - 66, H / 2 - 34, 13, '#c9d4ff', 'center', 600);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(W - 86, H / 2 - 12, 40, 96, 6); ctx.fill();
  ctx.fillStyle = '#ffd65a';
  rr(W - 86, H / 2 - 12 + 96 * (1 - clamp(p.y, 0, 1)), 40, 96 * clamp(p.y, 0, 1), 6); ctx.fill();
  // attitude ball, bottom-left
  const ax = 86, ay = H - 86;
  ctx.save();
  ctx.beginPath(); ctx.arc(ax, ay, 52, 0, Math.PI * 2); ctx.clip();
  ctx.translate(ax, ay); ctx.rotate(-p.bank * 0.62); ctx.translate(0, p.vy * 26);
  ctx.fillStyle = '#4a90c4'; ctx.fillRect(-70, -90, 140, 90);
  ctx.fillStyle = '#8a6a42'; ctx.fillRect(-70, 0, 140, 90);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-70, 0); ctx.lineTo(70, 0); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(ax, ay, 52, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#ffd65a'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ax - 30, ay); ctx.lineTo(ax - 10, ay); ctx.lineTo(ax, ay + 7); ctx.lineTo(ax + 10, ay); ctx.lineTo(ax + 30, ay);
  ctx.stroke();
  // throttle, bottom-right
  panel(W - 216, H - 138, 198, 120);
  text('THROTTLE  + / −', W - 117, H - 114, 13, '#9fb6e8');
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(W - 192, H - 92, 150, 18, 8); ctx.fill();
  const tg = ctx.createLinearGradient(W - 192, 0, W - 42, 0);
  tg.addColorStop(0, '#3fe0c0'); tg.addColorStop(0.7, '#ffd65a'); tg.addColorStop(1, '#ff7a4d');
  ctx.fillStyle = tg; rr(W - 192, H - 92, 150 * p.throttle, 18, 8); ctx.fill();
  text(Math.round(p.throttle * 100) + '%', W - 117, H - 52, 22, '#fff');
  text('SHIFT boost · SPACE brake', W - 117, H - 30, 12.5, '#c9d4ff', 'center', 600);
  // guide arrow toward the next ring
  const nr = nextRing();
  if (nr && G.mode === 'flying') {
    const c = cam(), pr = project(nr, c.x, c.y, W, H), ps = planeScreen();
    const dx = pr.x - ps.x, dy = pr.y - ps.y, d = Math.hypot(dx, dy);
    if (d > 130) {
      const a = Math.atan2(dy, dx), gx = ps.x + Math.cos(a) * 128, gy = ps.y + Math.sin(a) * 128;
      ctx.save(); ctx.translate(gx, gy); ctx.rotate(a);
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(G.time * 5);
      ctx.fillStyle = '#ffd65a';
      ctx.beginPath(); ctx.moveTo(17, 0); ctx.lineTo(-9, -11); ctx.lineTo(-3, 0); ctx.lineTo(-9, 11); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  if (G.messageT > 0) {
    ctx.globalAlpha = clamp(G.messageT, 0, 1);
    text(G.message, W / 2, 152, 34, G.messageColor || '#fff');
    ctx.globalAlpha = 1;
  }
}

function button(id, x, y, w, h, label, primary) {
  G.buttons.push({ id, x, y, w, h });
  const hover = pointer && pointer.x >= x && pointer.x <= x + w && pointer.y >= y && pointer.y <= y + h;
  ctx.fillStyle = primary ? (hover ? '#ffb03a' : '#ff9a2e') : (hover ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.14)');
  rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = primary ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.6;
  rr(x, y, w, h, 14); ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, 24, primary ? '#40260a' : '#ffffff');
}
function overlayPanel(w, h) {
  ctx.fillStyle = 'rgba(8,12,32,0.45)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - w / 2, H / 2 - h / 2, w, h);
}

function drawMenu() {
  text('SKYLINE', W / 2, 128, 92, '#ffffff');
  text('COURIER', W / 2, 208, 92, '#ffd65a');
  text('Thread the rings. Dodge the balloons. Deliver the mail before dark.', W / 2, 262, 21, '#eaf1ff', 'center', 600);
  drawPlane(W / 2, 392 + Math.sin(G.time * 1.6) * 9, 1.28, Math.sin(G.time * 0.9) * 0.32, 0);
  panel(W / 2 - 330, 512, 660, 104);
  text('Arrows / WASD — steer        + / − — throttle        SHIFT — boost', W / 2, 544, 19, '#fff', 'center', 600);
  text('SPACE — brake        P — pause        M — mute        or drag to steer', W / 2, 578, 19, '#c9d4ff', 'center', 600);
  if (best > 0) text('Best score: ' + best, W / 2, 640, 18, '#ffd9a0', 'center', 600);
  button('fly', W / 2 - 250, 668, 230, 62, 'TAKE OFF', true);
  button('help', W / 2 + 20, 668, 230, 62, 'HOW TO FLY', false);
}
function drawHelp() {
  overlayPanel(760, 560);
  text('HOW TO FLY', W / 2, 168, 44, '#ffd65a');
  const lines = [
    ['Goal', 'Fly through the glowing rings. Fill the row of pips at the top'],
    ['', 'before the clock runs out — every ring adds bonus seconds.'],
    ['Steer', 'Arrow keys or WASD bank and climb. Mouse / touch: hold and'],
    ['', 'drag, the plane chases your pointer. Follow the gold arrow.'],
    ['Speed', '+ and − work the throttle. SHIFT boosts, SPACE brakes.'],
    ['', 'Climbing bleeds speed; dive to get it back. Under 62 knots'],
    ['', 'you stall and sink — keep the nose down or add power.'],
    ['Score', 'Bullseye 300, ring 150, star 60, near miss 40. Combos add'],
    ['', '25 a ring. Missing a ring breaks the combo.'],
    ['Danger', 'Balloons and towers cost hull. Three hits, the ground, or'],
    ['', 'an empty clock ends the run. Later levels add crosswind.'],
  ];
  lines.forEach((ln, i) => {
    if (ln[0]) text(ln[0], W / 2 - 330, 228 + i * 34, 19, '#ffd65a', 'left');
    text(ln[1], W / 2 - 212, 228 + i * 34, 19, '#eaf1ff', 'left', 600);
  });
  button('back', W / 2 - 115, 624, 230, 58, 'BACK', true);
}
function drawEnd(title, titleColor, lines, buttons) {
  overlayPanel(680, 520);
  text(title, W / 2, 196, 52, titleColor);
  lines.forEach((ln, i) => text(ln, W / 2, 262 + i * 38, 22, '#eaf1ff', 'center', 600));
  buttons.forEach((b, i) => {
    button(b.id, W / 2 - 250 + i * 262, 586, 238, 60, b.label, i === 0);
  });
}

function draw() {
  G.buttons = [];
  const pal = PALETTES[G.cfg.palette];
  ctx.save();
  if (G.shake > 0) ctx.translate((rng() - 0.5) * G.shake, (rng() - 0.5) * G.shake);
  drawSky(pal);
  drawGround(pal);
  // The menu keeps a clean valley backdrop; the course appears once flying.
  const sorted = G.mode === 'menu' ? [] : [...G.objects].sort((a, b) => b.z - a.z);
  for (const o of sorted) if (o.kind === 'cloud' || o.kind === 'tower') drawObject(o, pal);
  for (const o of sorted) if (o.kind !== 'cloud' && o.kind !== 'tower') drawObject(o, pal);
  // plane shadow on the valley floor
  if (G.mode !== 'menu' && G.mode !== 'help') {
    const ps = planeScreen();
    ctx.fillStyle = 'rgba(15,30,15,0.30)';
    ctx.beginPath();
    ctx.ellipse(ps.x + 26, H * 0.94 - G.plane.y * 60, 74 * (1.1 - G.plane.y * 0.55), 13, 0, 0, Math.PI * 2);
    ctx.fill();
    const blinkOff = G.invuln > 0 && Math.floor(G.time * 14) % 2 === 0;
    if (!blinkOff) drawPlane(ps.x, ps.y, 1.02, G.plane.bank, G.plane.vy);
    // boost speed lines
    if (G.mode === 'flying' && (keys.ShiftLeft || keys.ShiftRight)) {
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + G.time * 2;
        const r1 = 190 + (i * 37) % 130, r2 = r1 + 54;
        ctx.beginPath();
        ctx.moveTo(ps.x + Math.cos(a) * r1, ps.y + Math.sin(a) * r1 * 0.62);
        ctx.lineTo(ps.x + Math.cos(a) * r2, ps.y + Math.sin(a) * r2 * 0.62);
        ctx.stroke();
      }
    }
  }
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of G.floaters) {
    ctx.globalAlpha = clamp(1.25 - f.t, 0, 1);
    text(f.text, f.x, f.y, f.big ? 40 : 26, f.color);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (G.flash > 0) {
    ctx.globalAlpha = G.flash * 0.4; ctx.fillStyle = G.flashColor; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  }
  // vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(5,8,24,0.34)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

  if (G.mode === 'menu') drawMenu();
  else if (G.mode === 'help') { drawHUD(); drawHelp(); }
  else if (G.mode === 'flying' || G.mode === 'paused') {
    drawHUD();
    if (G.mode === 'paused') {
      overlayPanel(520, 360);
      text('PAUSED', W / 2, 300, 48, '#ffd65a');
      text('The mail waits for no one. Well, just this once.', W / 2, 352, 19, '#eaf1ff', 'center', 600);
      button('resume', W / 2 - 250, 420, 238, 60, 'RESUME', true);
      button('quit', W / 2 + 12, 420, 238, 60, 'QUIT TO MENU', false);
    }
  } else if (G.mode === 'levelclear') {
    drawHUD();
    drawEnd('LEVEL ' + G.level + ' CLEAR!', '#7bf1c8', [
      'Rings threaded: ' + G.rings + '    Stars: ' + G.starsGot + '    Best combo: x' + G.bestCombo,
      'Time bonus +' + G.clearBonus.timeBonus + '    Hull bonus +' + G.clearBonus.hullBonus,
      'Score: ' + G.score + (G.score >= best && best > 0 ? '   (best!)' : '   Best: ' + best),
      'Next: Level ' + (G.level + 1) + ' — ' + PALETTES[levelConfig(G.level + 1).palette].name +
        (levelConfig(G.level + 1).wind > 0 ? ', crosswind picking up.' : '.'),
    ], [{ id: 'next', label: 'NEXT LEVEL' }, { id: 'quit', label: 'MENU' }]);
  } else if (G.mode === 'victory') {
    drawHUD();
    drawEnd('ALL MAIL DELIVERED!', '#ffd65a', [
      'Five valleys crossed, ' + G.totalRings + ' rings threaded.',
      'Stars: ' + G.starsGot + '    Near misses: ' + G.nearMisses + '    Best combo: x' + G.bestCombo,
      'Final score: ' + G.score + '   Best: ' + best,
      'Keep flying into endless dusk, or rest the wings.',
    ], [{ id: 'endless', label: 'FLY ENDLESS' }, { id: 'quit', label: 'MENU' }]);
  } else if (G.mode === 'crashed') {
    drawHUD();
    drawEnd('DOWN IN THE VALLEY', '#ff8a80', [
      G.crashReason || 'The run ends here.',
      'Level ' + G.level + '    Rings: ' + G.rings + ' / ' + G.cfg.ringsNeeded + '    Stars: ' + G.starsGot,
      'Score: ' + G.score + '   Best: ' + best,
      'The mail, miraculously, is fine. Try again?',
    ], [{ id: 'retry', label: 'FLY AGAIN' }, { id: 'quit', label: 'MENU' }]);
  }
}

// ------------------------------------------------------------------ input
function toLogical(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) / r.width * W, y: (ev.clientY - r.top) / r.height * H };
}
function activate(id) {
  ensureAudio(); sfx.click();
  if (id === 'fly') { G.endless = false; resetRun(1, false); G.mode = 'flying'; say('Thread the gold ring!', '#ffd65a'); }
  else if (id === 'help') G.mode = 'help';
  else if (id === 'back') G.mode = 'menu';
  else if (id === 'resume') G.mode = 'flying';
  else if (id === 'quit') { G.mode = 'menu'; resetRun(1, false); }
  else if (id === 'next') { resetRun(G.level + 1, true); G.mode = 'flying'; say('Level ' + G.level + ' — ' + PALETTES[G.cfg.palette].name, '#ffd65a'); }
  else if (id === 'endless') { G.endless = true; resetRun(G.level + 1, true); G.mode = 'flying'; }
  else if (id === 'retry') { resetRun(1, false); G.mode = 'flying'; say('Thread the gold ring!', '#ffd65a'); }
}
canvas.addEventListener('pointerdown', ev => {
  ensureAudio();
  if (audio && audio.ac.state === 'suspended') audio.ac.resume();
  const pt = toLogical(ev);
  pointer = { x: pt.x, y: pt.y, down: true };
  for (const b of G.buttons) {
    if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) { activate(b.id); pointer.down = false; return; }
  }
});
canvas.addEventListener('pointermove', ev => {
  const pt = toLogical(ev);
  if (!pointer) pointer = { x: pt.x, y: pt.y, down: false };
  pointer.x = pt.x; pointer.y = pt.y;
});
window.addEventListener('pointerup', () => { if (pointer) pointer.down = false; });
window.addEventListener('keydown', ev => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(ev.code)) ev.preventDefault();
  ensureAudio();
  keys[ev.code] = true;
  if (ev.code === 'KeyM') { G.muted = !G.muted; if (audio) audio.master.gain.value = G.muted ? 0 : 0.5; say(G.muted ? 'Sound off' : 'Sound on', '#c9d4ff'); }
  if ((ev.code === 'KeyP' || ev.code === 'Escape') && G.mode === 'flying') G.mode = 'paused';
  else if ((ev.code === 'KeyP' || ev.code === 'Escape') && G.mode === 'paused') G.mode = 'flying';
  else if (ev.code === 'Escape' && G.mode === 'help') G.mode = 'menu';
  if (ev.code === 'Enter' || ev.code === 'Space') {
    if (G.mode === 'menu') activate('fly');
    else if (G.mode === 'levelclear') activate('next');
    else if (G.mode === 'crashed') activate('retry');
    else if (G.mode === 'victory') activate('endless');
  }
});
window.addEventListener('keyup', ev => { keys[ev.code] = false; });

function fit() {
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * scale * dpr);
  canvas.height = Math.round(H * scale * dpr);
  canvas.style.width = Math.round(W * scale) + 'px';
  canvas.style.height = Math.round(H * scale) + 'px';
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
window.addEventListener('resize', fit);
fit();

// ------------------------------------------------------------- shot scenes
// ?shot=<name>&seed=42 renders one deterministic frame for screenshots.
function setupShot(name) {
  rng = mulberry32(Number.isFinite(seedParam) ? seedParam : 42);
  if (name === 'cover') {
    resetRun(1, false); G.mode = 'menu'; G.time = 1.3; G.distance = 140;
  } else if (name === 'flight') {
    resetRun(1, false); G.mode = 'flying';
    G.score = 1450; G.rings = 4; G.combo = 4; G.starsGot = 5; G.clock = 41;
    G.plane.x = -0.18; G.plane.y = 0.5; G.plane.bank = -0.42; G.plane.throttle = 0.72; G.plane.airspeed = 128;
    G.distance = 620; G.time = 6.2;
    floater(560, 330, 'BULLSEYE +400', '#ffe066', true);
    burst(590, 420, '#ffe066', 18, 200);
    G.objects.push({ kind: 'balloon', x: 0.72, y: 0.68, z: 150, radius: 0.17, passed: false, seed: 3, hue: 0 });
  } else if (name === 'storm') {
    resetRun(4, false); G.mode = 'flying';
    G.score = 5210; G.rings = 7; G.combo = 3; G.starsGot = 9; G.hull = 2; G.clock = 27;
    G.plane.x = 0.3; G.plane.y = 0.38; G.plane.bank = 0.55; G.plane.throttle = 0.86; G.plane.airspeed = 141;
    G.distance = 1900; G.time = 11.7; G.windNow = 0.24; G.windPhase = 4;
    say('Crosswind!', '#9fd8ff');
    G.objects.push({ kind: 'balloon', x: -0.68, y: 0.64, z: 118, radius: 0.17, passed: false, seed: 5, hue: 2 });
    G.objects.push({ kind: 'tower', x: 0.78, y: 0, z: 92, height: 0.52, passed: false, seed: 8 });
  } else if (name === 'results') {
    resetRun(2, false); G.mode = 'flying';
    G.score = 3980; G.rings = G.cfg.ringsNeeded; G.combo = 6; G.bestCombo = 6; G.starsGot = 8;
    G.clock = 18.4; G.hull = 3; G.distance = 1100; G.time = 9.1;
    G.plane.x = 0.08; G.plane.y = 0.55; G.plane.bank = 0.2;
    levelClear();
  } else {
    resetRun(1, false); G.mode = 'menu';
  }
  draw();
  window.__shotReady = true;
}

resetRun(1, false);
G.mode = 'menu';
window.__skyline = { G, resetRun, levelConfig, ringVerdict, stepPlane, version: '1.0.0' };

if (shotName) {
  setupShot(shotName);
} else {
  let last = performance.now();
  const frame = now => {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
}
