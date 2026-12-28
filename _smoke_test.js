const fs = require('fs');
const assert = require('node:assert/strict');
// 先测逻辑与骨架，再用引擎替身验证表现层的状态隔离、事件检测与资源上限；WebGL 画面另在浏览器验证
const src = fs.readFileSync(__dirname + '/core.js', 'utf8') + '\n' + fs.readFileSync(__dirname + '/rig.js', 'utf8').replace("'use strict';", '');
const noop = () => {};
const ctxStub = new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 20 }) : (k in t ? t[k] : (k.startsWith('create') ? () => ({ addColorStop: noop }) : noop)), set: (t, k, v) => (t[k] = v, true) });
const canvas = { getContext: () => ctxStub, addEventListener: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }), width: 0, height: 0, style: {} };
const handlers = {};
global.document = { getElementById: () => canvas, createElement: () => ({ getContext: () => ctxStub }) };
global.addEventListener = (n, f) => handlers[n] = f;
global.localStorage = { getItem: () => null, setItem: noop };
global.performance = { now: () => 0 };
global.requestAnimationFrame = noop;
global.window = {};
const spoken = [];
global.window.speechSynthesis = { cancel: noop, getVoices: () => [{ lang: 'en-US' }], speak: u => spoken.push(u.text) };
global.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
const run = new Function(src + `
return {
  step, update, render: () => {}, startGame, getPunchPose, keys, makeRig, rigTick, rigPose,
  get state(){return state}, P1, P2,
  get gifts(){return gifts}, get particles(){return particles}, get freeze(){return freeze},
  get round(){return round}, players, setWeapon:(player, weapon)=>player.setWeapon(weapon),
  LEVELS, setLevel, Gift, SFX, get level(){return level}, get levelIndex(){return levelIndex},
  get GRAV(){return GRAV}, get PLATFORMS(){return PLATFORMS}, get projectiles(){return projectiles},
  prepare(facing = 1, distance = 90) {
    setLevel(0); resetField(); state = 'fight'; paused = false; keys.clear(); pressed.clear();
    giftTimer = 1e9; premiumAt = 0;
    P1.ai = P2.ai = null; P1.reset(400, facing); P2.reset(400 + facing * distance, -facing);
  }
};`);
if (!process.env.SMOKE_VISUAL_ONLY) {
const g = run();
g.prepare();
const guardPose = g.getPunchPose(g.P1);
g.P1.attack();
for (let logicFrame = 1; logicFrame < 6; logicFrame++) {
  g.update(); g.render();
  assert.equal(g.P2.hp, 100, '拳头伸直前不能提前扣血');
  if (logicFrame === 3) assert.ok(g.getPunchPose(g.P1).handX < guardPose.handX, '必须先后拉蓄力');
}
g.update(); g.render();
const contactPose = g.getPunchPose(g.P1);
assert.equal(contactPose.extension, 1, '第6帧必须完全伸臂');
assert.ok(contactPose.handX - guardPose.handX >= 45, '出拳必须有明显的伸展距离');
assert.ok(Math.hypot(contactPose.handX - contactPose.shoulderX, contactPose.handY - contactPose.shoulderY) > 60, '伸直后的手臂应超过60像素');
assert.equal(g.P2.hp, 93, '加长的拳头必须能命中90像素外的对手');
assert.equal(g.P2.hurtDir, 1);
assert.ok(g.P2.vx >= 9, '命中必须有明显的击退');
assert.ok(g.freeze >= 5, '命中必须有短暂的打击停顿');
assert.equal(g.particles.filter(particle => particle.type === 'impact').length, 1, '命中必须产生一个爆点');
const impact = g.particles.find(particle => particle.type === 'impact');
assert.equal(impact.x, g.P2.x - 16, '爆点应位于对手身体边缘');
assert.equal(impact.y, g.P1.y + contactPose.handY, '爆点应与拳头高度一致');
for (let logicFrame = 0; logicFrame < 20; logicFrame++) { g.update(); g.render(); }
assert.equal(g.P2.hp, 93, '同一拳只能造成一次伤害');
assert.equal(g.getPunchPose(g.P1).active, false, '攻击结束应收拳');

for (const [facing, distance, expectedHp] of [[-1, 90, 93], [1, 110, 100], [1, -70, 100]]) {
  g.prepare(facing, distance); g.P1.attack();
  for (let logicFrame = 0; logicFrame < 6; logicFrame++) { g.update(); g.render(); }
  assert.equal(g.P2.hp, expectedHp, `朝向${facing}、距离${distance}的命中判定错误`);
  if (expectedHp === 100) assert.equal(g.particles.some(particle => particle.type === 'impact'), false, '挥空不能显示命中爆点');
}

g.prepare(1, 137); g.keys.add('KeyD'); g.P1.vx = 6.3; g.P1.attack();
for (let logicFrame = 0; logicFrame < 6; logicFrame++) { g.update(); g.render(); }
assert.equal(g.P2.hp, 93, '移动出拳必须按绘制时的位置判定命中');

g.prepare(); g.P1.attack(); g.P1.damage(6, -4, -2);
for (let logicFrame = 0; logicFrame < 6; logicFrame++) { g.update(); g.render(); }
assert.equal(g.P2.hp, 100, '受击必须取消尚未打出的攻击');
assert.equal(g.P1.pendW, null);

g.prepare(); g.P1.damage(6, -5, -2);
for (let logicFrame = 0; logicFrame < 9; logicFrame++) g.update();
assert.ok(g.P1.stun <= 0 && g.P1.hurt > 0);
g.P1.attack();
for (let logicFrame = 0; logicFrame < 6; logicFrame++) { g.update(); g.render(); }
assert.equal(g.getPunchPose(g.P1).extension, 1, '硬直结束后的合法出拳不能被残留闪白隐藏');
console.log('OK punch: windup, reach, timing, mirrored hit, miss, moving hit, impact, interruption, recovery');

// ---------- 角色动作：画出来的拳头必须和命中判定用的位置一致 ----------
for (const [facing, scale, landing] of [[1, 1, 0], [-1, 1, 0], [1, 1.5, 0], [1, 1, 1]]) {
  g.prepare(facing, 300); g.P1.scale = scale;
  const rig = g.makeRig(); rig.land = landing;   // 刚落地还在下蹲时出拳，拳头也不能偏
  g.P1.attack();
  for (let i = 0; i < 12; i++) {
    g.update(); g.rigTick(g.P1, rig);
    const punch = g.getPunchPose(g.P1), pose = g.rigPose(g.P1, rig, false);
    if (!punch.active) continue;
    assert.ok(Math.abs(pose.hand[0] - (g.P1.x + facing * scale * punch.handX)) < 1e-6, '拳头的横向位置必须和判定一致');
    assert.ok(Math.abs(pose.hand[1] - (g.P1.y + scale * punch.handY)) < 1e-6, '拳头的高度必须和判定一致');
  }
}
// 肢体长度固定：反向运动学算出来的腿不能被拉长或压短
g.prepare(); g.keys.add('KeyD');
{
  const rig = g.makeRig();
  for (let i = 0; i < 40; i++) {
    g.update(); g.rigTick(g.P1, rig);
    for (const leg of [rig.hist[0].legA, rig.hist[0].legB]) {
      assert.ok(Math.abs(Math.hypot(leg[2] - leg[0], leg[3] - leg[1]) - 23) < 1e-6, '大腿长度应为 23');
      assert.ok(Math.abs(Math.hypot(leg[4] - leg[2], leg[5] - leg[3]) - 23) < 1e-6, '小腿长度应为 23');
    }
  }
  assert.ok(rig.run > 0.9, '跑起来后应切到跑步姿势');
}
g.keys.clear();
console.log('OK rig: drawn fist matches the hit test (both facings, giant, while landing), limb lengths stay fixed');

// ---------- 贴到边缘自动转身面向中线 ----------
for (const [wallKey, towardCenter, startX] of [['KeyA', 1, 200], ['KeyD', -1, 1080]]) {
  // 一路朝墙走：途中面朝前进方向，贴到边缘后转向中线，按住不放也保持
  g.prepare(); g.P1.reset(startX, towardCenter); g.P2.reset(640, 1); g.keys.add(wallKey);
  let sawForward = false;
  for (let i = 0; i < 120; i++) {
    g.update();
    const distanceToWall = towardCenter === 1 ? g.P1.x : 1280 - g.P1.x;
    if (distanceToWall > 60) { assert.equal(g.P1.facing, -towardCenter, '离边缘还远时应面朝前进方向'); sawForward = true; }
    if (distanceToWall <= 24) assert.equal(g.P1.facing, towardCenter, '贴到边缘必须转身面向中线');
  }
  assert.ok(sawForward, '测试应覆盖走向边缘的过程');
  assert.ok((towardCenter === 1 ? g.P1.x : 1280 - g.P1.x) <= 20, '应已贴到边缘');
  assert.equal(g.P1.facing, towardCenter);
  // 按住朝墙的方向开枪，子弹也必须飞向场内
  g.setWeapon(g.P1, 'pistol'); g.P1.cd = 0; g.keys.add('KeyF'); g.update(); g.keys.delete('KeyF');
  assert.equal(g.projectiles.length, 1);
  assert.equal(Math.sign(g.projectiles[0].vx), towardCenter, '贴边时不能朝墙开枪');
  // 按住朝墙的方向出拳，能打到站在场内一侧的对手
  g.prepare(); g.P1.reset(towardCenter === 1 ? 16 : 1264, -towardCenter); g.P2.reset(g.P1.x + towardCenter * 90, -towardCenter);
  g.keys.add(wallKey); g.keys.add('KeyF');
  for (let i = 0; i < 8; i++) g.update();
  assert.equal(g.P2.hp, 93, '贴边时按住朝墙方向出拳也应打向场内');
  // 离开边缘后恢复正常：朝哪边走就面向哪边
  g.prepare(); g.P1.reset(640, towardCenter); g.P2.reset(100, 1); g.keys.add(wallKey);
  for (let i = 0; i < 5; i++) g.update();
  assert.equal(g.P1.facing, -towardCenter, '场地中间不应强制面向中线');
  g.keys.clear();
}
// 巨人身体更宽，贴边的位置也跟着外移
g.prepare(); g.P1.reset(60, -1); g.P2.reset(640, 1); g.P1.giant = true; g.P1.giantT = 480; g.P1.scale = 1.5; g.keys.add('KeyA');
for (let i = 0; i < 60; i++) g.update();
assert.ok(g.P1.x >= 24 && g.P1.x <= 28, '巨人应贴在自己身宽对应的边缘位置'); assert.equal(g.P1.facing, 1, '巨人贴边同样要转身');
// 被打飞到边缘、没有任何按键时也会转向中线
g.prepare(); g.P1.reset(640, 1); g.P2.reset(60, -1); g.P2.damage(10, -30, -2);
for (let i = 0; i < 40; i++) g.update();
assert.equal(g.P2.facing, 1, '被击退到边缘也应面向中线');
g.keys.clear();
console.log('OK edge turn: faces the centre line at both walls, shots and punches go inward, normal facing elsewhere');

// ---------- 关卡：每次 KO 换一关，主题各不相同 ----------
const runUntil = (condition, limit, label) => {
  for (let i = 0; i < limit; i++) { if (condition()) return i; g.step(); g.render(); }
  assert.fail(label + ' 超时');
};
assert.ok(g.LEVELS.length >= 4);
assert.equal(new Set(g.LEVELS.map(level => level.name)).size, g.LEVELS.length, '关卡名不能重复');
for (const name of ['Forest', 'Meadow', 'Snowfield', 'Space']) assert.ok(g.LEVELS.some(level => level.name === name), '缺少关卡 ' + name);
g.startGame(2);
const visited = [];
for (let roundNumber = 1; roundNumber <= g.LEVELS.length + 1; roundNumber++) {
  assert.equal(g.round, roundNumber);
  assert.equal(g.levelIndex, (roundNumber - 1) % g.LEVELS.length, 'KO 后必须切到下一关');
  assert.equal(g.GRAV, g.level.grav);
  assert.equal(g.PLATFORMS.length, g.level.plats.length + 1);
  assert.ok(g.PLATFORMS[0].solid && g.P1.plat === g.PLATFORMS[0], '换关后玩家必须站在新关卡的地面上');
  visited.push(g.level.name);
  runUntil(() => g.state === 'fight', 400, '倒计时');
  g.P2.damage(500, 5, -3);
  runUntil(() => g.round === roundNumber + 1, 800, 'KO 转场');
}
assert.equal(visited[g.LEVELS.length], visited[0], '关卡轮完后循环');
assert.equal(g.LEVELS[3].grav < g.LEVELS[0].grav, true, '太空应为低重力');
assert.equal(g.LEVELS[2].slip > g.LEVELS[0].slip, true, '冰面应更滑');
console.log('OK levels:', visited.slice(0, g.LEVELS.length).join(' -> '));

// ---------- KO 语音播报：英文说出谁赢了 ----------
spoken.length = 0;
g.startGame(2); runUntil(() => g.state === 'fight', 400, '倒计时');
g.P2.damage(500, 5, -3); runUntil(() => g.round === 2, 800, 'KO 转场');
assert.deepEqual(spoken, ['Yellow wins!'], '黄色获胜应播报一次 Yellow wins!');
spoken.length = 0;
runUntil(() => g.state === 'fight', 400, '倒计时');
g.P1.damage(500, -5, -3); runUntil(() => g.round === 3, 800, 'KO 转场');
assert.deepEqual(spoken, ['Blue wins!'], '蓝色获胜应播报 Blue wins!');
spoken.length = 0;
runUntil(() => g.state === 'fight', 400, '倒计时');
g.P1.damage(500, -5, -3); g.P2.damage(500, 5, -3); runUntil(() => g.round === 4, 800, 'KO 转场');
assert.equal(spoken.length, 1); assert.ok(/draw/i.test(spoken[0]), '平局也要播报');
console.log('OK voice: announces the winner in English after each KO');

// ---------- 高级礼物：每局一个，更大，不消失 ----------
g.startGame(2);
runUntil(() => g.state === 'fight', 400, '倒计时');
let premiumSeen = 0, previous = 0;
for (let i = 0; i < 3000; i++) {
  g.step();
  const count = g.gifts.filter(gift => gift.premium).length;
  if (count > previous) premiumSeen += count - previous;
  previous = count;
}
assert.equal(premiumSeen, 1, '每局只能掉一个高级礼物');
assert.equal(g.gifts.filter(gift => gift.premium).length, 1, '高级礼物不应过期消失');
const premiumGift = new g.Gift(true), normalGift = new g.Gift();
assert.ok(premiumGift.half > normalGift.half * 1.4 && premiumGift.h > normalGift.h * 1.4, '高级礼物必须明显更大');
assert.equal(premiumGift.content, 'giant');

// ---------- 巨大化：变大 + 两下 KO ----------
const settle = () => { for (let i = 0; i < 160; i++) g.update(); };
const faceOff = distance => {
  g.P2.x = g.P1.x + distance; g.P2.y = g.P1.y; g.P2.vx = g.P2.vy = 0; g.P2.stun = 0;
  g.P1.cd = 0; g.P1.anim = 0; g.P1.facing = 1; g.P1.vx = 0;
};
g.prepare();
g.P2.damage(7, 1, 0);
assert.equal(g.P2.hp, 93, '普通攻击伤害不变');
g.prepare();
g.P1.x = 400; g.P1.pickup(premiumGift);
assert.equal(g.P1.giant, true);
// 变大过程：2~3 秒，「嘟」一下大一级，每一下都有声音、光环和文字
const originalDoot = g.SFX.doot, dootFrames = [], dootSteps = [];
let growFrame = 0, peak = 1, growFrames = 0;
g.SFX.doot = step => { dootFrames.push(growFrame); dootSteps.push(step); };
const levelScales = [];
for (growFrame = 0; growFrame < 240; growFrame++) {
  const doots = dootFrames.length;
  g.update(); g.render();
  peak = Math.max(peak, g.P1.scale);
  if (dootFrames.length > doots) {
    assert.ok(g.particles.some(particle => particle.type === 'ring'), '每一下嘟都要有光环');
    assert.ok(g.particles.some(particle => particle.type === 'star'), '每一下嘟都要有星星');
  }
  if (g.P1.growT > 0 && g.P1.growT % 30 === 0) levelScales.push(g.P1.scale);
  if (!growFrames && g.P1.growT === 0) growFrames = growFrame + 1;
}
g.SFX.doot = originalDoot;
assert.ok(growFrames >= 120 && growFrames <= 180, '变大过程应持续 2~3 秒，实际帧数 ' + growFrames);
assert.ok(dootFrames.length >= 3, '至少嘟三下，实际 ' + dootFrames.length);
assert.deepEqual(dootSteps, dootSteps.map((_, index) => index), '嘟的音调应逐级升高');
for (let i = 1; i < dootFrames.length; i++) assert.equal(dootFrames[i] - dootFrames[i - 1], dootFrames[1] - dootFrames[0], '嘟的节奏应均匀');
for (let i = 1; i < levelScales.length; i++) assert.ok(levelScales[i] > levelScales[i - 1] + 0.05, '每嘟一下体型应大一级');
assert.ok(peak > 1.5, '每一下应先撑过头再缩回，峰值 ' + peak);
assert.equal(g.P1.scale, 1.5, '最终体型应为 1.5 倍');
assert.equal(g.P2.scale, 1);
faceOff(100); g.P1.attack();
for (let i = 0; i < 6; i++) { g.update(); g.render(); }
assert.equal(g.P2.hp, 50, '巨人第一拳至少打掉半管血');
assert.equal(g.P2.dead, false);
faceOff(100); g.P1.attack();
for (let i = 0; i < 6; i++) { g.update(); g.render(); }
assert.equal(g.P2.dead, true, '巨人第二拳必须 KO');

// 加过血也挡不住第二下
g.prepare(); g.P1.pickup(new g.Gift(true)); settle();
faceOff(100); g.P1.attack(); for (let i = 0; i < 6; i++) g.update();
g.P2.hp = 100;
faceOff(100); g.P1.attack(); for (let i = 0; i < 6; i++) g.update();
assert.equal(g.P2.dead, true, '第二下无论剩多少血都 KO');

// 霰弹枪：一枪多颗弹丸只算一下，第二枪 KO
for (let trial = 0; trial < 30; trial++) {
  g.prepare(); g.P1.pickup(new g.Gift(true)); settle(); g.setWeapon(g.P1, 'shotgun');
  faceOff(130); g.P1.attack(); for (let i = 0; i < 12; i++) g.update();
  assert.equal(g.P2.dead, false, '一枪霰弹不能直接秒杀');
  assert.ok(g.P2.hp <= 50, '巨人霰弹第一枪至少半管血，剩余 ' + g.P2.hp);
  faceOff(130); g.P1.attack(); for (let i = 0; i < 12; i++) g.update();
  assert.equal(g.P2.dead, true, '巨人霰弹第二枪必须 KO');
}

// 火箭炮自伤不吃巨人加成；其余武器也是两下
for (const weapon of ['sword', 'hammer', 'pistol', 'rocket']) {
  g.prepare(); g.P1.pickup(new g.Gift(true)); settle(); g.setWeapon(g.P1, weapon);
  const distance = weapon === 'rocket' ? 320 : 110;
  for (let hitNumber = 1; hitNumber <= 2; hitNumber++) {
    faceOff(distance); g.P1.attack();
    for (let i = 0; i < 40 && g.P2.hp === (hitNumber === 1 ? 100 : 50); i++) g.update();
    if (hitNumber === 1) assert.equal(g.P2.hp, 50, weapon + ' 第一下应打掉半管血');
  }
  assert.equal(g.P2.dead, true, weapon + ' 第二下必须 KO');
  assert.equal(g.P1.hp, 100, weapon + ' 不应误伤自己');
}

// 巨人身体变大，受击范围也跟着变大
g.prepare(1, 100); g.P2.pickup(new g.Gift(true)); settle();
g.P2.x = g.P1.x + 100; g.P2.vx = 0; g.P1.cd = 0; g.P1.facing = 1; g.P1.attack();
for (let i = 0; i < 6; i++) g.update();
assert.equal(g.P2.hp, 93, '普通人打巨人仍是普通伤害');

// ---------- 巨大化维持 8 秒，然后嘟嘟嘟变回原样 ----------
g.prepare(); g.P1.pickup(new g.Gift(true));
for (let i = 0; i < 150; i++) g.update();
assert.equal(g.P1.growT, 0); assert.equal(g.P1.scale, 1.5); assert.equal(g.P1.giant, true);
const shrinkDoots = [];
g.SFX.doot = step => shrinkDoots.push(step);
let giantFrames = 0;
while (g.P1.giant && giantFrames < 2000) {
  g.update(); g.render(); giantFrames++;
  if (g.P1.giant) { assert.equal(g.P1.scale, 1.5, '维持期间体型不变'); assert.equal(shrinkDoots.length, 0); }
}
assert.equal(giantFrames, 480, '巨大化应正好维持 8 秒（从变大完成算起）');
assert.ok(g.particles.some(particle => particle.type === 'ring'), '开始变小时要有特效');
let shrinkFrames = 1;
const shrinkLevels = [];
while (g.P1.shrinkT > 0 && shrinkFrames < 400) {
  g.update(); g.render(); shrinkFrames++;
  assert.equal(g.P1.giant, false);
  if (g.P1.shrinkT > 0 && g.P1.shrinkT % 30 === 0) shrinkLevels.push(g.P1.scale);
}
g.SFX.doot = originalDoot;
assert.ok(shrinkFrames >= 120 && shrinkFrames <= 180, '变小过程应持续 2~3 秒，实际帧数 ' + shrinkFrames);
assert.deepEqual(shrinkDoots, [4, 3, 2, 1, 0], '变小时嘟的音调应逐级降低');
assert.equal(shrinkLevels.length, 4);
for (let i = 1; i < shrinkLevels.length; i++) assert.ok(shrinkLevels[i] < shrinkLevels[i - 1] - 0.05, '每嘟一下体型应小一级');
assert.equal(g.P1.scale, 1, '最终必须变回原样');
assert.equal(g.P1.top, g.P1.y - 92, '受击范围也要变回原样');
for (let i = 0; i < 300; i++) g.update();
assert.equal(g.P1.scale, 1); assert.equal(g.P1.giant, false, '变回原样后不会再次变大');
faceOff(90); g.P1.attack();
for (let i = 0; i < 6; i++) g.update();
assert.equal(g.P2.hp, 93, '变回原样后攻击恢复普通伤害');
// 开始变小的那一刻起，攻击加成就结束
g.prepare(); g.P1.pickup(new g.Gift(true));
for (let i = 0; i < 150 + 480 + 10; i++) g.update();
assert.ok(g.P1.shrinkT > 0 && g.P1.scale > 1.3, '此时应正在变小');
faceOff(100); g.P1.attack();
for (let i = 0; i < 6; i++) g.update();
assert.equal(g.P2.hp, 93, '变小过程中已没有攻击加成');
// 维持期最后一刻打出的仍是重击
g.prepare(); g.P1.pickup(new g.Gift(true));
for (let i = 0; i < 150 + 470; i++) g.update();
faceOff(100); g.P1.attack();
for (let i = 0; i < 6; i++) g.update();
assert.equal(g.P2.hp, 50, '维持期内的攻击仍是重击');

// 高级礼物不在开局单独降临：它是本局依次掉落的礼物中的某一个，且不是第一个
const premiumOrders = new Set();
for (let trial = 0; trial < 40; trial++) {
  g.startGame(2);
  runUntil(() => g.state === 'fight', 400, '倒计时');
  const dropped = [];
  let dropFrames = [];
  for (let i = 0; i < 1500 && !dropped.some(gift => gift.premium); i++) {
    g.step();
    for (const gift of g.gifts) if (!dropped.includes(gift)) { dropped.push(gift); dropFrames.push(i); }
  }
  const order = dropped.findIndex(gift => gift.premium) + 1;
  assert.ok(order >= 2, '高级礼物不能是开局第一个，也不能缺席，实际顺序 ' + order);
  assert.ok(order <= 3, '高级礼物不能来得太晚，实际顺序 ' + order);
  assert.equal(dropped[0].premium, false, '第一个礼物必须是普通礼物');
  assert.ok(dropFrames[order - 1] - dropFrames[order - 2] >= 200, '高级礼物应按正常的掉落节奏出现，而不是额外加投');
  premiumOrders.add(order);
}
assert.deepEqual([...premiumOrders].sort(), [2, 3], '高级礼物应随机出现在第 2 或第 3 个');

// 电脑能从地面一路跳上去拿到任意平台上的高级礼物（不能在下面原地跳）
let aiRoutes = 0, slowest = 0;
for (let levelNumber = 0; levelNumber < g.LEVELS.length; levelNumber++) {
  for (const [platX, platY, platW] of g.LEVELS[levelNumber].plats) {
    for (const offset of [0.15, 0.5, 0.85]) {
      for (const startX of [40, 450, 640, 900, 1240]) {
        g.prepare(); g.setLevel(levelNumber);
        g.P1.reset(20, 1); g.P2.reset(startX, -1); g.P2.ai = { jumpCd: 0 };
        const gift = new g.Gift(true);
        gift.x = platX + platW * offset; gift.y = platY; gift.landed = true;
        g.gifts.push(gift);
        let frames = 0;
        while (!g.P2.giant && frames < 1500) { g.update(); frames++; if (g.state !== 'fight') break; }
        assert.equal(g.P2.giant, true, `电脑拿不到礼物：${g.LEVELS[levelNumber].name} 平台(${platX},${platY}) 偏移${offset} 起点${startX}`);
        aiRoutes++; slowest = Math.max(slowest, frames);
      }
    }
  }
}
console.log('OK AI reaches premium gift on every platform: routes=', aiRoutes, 'slowest frames=', slowest);
console.log('OK premium gift & giant: one per round as the 2nd or 3rd drop, bigger, 2.5s doot-doot grow, lasts 8s, doot-doot shrink back, two-hit KO for every weapon');

g.prepare();
g.startGame(1);
// 让黄色也由 AI 控制，跑满对局
g.P1.ai = { jumpCd: 0 };
const ws = ['sword', 'hammer', 'pistol', 'shotgun', 'rocket', 'grenade'];
let rounds = 0, lastRound = 1, giants = 0, wasGiant = false;
const levelsPlayed = new Set(), rigs = [g.makeRig(), g.makeRig()];
const flat = pose => [pose.hip, pose.sh, pose.head, pose.hand, pose.legA, pose.legB, pose.armF, pose.armB, pose.blade ? pose.blade.tip : [], pose.muzzle || []].flat();
for (let i = 0; i < 60000; i++) {
  if (i % 900 === 0) { g.setWeapon(g.P1, ws[(i / 900) % 6 | 0]); g.setWeapon(g.P2, ws[(i / 900 + 3) % 6 | 0]); }
  g.step(); if (i % 5 === 0) g.render();
  // 动作层跟着整场对局跑：任何状态下都不能算出无效坐标
  g.players.forEach((player, index) => {
    g.rigTick(player, rigs[index]);
    assert.ok(flat(rigs[index].hist[0]).every(Number.isFinite), '骨架坐标出现无效数值，武器 ' + player.weapon);
  });
  levelsPlayed.add(g.level.name);
  const anyGiant = g.P1.giant || g.P2.giant;
  if (anyGiant && !wasGiant) giants++;
  wasGiant = anyGiant;
  assert.ok(g.P1.y <= 660 && g.P2.y <= 660 && Number.isFinite(g.P1.x + g.P2.x + g.P1.scale + g.P2.scale), '玩家位置异常');
  if (g.round !== lastRound) { rounds++; lastRound = g.round; }
}
assert.equal(levelsPlayed.size, g.LEVELS.length, '长跑应覆盖所有关卡');
console.log('OK frames=60000 rounds finished=', rounds, 'giants=', giants, 'levels=', levelsPlayed.size, 'wins', g.P1.wins, g.P2.wins, 'state', g.state);
}

// ---------- 表现层回归：引擎替身不模拟 WebGL，只验证绘制输入与隔离边界 ----------
global.Phaser = {
  Scene: class {}, Game: class {}, AUTO: 0, WEBGL: 2,
  BlendModes: { ADD: 1 }, Scale: { FIT: 0, CENTER_BOTH: 0 },
  Renderer: { WebGL: { Pipelines: { PostFXPipeline: class {} } } },
};
const visual = new Function(src + '\n' + fs.readFileSync(__dirname + '/art.js', 'utf8') + '\n' + fs.readFileSync(__dirname + '/view.js', 'utf8') + `
  return { WorldScene, P1, P2, players, LEVELS, WEAPONS, PARTS, ART, STAGE_DECO, paintLayer, bakePart,
    resetField, setLevel, update, step, rigTick, rigPose, getPunchPose, makeRig, attackColor, makeAttackStyle,
    getParticles:()=>particles,
    getProjectiles:()=>projectiles, getClock:()=>({state,stateT,round,slow,freeze,winner:winner&&winner.idx}),
    pause:value=>{paused=value;}, press:code=>{pressed.add(code);},
    fight:()=>{state='fight';paused=false;mode=2;keys.clear();pressed.clear();giftTimer=1e9;premiumAt=0;},
    hold:(i,value)=>{const code=i?'Enter':'KeyF';if(value)keys.add(code);else keys.delete(code);},
    low:()=>{fxHigh=false;}, high:()=>{fxHigh=true;}, hud:HUD_EVENTS,
    menu:()=>{state='menu';}, countdown:()=>{state='countdown';},
    getState:()=>JSON.stringify({players,projectiles,gifts,particles,floaters,round,GRAV,LEVELS,state,stateT,slow,freeze},
      (key,value)=>['opp','owner','ai','plat'].includes(key)?undefined:value)
  };`)();
const world = new visual.WorldScene();
const camera = { zoom: 1, scrollX: 0, scrollY: 0, setZoom(z) { this.zoom = z; }, setScroll(x, y) { this.scrollX = x; this.scrollY = y; } };
const textStub = () => {
  const t = { displayWidth: 20, width: 20 };
  for (const name of ['setVisible','setText','setColor','setPosition','setAlpha','setScale','setOrigin','setDepth','setStyle']) t[name] = () => t;
  return t;
};
const brushStub = () => {
  const b = {};
  for (const method of ['begin','end','put','circle','ellipse','glow','ring','line','rect']) b[method] = (...args) => {
    assert.ok(args.filter(a => typeof a === 'number').every(Number.isFinite), method + ' 收到无效绘制数值');
  };
  return b;
};
Object.assign(world, {
  game: {renderer:{type:0}}, cameras: { main: camera }, add: { text: textStub }, textures: { createCanvas:()=>({getContext:()=>ctxStub,refresh:noop}) },
  gTrail: {clear:noop,fillStyle:noop,fillTriangle:noop}, gBolt: {clear:noop,lineStyle:noop,lineBetween:noop}, clouds: [], layers: [],
  floatPool: new Map(), floatMap: new Map(), floatCount: 0,
  labels: visual.players.map(()=>({wins:textStub(),tag:textStub()})),
});
world.brushes = [];
for (const key of ['bSkyFX','bMidFX','bMidAdd','bCloud','bDecal','bBack','bGlow','bMain','bAdd','bNear','bOver']) {
  world[key] = brushStub(); world.brushes.push(world[key]);
}
for (const key of Object.keys(visual.PARTS)) visual.bakePart(world, key, visual.PARTS[key]);
const prepareVisual = (index = 0, weapon = 'fist', distance = 90) => {
  visual.setLevel(index); visual.resetField(); visual.fight();
  visual.P1.reset(400,1); visual.P2.reset(400+distance,-1); visual.P1.setWeapon(weapon);
  world.rigs = visual.players.map(visual.makeRig); world.scarves = visual.players.map(p=>world.makeScarf(p));
  world.prevP = visual.players.map(p=>world.snapPlayer(p)); world.prevProjs = new Map(); world.seenExplosions = new WeakSet();
  world.seenImpacts=new WeakSet(); world.seenBulletSparks=new WeakSet(); world.projectileFX=new WeakMap();
  world.attackStyles=visual.players.map(visual.makeAttackStyle);
  world.koCinema=null; world.motion=visual.players.map(()=>null); world.motionAge=0; world.motionSpan=1000/60;
  world.zoom=1; world.cx=640; world.cy=360; world.kick=0; world.prevFreeze=0; world.acc=0;
  world.prevState = 'fight'; world.prevRound = visual.getClock().round; world.vfx = []; world.shells = []; world.bolts = []; world.decals = [];
  world.wave = {active:false,x:0.5,y:0.5,r:0,maxR:0.6,str:0,width:0.08};
  world.chroma=world.impactFlash=world.koBurstT=world.stormFlash=0;
  world.koOrigin=[640,360]; world.stageActors=[]; world.buildLevel();
};
const tickVisual = () => {
  const before=visual.players.map((p,i)=>world.motionSample(p,world.rigs[i]));
  const wasSlow=visual.getClock().slow>0;
  visual.update(); world.detectCombatEvents(true);
  world.captureMotion(before,wasSlow); world.tickVisualSystems(); world.tickScarves();
};
for (let index=0; index<visual.LEVELS.length; index++) {
  prepareVisual(index);
  assert.ok(visual.ART[visual.LEVELS[index].name] && visual.STAGE_DECO[visual.LEVELS[index].name], '关卡必须有独立美术与平台装饰');
  for (const key of ['sky','far','mid','near','stage','front']) visual.paintLayer(ctxStub,visual.LEVELS[index],key);
  world.tickStageActors(); const before=visual.getState(); world.draw();
  assert.equal(visual.getState(),before,'绘制与动态背景不得修改逻辑状态');
}
for (const weapon of Object.keys(visual.WEAPONS)) {
  prepareVisual(0,weapon,weapon==='rocket'?320:90); visual.P1.attack();
  for (let n=0;n<(weapon==='grenade'?100:40);n++) { tickVisual(); world.draw(); }
}
prepareVisual();
for(let n=0;n<400;n++) world.spawnVfx({kind:'debris',x:400,y:600,col:0xffffff,life:1,max:1});
assert.equal(world.vfx.length,220,'高画质视觉粒子应有硬上限');
world.tickVisualSystems(); assert.equal(world.vfx.length,0,'到期视觉粒子必须回收');
visual.low(); for(let n=0;n<100;n++) world.spawnVfx({kind:'debris',x:400,y:600,col:0xffffff,life:1,max:1});
assert.equal(world.vfx.length,60,'低画质视觉粒子应有更低上限'); visual.high();
prepareVisual(0,'rocket',55); visual.P1.attack(); tickVisual();
assert.ok(world.vfx.some(fx=>fx.kind==='smoke'&&fx.size===42),'同帧生成并爆炸的火箭也必须出现爆炸烟团');
const explosionCount=world.vfx.filter(fx=>fx.kind==='smoke'&&fx.size===42).length;
world.detectCombatEvents();
assert.equal(world.vfx.filter(fx=>fx.kind==='smoke'&&fx.size===42).length,explosionCount,'同一爆炸不可重复触发视觉事件');
visual.countdown(); world.detectCombatEvents();
assert.equal(world.vfx.length+world.shells.length+world.bolts.length+world.decals.length,0,'新局必须清空旧战斗特效');
// ---------- 武器事件：真实命中、挥空、最后一发、延迟命中与投射物回收 ----------
for (const weapon of ['fist','sword','hammer']) {
  prepareVisual(0,weapon,60); visual.P1.attack();
  for(let n=0;n<visual.WEAPONS[weapon].hit;n++) tickVisual();
  assert.equal(visual.P2.hp,100-visual.WEAPONS[weapon].dmg,'表现升级不可修改近战伤害');
  assert.ok(world.vfx.some(fx=>fx.weapon===weapon&&fx.kind==='streak'),'真实近战命中必须有专属特效 '+weapon);
  const count=world.vfx.length; world.detectCombatEvents(); assert.equal(world.vfx.length,count,'近战命中不得重复触发');
  prepareVisual(0,weapon,400); visual.P1.attack();
  for(let n=0;n<visual.WEAPONS[weapon].hit;n++) tickVisual();
  assert.equal(visual.P2.hp,100,'挥空不可附加伤害');
  assert.ok(!world.vfx.some(fx=>fx.kind==='streak'),'挥空不可冒出命中爆点');
}
for (const weapon of ['pistol','shotgun']) {
  prepareVisual(0,weapon,55); visual.P1.ammo=1; world.prevP=visual.players.map(p=>world.snapPlayer(p));
  visual.P1.attack(); tickVisual();
  assert.equal(world.rigs[0].muzzleWeapon,weapon,'最后一发枪口特效必须保留武器类型');
  assert.ok(world.vfx.some(fx=>fx.weapon===weapon&&fx.kind==='streak'),'贴脸同帧命中必须有枪械特效 '+weapon);
  assert.ok(world.vfx.length<=220);
}
prepareVisual(0,'pistol',160); visual.P1.attack();
for(let n=0;n<12;n++) tickVisual();
assert.ok(world.vfx.some(fx=>fx.weapon==='pistol'&&fx.kind==='streak'),'延迟命中使用真实弹丸类型');
prepareVisual(0,'grenade',450); visual.P2.x=100; world.prevP=visual.players.map(p=>world.snapPlayer(p)); visual.P1.attack();
let bounced=false;
for(let n=0;n<100;n++) {
  tickVisual();
  if(world.vfx.some(fx=>fx.weapon==='grenade'&&fx.max===12)) bounced=true;
  world.draw();
}
assert.ok(bounced,'手雷真实反弹应有反馈');
assert.equal(visual.getProjectiles().length,0,'爆炸后投射物必须回收');
prepareVisual(0,'rocket',55); visual.P1.attack(); tickVisual();
assert.ok(world.vfx.some(fx=>fx.weapon==='rocket'&&fx.kind==='streak'),'火箭爆炸要有独立火焰碎片');
assert.equal(visual.hud.combo[0].count,1,'火箭自伤只显示自身受击，不记为对手连击');
// 空中挥锤不在虚空画裂纹。
prepareVisual(0,'hammer',400); visual.P1.y=480; visual.P1.onGround=false; visual.P1.attack();
for(let n=0;n<12;n++) tickVisual(); assert.equal(world.decals.length,0,'空中挥锤不得产生悬空裂纹');

// ---------- KO 镜头：真实 KO 后才启动，显示副本不改物理与结算 ----------
prepareVisual(0,'sword',60); visual.P2.hp=10; world.prevP=visual.players.map(p=>world.snapPlayer(p));
visual.P1.attack(); for(let n=0;n<5;n++) tickVisual();
assert.equal(visual.getClock().state,'ko'); assert.equal(visual.getClock().stateT,220);
assert.equal(visual.getClock().slow,50,'沿用原 KO 慢动作计数');
assert.ok(world.koCinema,'最后一击必须启动终结镜头');
assert.equal(world.koCinema.victim,1);
world.updateCinema(180);
for(let n=0;n<20;n++) world.updateCamera(1000/60);
assert.ok(camera.zoom>1.5&&camera.zoom<1.9,'终结镜头应推近，缩放有界');
const clock=JSON.stringify(visual.getClock()), before=visual.getState();
world.weaponImpact('hammer',500,550); world.tickVisualSystems(); world.updatePostFX(); world.draw();
assert.equal(visual.getState(),before,'额外特效和渲染不得改变战斗状态');
assert.equal(JSON.stringify(visual.getClock()),clock,'镜头不得改变倒计时、胜者和减速');
world.motion[1]={from:{x:480,y:650,deathRot:0.1,tumble:0.2},to:{x:500,y:640,deathRot:0.3,tumble:0.6}};
world.motionAge=25; world.motionSpan=50;
const rendered=world.renderFighter(visual.P2,1);
assert.equal(rendered.p.x,490); assert.equal(rendered.p.y,645); assert.equal(rendered.rig.tumble,0.4);
assert.notStrictEqual(rendered.p,visual.P2); assert.equal(visual.getState(),before,'慢动作插值只改变显示副本');
visual.pause(true); const cinemaAge=world.koCinema.elapsed, cameraState=JSON.stringify(camera);
world.updateCinema(100); world.updateCamera(100); world.update(0,1000/60);
assert.equal(world.koCinema.elapsed,cinemaAge,'暂停时终结镜头不得推进');
assert.equal(JSON.stringify(camera),cameraState,'暂停时镜头必须静止'); visual.pause(false);
visual.low(); world.updateCinema(1); assert.equal(world.koCinema.strength,0);
assert.strictEqual(world.renderFighter(visual.P2,1).p,visual.P2,'LOW 不进行额外插值'); visual.high();
world.updateCinema(1800); assert.equal(world.koCinema.strength,0,'特写必须自动拉回');
visual.menu(); world.update(0,1000/60); assert.equal(world.koCinema,null,'返回菜单清除终结镜头');
prepareVisual(); assert.equal(world.koCinema,null,'普通攻击不触发 KO 特写');
// 通过真实 World 固定步长走完 KO，验证只结算一次并正常进入下一关。
prepareVisual(0,'sword',60); visual.P2.hp=10; world.prevP=visual.players.map(p=>world.snapPlayer(p));
visual.P1.attack(); let finished=false, score;
for(let n=0;n<420;n++) {
  world.update(n*1000/60,1000/60);
  const c=visual.getClock();
  if(c.state==='ko'&&score===undefined) score=visual.P1.wins;
  if(c.state==='countdown') { finished=true; break; }
}
assert.ok(finished,'终结镜头不能阻塞换局'); assert.equal(visual.P1.wins,score,'KO 只能结算一次');
assert.equal(world.koCinema,null); assert.equal(world.vfx.length+world.decals.length,0,'新局必须清空终结演出');
// ---------- 每人每武器的连续三式：真实按住攻击、独立计数、同帧去重 ----------
for (const weapon of Object.keys(visual.WEAPONS)) {
  prepareVisual(0,weapon,700); visual.hold(0,true);
  const variants=[], expected=weapon==='rocket'?3:4;
  let serial=0;
  for(let n=0;n<230&&variants.length<expected;n++) {
    world.update(n*1000/60,1000/60);
    const style=world.attackStyles[0];
    if(style.serial!==serial) {
      assert.equal(style.key,weapon,'循环期间不能串到其他武器');
      variants.push(style.variant); serial=style.serial;
      const count=style.counts[weapon], state=visual.getState(); world.draw(); world.detectCombatEvents();
      assert.equal(style.counts[weapon],count,'重复绘制和事件检测不得推进招式');
      assert.equal(visual.getState(),state,'姿势与特效不得回写战斗状态');
    }
  }
  visual.hold(0,false);
  assert.deepEqual(variants,expected===3?[0,1,2]:[0,1,2,0],'按住攻击必须循环三式 '+weapon);
  assert.equal(world.attackStyles[1].serial,0,'双方招式计数必须独立');
}
prepareVisual(0,'sword',700); visual.P2.setWeapon('hammer');
visual.hold(0,true); visual.hold(1,true);
for(let n=0;n<100;n++) world.update(n*1000/60,1000/60);
visual.hold(0,false); visual.hold(1,false);
assert.equal(world.attackStyles[0].counts.sword,5); assert.equal(world.attackStyles[1].counts.hammer,3);
assert.notStrictEqual(world.attackStyles[0].counts,world.attackStyles[1].counts,'双方武器计数不可共用');
visual.pause(true); const sequences=JSON.stringify(world.attackStyles);
for(let n=0;n<10;n++) world.update(n*1000/60,1000/60);
assert.equal(JSON.stringify(world.attackStyles),sequences,'暂停不得推进招式'); visual.pause(false);
// 对称姿态与原判定：拳头精确保持一致，其余武器只旋转，不伸长骨骼/武器。
for(const weapon of Object.keys(visual.WEAPONS)) for(const facing of [-1,1]) for(const scale of [1,1.5]) {
  prepareVisual(0,weapon,700); const p=visual.P1, poses=[];
  p.facing=facing; p.scale=scale; p.attack();
  p.anim=p.animMax-(visual.WEAPONS[weapon].hit||2);
  const state=visual.getState();
  for(const variant of [0,1,2]) {
    const v=visual.makeRig(); v.attackWeapon=weapon; v.attackVariant=variant;
    const pose=visual.rigPose(p,v,false); poses.push(pose);
    assert.ok([pose.wang,...pose.hand,...pose.hip,...pose.legA,...pose.legB,...pose.armF,...pose.armB].every(Number.isFinite));
    for(const chain of [pose.legA,pose.legB]) for(let n=0;n<4;n+=2)
      assert.ok(Math.abs(Math.hypot(chain[n+2]-chain[n],chain[n+3]-chain[n+1])-23*scale)<1e-7,'所有变式腿骨长度固定');
    for(const chain of [pose.armB,...(weapon==='fist'?[]:[pose.armF])]) for(let n=0;n<4;n+=2)
      assert.ok(Math.abs(Math.hypot(chain[n+2]-chain[n],chain[n+3]-chain[n+1])-(n===0?18:17)*scale)<1e-7,'所有变式手臂骨长固定');
    if(weapon==='fist') {
      const exact=visual.getPunchPose(p);
      assert.ok(Math.abs(pose.strike[0]-(p.x+facing*scale*exact.handX))<1e-7);
      assert.ok(Math.abs(pose.strike[1]-(p.y+scale*exact.handY))<1e-7);
      assert.deepEqual(pose.kick?pose.legA.slice(4):pose.hand,pose.strike,'实际拳头或踢脚必须对齐攻击点');
      assert.equal(pose.sh[0],p.x+facing*scale*exact.shoulderX);
      assert.equal(pose.sh[1],p.y+scale*exact.shoulderY);
    }
    if(pose.blade) assert.ok(Math.abs(Math.hypot(pose.blade.tip[0]-pose.blade.base[0],pose.blade.tip[1]-pose.blade.base[1])-
      (weapon==='sword'?48:44)*scale)<1e-7,'武器长度不可随招式变长');
    world.rigs[0]=v; world.draw();
  }
  const signatures=poses.map(pose=>JSON.stringify([pose.armB,pose.legA,pose.hip,pose.wang]));
  assert.equal(new Set(signatures).size,3,'同武器必须有三种不同姿态 '+weapon);
  assert.equal(visual.getState(),state,'计算不同姿态不能修改逻辑状态');
}
for(const variant of [0,1,2]) for(const facing of [-1,1]) for(const scale of [1,1.5])
for(const context of ['landing','air','hurt']) {
  prepareVisual(0,'fist',700); const p=visual.P1, v=visual.makeRig();
  p.facing=facing; p.scale=scale; p.vx=facing*5; p.attack();
  v.attackWeapon='fist'; v.attackVariant=variant; v.land=context==='landing'?1:0;
  if(context==='air') { p.onGround=false; p.vy=-5; v.air=1; }
  if(context==='hurt') { p.hurt=4; p.hurtDir=-facing; }
  for(let elapsed=0;elapsed<20;elapsed++) {
    p.anim=p.animMax-elapsed;
    const exact=visual.getPunchPose(p), pose=visual.rigPose(p,v,false);
    if(!pose.kick || elapsed>=6&&elapsed<=9) {
      assert.ok(Math.abs(pose.strike[0]-(p.x+facing*scale*exact.handX))<1e-7,'出拳及侧踢接触阶段不能移动判定点');
      assert.ok(Math.abs(pose.strike[1]-(p.y+scale*exact.handY))<1e-7);
    }
    assert.deepEqual(pose.armF.slice(4),pose.hand,'绘制手臂末端必须对齐实际手，不能充当虚假的踢击点');
    assert.deepEqual(pose.kick?pose.legA.slice(4):pose.hand,pose.strike);
    for(const chain of [pose.legA,pose.legB]) for(let n=0;n<4;n+=2)
      assert.ok(Math.abs(Math.hypot(chain[n+2]-chain[n],chain[n+3]-chain[n+1])-23*scale)<1e-7,'提膝、踢出和收腿不能拉长腿骨');
  }
}
// 三式不能仅靠颜色：两拳换手，第三式踢脚出击且双手护脸，LOW 也保留这些轮廓。
for(const high of [true,false]) for(const facing of [-1,1]) for(const scale of [1,1.5]) {
  high?visual.high():visual.low();
  prepareVisual(0,'fist',700); const p=visual.P1, poses=[];
  p.facing=facing; p.scale=scale; p.attack(); p.anim=p.animMax-visual.WEAPONS.fist.hit;
  const state=visual.getState();
  for(const variant of [0,1,2]) {
    const v=visual.makeRig(); v.attackWeapon='fist'; v.attackVariant=variant;
    const pose=visual.rigPose(p,v,false); poses.push(pose);
    const mainLines=[],addLines=[],glows=[], originalMain=world.bMain.line, originalAdd=world.bAdd.line, originalGlow=world.bAdd.glow;
    world.bMain.line=(...args)=>{originalMain(...args);mainLines.push(args);};
    world.bAdd.line=(...args)=>{originalAdd(...args);addLines.push(args);};
    world.bAdd.glow=(...args)=>{originalGlow(...args);glows.push(args);};
    try { world.drawFighter(p,v,0); }
    finally { world.bMain.line=originalMain; world.bAdd.line=originalAdd; world.bAdd.glow=originalGlow; }
    const indexOfArm=arm=>mainLines.findIndex(args=>arm.slice(0,4).every((value,n)=>value===args[n]));
    const attackIndex=indexOfArm(pose.armF), guardIndex=indexOfArm(pose.armB);
    assert.ok(attackIndex>=0&&guardIndex>=0,'出拳手和护拳手必须实际绘制');
    assert.equal(attackIndex<guardIndex,variant===1,'交叉拳应由远侧手出击，其余两式由近侧手出击');
    assert.equal(addLines.length,[0,2,3][variant],'直拳、换手拳和侧踢速度线应有不同形状，LOW 也保留');
    assert.deepEqual(pose.armF.slice(4),pose.hand);
    assert.deepEqual(pose.kick?pose.legA.slice(4):pose.hand,pose.strike);
    assert.ok(glows.some(args=>args[0]===pose.strike[0]&&args[1]===pose.strike[1]),'攻击光必须画在实际拳头或踢脚上');
    if(pose.kick) {
      assert.ok(!glows.some(args=>args[0]===pose.hand[0]&&args[1]===pose.hand[1]),'侧踢时护拳手不能冒出攻击光团');
      assert.ok(Math.hypot(pose.hand[0]-pose.sh[0],pose.hand[1]-pose.sh[1])<20*scale,'侧踢时前手应护脸而非继续伸拳');
    }
  }
  assert.deepEqual(poses.map(pose=>pose.punchRear),[false,true,false]);
  assert.deepEqual(poses.map(pose=>pose.kick),[false,false,true]);
  const elbowDistance=(a,b)=>Math.hypot(a.armF[2]-b.armF[2],a.armF[3]-b.armF[3]);
  assert.ok(elbowDistance(poses[0],poses[1])>=8*scale,'换手拳保留适度肘部差异');
  assert.ok(Math.abs(poses[1].hip[0]-poses[0].hip[0])<6*scale,'换手拳不应夸张扭腰');
  assert.ok(poses[0].legA[5]-poses[2].legA[5]>60*scale,'第三式必须踢腿，不能仍用拳头假装侧踢');
  assert.ok(Math.hypot(poses[2].strike[0]-poses[2].hand[0],poses[2].strike[1]-poses[2].hand[1])>40*scale,'踢脚与护拳手应明确分开');
  assert.ok(Math.abs(poses[2].legB[5]-p.y)<1e-7,'地面侧踢的支撑脚应落地');
  assert.equal(visual.getState(),state,'轮廓与层次变化不得回写战斗状态');
}
visual.high();
// 第三式完整提膝、踢出、收腿；挥出特效跟脚，受击中断和动画结束后恢复普通姿势。
prepareVisual(0,'fist',700); world.attackStyles[0].counts.fist=2; visual.P1.attack();
for(let n=0;n<visual.WEAPONS.fist.hit;n++) tickVisual();
const kickStart=visual.rigPose(visual.P1,world.rigs[0],false);
const kickShock=world.vfx.find(fx=>fx.phase==='swing'&&fx.kind==='shock');
assert.ok(kickShock); assert.equal(kickShock.x,kickStart.strike[0]); assert.equal(kickShock.y,kickStart.strike[1]);
const kickPhases=[0,3,6,9,19,20].map(elapsed=>{
  visual.P1.anim=visual.P1.animMax-elapsed;
  return visual.rigPose(visual.P1,world.rigs[0],false);
});
assert.ok(kickPhases[0].strike[1]-kickPhases[1].strike[1]>20,'先提膝而不是直接闪到出脚位置');
assert.ok(kickPhases[1].strike[1]-kickPhases[2].strike[1]>30,'提膝后踢出');
assert.ok(Math.hypot(kickPhases[4].legA[4]-kickPhases[5].legA[4],kickPhases[4].legA[5]-kickPhases[5].legA[5])<8,'收腿末帧应接近待机脚位');
assert.equal(kickPhases[5].kick,false);
visual.P1.anim=14; visual.P1.damage(7,-9,-3);
assert.equal(visual.rigPose(visual.P1,world.rigs[0],false).kick,false,'被打断不得继续显示踢击');
// 每一式仍然在原帧命中、扣原伤害；命中特效使用这一下的变式。
for(const weapon of ['fist','sword','hammer']) for(const variant of [0,1,2]) {
  prepareVisual(0,weapon,60); world.attackStyles[0].counts[weapon]=variant;
  visual.P1.attack();
  for(let n=0;n<visual.WEAPONS[weapon].hit;n++) {
    tickVisual();
    assert.equal(visual.P2.hp,n===visual.WEAPONS[weapon].hit-1?100-visual.WEAPONS[weapon].dmg:100,'变式不能提前命中或增伤');
  }
  assert.ok(world.vfx.some(fx=>fx.weapon===weapon&&fx.variant===variant&&fx.kind==='streak'),
      '命中特效对应实际招式 '+weapon+'/'+variant+' / '+JSON.stringify(world.attackStyles[0]));
  assert.ok(world.vfx.some(fx=>fx.weapon===weapon&&fx.variant===variant&&fx.col===visual.attackColor(weapon,variant)));
}
// 被打断不会凭动画消失生成下一式；切武器各自记住循环，新局完全清零。
prepareVisual(0,'sword',700); visual.P1.attack(); tickVisual();
const started=world.attackStyles[0].serial;
visual.P1.damage(7,-9,-3); world.detectCombatEvents();
assert.equal(world.attackStyles[0].serial,started,'受击中断不可误判为新攻击');
visual.P1.hurt=visual.P1.stun=0; visual.P1.setWeapon('hammer'); visual.P1.attack(); tickVisual();
assert.equal(world.attackStyles[0].variant,0,'另一种武器从第一式开始');
visual.P1.setWeapon('sword'); visual.P1.attack(); tickVisual();
assert.equal(world.attackStyles[0].variant,1,'切回武器继续自己的招式循环');
visual.countdown(); world.detectCombatEvents();
assert.ok(world.attackStyles.every(style=>style.serial===0&&Object.keys(style.counts).length===0),'换局清空双方全部招式');
assert.ok(world.rigs.every(v=>v.attackVariant===0&&v.trail.length===0));
// 最后一发和同帧生成/命中也只推进一次；弹丸保存发射时的变式，不能跟随后续攻击改变。
for(const weapon of ['pistol','shotgun','rocket']) {
  prepareVisual(0,weapon,55); world.attackStyles[0].counts[weapon]=2; visual.P1.ammo=1;
  world.prevP=visual.players.map(p=>world.snapPlayer(p)); visual.P1.attack(); tickVisual();
  assert.equal(world.attackStyles[0].counts[weapon],3,'最后一发只计一次');
  assert.equal(world.rigs[0].muzzleVariant,2);
  assert.ok(world.vfx.some(fx=>fx.weapon===weapon&&fx.variant===2&&fx.kind==='streak'),'同帧命中保留最后一发的变式');
}
prepareVisual(0,'pistol',700); world.attackStyles[0].counts.pistol=1; visual.P1.attack(); tickVisual();
const bullet=visual.getProjectiles()[0]; assert.equal(world.projectileFX.get(bullet).variant,1);
world.startAttackStyle(0,'pistol'); world.trackProjectileEffects();
assert.equal(world.projectileFX.get(bullet).variant,1,'旧弹丸不能被新招式重新染色');
visual.low(); prepareVisual(0,'sword',700); visual.hold(0,true);
for(let n=0;n<55;n++) world.update(n*1000/60,1000/60); visual.hold(0,false);
assert.ok(world.attackStyles[0].counts.sword>=3,'LOW 也保留三式姿态'); assert.ok(world.vfx.length<=60); visual.high();
console.log('OK visuals: 8 arenas, read-only rendering, weapon events, KO cinema, 3-style held attacks, distinct punch/punch/kick silhouettes, guarded hands, foot-anchored streaks in HIGH+LOW, fixed hit timing/damage/lengths, interruption/reset/projectile variants');
