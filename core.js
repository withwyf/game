// 火柴人大乱斗 · 逻辑层：规则、物理、输入、音效、AI。这里不画任何东西，画面在 art.js / view.js。
'use strict';
const W = 1280, H = 720, GROUND_Y = 660;
const GIANT_SCALE = 1.5, POWER_FIRST_HIT = 50;
const GIANT_TIME = 480;                  // 巨大化维持 8 秒（从变大完成算起）
const GROW_TIME = 150, GROW_STEPS = 5;   // 变大 / 变小过程：2.5 秒，分 5 下「嘟」
const EDGE_TURN = 8;                     // 离场地边缘这么近就自动转身面向中线
let GRAV = 0.7;
const FONT = '"Microsoft YaHei","PingFang SC",sans-serif';
const rand = (a, b) => Math.random() * (b - a) + a;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const pick = a => a[Math.floor(Math.random() * a.length)];

/* ================= 场景 & 关卡 ================= */
const GROUND = { x: 0, y: GROUND_Y, w: W, h: H - GROUND_Y, solid: true };
// ground: [土层上, 土层下, 表层, 表层阴影]   plat: [主体, 表层, 灯点]   ambient: [粒子类型, 生成概率, 上限]
const LEVELS = [
  {
    name: 'Forest', tip: 'A woodland clearing, leaves drifting down', grav: 0.7, slip: 0.76, grip: 1.2, cloud: 'rgba(255,255,255,.05)',
    ground: ['#3b2a20', '#140d09', '#3f9a4a', '#256b33'], plat: ['#5a4030', '#6fbf5a', 'rgba(255,220,120,.8)'],
    ambient: ['leaf', 0.06, 40],
    plats: [[170, 510, 260], [850, 510, 260], [500, 380, 280], [90, 260, 200], [990, 260, 200]],
  },
  {
    name: 'Meadow', tip: 'Sunny day, petals in the breeze', grav: 0.7, slip: 0.76, grip: 1.2, cloud: 'rgba(255,255,255,.5)',
    ground: ['#6b4a2b', '#2e1d10', '#66c24f', '#3f9a3a'], plat: ['#8a623c', '#7ed957', 'rgba(255,255,255,.9)'],
    ambient: ['petal', 0.05, 36],
    plats: [[120, 520, 300], [860, 520, 300], [490, 400, 300], [250, 280, 220], [810, 280, 220]],
  },
  {
    name: 'Snowfield', tip: 'Icy ground: slow to start, hard to stop', grav: 0.7, slip: 0.965, grip: 0.42, cloud: 'rgba(255,255,255,.35)',
    ground: ['#cfe3f2', '#7fa3c4', '#ffffff', '#bcd6ea'], plat: ['#8fb8d8', '#ffffff', 'rgba(255,255,255,.9)'],
    ambient: ['snow', 0.5, 150],
    plats: [[60, 500, 240], [980, 500, 240], [400, 430, 480], [220, 300, 200], [860, 300, 200], [540, 200, 200]],
  },
  {
    name: 'Space', tip: 'Low gravity: jump high, float long', grav: 0.42, slip: 0.76, grip: 1.2, cloud: null,
    ground: ['#4a4d68', '#1c1d2e', '#8f93b3', '#5b5f80'], plat: ['#39405e', '#5ff0ff', 'rgba(120,255,255,.9)'],
    ambient: ['meteor', 0.012, 4],
    plats: [[100, 540, 180], [420, 470, 180], [700, 470, 180], [1000, 540, 180], [240, 340, 200], [840, 340, 200], [540, 230, 200]],
  },
  {
    name: 'Desert', tip: 'Sunset dunes, sand in the wind', grav: 0.7, slip: 0.76, grip: 1.2, cloud: 'rgba(255,240,210,.18)',
    ground: ['#c98a45', '#6e4520', '#f0c070', '#d9a352'], plat: ['#a8703a', '#f0c878', 'rgba(120,60,20,.6)'],
    ambient: ['sand', 0.35, 60],
    plats: [[80, 520, 220], [530, 520, 220], [980, 520, 220], [300, 390, 240], [740, 390, 240], [520, 260, 240]],
  },
  {
    name: 'Volcano', tip: 'Lava flows, embers everywhere', grav: 0.7, slip: 0.76, grip: 1.2, cloud: 'rgba(20,10,12,.35)',
    ground: ['#2a1416', '#0a0405', '#ff6a1a', '#b33208'], plat: ['#33201f', '#ff7a2a', 'rgba(255,210,90,.95)'],
    ambient: ['ember', 0.3, 70],
    plats: [[200, 530, 200], [880, 530, 200], [540, 440, 200], [60, 390, 180], [1040, 390, 180], [330, 290, 200], [750, 290, 200]],
  },
  {
    name: 'Neon City', tip: 'Neon rain over a cyber skyline', grav: 0.7, slip: 0.76, grip: 1.2, cloud: 'rgba(130,90,220,.14)',
    ground: ['#191b2e', '#080912', '#35f2ff', '#167d96'], plat: ['#22253f', '#ff47c2', 'rgba(60,245,255,.95)'],
    ambient: ['rain', 0.65, 130],
    plats: [[70, 520, 230], [520, 500, 240], [980, 520, 230], [250, 370, 240], [790, 370, 240], [510, 240, 260]],
  },
  {
    name: 'Storm Temple', tip: 'Thunderclouds over the sky shrine', grav: 0.7, slip: 0.76, grip: 1.2, cloud: 'rgba(40,48,78,.32)',
    ground: ['#2d2a38', '#110f18', '#c8a86b', '#7a5d32'], plat: ['#3d364a', '#e6c37a', 'rgba(255,215,110,.95)'],
    ambient: ['storm', 0.28, 70],
    plats: [[110, 525, 250], [920, 525, 250], [430, 455, 420], [190, 320, 220], [870, 320, 220], [520, 215, 240]],
  },
];
let PLATFORMS = [GROUND], level = LEVELS[0], levelIndex = 0, ambient = [];
function setLevel(index) {
  levelIndex = ((index % LEVELS.length) + LEVELS.length) % LEVELS.length;
  level = LEVELS[levelIndex]; GRAV = level.grav; ambient = [];
  PLATFORMS = [GROUND, ...level.plats.map(([x, y, w]) => ({ x, y, w, h: 14 }))];
}
setLevel(0);

// 关卡氛围粒子：落叶 / 花瓣 / 雪 / 流星 / 风沙 / 火星
function spawnAmbient(kind) {
  const base = { kind, t: 0, phase: rand(0, 6), life: 3000 };
  if (kind === 'leaf') return { ...base, x: rand(0, W), y: -10, vx: rand(-0.6, 0.2), vy: rand(0.8, 1.6), sway: 1.2, size: rand(5, 8), color: pick(['#7ccf6a', '#c8e06b', '#e8a33d', '#4fa648']) };
  if (kind === 'petal') return { ...base, x: rand(-60, W), y: -10, vx: rand(0.4, 1.2), vy: rand(0.6, 1.2), sway: 0.8, size: rand(3, 5), color: pick(['#ffb7d5', '#ffffff', '#ffd6e8']) };
  if (kind === 'snow') return { ...base, x: rand(0, W + 120), y: -10, vx: rand(-0.9, -0.2), vy: rand(1, 2.4), sway: 0.5, size: rand(1.5, 4), color: '#ffffff' };
  if (kind === 'meteor') return { ...base, x: rand(300, W + 300), y: rand(-20, 180), vx: rand(-13, -9), vy: rand(4, 6), sway: 0, size: 2, color: '#ffffff', life: 70 };
  if (kind === 'sand') return { ...base, x: -20, y: rand(360, GROUND_Y), vx: rand(5, 9), vy: rand(-0.2, 0.3), sway: 0.3, size: rand(1, 2.2), color: 'rgba(255,235,190,.7)' };
  if (kind === 'rain') return { ...base, x: rand(-40, W + 180), y: -20, vx: rand(-3.5, -2.2), vy: rand(13, 18), sway: 0, size: rand(1.1, 2), color: pick(['rgba(120,245,255,.55)', 'rgba(255,120,220,.45)', 'rgba(210,240,255,.55)']), life: 90 };
  if (kind === 'storm') return { ...base, x: rand(-40, W + 120), y: rand(-20, GROUND_Y - 40), vx: rand(-4.5, -2), vy: rand(1.2, 3.2), sway: 0.7, size: rand(1.6, 3.4), color: pick(['rgba(170,215,255,.75)', 'rgba(255,220,130,.85)', 'rgba(210,235,255,.6)']), life: 160 };
  return { ...base, x: rand(0, W), y: GROUND_Y, vx: rand(-0.4, 0.4), vy: rand(-2.4, -1), sway: 0.6, size: rand(1.5, 3.5), color: pick(['#ffb347', '#ff6b35', '#ffe08a']), life: rand(120, 260) };
}
function updateAmbient() {
  const [kind, rate, max] = level.ambient;
  if (ambient.length < max && Math.random() < rate) ambient.push(spawnAmbient(kind));
  for (const p of ambient) { p.t++; p.x += p.vx + Math.sin(p.t * 0.05 + p.phase) * p.sway; p.y += p.vy; p.life--; }
  ambient = ambient.filter(p => p.life > 0 && p.y < H + 20 && p.y > -60 && p.x > -80 && p.x < W + 320);
}

/* ================= 武器 ================= */
const WEAPONS = {
  fist:    { name: 'Fist',           type: 'melee',   dmg: 7,  range: 80, cd: 24, knock: 9,  anim: 20, hit: 6 },
  sword:   { name: 'Laser Sword',    type: 'melee',   dmg: 16, range: 88, cd: 24, knock: 10, anim: 14, hit: 5,  uses: 16, color: '#7ff' },
  hammer:  { name: 'Thunder Hammer', type: 'melee',   dmg: 28, range: 84, cd: 46, knock: 21, anim: 24, hit: 12, uses: 8,  color: '#ffd66b' },
  pistol:  { name: 'Pistol',         type: 'gun',     dmg: 8,  cd: 14, speed: 19, ammo: 14, spread: 0.03, count: 1, knock: 4, recoil: 1 },
  shotgun: { name: 'Shotgun',        type: 'gun',     dmg: 6,  cd: 42, speed: 17, ammo: 6,  spread: 0.22, count: 6, knock: 5, recoil: 6 },
  rocket:  { name: 'Rocket',         type: 'rocket',  dmg: 34, cd: 65, speed: 9,  ammo: 3,  knock: 22, radius: 120, recoil: 7 },
  grenade: { name: 'Grenade',        type: 'grenade', dmg: 30, cd: 40, ammo: 4,  knock: 18, radius: 110 },
};
const GIFT_TABLE = [['sword', 18], ['hammer', 11], ['pistol', 18], ['shotgun', 14], ['rocket', 8], ['grenade', 12], ['medkit', 9]];
function rollGift() {
  let r = Math.random() * GIFT_TABLE.reduce((s, g) => s + g[1], 0);
  for (const [g, w] of GIFT_TABLE) if ((r -= w) < 0) return g;
  return 'pistol';
}

/* ================= 输入 ================= */
const keys = new Set(), pressed = new Set();
const BLOCK = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'Slash'];
addEventListener('keydown', e => {
  initAudio();
  if (!keys.has(e.code)) pressed.add(e.code);
  keys.add(e.code);
  if (BLOCK.includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => {
  keys.clear(); pressed.clear();
  if (state !== 'menu') paused = true;
});
const CONTROLS = [
  { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], attack: ['KeyF', 'KeyJ'] },
  { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], attack: ['Enter', 'NumpadEnter', 'Slash', 'Numpad0'] },
];
const any = (arr, set) => arr.some(k => set.has(k));
const EMPTY = { left: false, right: false, jump: false, down: false, attack: false, face: 0 };
function humanInput(idxs) {
  const inp = { ...EMPTY };
  for (const i of idxs) {
    const c = CONTROLS[i];
    inp.left ||= any(c.left, keys); inp.right ||= any(c.right, keys);
    inp.jump ||= any(c.up, pressed); inp.down ||= any(c.down, keys);
    inp.attack ||= any(c.attack, keys);
  }
  return inp;
}

/* ================= 音效 ================= */
let actx = null;
function initAudio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } }
  if (actx && actx.state === 'suspended') actx.resume();
}
// 语音播报：用浏览器自带的 Web Speech，英文声音；不支持就静默跳过
function say(str) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(str);
    u.lang = 'en-US'; u.rate = 0.95; u.pitch = 1.15; u.volume = 1;
    const voice = synth.getVoices().find(v => /^en[-_]/i.test(v.lang));
    if (voice) u.voice = voice;
    synth.speak(u);
  } catch (e) { }
}
function tone(f, d, type = 'square', v = 0.06, f2 = null) {
  if (!actx) return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d);
}
function noise(d, v = 0.2, lp = 1000) {
  if (!actx) return;
  const len = Math.floor(actx.sampleRate * d), buf = actx.createBuffer(1, len, actx.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  src.buffer = buf; f.type = 'lowpass'; f.frequency.value = lp; g.gain.value = v;
  src.connect(f).connect(g).connect(actx.destination); src.start();
}
const SFX = {
  jump: () => tone(300, 0.12, 'square', 0.03, 600),
  swing: () => noise(0.12, 0.08, 3000),
  hit: () => { tone(180, 0.12, 'sawtooth', 0.06, 60); noise(0.1, 0.2, 2000); },
  shoot: () => { noise(0.1, 0.16, 4000); tone(800, 0.06, 'square', 0.03, 200); },
  boom: () => { noise(0.7, 0.5, 600); tone(120, 0.5, 'sine', 0.25, 30); },
  pickup: () => { tone(523, 0.08, 'square', 0.05); setTimeout(() => tone(784, 0.14, 'square', 0.05), 80); },
  ko: () => tone(420, 0.8, 'sawtooth', 0.09, 40),
  beep: () => tone(660, 0.12, 'square', 0.05),
  go: () => tone(990, 0.35, 'square', 0.06),
  premium: () => { tone(880, 0.15, 'triangle', 0.07); setTimeout(() => tone(1320, 0.3, 'triangle', 0.07), 120); },
  doot: step => tone(330 * Math.pow(2, step / 5), 0.22, 'square', 0.08),
  shrunk: () => tone(262, 0.35, 'square', 0.06, 110),
  power: () => [392, 523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'square', 0.06), i * 70)),
};

/* ================= 特效 ================= */
let particles = [], floaters = [];
function floatText(x, y, str, color, size = 22) { floaters.push({ x, y, str, color, size, life: 60 }); }
function dust(x, y, n = 6) {
  for (let i = 0; i < n; i++) particles.push({ x: x + rand(-10, 10), y, vx: rand(-2.5, 2.5), vy: rand(-2, -0.3), life: rand(15, 30), max: 30, color: 'rgba(220,210,190,.8)', size: rand(2, 5), g: 0.05 });
}
function spark(x, y, color, dir = 0, n = 6) {
  for (let i = 0; i < n; i++) particles.push({ x, y, vx: rand(1, 6) * (dir || pick([-1, 1])), vy: rand(-3, 3), life: rand(8, 16), max: 16, color, type: 'spark', g: 0.1 });
}
function confetti(x, y) {
  for (let i = 0; i < 30; i++) particles.push({ x, y, vx: rand(-5, 5), vy: rand(-8, -2), life: rand(30, 60), max: 60, color: pick(['#ff4d6d', '#ffd23f', '#4dd97a', '#3fa9ff', '#b06bff']), type: 'confetti', g: 0.25 });
}

function getPunchPose(player) {
  const active = player.weapon === 'fist' && player.animType === 'melee' && player.anim > 0 && !player.dead;
  const elapsed = active ? player.animMax - player.anim : 0;
  const contactFrame = WEAPONS.fist.hit;
  const windupEnd = contactFrame - 3, holdEnd = contactFrame + 3;
  let extension = 0;
  if (active && elapsed >= windupEnd) {
    extension = elapsed <= contactFrame ? easeOut((elapsed - windupEnd) / 3)
      : elapsed <= holdEnd ? 1
      : 1 - easeOut(clamp((elapsed - holdEnd) / (player.animMax - holdEnd), 0, 1));
  }
  const windup = active && elapsed < windupEnd ? elapsed / windupEnd
    : active && elapsed < contactFrame ? 1 - extension : 0;
  const reaction = player.dead ? 0 : player.hurt / 16;
  const shoulderX = clamp(player.vx * player.facing * 0.7, -4, 7) + extension * 12 - windup * 5 + player.hurtDir * player.facing * reaction * 20;
  const shoulderY = -68 + reaction * 4;
  const elbowX = shoulderX + lerp(9 - windup * 28, 28, extension);
  const elbowY = shoulderY + lerp(18 - windup * 5, -3, extension);
  const handX = shoulderX + lerp(24 - windup * 30, 60, extension);
  const handY = shoulderY + lerp(-7 - windup * 2, -4, extension);
  return { active, elapsed, extension, shoulderX, shoulderY, elbowX, elbowY, handX, handY };
}

function impactBurst(x, y, color, strength = 1) {
  particles.push({ x, y, vx: 0, vy: 0, life: 14, max: 14, type: 'impact', color, size: 28 * strength, angle: rand(-0.25, 0.25) });
  particles.push({ x, y, vx: 0, vy: 0, life: 14, max: 14, type: 'ring', color: '#fff4c4', r: 4, rmax: 44 * strength });
}

/* ================= 玩家 ================= */
class Player {
  constructor(idx, name, color) { this.idx = idx; this.name = name; this.color = color; this.wins = 0; this.winPop = 0; this.ai = null; }
  reset(x, facing) {
    Object.assign(this, {
      x, y: GROUND_Y, vx: 0, vy: 0, facing, onGround: true, plat: PLATFORMS[0], jumps: 0, coyote: 0, dropT: 0,
      hp: 100, dispHp: 100, weapon: 'fist', ammo: 0, broken: false, cd: 0, anim: 0, animMax: 1, animType: '',
      hitT: 0, pendW: null, hurt: 0, hurtDir: 0, stun: 0, dead: false, deathRot: 0, walk: 0,
      giant: false, giantT: 0, scale: 1, growT: 0, shrinkT: 0, powerHits: 0, powerId: 0,
    });
  }
  get top() { return this.y - 92 * this.scale; }
  setWeapon(id) { this.weapon = id; const w = WEAPONS[id]; this.ammo = w.ammo || w.uses || 0; this.broken = false; this.cd = Math.min(this.cd, 8); }
  useAmmo() { if (this.weapon !== 'fist' && --this.ammo <= 0) this.broken = true; }
  // 贴到场地边缘时自动转身面向中线，不会对着墙出招；挥砍中途不转，等这一下打完
  turnAtEdge() {
    if (this.dead || (this.anim > 0 && this.animType === 'melee')) return;
    const reach = 16 * this.scale + EDGE_TURN;
    if (this.x <= reach) this.facing = 1; else if (this.x >= W - reach) this.facing = -1;
  }

  update(inp) {
    if (this.cd > 0) this.cd--;
    if (this.anim > 0) this.anim--;
    if (this.hurt > 0) this.hurt--;
    if (this.stun > 0) this.stun--;
    if (this.winPop > 0) this.winPop--;
    if (this.broken && this.anim <= 0) { this.broken = false; this.weapon = 'fist'; floatText(this.x, this.top - 18, 'Out of ammo', '#ccc', 18); }
    if (this.hitT > 0) this.hitT--;
    this.dispHp += (this.hp - this.dispHp) * 0.06;
    // 巨大化的三个阶段：嘟嘟嘟变大 → 维持 GIANT_TIME → 嘟嘟嘟变回原样（开始变小时攻击加成就结束）
    if (!this.dead) {
      if (this.growT > 0) { this.resizeStep(this.growT, 1, GIANT_SCALE); if (--this.growT === 0) this.growDone(); }
      else if (this.giant && --this.giantT <= 0) { this.giant = false; this.shrinkT = GROW_TIME; }
      if (this.shrinkT > 0) { this.resizeStep(this.shrinkT, GIANT_SCALE, 1); if (--this.shrinkT === 0) this.shrinkDone(); }
    }
    if (this.giant && !this.dead && frame % 5 === 0) particles.push({ x: this.x + rand(-26, 26) * this.scale, y: this.y - rand(0, 95) * this.scale, vx: 0, vy: -0.8, life: 26, max: 26, color: pick(['#fff6a8', '#ffd700']), size: rand(4, 8), type: 'star' });

    const ctrl = !this.dead && this.stun <= 0;
    const swinging = this.anim > 0 && this.animType === 'melee';
    const dir = ctrl ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
    const max = this.weapon === 'hammer' ? 5.2 : 6.3, acc = this.onGround ? level.grip : 0.75;
    if (dir) {
      if (!swinging) this.facing = dir;
      if (this.vx * dir < max) this.vx = Math.min(max, this.vx * dir + acc) * dir; else this.vx *= 0.94;
    } else this.vx *= this.onGround ? level.slip : 0.97;
    if (ctrl && inp.face && !swinging) this.facing = inp.face;
    this.turnAtEdge();

    if (this.onGround) this.coyote = 6; else if (this.coyote > 0) this.coyote--;
    if (ctrl && inp.jump) {
      if (this.coyote > 0 && this.jumps === 0) { this.vy = -14.5; this.jumps = 1; this.coyote = 0; dust(this.x, this.y, 6); SFX.jump(); }
      else if (this.jumps < 2) { this.vy = -12.5; this.jumps = 2; dust(this.x, this.y, 8); SFX.jump(); }
    }
    if (ctrl && inp.down && this.onGround && this.plat && !this.plat.solid) this.dropT = 12;
    if (ctrl && inp.attack && this.cd <= 0) this.attack();

    // 物理
    this.vy = Math.min(this.vy + GRAV, 18);
    const py = this.y;
    this.x += this.vx; this.y += this.vy;
    const half = 16 * this.scale;
    if (this.x < half) { this.x = half; this.vx = Math.abs(this.vx) * 0.3; }
    if (this.x > W - half) { this.x = W - half; this.vx = -Math.abs(this.vx) * 0.3; }
    this.turnAtEdge();
    const was = this.onGround;
    this.onGround = false;
    if (this.dropT > 0) this.dropT--;
    if (this.vy >= 0) for (const p of PLATFORMS) {
      if (!p.solid && this.dropT > 0) continue;
      if (this.x > p.x - 6 && this.x < p.x + p.w + 6 && py <= p.y && this.y >= p.y) {
        if (!was && this.vy > 9) dust(this.x, p.y, 8);
        this.y = p.y; this.vy = 0; this.onGround = true; this.plat = p; this.jumps = 0;
        break;
      }
    }
    if (this.onGround && Math.abs(this.vx) > 0.6) this.walk += Math.abs(this.vx) * 0.07;
    if (this.dead) this.deathRot = Math.min(Math.PI / 2, this.deathRot + 0.1);
  }

  attack() {
    const w = WEAPONS[this.weapon], f = this.facing, s = this.scale;
    const hx = this.x + f * 38 * s, hy = this.y - 70 * s;
    // 巨人的每次攻击带一个编号：同一次攻击的多颗弹丸只算「一下」
    const power = this.giant && w.type !== 'melee' ? ++attackSeq : 0, pad = (s - 1) * 40;
    this.cd = w.cd;
    if (w.type === 'melee') {
      this.anim = this.animMax = w.anim; this.animType = 'melee'; this.hitT = w.hit; this.pendW = w;
      if (this.weapon !== 'fist') SFX.swing();
      this.useAmmo();
    } else if (w.type === 'gun') {
      for (let i = 0; i < w.count; i++) {
        const a = rand(-w.spread, w.spread), sp = w.speed * rand(0.9, 1.1);
        projectiles.push({ type: 'bullet', x: hx, y: hy, originX: this.x, vx: Math.cos(a) * sp * f, vy: Math.sin(a) * sp, owner: this, dmg: w.dmg, knock: w.knock, life: 80, power, pad });
      }
      spark(hx + f * 8, hy, '#ffd36b', f, 8);
      this.vx -= f * w.recoil; this.anim = this.animMax = 8; this.animType = 'gun';
      SFX.shoot(); this.useAmmo();
    } else if (w.type === 'rocket') {
      projectiles.push({ type: 'rocket', x: hx + f * 10, y: hy, originX: this.x, vx: f * w.speed, vy: 0, owner: this, w, life: 200, power, pad });
      this.vx -= f * w.recoil; this.anim = this.animMax = 12; this.animType = 'gun';
      SFX.shoot(); this.useAmmo();
    } else {
      projectiles.push({ type: 'grenade', x: this.x + f * 12 * s, y: this.y - 84 * s, vx: f * 10.5 + this.vx * 0.4, vy: -9, owner: this, w, timer: 85, rot: 0, power });
      this.anim = this.animMax = 16; this.animType = 'throw';
      SFX.swing(); this.useAmmo();
    }
  }

  meleeHit() {
    const weapon = this.pendW, opponent = this.opp;
    if (this.dead || !weapon || state !== 'fight') return;
    const isPunch = weapon === WEAPONS.fist;
    if (isPunch) SFX.swing();
    if (weapon === WEAPONS.hammer && this.onGround) { shake = Math.min(25, shake + 6); dust(this.x + this.facing * 70, this.y, 12); }
    if (opponent.dead) return;
    const s = this.scale, os = opponent.scale, pad = (s - 1) * 40;
    let contactX = opponent.x - this.facing * 12 * os, contactY = opponent.y - 55 * os;
    if (isPunch) {
      const pose = getPunchPose(this);
      contactY = this.y + pose.handY * s;
      const startX = this.x + this.facing * pose.shoulderX * s;
      const endX = this.x + this.facing * (pose.handX + 8) * s;
      const contact = sweptBody(opponent, startX, contactY, endX, contactY, pad);
      if (contact === null) return;
      contactX = lerp(startX, endX, contact);
      if (pad > 0) contactY = clamp(contactY, opponent.top + 8, opponent.y - 8);
    } else {
      const distanceX = opponent.x - this.x, distanceY = opponent.y - this.y;
      if (Math.abs(distanceY) >= 80 * Math.max(s, os) || distanceX * this.facing <= -18 * s || Math.abs(distanceX) >= weapon.range * s + 16 * os) return;
    }
    opponent.damage(weapon.dmg, this.facing * weapon.knock, -(weapon.knock * 0.45 + 3), this.giant ? ++attackSeq : 0);
    spark(contactX, contactY, weapon.color || this.color, this.facing, 14);
    impactBurst(contactX, contactY, weapon.color || this.color, (weapon === WEAPONS.hammer ? 1.5 : 1) * s);
    if (isPunch) {
      freeze = Math.max(freeze, 5);
      floaters.push({ x: contactX + this.facing * 22, y: contactY - 26, str: 'POW!', color: '#fff4b0', size: 26, life: 26 });
    }
  }

  // power：巨人攻击的编号。第一下至少打掉半管血，第二下必定 KO
  damage(d, kx, ky, power = 0) {
    if (this.dead || state !== 'fight') return;
    const heavy = power !== 0 && power !== this.powerId;
    if (heavy) {
      this.powerId = power; this.powerHits++;
      d = this.powerHits >= 2 ? Math.max(d, this.hp) : Math.max(d, POWER_FIRST_HIT);
      kx *= 1.3; ky *= 1.2;
    }
    this.hp -= d;
    this.vx = this.vx * 0.3 + kx; this.vy = Math.min(this.vy, ky);
    this.hurt = 16; this.hurtDir = Math.sign(kx);
    this.stun = Math.min(22, 5 + d * 0.6); this.hitT = 0; this.pendW = null;
    if (this.animType === 'melee') this.anim = 0;
    for (let i = 0; i < 8 + d / 2; i++) particles.push({ x: this.x, y: this.y - 50, vx: rand(-4, 4) + kx * 0.3, vy: rand(-6, 1), life: rand(20, 40), max: 40, color: this.color, size: rand(2, 4), g: 0.3 });
    if (heavy) {
      floatText(this.x, this.top - 12, 'CRUSH -' + d, '#ffd700', 40);
      particles.push({ x: this.x, y: this.y - 50 * this.scale, vx: 0, vy: 0, r: 8, rmax: 110, life: 18, max: 18, color: '#ffe066', type: 'ring' });
    } else floatText(this.x + rand(-12, 12), this.top - 8, '-' + d, d >= 20 ? '#ff5a5a' : '#fff', d >= 20 ? 34 : 24);
    shake = Math.min(22, shake + 3 + d * 0.35);
    freeze = Math.max(freeze, heavy ? 9 : Math.min(7, 2 + Math.floor(d / 6)));
    SFX.hit();
    if (this.hp <= 0) {
      this.hp = 0; this.dead = true; this.vy = -9; this.vx = kx * 1.3;
      for (let i = 0; i < 40; i++) particles.push({ x: this.x, y: this.y - 50, vx: rand(-8, 8), vy: rand(-10, 2), life: rand(30, 60), max: 60, color: this.color, size: rand(2, 5), g: 0.3 });
      SFX.ko(); flash = 8;
    }
  }

  pickup(g) {
    confetti(g.x, g.y - 16); SFX.pickup();
    if (g.content === 'giant') this.becomeGiant();
    else if (g.content === 'medkit') { this.hp = Math.min(100, this.hp + 40); floatText(this.x, this.top - 23, '+40 HP', '#7f7', 26); }
    else { this.setWeapon(g.content); floatText(this.x, this.top - 23, 'Got ' + WEAPONS[g.content].name + '!', this.color, 24); }
  }

  becomeGiant() {
    this.giant = true; this.giantT = GIANT_TIME; this.growT = GROW_TIME; this.shrinkT = 0;
    flash = Math.max(flash, 3);
  }
  // 变大和变小共用：把 GROW_TIME 平分成 GROW_STEPS 下，每一下先冲过头再回到这一级
  resizeStep(remaining, fromScale, toScale) {
    const elapsed = GROW_TIME - remaining, stepLen = GROW_TIME / GROW_STEPS;
    const stepIndex = Math.floor(elapsed / stepLen), local = (elapsed % stepLen) / stepLen;
    const from = lerp(fromScale, toScale, stepIndex / GROW_STEPS), to = lerp(fromScale, toScale, (stepIndex + 1) / GROW_STEPS);
    const over = to + Math.sign(toScale - fromScale) * 0.12;
    if (elapsed % stepLen === 0) this.resizePulse(stepIndex, toScale > fromScale);
    this.scale = local < 0.2 ? lerp(from, over, easeOut(local / 0.2)) : lerp(over, to, easeOut((local - 0.2) / 0.8));
  }
  // 每一下「嘟」：变大时音调逐级升高、金色光环向外扩；变小时音调逐级降低、蓝白光环向内收
  resizePulse(stepIndex, growing) {
    const pitch = growing ? stepIndex : GROW_STEPS - 1 - stepIndex, centerY = this.y - 46 * this.scale;
    SFX.doot(pitch); shake = Math.min(20, shake + (growing ? 4 : 2));
    particles.push(growing
      ? { x: this.x, y: centerY, vx: 0, vy: 0, r: 12, rmax: 80 + pitch * 20, life: 18, max: 18, color: '#ffe066', type: 'ring' }
      : { x: this.x, y: centerY, vx: 0, vy: 0, r: 80 + pitch * 20, rmax: 10, life: 18, max: 18, color: '#bfe3ff', type: 'ring' });
    for (let i = 0; i < 6; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(2, 5);
      particles.push({ x: this.x, y: centerY, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: rand(20, 34), max: 34, color: pick(growing ? ['#fff6a8', '#ffd700', '#ffffff'] : ['#bfe3ff', '#e8f4ff', '#ffffff']), size: rand(5, 9), type: 'star', drag: 0.94 });
    }
    floaters.push({ x: this.x + (stepIndex % 2 ? 34 : -34), y: this.top - 14, str: 'BOOP!', color: growing ? '#ffe066' : '#bfe3ff', size: 24 + pitch * 4, life: 30 });
  }
  shrinkDone() {
    this.scale = 1;
    SFX.shrunk(); dust(this.x, this.y, 10);
    floaters.push({ x: this.x, y: this.top - 30, str: 'Back to normal', color: '#bfe3ff', size: 24, life: 70 });
  }
  growDone() {
    this.scale = GIANT_SCALE;
    SFX.power(); shake = Math.min(25, shake + 12); flash = Math.max(flash, 6); freeze = Math.max(freeze, 6);
    for (let i = 0; i < 2; i++) particles.push({ x: this.x, y: this.y - 70, vx: 0, vy: 0, r: 10, rmax: 150 + i * 80, life: 26 + i * 10, max: 26 + i * 10, color: '#ffe066', type: 'ring' });
    for (let i = 0; i < 26; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(2, 8);
      particles.push({ x: this.x, y: this.y - 70, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: rand(30, 55), max: 55, color: pick(['#fff6a8', '#ffd700', '#ffffff']), size: rand(6, 12), type: 'star', drag: 0.94 });
    }
    floaters.push({ x: this.x, y: this.top - 40, str: 'GIANT! Power surge!', color: '#ffe066', size: 34, life: 90 });
  }
}

/* ================= 礼物 ================= */
class Gift {
  // premium：每局一个的高级礼物，更大、发光、不会消失，吃到后巨大化
  constructor(premium = false) {
    this.premium = premium; this.k = premium ? 1.6 : 1; this.half = 17 * this.k; this.h = 32 * this.k;
    this.x = premium ? rand(W * 0.3, W * 0.7) : rand(60, W - 60); this.y = -40; this.vy = 0;
    this.content = premium ? 'giant' : rollGift();
    this.landed = false; this.life = 900; this.sway = rand(0, 6);
    this.color = premium ? '#ffc61a' : pick(['#ff4d6d', '#4dd97a', '#b06bff', '#ff9f1c']);
  }
  update() {
    if (this.premium && Math.random() < 0.35) particles.push({ x: this.x + rand(-34, 34), y: this.y - rand(-6, 64), vx: rand(-0.4, 0.4), vy: rand(-1, -0.2), life: 28, max: 28, color: pick(['#fff6a8', '#ffd700', '#ffffff']), size: rand(4, 9), type: 'star' });
    if (this.landed) {
      if (!this.premium) { if (--this.life <= 0) this.dead = true; if (Math.random() < 0.05) particles.push({ x: this.x + rand(-18, 18), y: this.y - rand(0, 36), vx: 0, vy: -0.6, life: 30, max: 30, color: '#fff6a8', size: 2 }); }
      return;
    }
    this.sway += 0.05;
    this.vy = Math.min(this.vy + 0.05, this.premium ? 2.4 : 1.8);
    const py = this.y;
    this.y += this.vy; this.x = clamp(this.x + Math.sin(this.sway) * 0.6, 30, W - 30);
    for (const p of PLATFORMS) if (this.x > p.x && this.x < p.x + p.w && py <= p.y && this.y >= p.y) { this.y = p.y; this.landed = true; dust(this.x, p.y, 6); break; }
  }
}

/* ================= 游戏状态 ================= */
const P1 = new Player(0, 'Yellow', '#ffd23f'), P2 = new Player(1, 'Blue', '#3fa9ff');
P1.opp = P2; P2.opp = P1;
const players = [P1, P2];
let gifts = [], projectiles = [];
let state = 'menu', mode = 2, stateT = 0, round = 1, winner = null, paused = false;
let shake = 0, freeze = 0, slow = 0, flash = 0, bannerT = 0, giftTimer = 90, frame = 0;
let giftCount = 0, premiumAt = 0, attackSeq = 0, fadeT = 0;

try { const s = JSON.parse(localStorage.getItem('stickfight_wins') || '[0,0]'); P1.wins = s[0] | 0; P2.wins = s[1] | 0; } catch (e) { }
const saveWins = () => { try { localStorage.setItem('stickfight_wins', JSON.stringify([P1.wins, P2.wins])); } catch (e) { } };

function resetField() {
  P1.reset(260, 1); P2.reset(W - 260, -1);
  gifts = []; projectiles = []; particles = []; floaters = [];
  shake = freeze = slow = flash = bannerT = 0;
}
// 每局一个关卡：KO 后 round+1，关卡跟着轮换
function newRound() {
  setLevel(round - 1); resetField();
  // 高级礼物不单独投放：本局第 2 或第 3 个掉下来的礼物就是它
  giftTimer = 90; giftCount = 0; premiumAt = 2 + (Math.random() * 2 | 0); fadeT = 24;
  state = 'countdown'; stateT = 180; winner = null; SFX.beep();
}
function startGame(m) {
  mode = m;
  P2.ai = m === 1 ? { jumpCd: 0 } : null;
  P2.name = m === 1 ? 'Blue (CPU)' : 'Blue';
  round = 1; paused = false; newRound();
}
function toMenu() { state = 'menu'; paused = false; resetField(); try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) { } }
resetField();

/* ================= AI ================= */
function aiInput(p, o) {
  const a = p.ai, inp = { ...EMPTY }, w = WEAPONS[p.weapon], reach = (w.range || 0) * p.scale;
  if (a.jumpCd > 0) a.jumpCd--;
  let tx = o.x, ty = o.y, moveDir = 0, gift = gifts.find(g => g.premium) || null;
  const fd = Math.sign(o.x - p.x) || 1;

  if (!gift && (p.weapon === 'fist' || p.ammo <= 1)) {
    let bd = 1e9;
    for (const g of gifts) {
      if (!g.landed && g.y < 150) continue;
      const d = Math.abs(g.x - p.x) + Math.abs(g.y - p.y) * 1.5;
      if (d < bd) { bd = d; gift = g; }
    }
  }
  if (gift) {
    tx = gift.x; ty = gift.y;
    // 礼物太高、一口气跳不到：先去最顺路的垫脚平台（空中沿用起跳时的高度，避免半路改主意）
    if (p.onGround) a.baseY = p.y;
    const baseY = a.baseY ?? p.y, jumpReach = 147 / GRAV;
    if (baseY - ty - 60 > jumpReach) {
      let bestCost = 1e9, step = null;
      for (const plat of PLATFORMS) {
        if (plat.y > baseY - 20 || baseY - plat.y > jumpReach || plat.y < ty) continue;
        const stepX = clamp(tx, plat.x + 24, plat.x + plat.w - 24);
        const cost = Math.abs(stepX - tx) + Math.abs(stepX - p.x) * 0.3 + (plat.y - ty) * 0.5;
        if (cost < bestCost) { bestCost = cost; step = [stepX, plat.y]; }
      }
      if (step) [tx, ty] = step;
    }
    if (Math.abs(tx - p.x) > 10) moveDir = Math.sign(tx - p.x);
    if (Math.abs(o.x - p.x) < reach + 5 && Math.abs(o.y - p.y) < 60 && Math.random() < 0.2) { inp.face = fd; inp.attack = true; }
  } else if (!o.dead) {
    const adx = Math.abs(o.x - p.x), ady = Math.abs(o.y - p.y);
    if (w.type === 'melee') {
      if (adx > reach * 0.75) moveDir = fd;
      if (adx < reach + 5 && ady < 60) { inp.face = fd; if (Math.random() < 0.25) inp.attack = true; }
    } else {
      const ideal = w.type === 'grenade' ? 260 : 340;
      if (adx < ideal - 90) moveDir = -fd; else if (adx > ideal + 150) moveDir = fd;
      if (ady < 45 || (w.type === 'grenade' && adx < 420)) { inp.face = fd; if (Math.random() < 0.2) inp.attack = true; }
    }
  }
  // 被逼到墙角：翻越对手
  if ((p.x < 50 && moveDir < 0) || (p.x > W - 50 && moveDir > 0)) { moveDir = -moveDir; if (p.onGround && a.jumpCd <= 0) { inp.jump = true; a.jumpCd = 30; } }
  // 上下平台导航
  if (p.onGround) {
    if (ty < p.y - 50 && a.jumpCd <= 0) { inp.jump = true; a.jumpCd = 30; }
    else if (ty > p.y + 50 && p.plat && !p.plat.solid) inp.down = true;
  } else if (p.vy > 1 && ty < p.y - 40 && p.jumps < 2) inp.jump = true;
  // 躲子弹
  for (const b of projectiles) {
    if (b.owner === p || b.type === 'grenade') continue;
    if (Math.sign(p.x - b.x) === Math.sign(b.vx) && Math.abs(p.x - b.x) < 220 && Math.abs(b.y - (p.y - 50)) < 50 && p.onGround && a.jumpCd <= 0 && Math.random() < 0.08) { inp.jump = true; a.jumpCd = 25; }
  }
  if (moveDir < 0) inp.left = true;
  if (moveDir > 0) inp.right = true;
  return inp;
}

/* ================= 弹道 & 爆炸 ================= */
const hitBody = (p, x, y) => x > p.x - 16 * p.scale && x < p.x + 16 * p.scale && y > p.top && y < p.y;
// pad：巨人的拳头和子弹更粗，判定盒相应放宽
function sweptBody(player, startX, startY, endX, endY, pad = 0) {
  let entry = 0, exit = 1;
  const half = 16 * player.scale + pad;
  const axes = [
    [startX, endX - startX, player.x - half, player.x + half],
    [startY, endY - startY, player.top - pad, player.y],
  ];
  for (const [start, delta, minimum, maximum] of axes) {
    if (Math.abs(delta) < 0.0001) {
      if (start < minimum || start > maximum) return null;
    } else {
      const first = (minimum - start) / delta, last = (maximum - start) / delta;
      entry = Math.max(entry, Math.min(first, last));
      exit = Math.min(exit, Math.max(first, last));
      if (entry > exit) return null;
    }
  }
  return entry;
}
function explode(x, y, w, owner, power = 0) {
  SFX.boom(); shake = Math.min(30, shake + 16); flash = Math.max(flash, 5);
  for (let i = 0; i < 40; i++) { const a = rand(0, Math.PI * 2), s = rand(2, 9); particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(18, 34), max: 34, color: pick(['#fff3b0', '#ffb347', '#ff6b35', '#d7263d']), size: rand(4, 9), g: 0.05, drag: 0.92 }); }
  for (let i = 0; i < 12; i++) particles.push({ x: x + rand(-20, 20), y: y + rand(-20, 20), vx: rand(-1, 1), vy: rand(-2, 0), life: 50, max: 50, color: 'rgba(90,90,100,.6)', size: rand(8, 14), type: 'smoke' });
  particles.push({ x, y, vx: 0, vy: 0, r: 10, max: 20, life: 20, rmax: w.radius, color: '#ffe9a8', type: 'ring' });
  for (const p of players) {
    const dx = p.x - x, dy = (p.y - 45 * p.scale) - y, d = Math.hypot(dx, dy);
    if (d < w.radius) {
      const f = 1 - d / w.radius;
      let dmg = Math.round(w.dmg * (0.4 + 0.6 * f));
      if (p === owner) dmg = Math.round(dmg * 0.5);
      const dir = Math.abs(dx) < 1 ? -p.facing : Math.sign(dx);
      p.damage(dmg, dir * w.knock * (0.5 + f * 0.5), -w.knock * 0.6 * (0.5 + f * 0.5), p === owner ? 0 : power);
    }
  }
}
function updateProjectiles() {
  for (const b of projectiles) {
    if (b.type === 'bullet') {
      const startX = b.originX ?? b.x, startY = b.y;
      b.originX = null;
      b.x += b.vx; b.y += b.vy;
      if (--b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y > GROUND_Y) b.dead = true;
      for (const player of players) {
        if (player === b.owner || player.dead) continue;
        const contact = sweptBody(player, startX, startY, b.x, b.y, b.pad);
        if (contact === null) continue;
        b.x = lerp(startX, b.x, contact); b.y = lerp(startY, b.y, contact);
        player.damage(b.dmg, Math.sign(b.vx) * b.knock, -2.5, b.power);
        spark(b.x, b.y, '#ffd36b', -Math.sign(b.vx), 5); b.dead = true; break;
      }
    } else if (b.type === 'rocket') {
      const startX = b.originX ?? b.x, startY = b.y;
      b.originX = null;
      b.vx = clamp(b.vx * 1.03, -20, 20); b.x += b.vx; b.y += b.vy;
      particles.push({ x: b.x - Math.sign(b.vx) * 14, y: b.y, vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), life: 30, max: 30, color: 'rgba(190,190,190,.5)', size: 4, type: 'smoke' });
      let hit = b.x < 0 || b.x > W || b.y >= GROUND_Y || --b.life <= 0;
      for (const player of players) {
        if (player === b.owner || player.dead) continue;
        const contact = sweptBody(player, startX, startY, b.x, b.y, b.pad);
        if (contact === null) continue;
        b.x = lerp(startX, b.x, contact); b.y = lerp(startY, b.y, contact);
        hit = true; break;
      }
      if (hit) { explode(b.x, b.y, b.w, b.owner, b.power); b.dead = true; }
    } else {
      const py = b.y;
      b.vy += 0.45 * GRAV / 0.7; b.x += b.vx; b.y += b.vy; b.rot += b.vx * 0.05;
      if (b.x < 8) { b.x = 8; b.vx = -b.vx * 0.6; }
      if (b.x > W - 8) { b.x = W - 8; b.vx = -b.vx * 0.6; }
      if (b.vy > 0) for (const p of PLATFORMS) {
        if (b.x > p.x && b.x < p.x + p.w && py + 6 <= p.y && b.y + 6 >= p.y) {
          b.y = p.y - 6; b.vy = -b.vy * 0.45; b.vx *= 0.75; if (Math.abs(b.vy) < 1.5) b.vy = 0; break;
        }
      }
      for (const p of players) if (p !== b.owner && !p.dead && hitBody(p, b.x, b.y)) b.timer = 0;
      if (--b.timer <= 0) { explode(b.x, b.y, b.w, b.owner, b.power); b.dead = true; }
    }
  }
  projectiles = projectiles.filter(b => !b.dead);
}
function updateParticles() {
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += p.g || 0; p.vx *= p.drag || 0.98; p.life--;
    if (p.type === 'ring') p.r += (p.rmax - p.r) * 0.25;
    if (p.type === 'smoke') p.size += 0.4;
  }
  particles = particles.filter(p => p.life > 0);
  if (particles.length > 900) particles.splice(0, particles.length - 900);
  for (const t of floaters) { t.y -= 0.9; t.life--; }
  floaters = floaters.filter(t => t.life > 0);
}

/* ================= 主更新 ================= */
function handleKeys() {
  if (state === 'menu') {
    if (pressed.has('Digit1') || pressed.has('Numpad1')) startGame(1);
    else if (pressed.has('Digit2') || pressed.has('Numpad2')) startGame(2);
    if (pressed.has('KeyR')) { P1.wins = P2.wins = 0; saveWins(); }
    return;
  }
  if (pressed.has('Escape')) paused = !paused;
  if (paused && pressed.has('KeyM')) toMenu();
}
function update() {
  if (state === 'countdown') {
    stateT--;
    if (stateT > 0 && stateT % 60 === 0) SFX.beep();
    if (stateT <= 0) { state = 'fight'; bannerT = 50; SFX.go(); }
  }
  if (bannerT > 0) bannerT--;
  const canAct = state === 'fight';
  const inputs = players.map(p => !canAct ? EMPTY : p.ai ? aiInput(p, p.opp) : humanInput(mode === 1 ? [0, 1] : [p.idx]));
  players.forEach((p, i) => p.update(inputs[i]));
  for (const player of players) {
    if (player.pendW && player.hitT === 0) {
      player.meleeHit(); player.pendW = null;
    }
  }

  for (const g of gifts) {
    g.update();
    if (state !== 'fight') continue;
    for (const p of players) {
      if (!p.dead && Math.abs(p.x - g.x) < 13 * p.scale + g.half && p.top < g.y && p.y > g.y - g.h - 2) { p.pickup(g); g.dead = true; break; }
    }
  }
  gifts = gifts.filter(g => !g.dead);
  updateProjectiles();
  updateParticles();

  if (state === 'fight') {
    if (--giftTimer <= 0) {
      giftTimer = rand(220, 400) | 0;
      if (++giftCount === premiumAt) {
        gifts.push(new Gift(true)); SFX.premium();
        floaters.push({ x: W / 2, y: 170, str: '★ SUPER GIFT INCOMING ★', color: '#ffe066', size: 36, life: 120 });
      } else if (gifts.filter(g => !g.premium).length < 3) gifts.push(new Gift());
    }
    if (P1.dead || P2.dead) {
      state = 'ko'; stateT = 220; slow = 50;
      for (const player of players) { player.hitT = 0; player.pendW = null; }
      if (P1.dead && P2.dead) winner = null;
      else { winner = P1.dead ? P2 : P1; winner.wins++; winner.winPop = 40; saveWins(); }
    }
  } else if (state === 'ko') {
    // KO 音效过后再播报谁赢了，和屏幕上的「XXX WIN!」同时出现
    if (stateT === 190) say(winner ? `${winner === P1 ? 'Yellow' : 'Blue'} wins!` : 'Double K.O.! Draw!');
    if (--stateT <= 0) { round++; newRound(); }
  }
}
function step() {
  frame++;
  handleKeys();
  pressed.delete('Escape'); pressed.delete('KeyM');
  if (flash > 0) flash--;
  if (fadeT > 0) fadeT--;
  shake *= 0.88;
  if (!paused) updateAmbient();
  if (state === 'menu' || paused) { updateParticles(); pressed.clear(); return; }
  if (freeze > 0) { freeze--; return; }
  if (slow > 0) { slow--; if (frame % 3) return; }
  update();
  pressed.clear();
}
