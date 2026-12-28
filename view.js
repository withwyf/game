// 火柴人大乱斗 · 画面层：用 Phaser 3 WebGL 把 core.js 的游戏状态画成鲜活的动态场景与战斗演出。
// 这里只读状态、不改任何战斗逻辑规则。World 场景画世界与特效，Hud 场景画界面与电影转场。
'use strict';
if (typeof Phaser === 'undefined') {
  document.getElementById('boot-error').style.display = 'flex';
  throw new Error('Phaser failed to load');
}

const STEP_MS = 1000 / 60, ADD = Phaser.BlendModes.ADD, INK = 0x10101e;
const MENU_BTNS = [
  { x: W / 2 - 310, y: 248, w: 290, h: 96, mode: 1, color: '#ffd23f', title: '1 Player', sub: 'vs CPU · press 1' },
  { x: W / 2 + 20, y: 248, w: 290, h: 96, mode: 2, color: '#3fa9ff', title: '2 Players', sub: 'Local versus · press 2' },
];
const STAGE_DUST_COL = {
  Forest: 0x8cc972, Meadow: 0x9be27a, Snowfield: 0xe6f6ff, Space: 0x6ff4ff,
  Desert: 0xf4c878, Volcano: 0xff8c3a, 'Neon City': 0x6ef6ff, 'Storm Temple': 0xd8c394,
};
// 画质特效档位（纯视觉开关，可按 V 或点界面按钮在 High / Low 间切换）
let fxHigh = true;
const HUD_EVENTS = { combo: [{ count: 0, timer: 0, pop: 0 }, { count: 0, timer: 0, pop: 0 }], panelShake: [0, 0] };
// 武器表现配置独立于 WEAPONS，绝不参与伤害、射程、冷却或碰撞。
const WEAPON_FX = {
  fist: { col: 0xffedb0, size: 30 }, sword: { col: 0x66ffff, size: 54 },
  hammer: { col: 0xffd66b, size: 62 }, pistol: { col: 0xffdf82, size: 22 },
  shotgun: { col: 0xff9966, size: 42 }, rocket: { col: 0xff783a, size: 52 },
  grenade: { col: 0xbaff80, size: 38 },
};
// 三式循环只是演出序列，不是连击判定或增伤系统。
const ATTACK_COLORS = {
  fist: [0xffedb0, 0x7ceaff, 0xffb0e8], sword: [0x66ffff, 0xc79aff, 0xffe38c],
  hammer: [0xffd66b, 0x8ddfff, 0xd7a3ff], pistol: [0xffdf82, 0xb8f3ff, 0xffb3cf],
  shotgun: [0xff9966, 0xffd88d, 0xe8b0ff], rocket: [0xff783a, 0xffc25a, 0xffa4d0],
  grenade: [0xbaff80, 0x82efdf, 0xffda86],
};
const attackColor = (key, variant = 0) => ATTACK_COLORS[key][variant % 3];
const makeAttackStyle = () => ({ counts: {}, key: null, variant: 0, serial: 0 });

/* ================= 单 Pass WebGL 战斗后处理 Shader ================= */
const BATTLE_FRAG = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uWaveCenter;
uniform vec3 uWaveParams;
uniform float uChroma;
uniform float uHeat;
uniform float uImpact;
uniform float uCinema;
varying vec2 outTexCoord;

void main() {
  vec2 uv = outTexCoord;
  float aspect = uResolution.x / uResolution.y;

  // 火山/沙漠热浪微扰（下半场更明显，幅度克制）
  if (uHeat > 0.0001) {
    float hMask = 1.0 - smoothstep(0.0, 0.55, uv.y);
    uv.x += sin(uv.y * 34.0 - uTime * 5.2) * uHeat * hMask;
    uv.y += cos(uv.x * 26.0 - uTime * 4.0) * uHeat * 0.45 * hMask;
  }

  // 打击/爆炸/巨化/KO 径向冲击波扭曲
  if (uWaveParams.y > 0.0001) {
    vec2 diff = uv - uWaveCenter;
    vec2 ad = vec2(diff.x * aspect, diff.y);
    float dist = length(ad);
    float band = abs(dist - uWaveParams.x);
    if (band < uWaveParams.z && dist > 0.0001) {
      float falloff = 1.0 - band / uWaveParams.z;
      float push = sin(falloff * 3.1415926) * uWaveParams.y;
      uv -= normalize(ad) * vec2(1.0 / aspect, 1.0) * push;
    }
  }

  // 打击瞬间径向色差
  vec4 col;
  if (uChroma > 0.0002) {
    vec2 dir = (uv - vec2(0.5)) * uChroma;
    float r = texture2D(uMainSampler, clamp(uv + dir, 0.001, 0.999)).r;
    float g = texture2D(uMainSampler, clamp(uv, 0.001, 0.999)).g;
    float b = texture2D(uMainSampler, clamp(uv - dir, 0.001, 0.999)).b;
    col = vec4(r, g, b, 1.0);
  } else {
    col = texture2D(uMainSampler, clamp(uv, 0.001, 0.999));
  }

  // KO / CRUSH 瞬间的动漫高反差冲击闪帧
  if (uImpact > 0.01) {
    float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
    vec3 crisp = vec3(smoothstep(0.24, 0.72, lum));
    col.rgb = mix(col.rgb, mix(crisp, 1.0 - crisp, 0.35), uImpact * 0.75);
  }
  // 终结镜头压低背景饱和度，保留角色和武器的亮部。
  float gray = dot(col.rgb, vec3(0.299, 0.587, 0.114));
  col.rgb = mix(col.rgb, vec3(gray), uCinema * 0.38);
  vec2 edge = (outTexCoord - vec2(0.5)) * vec2(1.0, 0.8);
  col.rgb *= 1.0 - uCinema * smoothstep(0.18, 0.58, length(edge)) * 0.42;
  gl_FragColor = col;
}
`;

class BattlePostFX extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  constructor(game) {
    super({ game, name: 'BattlePostFX', fragShader: BATTLE_FRAG });
    this.waveCenter = [0.5, 0.5];
    this.waveParams = [0, 0, 0.08];
    this.chroma = 0;
    this.heat = 0;
    this.impact = 0;
    this.cinema = 0;
  }
  onPreRender() {
    this.set2f('uResolution', this.renderer.width, this.renderer.height);
    this.set1f('uTime', this.game.loop.time * 0.001);
    this.set2f('uWaveCenter', this.waveCenter[0], this.waveCenter[1]);
    this.set3f('uWaveParams', this.waveParams[0], this.waveParams[1], this.waveParams[2]);
    this.set1f('uChroma', this.chroma);
    this.set1f('uHeat', this.heat);
    this.set1f('uImpact', this.impact);
    this.set1f('uCinema', this.cinema);
  }
}

/* ================= 补充表现微音效（纯渲染层，不改 core.js SFX） ================= */
const VSX = {
  land(heavy) {
    if (!actx) return;
    tone(heavy ? 110 : 160, heavy ? 0.14 : 0.07, 'sine', heavy ? 0.08 : 0.035, 42);
    if (heavy) noise(0.11, 0.12, 600);
  },
  doubleJump() {
    if (!actx) return;
    tone(420, 0.11, 'triangle', 0.04, 860);
    noise(0.06, 0.05, 3600);
  },
  thunder() {
    if (!actx) return;
    noise(0.32, 0.24, 1100);
    tone(150, 0.26, 'sawtooth', 0.08, 42);
  },
  slash() {
    if (!actx) return;
    tone(980, 0.09, 'sawtooth', 0.04, 240);
    noise(0.08, 0.09, 5200);
  },
  shell() {
    if (!actx) return;
    tone(rand(2200, 3100), 0.035, 'triangle', 0.018, 1600);
  },
  bounce() {
    if (!actx) return;
    tone(320, 0.05, 'triangle', 0.03, 190);
  },
  heal() {
    if (!actx) return;
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.14, 'sine', 0.045), i * 55));
  },
  wallHit() {
    if (!actx) return;
    tone(140, 0.09, 'square', 0.05, 55);
    noise(0.07, 0.1, 900);
  },
  koImpact() {
    if (!actx) return;
    tone(95, 0.55, 'sine', 0.22, 28);
    noise(0.35, 0.28, 700);
  },
};

/* ================= 绘制工具 ================= */
const COLOR_CACHE = new Map();
function rgba(str) {
  let hit = COLOR_CACHE.get(str);
  if (hit) return hit;
  let r = 255, g = 255, b = 255, a = 1;
  if (str[0] === '#') {
    const h = str.length === 4 ? str[1] + str[1] + str[2] + str[2] + str[3] + str[3] : str.slice(1, 7), n = parseInt(h, 16);
    r = n >> 16; g = (n >> 8) & 255; b = n & 255;
  } else {
    const m = str.match(/[\d.]+/g) || [];
    r = +m[0] || 0; g = +m[1] || 0; b = +m[2] || 0; if (m[3] !== undefined) a = +m[3];
  }
  hit = [(r << 16) | (g << 8) | b, a];
  COLOR_CACHE.set(str, hit);
  return hit;
}
const hex = str => rgba(str)[0];
const shadeHex = (c, m) => (Math.min(255, (c >> 16) * m | 0) << 16) | (Math.min(255, ((c >> 8) & 255) * m | 0) << 8) | Math.min(255, (c & 255) * m | 0);

function makeText(scene, size, color, stroke, weight = 'bold') {
  const style = { fontFamily: FONT, fontSize: size + 'px', fontStyle: weight, color, resolution: 2 };
  if (stroke) { style.stroke = stroke; style.strokeThickness = Math.max(3, size / 7); }
  return scene.add.text(0, 0, '', style).setOrigin(0.5);
}
function setTxt(t, str, color) {
  if (t._str !== str) { t._str = str; t.setText(str); }
  if (color && t._col !== color) { t._col = color; t.setColor(color); }
}

const PART_META = {};
function bakePart(scene, key, [x0, y0, w, h, paint, res = PART_RES]) {
  const tex = scene.textures.createCanvas(key, Math.ceil(w * res), Math.ceil(h * res)), g = tex.getContext();
  g.scale(res, res); g.translate(-x0, -y0); paint(g); tex.refresh();
  PART_META[key] = { ox: -x0 / w, oy: -y0 / h, inv: 1 / res };
}

class Brush {
  constructor(scene, depth, blend, scroll = 1) {
    this.scene = scene; this.blend = blend; this.scroll = scroll;
    this.layer = scene.add.layer().setDepth(depth);
    this.pool = []; this.n = 0; this.shown = 0;
  }
  begin() { this.n = 0; }
  end() { for (let i = this.n; i < this.shown; i++) this.pool[i].visible = false; this.shown = this.n; }
  put(key, x, y, sx, sy, rot, color, alpha) {
    const meta = PART_META[key];
    let o = this.pool[this.n++];
    if (!o) {
      o = new Phaser.GameObjects.Image(this.scene, 0, 0, key);
      if (this.blend) o.setBlendMode(this.blend);
      if (this.scroll !== 1) o.setScrollFactor(this.scroll);
      o.setOrigin(meta.ox, meta.oy); o._key = key;
      this.layer.add(o); this.pool.push(o);
    } else if (o._key !== key) { o.setTexture(key); o.setOrigin(meta.ox, meta.oy); o._key = key; }
    o.visible = true; o.x = x; o.y = y; o.scaleX = sx * meta.inv; o.scaleY = sy * meta.inv; o.rotation = rot;
    o.setTint(color); o.alpha = alpha;
  }
  circle(x, y, r, color, alpha = 1) { this.put('p-disc', x, y, r / DISC_R, r / DISC_R, 0, color, alpha); }
  ellipse(x, y, w, h, color, alpha = 1, rot = 0) { this.put('p-disc', x, y, w / 2 / DISC_R, h / 2 / DISC_R, rot, color, alpha); }
  glow(x, y, r, color, alpha = 1) { this.put('p-soft', x, y, r / SOFT_R, r / SOFT_R, 0, color, alpha); }
  ring(x, y, r, color, alpha = 1, squash = 1) { this.put('p-ring', x, y, r / RING_R, r * squash / RING_R, 0, color, alpha); }
  line(x1, y1, x2, y2, width, color, alpha = 1) {
    const dx = x2 - x1, dy = y2 - y1;
    this.put('p-bar', x1, y1, Math.hypot(dx, dy) / BAR_LEN, width / BAR_THICK, Math.atan2(dy, dx), color, alpha);
  }
  rect(x, y, w, h, color, alpha = 1) { this.put('p-bar', x, y + h / 2, w / BAR_LEN, h / BAR_THICK, 0, color, alpha); }
}
function bone(B, pts, width, color, alpha = 1, caps = true) {
  for (let i = 0; i + 3 < pts.length; i += 2) B.line(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], width, color, alpha);
  if (caps) for (let i = 0; i < pts.length; i += 2) B.circle(pts[i], pts[i + 1], width / 2, color, alpha);
}

/* ================= 闪电折线生成工具 ================= */
function makeBolt(x1, y1, x2, y2, jitter = 18, steps = 6) {
  const pts = [[x1, y1]];
  for (let i = 1; i < steps; i++) {
    const t = i / steps, nx = -(y2 - y1), ny = x2 - x1, len = Math.hypot(nx, ny) || 1;
    const off = rand(-jitter, jitter);
    pts.push([lerp(x1, x2, t) + (nx / len) * off, lerp(y1, y2, t) + (ny / len) * off]);
  }
  pts.push([x2, y2]);
  return pts;
}

/* ================= World：动态场景、角色、战斗演出 ================= */
class WorldScene extends Phaser.Scene {
  constructor() { super('World'); }

  create() {
    if (this.game.renderer.type !== Phaser.WEBGL) {
      const box = document.getElementById('boot-error');
      box.innerHTML = 'This game needs WebGL.<br>Please use a recent Chrome or Edge with hardware acceleration turned on.';
      box.style.display = 'flex';
    }
    for (const key in PARTS) bakePart(this, key, PARTS[key]);
    this.layers = ART_LAYERS.map(L => {
      const tex = this.textures.createCanvas('art-' + L.key, AW, AH);
      this.add.image(AX0, AY0, 'art-' + L.key).setOrigin(0).setScrollFactor(L.factor).setDepth(L.depth);
      return { key: L.key, tex };
    });

    // 注册自定义单 Pass WebGL PostFX
    this.postFX = null;
    if (this.game.renderer.type === Phaser.WEBGL && this.renderer.pipelines) {
      try {
        this.renderer.pipelines.addPostPipeline('BattlePostFX', BattlePostFX);
                this.fxRegistered = true;
        this.cameras.main.setPostPipeline('BattlePostFX');
        this.postFX = this.cameras.main.getPostPipeline('BattlePostFX');
        if (Array.isArray(this.postFX)) this.postFX = this.postFX[0];
      } catch (e) { this.postFX = null; }
    }

    const B = (depth, blend, scroll) => new Brush(this, depth, blend, scroll);
    this.bSkyFX = B(-55, ADD, 0.15);   // 天空/极光/探照灯/太阳光晕
    this.bMidFX = B(-37, null, 0.55);  // 中景动态物体：风车扇叶、远景飞车
    this.bMidAdd = B(-36, ADD, 0.55);  // 中景霓虹脉冲、飞车光轨、火山口热光
    this.bCloud = B(-35, null, 0.5);
    this.bDecal = B(-15);              // 地面战损贴花：爆炸焦痕、锤击裂纹
    this.bBack = B(-10);               // 角色身后：影子、后景飘落物、灯笼、烟雾
    this.bGlow = B(0, ADD);            // 角色身后发光：光晕、残影、治疗光柱
    this.bMain = B(10);                // 礼物、弹道、角色、头带、弹壳、主粒子
    this.gTrail = this.add.graphics().setDepth(19).setBlendMode(ADD);
    this.gBolt = this.add.graphics().setDepth(21).setBlendMode(ADD);
    this.bAdd = B(20, ADD);            // 叠在上面的发光：枪口火焰、斩击弧、雷电、速度线
    this.bNear = B(45);                // 角色身前飘落物、雨滴水花、萤火虫
    this.bOver = B(60);                // 头顶血条和皇冠
    this.brushes = [this.bSkyFX, this.bMidFX, this.bMidAdd, this.bCloud, this.bDecal, this.bBack, this.bGlow, this.bMain, this.bAdd, this.bNear, this.bOver];

    this.clouds = Array.from({ length: 6 }, () => ({ x: rand(0, W), y: rand(40, 300), s: rand(0.6, 1.4), v: rand(0.1, 0.35) }));
    this.rigs = players.map(makeRig);
    this.scarves = players.map(p => this.makeScarf(p));
    this.labels = players.map(p => ({
      wins: makeText(this, 34, p.color, 'rgba(0,0,0,.9)').setDepth(61),
      tag: makeText(this, 15, '#ffffff', 'rgba(0,0,0,.8)').setDepth(61).setText('Win'),
    }));

    // 视觉特效池（纯表现，不参与任何战斗逻辑）
    this.vfx = [];        // 通用视觉粒子：斩击、碎石、烟团、治疗十字、速度线、音爆环
    this.shells = [];     // 旋转抛出的弹壳
    this.bolts = [];      // 分支闪电与雷暴天雷
    this.decals = [];     // 地面焦痕 / 裂纹
    this.stageActors = [];// 每关专属动态生物/光点（萤火虫、蝴蝶、飞鸟、飞车、星芒）
    this.stormFlash = 0;  // 雷暴古殿远景闪电照亮强度
    this.wave = { active: false, x: 0.5, y: 0.5, r: 0, maxR: 0.65, str: 0, width: 0.08 };
    this.chroma = 0;
    this.impactFlash = 0;
    this.koBurstT = 0;
    this.koOrigin = [W / 2, H / 2];
    this.koCinema = null;
    this.motion = players.map(() => null);
    this.motionAge = 0;
    this.motionSpan = STEP_MS;
    this.projectileFX = new WeakMap();
    this.seenImpacts = new WeakSet();
    this.seenBulletSparks = new WeakSet();
    this.attackStyles = players.map(makeAttackStyle);

    // 状态快照：用于零侵入检测战斗事件
    this.prevP = players.map(p => this.snapPlayer(p));
    this.prevProjs = new Map();
    this.seenExplosions = new WeakSet();
    this.prevState = state;
    this.prevRound = round;

    this.floatPool = new Map(); this.floatMap = new Map(); this.floatCount = 0;
    this.acc = 0; this.shown = null; this.prevFreeze = 0;
    this.zoom = 1; this.cx = W / 2; this.cy = H / 2; this.kick = 0;
    this.input.on('pointerdown', () => initAudio());
    this.scene.launch('Hud');
  }

  makeScarf(p) {
    return Array.from({ length: 6 }, (_, i) => ({ x: p.x - p.facing * i * 7, y: p.y - 80 }));
  }
  snapPlayer(p) {
    return {
      hp: p.hp, x: p.x, y: p.y, vx: p.vx, vy: p.vy, onGround: p.onGround, jumps: p.jumps,
      weapon: p.weapon, ammo: p.ammo, anim: p.anim, animType: p.animType, hitT: p.hitT, cd: p.cd,
      pendWeapon: Object.keys(WEAPONS).find(key => WEAPONS[key] === p.pendW),
      dead: p.dead, giant: p.giant, growT: p.growT, shrinkT: p.shrinkT, hurt: p.hurt,
    };
  }

  triggerWave(wx, wy, strength = 0.022, maxR = 0.55, width = 0.085) {
    if (!fxHigh) return;
    const cam = this.cameras.main;
    const sx = ((wx - cam.scrollX - W / 2) * cam.zoom + W / 2) / W;
    const sy = ((wy - cam.scrollY - H / 2) * cam.zoom + H / 2) / H;
    this.wave = { active: true, x: clamp(sx, 0.05, 0.95), y: clamp(1 - sy, 0.05, 0.95), r: 0.01, maxR, str: strength, width };
  }

  update(time, delta) {
    if (pressed.has('KeyV')) { pressed.delete('KeyV'); fxHigh = !fxHigh; this.syncPostFXState(); }
    const elapsed = Math.min(100, delta);
    if (!paused) this.motionAge += elapsed;
    this.acc += elapsed;
    while (this.acc >= STEP_MS) {
      this.acc -= STEP_MS;
      const live = state !== 'menu' && !paused && freeze <= 0 && !(slow > 0 && (frame + 1) % 3);
      const before = players.map((p, i) => this.motionSample(p, this.rigs[i]));
      const wasSlow = slow > 0;
      step();
      if (freeze > this.prevFreeze) this.kick = Math.min(0.075, 0.013 * freeze);
      this.prevFreeze = freeze; this.kick *= 0.88;
      if (live) {
        this.detectCombatEvents(true);
        this.captureMotion(before, wasSlow);
      }
      // 菜单和换局可能发生在 step() 提前返回时，也必须清掉终结镜头。
      if ((state === 'menu' || state === 'countdown') && this.prevState !== state || round !== this.prevRound) this.detectCombatEvents();
      if (!paused) {
        this.tickVisualSystems();
        this.tickScarves();
        this.tickStageActors();
      }
    }
    if (level !== this.shown) this.buildLevel();
    this.syncPostFXState();
    this.updateCinema(elapsed);
    this.updateCamera(elapsed);
    this.updatePostFX(delta);
    this.draw();
  }

  motionSample(p, v) {
    return { x: p.x, y: p.y, deathRot: p.deathRot, tumble: v.tumble, dead: p.dead };
  }

  captureMotion(before, wasSlow) {
    this.motion = players.map((p, i) => {
      const to = this.motionSample(p, this.rigs[i]);
      return { from: before[i].dead ? before[i] : to, to };
    });
    this.motionAge = 0; this.motionSpan = STEP_MS * (wasSlow ? 3 : 1);
  }

  renderFighter(p, i) {
    const m = this.motion && this.motion[i];
    if (!fxHigh || state !== 'ko' || !p.dead || !m) return { p, rig: this.rigs[i] };
    const t = clamp(this.motionAge / this.motionSpan, 0, 1);
    // 只插值 KO 后的显示副本，不预测、不回写、不挪动有效攻击判定。
    const copy = Object.assign(Object.create(Object.getPrototypeOf(p)), p);
    for (const key of ['x', 'y', 'deathRot']) copy[key] = lerp(m.from[key], m.to[key], t);
    return { p: copy, rig: { ...this.rigs[i], tumble: lerp(m.from.tumble, m.to.tumble, t) } };
  }

  updateCinema(delta) {
    if (state !== 'ko') { this.koCinema = null; return; }
    if (!this.koCinema || paused) return;
    const c = this.koCinema;
    c.elapsed = Math.min(1800, c.elapsed + delta);
    c.strength = fxHigh ? easeOut(clamp(c.elapsed / 180, 0, 1)) *
      (1 - easeOut(clamp((c.elapsed - 750) / 1050, 0, 1))) : 0;
  }

  syncPostFXState() {
    if (!this.game.renderer || this.game.renderer.type !== Phaser.WEBGL) return;
    const cam = this.cameras.main;
    if (fxHigh) {
      if (!this.postFX && this.fxRegistered) {
        cam.setPostPipeline('BattlePostFX');
        this.postFX = cam.getPostPipeline('BattlePostFX');
        if (Array.isArray(this.postFX)) this.postFX = this.postFX[0];
      }
    } else if (this.postFX) {
      cam.resetPostPipeline();
      this.postFX = null;
    }
  }

  buildLevel() {
    this.shown = level;
    for (const L of this.layers) { paintLayer(L.tex.getContext(), level, L.key); L.tex.refresh(); }
    this.decals.length = 0;
    this.bolts.length = 0;
    this.shells.length = 0;
    this.vfx.length = 0;
    this.stormFlash = 0;
    this.initStageActors(level.name);
  }

  /* ================= 关卡动态演员初始化与更新 ================= */
  initStageActors(name) {
    const actors = this.stageActors = [];
    if (name === 'Forest') {
      for (let i = 0; i < 18; i++) actors.push({ kind: 'firefly', x: rand(40, W - 40), y: rand(220, GROUND_Y - 20), vx: rand(-0.35, 0.35), vy: rand(-0.25, 0.25), phase: rand(0, 6.28), r: rand(2, 4.2) });
      for (let i = 0; i < 3; i++) actors.push({ kind: 'bird', x: rand(0, W), y: rand(70, 210), vx: rand(0.9, 1.5), phase: rand(0, 6.28), s: rand(0.45, 0.72) });
    } else if (name === 'Meadow') {
      const cols = [0xff7eb9, 0xffe066, 0x7be0ff, 0xffffff, 0xd49eff];
      for (let i = 0; i < 8; i++) actors.push({ kind: 'butterfly', x: rand(80, W - 80), y: rand(240, GROUND_Y - 40), vx: rand(-1.2, 1.2), vy: rand(-0.4, 0.4), phase: rand(0, 6.28), col: pick(cols), s: rand(0.55, 0.85) });
    } else if (name === 'Snowfield') {
      for (let i = 0; i < 14; i++) actors.push({ kind: 'shimmer', x: rand(40, W - 40), y: GROUND_Y + rand(-2, 8), phase: rand(0, 6.28), s: rand(4, 9) });
    } else if (name === 'Space') {
      for (let i = 0; i < 24; i++) actors.push({ kind: 'twinkle', x: rand(20, W - 20), y: rand(20, 420), phase: rand(0, 6.28), s: rand(4, 11), col: pick([0xffffff, 0x8ef8ff, 0xffc6f0]) });
      for (let i = 0; i < 2; i++) actors.push({ kind: 'probe', x: rand(0, W), y: rand(120, 320), vx: i ? -1.4 : 1.1, col: i ? 0xff70d9 : 0x5ff0ff });
    } else if (name === 'Desert') {
      for (let i = 0; i < 3; i++) actors.push({ kind: 'vulture', x: rand(180, W - 180), y: rand(95, 210), phase: rand(0, 6.28), rad: rand(70, 140), spd: rand(0.01, 0.016) });
    } else if (name === 'Volcano') {
      for (let i = 0; i < 10; i++) actors.push({ kind: 'plume', x: 640 + rand(-45, 45), y: 205 - i * 24, vx: rand(0.25, 0.65), vy: rand(-0.9, -0.5), s: rand(34, 65), a: rand(0.18, 0.36) });
    } else if (name === 'Neon City') {
      for (let i = 0; i < 6; i++) {
        const dir = i % 2 ? 1 : -1;
        actors.push({ kind: 'car', x: rand(0, W), y: 536 + (i % 3) * 4, vx: dir * rand(5.5, 10.5), col: dir > 0 ? 0x35f2ff : 0xff47c2, len: rand(28, 56) });
      }
    } else if (name === 'Storm Temple') {
      for (let i = 0; i < 14; i++) actors.push({ kind: 'rune', x: rand(60, W - 60), y: rand(180, GROUND_Y - 30), vy: rand(-0.45, -0.15), phase: rand(0, 6.28), s: rand(3, 6) });
    }
  }

  tickStageActors() {
    for (const a of this.stageActors) {
      if (a.kind === 'firefly') {
        a.x += a.vx + Math.sin(frame * 0.03 + a.phase) * 0.35;
        a.y += a.vy + Math.cos(frame * 0.04 + a.phase) * 0.3;
        if (a.x < 20 || a.x > W - 20) a.vx *= -1;
        if (a.y < 180 || a.y > GROUND_Y - 16) a.vy *= -1;
      } else if (a.kind === 'bird') {
        a.x += a.vx; if (a.x > W + 80) { a.x = -80; a.y = rand(60, 220); }
      } else if (a.kind === 'butterfly') {
        a.x += a.vx + Math.sin(frame * 0.08 + a.phase) * 0.9;
        a.y += a.vy + Math.cos(frame * 0.11 + a.phase) * 0.8;
        if (a.x < 40 || a.x > W - 40) a.vx *= -1;
        if (a.y < 160 || a.y > GROUND_Y - 30) a.vy *= -1;
      } else if (a.kind === 'probe') {
        a.x += a.vx; if (a.x > W + 120) a.x = -120; if (a.x < -120) a.x = W + 120;
      } else if (a.kind === 'plume') {
        a.x += a.vx; a.y += a.vy; a.s += 0.28; a.a *= 0.992;
        if (a.y < -40 || a.a < 0.03) { a.x = 640 + rand(-42, 42); a.y = 205; a.s = rand(28, 44); a.a = rand(0.24, 0.38); }
      } else if (a.kind === 'car') {
        a.x += a.vx; if (a.x > W + 160) a.x = -160; if (a.x < -160) a.x = W + 160;
      } else if (a.kind === 'rune') {
        a.y += a.vy; a.x += Math.sin(frame * 0.04 + a.phase) * 0.5;
        if (a.y < 120) { a.y = GROUND_Y - 20; a.x = rand(60, W - 60); }
      }
    }
    // 霓虹都会：雨滴打在平台与地面上溅起霓虹水花
    if (level.name === 'Neon City' && fxHigh && frame % 2 === 0) {
      const target = Math.random() < 0.58 ? PLATFORMS[0] : pick(PLATFORMS);
      const sx = rand(target.x + 8, target.x + target.w - 8), sy = target.y;
      this.spawnVfx({ kind: 'splash', x: sx, y: sy, r: 2, rmax: rand(8, 15), life: 12, max: 12, col: Math.random() < 0.65 ? 0x6ff8ff : 0xff7ae0 });
    }
    // 雷暴古殿：周期性云海远景闪电
    if (level.name === 'Storm Temple') {
      if (this.stormFlash > 0) this.stormFlash *= 0.86;
      if (Math.random() < (fxHigh ? 0.008 : 0.003)) {
        const bx = rand(140, W - 140), by = rand(260, 460);
        this.bolts.push({ pts: makeBolt(bx, -20, bx + rand(-90, 90), by, 26, 8), life: 12, max: 12, col: 0xaad8ff, w: 2.5, bg: true });
        if (Math.random() < 0.7) {
          const mid = this.bolts[this.bolts.length - 1].pts[3];
          this.bolts.push({ pts: makeBolt(mid[0], mid[1], mid[0] + rand(-110, 110), mid[1] + rand(90, 170), 16, 5), life: 10, max: 10, col: 0xdcf2ff, w: 1.4, bg: true });
        }
        this.stormFlash = 0.55;
      }
    }
  }

  spawnVfx(fx) {
    if (this.vfx.length >= (fxHigh ? 220 : 60)) return;
    this.vfx.push({ vx: 0, vy: 0, gravity: 0, rot: 0, size: 8, ...fx });
  }

  burst(x, y, col, count = 8, speed = 5) {
    for (let i = 0; i < (fxHigh ? count : Math.ceil(count / 3)); i++) {
      const angle = rand(0, Math.PI * 2), sp = rand(speed * 0.3, speed);
      this.spawnVfx({ kind: 'debris', x, y, col, vx: Math.cos(angle) * sp, vy: Math.sin(angle) * sp - 2, gravity: 0.2,
        size: rand(2, 5), rot: angle, life: 28, max: 28 });
    }
  }

  groundPulse(x, y, col, strength = 1) {
    this.spawnVfx({ kind: 'splash', x, y, col, r: 4, rmax: 48 * strength, life: 20, max: 20 });
    this.burst(x, y - 2, col, 10, 4 * strength);
  }

  projectileWeapon(b) {
    if (b.type !== 'bullet') return b.type;
    return b.dmg === WEAPONS.shotgun.dmg ? 'shotgun' : 'pistol';
  }

  startAttackStyle(i, key) {
    const style = this.attackStyles[i], v = this.rigs[i], count = style.counts[key] || 0;
    style.key = key; style.variant = count % 3; style.counts[key] = count + 1; style.serial++;
    v.attackWeapon = key; v.attackVariant = style.variant; v.attackSerial = style.serial;
    // 新招不连接上一招的刀光，尤其是上下反向挥动和换武器时。
    v.trail.length = 0; v.striking = false;
  }

  weaponImpact(key, x, y, dir = 1, scale = 1, variant = 0) {
    const fx = WEAPON_FX[key], size = fx.size * scale, col = attackColor(key, variant);
    this.spawnVfx({ kind: 'shock', weapon: key, variant, x, y, col, r: 3, rmax: size, life: 18, max: 18 });
    if (variant === 1) this.spawnVfx({ kind: 'slash', weapon: key, variant, x, y, col,
      size: 75 * scale, rot: -1.1 * dir, life: 14, max: 14 });
    if (variant === 2) this.spawnVfx({ kind: 'flare', weapon: key, variant, x, y, col,
      size: size * 0.8, rot: 0.4, life: 16, max: 16 });
    if (key === 'sword') {
      const angles = variant === 1 ? [-1.15] : variant === 2 ? [0.05, 0.25] : [-0.7, 0.8];
      for (const angle of angles) this.spawnVfx({ kind: 'slash', weapon: key, variant, x, y, col,
        size: 105 * scale, rot: angle * dir, life: 15, max: 15 });
    } else if (key === 'hammer') {
      for (let n = 0; n < (fxHigh ? 5 : 2); n++) {
        const angle = n * Math.PI * 2 / 5 + variant * 0.65;
        this.bolts.push({ pts: makeBolt(x, y, x + Math.cos(angle) * size, y + Math.sin(angle) * size, 9, 4),
          life: 16, max: 16, col: variant ? col : 0x9feaff, w: 2 });
      }
    }
    const count = fxHigh ? (key === 'shotgun' ? 12 : key === 'grenade' ? 16 : 8) : 4;
    for (let n = 0; n < count; n++) {
      const angle = n * Math.PI * (variant === 1 ? 1.5 : 2) / count + dir * 0.2 + variant * 0.7,
        speed = (key === 'pistol' ? 3 : 5) * scale;
      this.spawnVfx({ kind: 'streak', weapon: key, variant, x, y, col, vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed, gravity: key === 'grenade' ? 0.16 : 0, size: 12 * scale, rot: angle, life: 20, max: 20 });
    }
  }

  trackProjectileEffects() {
    for (const b of projectiles) {
      let fx = this.projectileFX.get(b);
      if (!fx) {
        const weapon = this.projectileWeapon(b), style = this.attackStyles[b.owner.idx];
        fx = { weapon, variant: style.key === weapon ? style.variant : 0, trail: [], ticks: 0 };
        this.projectileFX.set(b, fx);
      }
      fx.trail.unshift({ x: b.x, y: b.y }); fx.trail.length = Math.min(fx.trail.length, fxHigh ? 10 : 4);
      fx.ticks++;
      if (b.type === 'rocket' && fx.ticks % 3 === 0) this.spawnVfx({ kind: 'smoke', weapon: 'rocket',
        variant: fx.variant, x: b.x - Math.sign(b.vx) * 24, y: b.y, col: 0x6e6470, vy: -0.2,
        size: 16 + fx.variant * 2, life: 30, max: 30 });
      if (b.type === 'grenade') {
        const old = this.prevProjs.get(b);
        if (old && (old.vy > 1 && b.vy <= 0 || old.vx * b.vx < 0)) {
          this.spawnVfx({ kind: 'shock', weapon: 'grenade', x: b.x, y: b.y + 6,
            variant: fx.variant, col: attackColor('grenade', fx.variant), r: 2, rmax: 20, life: 12, max: 12 }); VSX.bounce();
        }
      }
    }
  }

  detectCombatEvents(advanceRig = false) {
    // 换局、回菜单均重置表现缓存，不能被误识别成回血、瞬移受击或新连击
    if (round !== this.prevRound || state === 'countdown' && this.prevState !== 'countdown' || state === 'menu') {
      this.vfx.length = this.shells.length = this.decals.length = this.bolts.length = 0;
      this.wave.active = false; this.chroma = this.impactFlash = this.koBurstT = 0;
      this.prevProjs.clear(); this.seenExplosions = new WeakSet(); this.seenImpacts = new WeakSet();
      this.seenBulletSparks = new WeakSet();
      this.projectileFX = new WeakMap(); this.koCinema = null;
      this.attackStyles = players.map(makeAttackStyle);
      this.motion = players.map(() => null); this.motionAge = 0;
      this.rigs = players.map(makeRig); this.scarves = players.map(p => this.makeScarf(p));
      HUD_EVENTS.combo.forEach(c => { c.count = c.timer = c.pop = 0; });
      HUD_EVENTS.panelShake.fill(0);
      this.prevP = players.map(p => this.snapPlayer(p));
      this.prevRound = round; this.prevState = state;
      return;
    }
    const shots = players.map((p, i) => {
      const fresh = projectiles.find(b => b.owner === p && !this.prevProjs.has(b));
      const old = this.prevP[i];
      if (fresh) return this.projectileWeapon(fresh);
      return p.ammo < old.ammo && WEAPONS[old.weapon].type !== 'melee' ? old.weapon : null;
    });
    const damaged = players.map((p, i) => p.hp < this.prevP[i].hp);
    const swings = players.map((p, i) => this.prevP[i].hitT === 1 && p.hitT === 0 &&
      this.prevP[i].animType === 'melee' && p.anim > 0 && !p.dead && p.hurt <= this.prevP[i].hurt);
    players.forEach((p, i) => {
      const old = this.prevP[i], key = shots[i] || (p.pendW && p.hitT > 0 &&
        (p.pendW !== WEAPONS[old.pendWeapon] || p.hitT > old.hitT || p.anim > old.anim || p.cd > old.cd) ?
        Object.keys(WEAPONS).find(id => WEAPONS[id] === p.pendW) : null);
      if (key) this.startAttackStyle(i, key);
      else if (this.rigs[i].attackWeapon !== p.weapon) {
        this.rigs[i].attackVariant = 0; this.rigs[i].attackWeapon = p.weapon;
        this.rigs[i].trail.length = 0; this.rigs[i].striking = false;
      }
    });
    // 起手变式先确定，再记录同一逻辑帧的骨架和刀光，避免首帧沿用上一招。
    if (advanceRig) players.forEach((p, i) => rigTick(p, this.rigs[i]));
    players.forEach((p, i) => {
      const old = this.prevP[i], col = hex(p.color), sk = rigPose(p, this.rigs[i], false);
      if (p.hp < old.hp) {
        const damage = old.hp - p.hp, combo = HUD_EVENTS.combo[i];
        combo.count = combo.timer > 0 ? combo.count + 1 : 1; combo.timer = 95; combo.pop = 12;
        HUD_EVENTS.panelShake[i] = 10;
        this.chroma = Math.max(this.chroma, damage >= 20 ? 0.012 : 0.004);
        this.triggerWave(p.x, p.y - 55 * p.scale, damage >= 20 ? 0.024 : 0.009, damage >= 20 ? 0.5 : 0.28);
        this.spawnVfx({ kind: 'shock', x: p.x, y: p.y - 55 * p.scale, col: 0xffffff,
          r: 4, rmax: damage >= 20 ? 55 : 28, life: 10, max: 10 });
        if (damage >= 40) this.impactFlash = 0.75;
      } else if (p.hp > old.hp) {
        for (let n = 0; n < 7; n++) this.spawnVfx({ kind: 'heal', x: p.x + rand(-30, 30), y: p.y - rand(15, 75),
          col: 0x7dffae, vy: -1.4, size: rand(5, 10), life: 38, max: 38 });
        this.groundPulse(p.x, p.y, 0x7dffae); VSX.heal();
      }
      if (!old.onGround && p.onGround && old.vy > 5) {
        const force = clamp(old.vy / 12, 0.5, 1.5);
        this.groundPulse(p.x, p.y, STAGE_DUST_COL[level.name], force); VSX.land(force > 1);
      }
      if (p.jumps > old.jumps) {
        this.spawnVfx({ kind: 'splash', x: p.x, y: p.y + 2, col, r: 5, rmax: 28 * p.scale, life: 16, max: 16 });
        if (p.jumps === 2) VSX.doubleJump();
      }
      // 枪口亮光来自新射击事件，不依赖可能被逻辑提前递减的 animMax 帧
      const fired = shots[i], variant = this.attackStyles[i].variant,
        fxCol = attackColor(swings[i] ? old.pendWeapon || old.weapon : fired || p.weapon, variant);
      if (fired === 'grenade') {
        this.spawnVfx({ kind: 'shock', weapon: fired, variant, x: sk.hand[0], y: sk.hand[1], col: attackColor(fired, variant),
          r: 2, rmax: 22 * p.scale, life: 14, max: 14 });
      } else if (fired && sk.muzzle) {
        this.rigs[i].muzzle = 5; this.rigs[i].muzzleWeapon = fired; this.rigs[i].muzzleVariant = variant;
        if (fired === 'pistol' || fired === 'shotgun') {
          if (this.shells.length < 48) this.shells.push({ x: sk.hand[0], y: sk.hand[1], vx: -p.facing * rand(2, 4), vy: -rand(3, 5), rot: 0, life: 90, bounced: false });
        }
        this.spawnVfx({ kind: 'smoke', weapon: fired, variant, x: sk.muzzle[0], y: sk.muzzle[1], col: 0xc3c5d3,
          vy: -0.5, size: fired === 'shotgun' ? 22 : 12, life: 24, max: 24 });
        if (fired === 'rocket') {
          this.spawnVfx({ kind: 'smoke', weapon: fired, variant, x: sk.hand[0] - p.facing * 32, y: sk.hand[1],
            vx: -p.facing * 2, col: 0xffa36b, size: 26, life: 26, max: 26 });
        }
      }
      if (swings[i]) {
        const key = old.pendWeapon || old.weapon;
        if (key === 'fist') {
          this.spawnVfx({ kind: 'shock', weapon: key, variant, phase: 'swing', x: sk.strike[0], y: sk.strike[1], col: fxCol,
            r: 2, rmax: 22 * p.scale, life: 10, max: 10 });
          if (variant) this.spawnVfx({ kind: variant === 1 ? 'slash' : 'flare', weapon: key, variant, phase: 'swing',
            x: sk.strike[0] - p.facing * 18, y: sk.strike[1], col: fxCol, size: variant === 1 ? 48 : 18,
            rot: -p.facing * 0.8, life: 10, max: 10 });
        } else if (key === 'sword') {
          VSX.slash();
          this.spawnVfx({ kind: 'slash', weapon: key, variant, phase: 'swing', x: sk.hand[0] + p.facing * 24,
            y: sk.hand[1], col: fxCol, size: 95 * p.scale, rot: p.facing * sk.wang, life: 12, max: 12 });
        } else if (key === 'hammer' && sk.blade) {
          const [x, y] = sk.blade.tip;
          this.bolts.push({ pts: makeBolt(x - 22, y - 65, x, y, 12, 5), life: 10, max: 10,
            col: variant ? fxCol : 0xb6f5ff, w: 2 });
          // 空中挥锤不画地面裂纹；贴花位置始终取真实平台。
          if (p.onGround) {
            const gx = p.x + p.facing * 65, floor = PLATFORMS.find(pl => gx >= pl.x && gx <= pl.x + pl.w && Math.abs(pl.y - p.y) < 2);
            if (floor) { this.groundPulse(gx, floor.y, 0xffd66b, 1.5);
              this.decals.push({ kind: 'crack', x: gx, y: floor.y, size: p.scale, life: 200, max: 200 }); }
          }
          VSX.thunder();
        }
      }
      if (p.giant && !old.giant) this.triggerWave(p.x, p.y - 50, 0.025, 0.65);
      if (old.growT > 0 && p.growT === 0 && p.giant) {
        this.triggerWave(p.x, p.y - 70, 0.035, 0.75); this.groundPulse(p.x, p.y, 0xffe066, 2);
      }
      if (Math.abs(old.vx) > 12 && Math.abs(p.vx) < Math.abs(old.vx) * 0.5 && (p.x < 27 || p.x > W - 27)) {
        this.burst(p.x, p.y - 45, col, 10, 6); VSX.wallHit();
      }
      this.prevP[i] = this.snapPlayer(p);
    });
    // 近战命中特效由真实 impact 粒子触发，挥空只留下武器轨迹。
    for (const hit of particles) {
      if (hit.type !== 'impact' || this.seenImpacts.has(hit)) continue;
      this.seenImpacts.add(hit);
      const key = hit.color === WEAPONS.sword.color ? 'sword' : hit.color === WEAPONS.hammer.color ? 'hammer' : 'fist';
      const source = players.findIndex((p, i) => swings[i] && damaged[1 - i] && this.attackStyles[i].key === key &&
        (key !== 'fist' || hit.color === p.color));
      this.weaponImpact(key, hit.x, hit.y, source >= 0 ? players[source].facing : 1,
        Math.min(1.5, hit.size / 28), source >= 0 ? this.attackStyles[source].variant : 0);
    }
    // 已消失弹丸仍保留对象上的真实接触点；不把出界消失误判为命中。
    const bulletHits = new Set(), freshSparks = [];
    for (const hit of particles) if (hit.type === 'spark' && hit.color === '#ffd36b' && !this.seenBulletSparks.has(hit)) {
      freshSparks.push(hit); this.seenBulletSparks.add(hit);
    }
    const candidates = [...this.prevProjs.keys()].filter(b => b.type === 'bullet' && b.dead);
    players.forEach((p, i) => {
      if (!damaged[i]) return;
      for (const b of candidates) {
        if (b.owner === p || Math.abs(b.x - p.x) > 20 * p.scale + (b.pad || 0) || b.y < p.top - (b.pad || 0) || b.y > p.y) continue;
        const key = this.projectileWeapon(b), sig = i + key;
        if (!bulletHits.has(sig)) {
          const fx = this.projectileFX.get(b);
          this.weaponImpact(key, b.x, b.y, Math.sign(b.vx), 1, fx ? fx.variant : 0); bulletHits.add(sig);
        }
      }
      const key = shots[1 - i];
      if ((key === 'pistol' || key === 'shotgun') && !bulletHits.has(i + key) && freshSparks.some(hit =>
        Math.abs(hit.x - p.x) < 35 * p.scale && hit.y > p.top && hit.y < p.y)) {
        this.weaponImpact(key, p.x, p.y - 55 * p.scale, p.hurtDir, 1, this.attackStyles[1 - i].variant);
      }
    });
    this.trackProjectileEffects();
    // 只响应真实产生的爆炸 ring，飞出边界的普通子弹不产生虚假爆炸
    for (const ring of particles) {
      if (ring.type !== 'ring' || ring.max !== 20 || ring.color !== '#ffe9a8' || this.seenExplosions.has(ring)) continue;
      this.seenExplosions.add(ring);
      const key = ring.rmax === WEAPONS.rocket.radius ? 'rocket' : 'grenade';
      const source = [...this.prevProjs.keys()].find(b => b.dead && b.type === key && Math.hypot(b.x - ring.x, b.y - ring.y) < 8);
      const fx = source && this.projectileFX.get(source), firedBy = shots.map((id, i) => id === key ? i : -1).filter(i => i >= 0);
      const variant = fx ? fx.variant : firedBy.length === 1 ? this.attackStyles[firedBy[0]].variant : 0;
      this.weaponImpact(key, ring.x, ring.y, 1, 1.6, variant);
      this.triggerWave(ring.x, ring.y, 0.04, 0.75); this.chroma = 0.014;
      this.burst(ring.x, ring.y, 0xffad50, 22, 9);
      this.spawnVfx({ kind: 'smoke', x: ring.x, y: ring.y, col: 0x525263, vy: -0.6, size: 42, life: 65, max: 65 });
      const floor = PLATFORMS.filter(pl => ring.x > pl.x && ring.x < pl.x + pl.w && pl.y >= ring.y - 8 && pl.y - ring.y < 95)
        .sort((a, b) => a.y - b.y)[0];
      if (floor) this.decals.push({ kind: 'scorch', x: ring.x, y: floor.y + 2, size: 1.3, life: 280, max: 280 });
    }
    this.prevProjs = new Map(projectiles.map(b => [b, { x: b.x, y: b.y, vx: b.vx, vy: b.vy }]));
    if (state === 'ko' && this.prevState !== 'ko') {
      const victim = players.find(p => p.dead) || P2;
      this.koOrigin = [victim.x, victim.y - 50]; this.koBurstT = 40;
      this.koCinema = { victim: players.indexOf(victim), elapsed: 0, strength: 0 };
      this.impactFlash = 1; this.chroma = 0.02;
      this.triggerWave(...this.koOrigin, 0.045, 0.85); VSX.koImpact();
    }
    this.prevState = state; this.prevRound = round;
  }

  tickVisualSystems() {
    const pace = state === 'ko' && fxHigh && slow > 0 ? 1 / 3 : 1;
    for (const fx of this.vfx) {
      fx.x += fx.vx * pace; fx.y += fx.vy * pace; fx.vy += fx.gravity * pace; fx.life -= pace; fx.rot += fx.kind === 'debris' ? 0.15 * pace : 0;
      if (fx.r !== undefined) fx.r += (fx.rmax - fx.r) * (1 - Math.pow(0.82, pace));
    }
    this.vfx = this.vfx.filter(fx => fx.life > 0);
    for (const s of this.shells) {
      s.x += s.vx; s.y += s.vy; s.vy += 0.25; s.rot += s.vx * 0.12; s.life--;
      if (!s.bounced) for (const pl of PLATFORMS) if (s.x > pl.x && s.x < pl.x + pl.w && s.y >= pl.y && s.y - s.vy < pl.y) {
        s.y = pl.y - 2; s.vy *= -0.35; s.vx *= 0.6; s.bounced = true; VSX.shell(); break;
      }
      if (s.bounced && s.y >= GROUND_Y - 2) { s.y = GROUND_Y - 2; s.vx *= 0.85; s.vy = 0; }
    }
    this.shells = this.shells.filter(s => s.life > 0);
    this.bolts = this.bolts.filter(b => (b.life -= pace) > 0);
    this.decals = this.decals.filter(d => --d.life > 0).slice(-24);
    this.chroma *= Math.pow(0.83, pace); this.impactFlash *= Math.pow(0.55, pace);
    if (this.wave.active) { this.wave.r += 0.027 * pace; this.wave.str *= Math.pow(0.92, pace); if (this.wave.r > this.wave.maxR) this.wave.active = false; }
    if (this.koBurstT > 0) this.koBurstT -= pace;
    HUD_EVENTS.combo.forEach(c => { if (c.timer > 0) c.timer--; if (c.pop > 0) c.pop--; });
    HUD_EVENTS.panelShake.forEach((v, i) => { HUD_EVENTS.panelShake[i] = v * 0.78; });
  }

  tickScarves() {
    players.forEach((p, i) => {
      const sk = rigPose(p, this.rigs[i], false), scarf = this.scarves[i];
      if (Math.abs(scarf[0].x - p.x) > 140) this.scarves[i] = this.makeScarf(p);
      const chain = this.scarves[i]; chain[0].x = sk.head[0] - p.facing * 9 * p.scale; chain[0].y = sk.head[1] - 5 * p.scale;
      for (let j = 1; j < chain.length; j++) {
        const prev = chain[j - 1], point = chain[j];
        point.x = lerp(point.x, prev.x - p.facing * 7 * p.scale - p.vx * 0.15, 0.35);
        point.y = lerp(point.y, prev.y + Math.sin(frame * 0.18 - j * 0.7) * 1.8 + 0.6, 0.4);
      }
    });
  }

  updatePostFX() {
    if (!this.postFX) return;
    const w = this.wave;
    this.postFX.waveCenter = [w.x, w.y]; this.postFX.waveParams = [w.r, w.active ? w.str : 0, w.width];
    this.postFX.chroma = this.chroma;
    this.postFX.impact = this.impactFlash;
    this.postFX.cinema = this.koCinema ? this.koCinema.strength : 0;
    this.postFX.heat = level.name === 'Volcano' ? 0.0012 : level.name === 'Desert' ? 0.0005 : 0;
  }

  updateCamera(delta) {
    if (paused) return;
    const cam = this.cameras.main, ko = state === 'ko', cinema = this.koCinema;
    let zoom = 1, cx = W / 2, cy = H / 2;
    if (state !== 'menu') {
      let x0 = Math.min(P1.x, P2.x), x1 = Math.max(P1.x, P2.x), y0 = Math.min(P1.top, P2.top), y1 = Math.max(P1.y, P2.y);
      if (!ko) for (const g of gifts) { x0 = Math.min(x0, g.x); x1 = Math.max(x1, g.x); y0 = Math.min(y0, g.y - g.h); y1 = Math.max(y1, g.y); }
      const padX = ko ? 250 : 190, padTop = 150, padBottom = 90;
      zoom = clamp(Math.min(W / (x1 - x0 + padX * 2), H / (y1 - y0 + padTop + padBottom)), 1, ko ? 1.32 : 1.2);
      cx = (x0 + x1) / 2; cy = (y0 - padTop + y1 + padBottom) / 2;
    }
    if (ko && cinema && cinema.strength > 0) {
      const target = this.renderFighter(players[cinema.victim], cinema.victim).p;
      const focusX = winner ? target.x - target.facing * 18 : (P1.x + P2.x) / 2;
      const focusY = winner ? target.y - 42 * target.scale : (P1.y + P2.y) / 2 - 50;
      const closeZoom = winner ? clamp(1.82 / Math.sqrt(target.scale), 1.42, 1.78) : zoom;
      zoom = lerp(zoom, closeZoom, cinema.strength);
      cx = lerp(cx, focusX, cinema.strength); cy = lerp(cy, focusY, cinema.strength);
    }
    const ease = 1 - Math.pow(1 - (ko && cinema ? 0.16 : 0.07), delta / STEP_MS);
    this.zoom += (zoom - this.zoom) * ease; this.cx += (cx - this.cx) * ease; this.cy += (cy - this.cy) * ease;
    const z = this.zoom + this.kick, maxX = (W - W / z) / 2, maxY = (H - H / z) / 2;
    const jolt = shake > 0.5 ? shake * (ko && cinema ? 0.3 : 1) : 0;
    cam.setZoom(z);
    cam.setScroll(clamp(this.cx - W / 2, -maxX, maxX) + rand(-jolt, jolt), clamp(this.cy - H / 2, -maxY, maxY) + rand(-jolt, jolt));
  }

  draw() {
    this.brushes.forEach(b => b.begin()); this.gTrail.clear(); this.gBolt.clear();
    this.drawStageActors(); this.drawClouds(); this.drawAmbient();
    for (const d of this.decals) this.bDecal.put('p-' + d.kind, d.x, d.y, d.size, d.size, 0,
      d.kind === 'crack' ? 0x30251f : 0xffffff, Math.min(1, d.life / 60) * 0.75);
    gifts.forEach(g => this.drawGift(g)); projectiles.forEach(b => this.drawProjectile(b));
    players.forEach((p, i) => { const shown = this.renderFighter(p, i); this.drawFighter(shown.p, shown.rig, i); });
    this.drawParticles(); this.drawVisualEffects(); this.drawFloaters();
    players.forEach((p, i) => this.drawOverhead(this.renderFighter(p, i).p, this.labels[i]));
    this.brushes.forEach(b => b.end());
  }

  drawClouds() {
    if (!level.cloud) return;
    const [c, a] = rgba(level.cloud);
    for (const cl of this.clouds) this.bCloud.put('p-cloud', (cl.x + frame * cl.v) % (W + 400) - 200, cl.y, cl.s, cl.s, 0, c, a);
  }

  drawStageActors() {
    const t = frame * 0.015, name = level.name, sky = this.bSkyFX, mid = this.bMidFX, add = this.bMidAdd;
    if (fxHigh && name === 'Forest') {
      for (let i = 0; i < 4; i++) sky.put('p-aurora', 130 + i * 270 + Math.sin(t + i) * 25, -80, 2.4, 5.6, -0.28, 0xfff6b5, 0.09);
    } else if (name === 'Meadow') {
      mid.put('p-windmill', 245, 382, 0.7, 0.7, t * 0.5, 0xffffff, 1);
      sky.glow(1080, 110, 175, 0xfff6bb, 0.13 + Math.sin(t) * 0.03);
    } else if (fxHigh && name === 'Snowfield') {
      for (let i = 0; i < 16; i++) sky.put('p-aurora', 120 + i * 65 + Math.sin(t + i * 0.35) * 32,
        -40 + Math.sin(t * 0.5 + i * 0.4) * 45, 0.8, 2.4, -0.18, i < 8 ? 0x69ffc9 : 0xb08cff, 0.12);
    } else if (name === 'Volcano') add.glow(640, 212, 125 + Math.sin(t * 2) * 15, 0xff7625, 0.5);
    else if (name === 'Neon City' && fxHigh) {
      sky.put('p-aurora', 260, 100, 1.8, 4.2, Math.sin(t * 0.4) * 0.35, 0x5af5ff, 0.13);
      sky.put('p-aurora', 1020, 70, 1.6, 4.4, -Math.sin(t * 0.35) * 0.4, 0xff50c8, 0.12);
    } else if (name === 'Storm Temple') {
      for (const x of [160, 480, 800, 1120]) {
        const y = 615, angle = Math.sin(t * 1.7 + x) * 0.07;
        this.bBack.put('p-lantern', x, y - 40, 0.8, 0.8, angle, 0xffffff, 1);
        this.bGlow.glow(x, y - 26, 38, 0xffb44e, 0.3 + Math.sin(t * 3 + x) * 0.08);
      }
      if (this.stormFlash > 0.02) sky.rect(AX0, AY0, AW, AH, 0xaacfff, this.stormFlash * 0.2);
    }
    this.stageActors.forEach((a, i) => {
      if (!fxHigh && i % 2) return;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3 + (a.phase || 0));
      if (a.kind === 'firefly') {
        this.bGlow.glow(a.x, a.y, a.r * 6, 0xc2ff78, pulse * 0.5);
        this.bNear.circle(a.x, a.y, a.r * 0.5, 0xeaffae, pulse);
      } else if (a.kind === 'bird' || a.kind === 'butterfly') {
        const flutter = 0.25 + Math.abs(Math.sin(frame * (a.kind === 'bird' ? 0.12 : 0.35) + a.phase)) * 0.7;
        mid.put('p-wing', a.x, a.y, a.s, a.s * flutter, Math.sin(t) * 0.15, a.col || 0x16362c, 0.85);
      } else if (a.kind === 'twinkle' || a.kind === 'shimmer' || a.kind === 'rune') {
        const B = a.kind === 'twinkle' ? sky : this.bGlow;
        B.put('p-star4', a.x, a.y, a.s / STAR_R, a.s / STAR_R, 0.2, a.col || (a.kind === 'rune' ? 0xffdc86 : 0xffffff), pulse * 0.6);
      } else if (a.kind === 'probe') {
        mid.ellipse(a.x, a.y, 22, 9, 0x3b4566); add.glow(a.x, a.y, 18, a.col, 0.4);
        add.line(a.x - Math.sign(a.vx) * 12, a.y, a.x - a.vx * 18, a.y, 3, a.col, 0.5);
      } else if (a.kind === 'vulture') {
        const angle = frame * a.spd + a.phase;
        mid.put('p-wing', a.x + Math.cos(angle) * a.rad, a.y + Math.sin(angle) * 18, 0.55, 0.22, Math.sin(angle) * 0.2, 0x70492c, 0.7);
      } else if (a.kind === 'plume') mid.put('p-smoke', a.x, a.y, a.s / SMOKE_R, a.s / SMOKE_R, 0, 0x1d1421, a.a);
      else if (a.kind === 'car') {
        mid.rect(a.x, a.y - 7, a.len, 8, 0x34385c); add.line(a.x, a.y, a.x - a.vx * 9, a.y, 2.5, a.col, 0.65);
        add.glow(a.x + (a.vx > 0 ? a.len : 0), a.y - 3, 12, a.col, 0.5);
      }
    });
  }

  drawAmbient() {
    for (const p of ambient) {
      const B = p.phase < 3 ? this.bBack : this.bNear, [c, a] = rgba(p.color);
      if (p.kind === 'meteor') {
        const al = Math.min(1, p.life / 20);
        this.bAdd.line(p.x, p.y, p.x - p.vx * 7, p.y - p.vy * 7, 6, c, al * 0.4);
        B.line(p.x, p.y, p.x - p.vx * 5, p.y - p.vy * 5, 2, c, al);
      } else if (p.kind === 'rain') B.line(p.x, p.y, p.x - p.vx, p.y - p.vy, p.size, c, a);
      else if (p.kind === 'sand') B.line(p.x, p.y, p.x - p.vx * 2.5, p.y, p.size, c, a);
      else if (p.kind === 'leaf' || p.kind === 'petal') B.ellipse(p.x, p.y, p.size * 2, p.size * 0.9, c, a, p.t * 0.04 + p.phase);
      else { B.circle(p.x, p.y, p.size, c, a * Math.min(1, p.life / 60));
        if (fxHigh && p.kind === 'ember') this.bAdd.glow(p.x, p.y, p.size * 4.5, c, Math.min(1, p.life / 60) * 0.5); }
    }
  }

  drawGift(g) {
    if (g.landed && !g.premium && g.life < 180 && frame % 10 < 5) return;
    const B = this.bMain, A = this.bAdd, pulse = 0.5 + 0.5 * Math.sin(frame * 0.12);
    const box = (g.premium ? 'giftP-' : 'gift-') + g.color, chute = 'chute-' + g.color;
    if (!PART_META[box]) bakePart(this, box, giftPart(g.color, g.premium));
    if (g.premium) {
      if (g.landed) { A.put('p-beam', g.x, g.y, 60 / BEAM_W, 420 / BEAM_H, 0, 0xffdc5a, 0.3 + pulse * 0.15);
        A.ring(g.x, g.y + 2, 35 + pulse * 8, 0xffdc5a, 0.6, 0.22); }
      const spread = (62 + pulse * 14) / RAYS_R;
      A.put('p-rays', g.x, g.y - g.h / 2, spread, spread, frame * 0.02, 0xffffff, 1);
      A.glow(g.x, g.y - g.h / 2, 70 + pulse * 18, 0xffd700, 0.4);
    } else if (g.landed) A.glow(g.x, g.y - 16, 46, hex(g.color), 0.3);
    const tilt = g.landed ? 0 : Math.sin(g.sway) * 0.15, y = g.landed ? g.y - Math.abs(Math.sin(frame * 0.08 + g.sway)) * 3 : g.y;
    if (!g.landed) { if (!PART_META[chute]) bakePart(this, chute, chutePart(g.color)); B.put(chute, g.x, y, g.k, g.k, tilt, 0xffffff, 1); }
    B.put(box, g.x, y, g.k, g.k, tilt, 0xffffff, 1);
  }

  drawProjectile(b) {
    const B = this.bMain, A = this.bAdd, fx = this.projectileFX.get(b);
    if (fx && b.type !== 'bullet') for (let n = 1; n < fx.trail.length; n++) {
      const from = fx.trail[n], to = fx.trail[n - 1], alpha = (1 - n / fx.trail.length) * 0.4;
      A.line(from.x, from.y, to.x, to.y, b.type === 'rocket' ? 8 : 2, attackColor(fx.weapon, fx.variant), alpha);
      if (b.type === 'grenade') A.circle(from.x, from.y, 2, attackColor('grenade', fx.variant), alpha);
    }
    if (b.type === 'bullet') {
      const key = this.projectileWeapon(b), pellet = key === 'shotgun', width = b.pad ? 6 : pellet ? 2 : 3;
      A.line(b.x - b.vx * (pellet ? 0.85 : 1.8), b.y - b.vy, b.x, b.y, width * 3, attackColor(key, fx ? fx.variant : 0), 0.4);
      B.line(b.x - b.vx * (pellet ? 0.45 : 1.1), b.y - b.vy, b.x, b.y, width, pellet ? 0xffbd85 : 0xfff0b0);
    } else if (b.type === 'rocket') {
      const angle = Math.atan2(b.vy, b.vx), cos = Math.cos(angle), sin = Math.sin(angle), flame = 22 + Math.sin(frame * 2) * 6;
      A.glow(b.x - cos * 22, b.y - sin * 22, 30, 0xff8a2a, 0.6);
      B.ellipse(b.x - cos * (14 + flame / 2), b.y - sin * (14 + flame / 2), flame, 7, 0xffc432, 0.9, angle);
      B.put('p-rocket', b.x, b.y, 1, 1, angle, 0xffffff, 1);
    } else {
      const blink = b.timer < 40 ? frame % 6 < 3 : frame % 20 < 4;
      if (blink) A.glow(b.x, b.y, 24, 0xff3030, 0.6);
      if (b.timer < 30) A.ring(b.x, b.y, 10 + (30 - b.timer) * 0.45, 0xff6540, 0.65);
      B.put('p-grenade', b.x, b.y, 1, 1, b.rot, 0xffffff, 1); if (blink) B.circle(b.x, b.y, 3, 0xff3030);
    }
  }

  drawGhost(B, sk, width, color, alpha) {
    for (const pts of [sk.armB, sk.legB, [...sk.hip, ...sk.sh], sk.legA, sk.armF]) bone(B, pts, width, color, alpha, false);
    B.circle(...sk.head, 12 * sk.s, color, alpha);
  }

  drawShadow(p) {
    let floor = null;
    for (const pl of PLATFORMS) if (p.x > pl.x - 6 && p.x < pl.x + pl.w + 6 && pl.y >= p.y - 1 && (!floor || pl.y < floor.y)) floor = pl;
    if (!floor) return;
    const height = floor.y - p.y, size = clamp(1 - height / 260, 0.3, 1) * p.scale;
    this.bBack.ellipse(p.x, floor.y + 2, 42 * size, 9 * size, 0, 0.34 * clamp(1 - height / 320, 0.25, 1));
  }

  drawFighter(p, v, i) {
    const B = this.bMain, A = this.bAdd, G = this.bGlow, sk = rigPose(p, v, false), s = sk.s, f = sk.f, w = WEAPONS[p.weapon];
    this.drawShadow(p);
    const base = hex(p.color), resizeT = p.growT || p.shrinkT;
    const resizeFlash = resizeT > 0 && (GROW_TIME - resizeT) % (GROW_TIME / GROW_STEPS) < 6;
    const col = p.hurt > 0 && frame % 4 < 2 ? 0xffffff : resizeFlash ? (p.growT ? 0xfff3a0 : 0xd6ecff) : base;
    const farCol = shadeHex(col, 0.72), glowCol = p.giant ? 0xffd700 : base;
    if (p.giant && !p.dead && (p.giantT > 120 || frame % 10 < 5)) {
      const pulse = 0.5 + 0.5 * Math.sin(frame * 0.15);
      G.put('p-soft', p.x, p.y - 46 * s, 62 * s / SOFT_R, 98 * s / SOFT_R, 0, 0xffd700, 0.4 + pulse * 0.2);
      B.ring(p.x, p.y + 2, (26 + pulse * 8) * s, 0xffe066, 0.75, 0.23);
    }
    if (fxHigh && (Math.hypot(p.vx, p.vy) > 8.5 || (p.dead && !p.onGround))) {
      for (let n = v.hist.length - 1; n >= 1; n--) this.drawGhost(G, v.hist[n], 6 * s, glowCol, 0.26 * (1 - n / v.hist.length));
    }
    G.glow((sk.hip[0] + sk.head[0]) / 2, (sk.hip[1] + sk.head[1]) / 2, 78 * s, glowCol, p.giant ? 0.45 : 0.3);
    const styleCol = attackColor(p.weapon, sk.variant);
    for (let n = 0; n + 1 < v.trail.length; n++) {
      const a = v.trail[n], b = v.trail[n + 1]; if (a.first) continue;
      const trailCol = attackColor(a.weapon || p.weapon, a.variant || 0);
      const al = 0.55 * (1 - a.age / 8); this.gTrail.fillStyle(trailCol, al);
      this.gTrail.fillTriangle(...a.base, ...a.tip, ...b.tip); this.gTrail.fillTriangle(...a.base, ...b.tip, ...b.base);
      A.line(...a.tip, ...b.tip, 3 * s, 0xffffff, al);
    }
    // 飘带是表现层附饰，不改变头部、拳头或武器的骨架坐标
    if (!p.dead && fxHigh) {
      const chain = this.scarves[i];
      for (let n = chain.length - 1; n > 0; n--) B.line(chain[n - 1].x, chain[n - 1].y, chain[n].x, chain[n].y, (5 - n * 0.45) * s, i ? 0xe1f4ff : 0xff713d, 0.9);
    }
    const part = (pts, color) => { bone(B, pts, 10 * s, INK); bone(B, pts, 6 * s, color); };
    const punch = sk.punch, rearPunch = sk.punchRear, kick = sk.kick;
    // 换手拳由远侧手出击；侧踢时双手护脸，攻击点在踢脚上。
    part(rearPunch ? sk.armF : sk.armB, farCol); part(sk.legB, farCol);
    if (punch && !rearPunch) {
      B.circle(sk.armB[4], sk.armB[5], 6 * s, INK);
      B.circle(sk.armB[4], sk.armB[5], 4.5 * s, farCol);
    }
    const torso = [...sk.hip, ...sk.sh]; bone(B, torso, 10 * s, INK); B.circle(...sk.head, 14 * s, INK);
    bone(B, torso, 6 * s, col); B.circle(...sk.head, 12 * s, col); part(sk.legA, col);
    if (punch && punch.active && punch.extension >= 0.3 && punch.elapsed <= WEAPONS.fist.hit + 3) {
      const e = punch.extension;
      if (sk.variant === 0) {
        const length = punch.handX + 9 - (punch.shoulderX + 4);
        B.put('p-wedge', sk.hand[0] + f * s * 9, sk.hand[1], f * s * length / WEDGE_LEN, s, 0, styleCol, e * 0.3);
        for (const offset of [-13, 0, 13]) { const from = sk.P(punch.handX - 48, punch.handY + offset), to = sk.P(punch.handX - 12, punch.handY + offset * 0.65); B.line(...from, ...to, 2 * s, 0xffffff, e * 0.7); }
      } else if (sk.variant === 1) {
        for (const offset of [-8, 8]) {
          const from = sk.P(punch.shoulderX - 16, punch.shoulderY + 24 + offset);
          const to = sk.P(punch.handX - 6, punch.handY + offset * 0.25);
          A.line(...from, ...to, 3 * s, styleCol, e * 0.7);
        }
      } else {
        // 侧踢速度线跟随真实踢脚，不能在护拳手上留下虚假的攻击光团。
        for (const offset of [-10, 0, 10]) {
          A.line(sk.strike[0] - f * s * 38, sk.strike[1] + offset * s,
            sk.strike[0] - f * s * 7, sk.strike[1] + offset * s * 0.4, 3 * s, styleCol, e * 0.75);
        }
      }
    }
    part(rearPunch ? sk.armB : sk.armF, col);
    if (punch && rearPunch) {
      B.circle(sk.armB[4], sk.armB[5], 6 * s, INK);
      B.circle(sk.armB[4], sk.armB[5], 4.5 * s, col);
    }
    const [hx, hy] = sk.headL, eye = sk.P(hx + 5, hy - 1);
    if (p.dead) { B.line(...sk.P(hx + 2, hy - 5), ...sk.P(hx + 8, hy + 1), 2 * s, 0x111111); B.line(...sk.P(hx + 8, hy - 5), ...sk.P(hx + 2, hy + 1), 2 * s, 0x111111); }
    else { B.circle(...eye, 2.5 * s, 0x111111); B.line(...sk.P(hx + 1, hy - 7), ...sk.P(hx + 9, hy - 5), 2 * s, 0x111111); }
    if (kick) {
      B.circle(...sk.hand, 6 * s, INK); B.circle(...sk.hand, 4.5 * s, col);
      const toeX = sk.strike[0] + f * 2 * s;
      B.ellipse(toeX, sk.strike[1], 18 * s, 10 * s, INK);
      B.ellipse(toeX, sk.strike[1], 14 * s, 6 * s, col);
      A.glow(...sk.strike, 26 * s, styleCol, 0.45 * punch.extension);
    } else if (punch) {
      const r = (5.5 + punch.extension * 2.5) * s;
      if (punch.active) A.glow(...sk.strike, r * 3.4, styleCol, 0.5 * punch.extension);
      B.circle(...sk.hand, r + 2 * s, 0xfff4dc); B.circle(...sk.hand, r, rearPunch ? farCol : col);
    }
    if (sk.showWeapon) {
      if (p.weapon === 'sword') A.line(...sk.blade.base, ...sk.blade.tip, 13 * s, styleCol, 0.28);
      else if (p.weapon === 'hammer') A.glow(...sk.blade.tip, 32 * s, styleCol, 0.35);
      if (fxHigh && p.hitT > 0 && sk.blade) {
        const key = p.weapon, charge = 1 - p.hitT / Math.max(1, w.hit);
        A.glow(...sk.blade.tip, (18 + charge * 26) * s, styleCol, 0.25 + charge * 0.35);
        if (key === 'hammer') for (let n = 0; n < 3; n++) {
          const angle = frame * 0.22 + n * Math.PI * 2 / 3, r = (12 + charge * 14) * s;
          A.put('p-star4', sk.blade.tip[0] + Math.cos(angle) * r, sk.blade.tip[1] + Math.sin(angle) * r,
            0.25, 0.25, angle, 0xb6f5ff, 0.8);
        }
      }
      B.put('w-' + p.weapon, ...sk.hand, f * s, s, f * sk.wang, 0xffffff, 1);
    }
    if (v.muzzle > 0 && sk.muzzle) {
      const key = v.muzzleWeapon || p.weapon, cfg = WEAPON_FX[key], k = v.muzzle / 5,
        variant = v.muzzleVariant || 0, muzzleCol = attackColor(key, variant);
      const angle = f * sk.wang + (f < 0 ? Math.PI : 0), [mx, my] = sk.muzzle;
      A.glow(mx, my, cfg.size * 1.8 * s, muzzleCol, k * 0.75);
      const spreads = key === 'shotgun' ? (variant === 1 ? [-0.18, 0, 0.18] : variant === 2 ? [-0.28, -0.09, 0.09, 0.28] : [-0.24, 0, 0.24]) : [0];
      for (const spread of spreads) {
        const a = angle + spread, len = cfg.size * k * s;
        A.line(mx, my, mx + Math.cos(a) * len, my + Math.sin(a) * len, (key === 'rocket' ? 12 : 5) * k * s, muzzleCol, k);
      }
      B.put('p-burst', mx, my, cfg.size * k * s / BURST_R, cfg.size * k * s / BURST_R * 0.6, angle + variant * 0.25, muzzleCol, k);
      if (variant) A.ring(mx, my, cfg.size * k * s * 0.65, muzzleCol, k * 0.55, variant === 1 ? 0.55 : 1);
      B.circle(mx, my, 5 * s * k, 0xffffff, k);
    }
  }

  drawParticles() {
    const B = this.bMain, A = this.bAdd;
    for (const p of particles) {
      const a = clamp(p.life / p.max, 0, 1), [c, ca] = rgba(p.color), al = a * ca;
      if (p.type === 'impact') {
        const size = p.size * (1 + (1 - a) * 0.45) / BURST_R;
        A.glow(p.x, p.y, size * BURST_R * 2.2, c, al * 0.6);
        B.put('p-burst', p.x, p.y, size * 1.12, size * 1.12, p.angle, 0xffffff, al);
        B.put('p-burst', p.x, p.y, size, size, p.angle, c, al); B.circle(p.x, p.y, size * BURST_R * 0.22, 0xffffff, al);
      } else if (p.type === 'ring') { A.ring(p.x, p.y, Math.max(1, p.r), c, al * 0.5); B.ring(p.x, p.y, Math.max(1, p.r), c, al); }
      else if (p.type === 'star') {
        const r = p.size * (0.4 + a * 0.6); A.glow(p.x, p.y, r * 2, c, al * 0.5);
        B.put('p-star4', p.x, p.y, r / STAR_R, r / STAR_R, 0, c, al);
      } else if (p.type === 'confetti') {
        const cos = Math.cos(p.life * 0.3) * 4, sin = Math.sin(p.life * 0.3) * 4;
        B.line(p.x - cos, p.y - sin, p.x + cos, p.y + sin, 4, c, al);
      } else if (p.type === 'spark') {
        A.line(p.x, p.y, p.x - p.vx * 2.4, p.y - p.vy * 2.4, 5, c, al * 0.4);
        B.line(p.x, p.y, p.x - p.vx * 2, p.y - p.vy * 2, 2, c, al);
      } else if (p.type === 'smoke') this.bBack.put('p-smoke', p.x, p.y, p.size / SMOKE_R, p.size / SMOKE_R, 0, c, al);
      else { if (p.drag) A.glow(p.x, p.y, p.size * 2.8, c, al * 0.6); B.circle(p.x, p.y, p.size || 2, c, al); }
    }
  }

  drawVisualEffects() {
    const A = this.bAdd, B = this.bMain;
    for (const fx of this.vfx) {
      const a = clamp(fx.life / fx.max, 0, 1);
      if (fx.kind === 'slash') A.put('p-slash', fx.x, fx.y, fx.size / SLASH_LEN, 1 + (1 - a), fx.rot, fx.col, a);
      else if (fx.kind === 'splash') A.ring(fx.x, fx.y, fx.r, fx.col, a * 0.6, 0.22);
      else if (fx.kind === 'shock') { A.ring(fx.x, fx.y, fx.r, fx.col, a * 0.8); A.glow(fx.x, fx.y, fx.r * 1.6, fx.col, a * 0.2); }
      else if (fx.kind === 'flare') A.put('p-star4', fx.x, fx.y, fx.size * a / STAR_R, fx.size * a / STAR_R,
        fx.rot + (1 - a) * 0.5, fx.col, a);
      else if (fx.kind === 'streak') {
        const length = fx.size * (0.4 + a * 0.6);
        A.line(fx.x, fx.y, fx.x - Math.cos(fx.rot) * length, fx.y - Math.sin(fx.rot) * length, 3 * a, fx.col, a);
      }
      else if (fx.kind === 'heal') { A.put('p-cross', fx.x, fx.y, fx.size / CROSS_R, fx.size / CROSS_R, 0, fx.col, a); A.glow(fx.x, fx.y, fx.size * 3, fx.col, a * 0.25); }
      else if (fx.kind === 'smoke') { const s = fx.size * (1 + (1 - a) * 0.8) / SMOKE_R; this.bBack.put('p-smoke', fx.x, fx.y, s, s, fx.rot, fx.col, a * 0.7); }
      else B.put('p-debris', fx.x, fx.y, fx.size / DEBRIS_R, fx.size / DEBRIS_R, fx.rot, fx.col, a);
    }
    for (const s of this.shells) B.put('p-shell', s.x, s.y, 0.6, 0.6, s.rot, 0xffffff, Math.min(1, s.life / 25));
    for (const bolt of this.bolts) {
      const a = bolt.life / bolt.max, G = this.gBolt;
      for (let n = 0; n + 1 < bolt.pts.length; n++) {
        const from = bolt.pts[n], to = bolt.pts[n + 1];
        if (bolt.bg) this.bMidAdd.line(...from, ...to, bolt.w * 3, bolt.col, a * 0.4);
        else { G.lineStyle(bolt.w * 3, bolt.col, a * 0.35); G.lineBetween(...from, ...to); }
        if (bolt.bg) this.bMidAdd.line(...from, ...to, bolt.w, 0xffffff, a);
        else { G.lineStyle(bolt.w, 0xffffff, a); G.lineBetween(...from, ...to); }
      }
    }
    if (fxHigh && this.koBurstT > 0) {
      const [x, y] = this.koOrigin, a = this.koBurstT / 40;
      for (let n = 0; n < 22; n++) {
        const angle = n * Math.PI * 2 / 22 + 0.13, r = 110 + (1 - a) * 220;
        A.put('p-speedline', x + Math.cos(angle) * r, y + Math.sin(angle) * r, 1.4, 0.4, angle, 0xfff5d4, a * 0.4);
      }
    }
  }

  drawFloaters() {
    const alive = new Set(floaters);
    for (const [fl, t] of this.floatMap) {
      if (alive.has(fl)) continue;
      t.setVisible(false); this.floatMap.delete(fl);
      if (!this.floatPool.has(t._sig)) this.floatPool.set(t._sig, []);
      this.floatPool.get(t._sig).push(t);
    }
    for (const fl of floaters) {
      let t = this.floatMap.get(fl);
      if (!t) { t = this.takeFloat(fl); t.setVisible(true); this.floatMap.set(fl, t); }
      t.setPosition(fl.x, fl.y).setAlpha(Math.min(1, fl.life / 25));
    }
  }
  takeFloat(fl) {
    const sig = fl.size + '|' + fl.color + '|' + fl.str, same = this.floatPool.get(sig);
    if (same && same.length) return same.pop();
    let t = null;
    if (this.floatCount >= 160) for (const spare of this.floatPool.values()) if (spare.length) { t = spare.pop(); break; }
    if (t) t.setStyle({ fontSize: fl.size + 'px', color: fl.color, strokeThickness: Math.max(3, fl.size / 7) });
    else { t = makeText(this, fl.size, fl.color, 'rgba(0,0,0,.75)').setDepth(70); this.floatCount++; }
    t.setText(fl.str); t._sig = sig; return t;
  }

  drawOverhead(p, label) {
    const show = state !== 'menu'; label.wins.setVisible(show); label.tag.setVisible(show); if (!show) return;
    const B = this.bOver, x = p.x, y = p.y - (p.dead ? 60 : 92 * p.scale + 30) - (p.giant && !p.dead ? 8 : 0), pc = hex(p.color);
    if (p.giant && !p.dead) {
      B.rect(x - 27, y + 25, 54, 6, 0, 0.55);
      if (p.giantT > 120 || frame % 10 < 5) B.rect(x - 26, y + 26, 52 * p.giantT / GIANT_TIME, 4, 0xffd700);
    }
    B.rect(x - 27, y + 16, 54, 8, 0, 0.55);
    B.rect(x - 26, y + 17, 52 * clamp(p.dispHp, 0, 100) / 100, 6, 0xffffff);
    B.rect(x - 26, y + 17, 52 * p.hp / 100, 6, p.hp > 30 ? pc : 0xff4d4d);
    setTxt(label.wins, String(p.wins)); label.wins.setPosition(x - 6, y - 8).setScale(1 + p.winPop / 40);
    label.tag.setPosition(x - 6 + label.wins.displayWidth / 2 + 16, y - 4);
    if (p.wins > p.opp.wins) B.put('p-crown', x - 6, y - 36 - p.winPop * 0.4, 1, 1, 0, 0xffffff, 1);
  }
}

/* ================= Hud：面板、倒计时、KO、暂停、菜单 ================= */
class HudScene extends Phaser.Scene {
  constructor() { super('Hud'); }
  create() {
    const vignette = this.textures.createCanvas('vignette', W, H);
    paintVignette(vignette.getContext(), W, H); vignette.refresh();
    this.add.image(0, 0, 'vignette').setOrigin(0).setDepth(0);
    this.fade = this.add.rectangle(W / 2, H / 2, W, H, 0).setDepth(1).setAlpha(0);
    const T = this.T = (x, y, size, color, o = {}) => makeText(this, size, color, o.stroke === undefined ? 'rgba(0,0,0,.75)' : o.stroke, o.weight)
      .setPosition(x, y).setOrigin(o.ox === undefined ? 0.5 : o.ox, 0.5).setDepth(o.depth || 6);
    const plate = (w, h, r, fill, stroke, lineWidth = 2) => [-2, -2, w + 4, h + 4, g => {
      g.fillStyle = fill; artRR(g, 0, 0, w, h, r); g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = lineWidth; g.stroke(); }
    }, 1];
    players.forEach((p, i) => bakePart(this, 'hud-panel-' + i, plate(340, 66, 12, 'rgba(10,10,30,.7)', p.color)));
    bakePart(this, 'hud-track', plate(312, 14, 7, 'rgba(0,0,0,.6)'));
    const image = (key, x, y, depth) => this.add.image(x, y, key).setOrigin(PART_META[key].ox, PART_META[key].oy).setDepth(depth);
    this.panels = players.map((p, i) => {
      const left = i === 0, x = left ? 24 : W - 364, bx = x + 14;
      const bar = c => this.add.rectangle(left ? bx : bx + 312, 54, 1, 10, c).setOrigin(left ? 0 : 1, 0).setDepth(5);
      return { items: [image('hud-panel-' + i, x, 16, 4), image('hud-track', bx, 52, 4)], lost: bar(0xffffff), hp: bar(hex(p.color)), color: hex(p.color) };
    });
    this.names = players.map((p, i) => T(i ? W - 38 : 38, 35, 18, p.color, { stroke: null, ox: i ? 1 : 0 }));
    this.weapons = players.map((p, i) => T(i ? W - 350 : 350, 35, 15, '#dddddd', { stroke: null, ox: i ? 0 : 1, weight: 'normal' }));
    this.roundText = T(W / 2, 28, 18, '#ffffff');
    this.score = [T(W / 2 - 36, 62, 38, P1.color), T(W / 2, 60, 32, '#ffffff').setText(':'), T(W / 2 + 36, 62, 38, P2.color)];
    this.hint = T(W / 2, H - 20, 13, '#ffffff', { weight: 'normal' }).setAlpha(0.8);
    this.combos = players.map((p, i) => T(i ? W - 45 : 45, 104, 26, p.color, { ox: i ? 1 : 0 }));
    this.hudItems = [...this.names, ...this.weapons, this.roundText, ...this.score, this.hint];
    for (const panel of this.panels) this.hudItems.push(...panel.items, panel.lost, panel.hp);
    this.count = T(W / 2, H / 2 - 40, 160, '#ffffff', { depth: 20 });
    this.stage = T(W / 2, H / 2 - 190, 48, '#ffffff', { depth: 20 });
    this.tip = T(W / 2, H / 2 - 140, 22, '#ffe9a8', { depth: 20 });
    this.fight = T(W / 2, H / 2 - 40, 150, '#ffdd55', { depth: 20 }).setText('FIGHT!');
    this.ko = T(W / 2, H / 2 - 90, 130, '#ff4d4d', { depth: 20 }).setText('K.O.');
    this.winText = T(W / 2, H / 2 + 20, 54, '#ffffff', { depth: 20 });
    this.koScore = T(W / 2, H / 2 + 85, 28, '#ffffff', { depth: 20 });
    this.finish = T(W / 2, 122, 30, '#ffe9a8', { depth: 20 }).setText('FINAL IMPACT');
    this.letterbox = [this.add.rectangle(0, 0, W, 1, 0).setOrigin(0).setDepth(3), this.add.rectangle(0, H, W, 1, 0).setOrigin(0, 1).setDepth(3)];
    this.pauseItems = [this.add.rectangle(W / 2, H / 2, W, H, 0, 0.6).setDepth(30),
      T(W / 2, H / 2 - 30, 72, '#ffffff', { depth: 31 }).setText('PAUSED'),
      T(W / 2, H / 2 + 40, 24, '#cccccc', { stroke: null, weight: 'normal', depth: 31 }).setText('Esc  Resume      M  Menu')];
    this.flash = this.add.rectangle(W / 2, H / 2, W, H, 0xffffff).setDepth(100).setAlpha(0);
    this.buildMenu(plate, image);
    this.fxButton = T(W - 16, H - 46, 13, '#b8d4ed', { ox: 1, stroke: null, depth: 45 });
    this.fxButton.setInteractive({ useHandCursor: true }).on('pointerdown', () => { fxHigh = !fxHigh; this.scene.get('World').syncPostFXState(); });
  }

  buildMenu(plate, image) {
    const T = (x, y, size, color, o = {}) => this.T(x, y, size, color, { depth: 42, ...o }), plain = { stroke: null, weight: 'normal' };
    this.title = T(W / 2, 115, 82, '#ffd23f').setText('STICKMAN BATTLE');
    this.record = T(W / 2, 686, 16, '#aaaaaa', plain);
    bakePart(this, 'menu-box', plate(840, 190, 16, 'rgba(255,255,255,.06)'));
    this.menuItems = [this.add.rectangle(W / 2, H / 2, W, H, 0x050514, 0.74).setDepth(40), image('menu-box', W / 2 - 420, 380, 41), this.title, this.record,
      T(W / 2, 188, 24, '#ffe9a8', plain).setText('Gifts from the sky · Grab weapons · Fight!'),
      T(W / 2, 596, 17, '#ffe9a8', plain).setText('Laser Sword · Thunder Hammer · Pistol · Shotgun · Rocket · Grenade · Medkit'),
      T(W / 2, 624, 18, '#ffd700', { stroke: null }).setText(`★ One golden SUPER GIFT per round: go GIANT for ${GIANT_TIME / 60}s and KO in two hits`),
      T(W / 2, 652, 16, '#bfe3ff', plain).setText('8 living arenas · Neon City & Storm Temple · New stage after every KO')];
    for (const b of MENU_BTNS) {
      const idle = 'btn-' + b.mode, hover = idle + '-hover';
      bakePart(this, idle, plate(b.w, b.h, 16, 'rgba(255,255,255,.08)', b.color));
      bakePart(this, hover, plate(b.w, b.h, 16, 'rgba(255,255,255,.18)', b.color, 4));
      const face = image(idle, b.x, b.y, 41);
      this.menuItems.push(face, T(b.x + b.w / 2, b.y + 36, 32, '#ffffff').setText(b.title), T(b.x + b.w / 2, b.y + 72, 17, '#cccccc', plain).setText(b.sub));
      b.zone = this.add.zone(b.x, b.y, b.w, b.h).setOrigin(0).setInteractive({ useHandCursor: true });
      b.zone.on('pointerover', () => face.setTexture(hover)); b.zone.on('pointerout', () => face.setTexture(idle));
      b.zone.on('pointerdown', () => { if (state === 'menu') { initAudio(); face.setTexture(idle); startGame(b.mode); } });
    }
    const columns = [[W / 2 - 210, P1.color, ['Yellow', 'A / D  Move', 'W  Jump (double jump)', 'S  Drop through platform', 'F or J  Attack']],
      [W / 2 + 210, P2.color, ['Blue', '← / →  Move', '↑  Jump (double jump)', '↓  Drop through platform', 'Enter or /  Attack']]];
    for (const [x, color, lines] of columns) lines.forEach((str, i) => this.menuItems.push(T(x, 410 + i * 34, i ? 18 : 22, i ? '#eeeeee' : color,
      { stroke: null, weight: i ? 'normal' : 'bold' }).setText(str)));
  }

  update() {
    const inGame = state !== 'menu';
    this.fade.setAlpha(clamp(Math.max(fadeT / 24, state === 'ko' ? 1 - stateT / 24 : 0), 0, 1));
    this.flash.setAlpha(clamp(flash * 0.04, 0, 0.32));
    setTxt(this.fxButton, `FX: ${fxHigh ? 'HIGH' : 'LOW'} · V`);
    for (const item of this.hudItems) item.setVisible(inGame);
    players.forEach((p, i) => {
      const c = HUD_EVENTS.combo[i], visible = inGame && state === 'fight' && c.timer > 0 && c.count >= 2;
      this.combos[i].setVisible(visible);
      if (visible) { setTxt(this.combos[i], `${c.count} HITS TAKEN`); this.combos[i].setScale(1 + c.pop * 0.015).setAlpha(Math.min(1, c.timer / 20)); }
    });
    if (inGame) {
      players.forEach((p, i) => {
        const panel = this.panels[i], wd = WEAPONS[p.weapon]; setTxt(this.names[i], p.name);
        const wt = p.weapon === 'fist' ? 'Fist' : `${wd.name} ×${p.ammo}`;
        setTxt(this.weapons[i], (p.giant ? `★GIANT ${Math.ceil(p.giantT / 60)}s · ` : 'Weapon: ') + wt, p.giant ? '#ffe066' : '#dddddd');
        // 长武器名与巨大化提示在同一行时自动缩小，避免覆盖名字
        this.weapons[i].setScale(Math.min(1, 235 / Math.max(1, this.weapons[i].width)));
        panel.lost.setSize(312 * clamp(p.dispHp, 0, 100) / 100, 10);
        panel.hp.setSize(312 * p.hp / 100, 10).setFillStyle(p.hp > 30 ? panel.color : 0xff4d4d);
        panel.items[0].setAlpha(1 - Math.min(0.25, HUD_EVENTS.panelShake[i] * 0.02));
      });
      setTxt(this.roundText, `Round ${round} · ${level.name}`); setTxt(this.score[0], String(P1.wins)); setTxt(this.score[2], String(P2.wins));
      setTxt(this.hint, mode === 1 ? 'Move: A/D or ←/→   Jump: W or ↑   Drop: S or ↓   Attack: F / J / Enter   Pause: Esc'
        : 'Yellow: A/D move  W jump  S drop  F/J attack      Blue: ←/→ move  ↑ jump  ↓ drop  Enter or / attack      Esc pause');
    }
    const counting = state === 'countdown'; this.count.setVisible(counting); this.stage.setVisible(counting); this.tip.setVisible(counting);
    if (counting) {
      const f = (stateT % 60) / 60 || 1; setTxt(this.count, String(Math.ceil(stateT / 60)));
      this.count.setAlpha(f).setScale((100 + (1 - f) * 60) / 160); setTxt(this.stage, `— ${level.name} —`); setTxt(this.tip, level.tip);
    }
    this.fight.setVisible(bannerT > 0 && inGame);
    if (bannerT > 0) this.fight.setAlpha(Math.min(1, bannerT / 20)).setScale((100 + (50 - bannerT)) / 150);
    const ko = state === 'ko', t = 220 - stateT, cinema = this.scene.get('World').koCinema;
    const closeup = ko && fxHigh && cinema && cinema.elapsed < 650;
    this.finish.setVisible(!!closeup);
    if (closeup) this.finish.setAlpha(Math.min(1, cinema.elapsed / 100));
    this.ko.setVisible(ko && !closeup); this.winText.setVisible(ko && !closeup && t > 30); this.koScore.setVisible(ko && !closeup && t > 60);
    if (ko) {
      this.ko.setScale(Math.min(1, 0.4 + t / 20)); setTxt(this.winText, winner ? `${winner.name} WIN!` : 'Double KO — Draw!', winner ? winner.color : '#ffffff');
      setTxt(this.koScore, `Score  ${P1.wins} : ${P2.wins}`);
    }
    this.letterbox.forEach(b => { b.setVisible(ko && fxHigh); b.setSize(W, 26 + (cinema ? cinema.strength * 18 : 0)); });
    this.pauseItems.forEach(item => item.setVisible(paused && inGame));
    this.menuItems.forEach(item => item.setVisible(!inGame)); MENU_BTNS.forEach(b => { b.zone.input.enabled = !inGame; });
    if (!inGame) { this.title.setY(115 + Math.sin(frame * 0.05) * 4); setTxt(this.record, `Record   Yellow ${P1.wins} : ${P2.wins} Blue      (press R to reset)`); }
  }
}

/* ================= 启动 ================= */
const game = new Phaser.Game({
  type: Phaser.AUTO, width: W, height: H, parent: 'game', backgroundColor: '#070a18', banner: false,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  audio: { noAudio: true }, input: { keyboard: false }, scene: [WorldScene, HudScene],
});
