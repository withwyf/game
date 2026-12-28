// 火柴人大乱斗 · 角色动作：根据逻辑层的角色状态，算出每一帧的骨架（世界坐标）。
// 纯计算，不依赖引擎也不画图；view.js 拿结果去画，_smoke_test.js 也会直接测这里。
'use strict';

// 每个角色一份的动作状态：各种过渡用的平滑量、残影和武器拖尾的历史
const makeRig = () => ({ run: 0, air: 0, land: 0, lean: 0, wasGround: true, lastVy: 0, tumble: 0, back: null, hist: [], trail: [], striking: false, muzzle: 0, px: 0, attackVariant: 0, attackWeapon: null, attackSerial: 0 });

// 两节肢体的反向运动学：已知根部 a 和末端 b，求中间关节。bend 取 ±1 决定关节朝哪一侧弯
function rigIK(ax, ay, bx, by, l1, l2, bend) {
  let dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  if (d < 0.001) { dx = 0; dy = 1; d = 1; }
  const reach = clamp(d, Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
  bx = ax + dx / d * reach; by = ay + dy / d * reach;
  const angle = Math.atan2(dy, dx) + bend * Math.acos(clamp((l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), -1, 1));
  return [ax + Math.cos(angle) * l1, ay + Math.sin(angle) * l1, bx, by];
}

// 算出当前姿势。局部坐标：原点在脚底，x 朝角色面向的方向，y 向下为正。
// advance 为 true 时顺便推进后手的平滑（每个逻辑帧一次）；画图时传 false，只读不改
function rigPose(p, v, advance) {
  const PI = Math.PI, w = WEAPONS[p.weapon], s = p.scale, f = p.facing, dead = p.dead;
  const punch = p.weapon === 'fist' && !dead ? getPunchPose(p) : null;
  const atk = p.anim > 0 && !dead, k = atk ? 1 - p.anim / p.animMax : 0;
  const variant = atk && v.attackWeapon === p.weapon ? (v.attackVariant || 0) : 0;
  const flourish = atk ? Math.sin(PI * k) : 0;
  const kick = !!(punch && punch.active && variant === 2);
  const kickLift = kick ? (punch.elapsed < 3 ? easeOut(punch.elapsed / 3)
    : punch.elapsed <= w.hit + 3 ? 1 : Math.sqrt(punch.extension)) : 0;
  const reaction = dead ? 0 : p.hurt / 16, hurtLocal = p.hurtDir * f * reaction;
  const wAir = dead ? 0 : v.air, wRun = dead ? 0 : v.run * (1 - wAir), wIdle = 1 - wAir - wRun;
  const mix = (a, b, c) => [a[0] * wIdle + b[0] * wRun + c[0] * wAir, a[1] * wIdle + b[1] * wRun + c[1] * wAir];
  const t = p.walk, breath = !atk && p.hurt <= 0 && !dead ? Math.sin(frame * 0.08) * wIdle : 0;
  let lean = dead ? 0 : v.lean + hurtLocal * 20, crouch = dead ? 0 : v.land * 9, lunge = 0;
  let fa1 = 0, fa2 = 0, wang = 0, grip = null, striking = false;   // grip：后手沿武器方向扶在离前手多远的位置

  // 前手和武器的角度（沿用 v2 的数值，保证武器看起来的长度和判定范围一致），顺带决定身体怎么配合
  if (dead) { fa1 = PI / 2 - 0.3; fa2 = PI / 2; }
  else if (punch) { lean = punch.shoulderX; lunge = punch.extension; }
  else if (w.type === 'melee') {
    const wind = (w.hit * 0.6) / w.anim, heavy = p.weapon === 'hammer';
    if (atk) {
      const swing = k < wind ? -(k / wind) : easeOut((k - wind) / (1 - wind));   // -1 蓄力到顶 … +1 挥到底
      let a = k < wind ? lerp(-1.0, -2.4, k / wind) : lerp(-2.4, 1.1, easeOut((k - wind) / (1 - wind)));
      if (variant) {
        // 上撩、横斩 / 侧挥、过顶砸：只改显示角度，武器长度与出招时序不变。
        const angles = heavy ? (variant === 1 ? [0.2, 1.1, -0.3, -1.5] : [-1.2, -2.9, 0.35, 1.6])
          : (variant === 1 ? [0.3, 1.25, -0.55, -1.9] : [-0.3, -1.45, 0.05, 0.9]);
        const contact = w.hit / w.anim;
        a = k < wind ? lerp(angles[0], angles[1], k / wind)
          : k < contact ? lerp(angles[1], angles[2], easeOut((k - wind) / (contact - wind)))
          : lerp(angles[2], angles[3], easeOut((k - contact) / (1 - contact)));
      }
      fa1 = a; fa2 = a + 0.15; wang = fa2;
      lean += swing * (heavy ? 11 : 8); lunge = Math.max(0, swing);
      if (heavy) { crouch += Math.max(0, swing) * 8; grip = -9; }
      lean += (variant === 1 ? -5 : variant === 2 ? 7 : 0) * flourish;
      crouch += (variant === 2 ? 5 : 0) * flourish;
      lunge *= variant === 1 ? 0.7 : variant === 2 ? 1.3 : 1;
      striking = k > wind && k < 0.9;
    } else { fa1 = PI / 2 - 0.6 + Math.sin(t) * 0.15 * wRun; fa2 = -0.5; wang = fa2 - 0.6; }
  } else if (w.type === 'gun' || w.type === 'rocket') {
    const recoil = atk ? p.anim / p.animMax : 0;
    fa1 = -0.08 - recoil * (variant === 1 ? 0.22 : variant === 2 ? 0.48 : 0.35); fa2 = fa1; wang = fa2;
    lean -= recoil * (w.recoil || 1) * (variant === 2 ? 1.6 : 1.2);
    if (variant === 1) crouch += recoil * 7;
    if (p.weapon !== 'pistol') grip = p.weapon === 'shotgun' ? 17 : 15;
    else if (variant === 1) grip = 5;
  } else {
    if (atk) { const a = lerp(variant === 1 ? -3.0 : variant === 2 ? -0.9 : -2.5,
      variant === 1 ? -0.25 : variant === 2 ? 0.8 : 0.4, easeOut(k));
      fa1 = a; fa2 = a + 0.2; lean += lerp(-5, 8, easeOut(k)); lunge = easeOut(k); }
    else { fa1 = PI / 2 - 0.5; fa2 = -0.7; }
    wang = fa2;
  }

  // 躯干。出拳时肩膀和拳头必须和 getPunchPose 完全一致（命中判定用的是它），所以那时不叠加落地下蹲
  const bob = wRun * (1.5 - Math.abs(Math.sin(t)) * 3), exact = punch && punch.active;
  // 两拳保留精确拳头坐标；第三式提膝侧踢，接触阶段踢脚对齐原判定点。
  const punchStyle = punch && punch.active ? flourish : 0;
  const hip = [lean * 0.2 - (variant === 1 ? 6 : 0) * punchStyle,
    -44 + crouch + bob - (variant === 1 ? 2 : 0) * punchStyle];
  if (kick) {
    hip[0] = lerp(hip[0], punch.shoulderX + 30, punch.extension);
    hip[1] = lerp(hip[1], -40 + reaction * 4, punch.extension);
  }
  const shY = -68 + reaction * 4 + breath + (exact ? 0 : crouch * 0.8 + bob * 0.6);
  const sh = [lean, shY], shA = [lean, shY + 2], head = [lean * 1.2 - hurtLocal * 5 +
    (variant === 1 ? 3 : 0) * punchStyle - (kick ? 4 * punch.extension : 0),
    shY - 15 - (variant === 1 ? 2 : 0) * punchStyle];

  // 腿：先定脚的位置（站立 / 跑步 / 腾空三套按权重混合），再反推膝盖
  const fall = clamp(p.vy / 12 * 0.5 + 0.5, 0, 1);
  let footA = mix([9 + lunge * 11, 0], [Math.sin(t) * 19, -Math.max(0, Math.cos(t)) * 13], [lerp(13, 6, fall), lerp(-17, -3, fall)]);
  let footB = mix([-9 - lunge * 7, 0], [-Math.sin(t) * 19, -Math.max(0, -Math.cos(t)) * 13], [lerp(-7, -11, fall), lerp(-5, -11, fall)]);
  if (atk && p.onGround && variant) {
    footA[0] += (punch ? (variant === 1 ? -4 : 0) : (variant === 1 ? -5 : 10)) * flourish;
    footB[0] -= (punch ? (variant === 1 ? 8 : 0) : (variant === 1 ? 9 : 5)) * flourish;
    footB[1] -= (variant === 2 && !punch ? 5 : 0) * flourish;
  }
  if (kick) {
    const chamber = [punch.shoulderX + 12, -30 + reaction * 4];
    footA = [lerp(footA[0], lerp(chamber[0], punch.handX, punch.extension), kickLift),
      lerp(footA[1], lerp(chamber[1], punch.handY, punch.extension), kickLift)];
    footB = [lerp(footB[0], hip[0] - 14, punch.extension),
      lerp(footB[1], p.onGround ? 0 : -6, punch.extension)];
  }
  if (dead) { footA = [16, -3]; footB = [-13, -1]; }
  const legA = rigIK(hip[0], hip[1], footA[0], footA[1], 23, 23, -1), legB = rigIK(hip[0], hip[1], footB[0], footB[1], 23, 23, -1);

  // 前手
  let armRoot = shA, elbowF, handF;
  if (punch) {
    const offset = shY - punch.shoulderY;
    armRoot = sh; elbowF = [punch.elbowX, punch.elbowY + offset]; handF = [punch.handX, punch.handY + offset];
    if (punch.active && variant === 1) {
      elbowF[0] += 6 * punchStyle; elbowF[1] -= 10 * punchStyle;
    } else if (kick) {
      const guard = rigIK(sh[0], sh[1], sh[0] + 12, sh[1] - 8, 18, 17, 1);
      elbowF = [lerp(elbowF[0], guard[0], kickLift), lerp(elbowF[1], guard[1], kickLift)];
      handF = [lerp(handF[0], guard[2], kickLift), lerp(handF[1], guard[3], kickLift)];
    }
  } else {
    elbowF = [shA[0] + Math.cos(fa1) * 18, shA[1] + Math.sin(fa1) * 18];
    handF = [elbowF[0] + Math.cos(fa2) * 17, elbowF[1] + Math.sin(fa2) * 17];
  }

  // 后手：扶武器 / 出拳时护住下巴再后拉 / 跑步摆臂 / 腾空张开 / 挨打甩出去
  let target, snap = 0.35;
  if (dead) target = [-12, 30];
  else if (grip !== null) { target = [handF[0] + Math.cos(wang) * grip - sh[0], handF[1] + Math.sin(wang) * grip - sh[1]]; snap = 1; }
  else if (p.hurt > 6) { target = [-hurtLocal * 22 - 6, -8]; snap = 0.6; }
  else if (punch) {
    target = punch.active && variant === 1 ? [-8, -14]
      : kick ? [3, -14]
      : [13 - punch.extension * 20, 9 + punch.extension * 5]; snap = 0.6;
  }
  else target = mix([-3, 31], [Math.sin(t) * 14, 25 - Math.abs(Math.sin(t)) * 5], [-13, lerp(8, -20, fall)]);
  let back = target;
  if (snap < 1) {
    back = v.back || target;
    if (advance) back = v.back = [lerp(back[0], target[0], snap), lerp(back[1], target[1], snap)];
  } else if (advance) v.back = target;
  const armB = rigIK(shA[0], shA[1], sh[0] + back[0], sh[1] + back[1], 18, 17, 1);

  // 倒地：整个人绕髋部翻转，空中多转几圈，落地后躺平
  const rot = dead ? -(p.deathRot + v.tumble) : 0, cos = Math.cos(rot), sin = Math.sin(rot);
  const drop = dead ? 32 * p.deathRot / (PI / 2) : 0;
  const P = (x, y) => {
    if (dead) { const dx = x, dy = y + 44; x = dx * cos - dy * sin; y = dx * sin + dy * cos - 44 + drop; }
    return [p.x + f * s * x, p.y + s * y];
  };
  const limb = (a, jx, jy, bx, by) => [...P(a[0], a[1]), ...P(jx, jy), ...P(bx, by)];
  const along = d => P(handF[0] + Math.cos(wang) * d, handF[1] + Math.sin(wang) * d);
  const armed = !dead && p.weapon !== 'fist';
  return {
    s, f, dead, punch, kick, punchRear: !!exact && variant === 1, atk, k, wang, striking, variant, P, headL: head,
    strike: kick ? P(legA[2], legA[3]) : P(handF[0], handF[1]),
    hip: P(hip[0], hip[1]), sh: P(sh[0], sh[1]), head: P(head[0], head[1]), hand: P(handF[0], handF[1]),
    legA: limb(hip, legA[0], legA[1], legA[2], legA[3]), legB: limb(hip, legB[0], legB[1], legB[2], legB[3]),
    armF: limb(armRoot, elbowF[0], elbowF[1], handF[0], handF[1]), armB: limb(shA, armB[0], armB[1], armB[2], armB[3]),
    showWeapon: armed && !(p.weapon === 'grenade' && atk && k > 0.4),
    blade: armed && w.type === 'melee' ? { base: along(8), tip: along(p.weapon === 'sword' ? 56 : 52) } : null,
    muzzle: armed && (w.type === 'gun' || w.type === 'rocket') ? along(p.weapon === 'pistol' ? 24 : p.weapon === 'shotgun' ? 40 : 36) : null,
  };
}

// 每个逻辑帧调用一次：推进各种平滑量，并记录残影和武器拖尾
function rigTick(p, v) {
  if (Math.abs(p.x - v.px) > 150) { v.hist.length = 0; v.trail.length = 0; v.back = null; v.tumble = 0; }   // 新一局被搬回起点
  v.px = p.x;
  const moving = p.onGround && Math.abs(p.vx) > 0.6 && !p.dead, air = !p.onGround && !p.dead;
  v.run += ((moving ? 1 : 0) - v.run) * 0.3;
  v.air += ((air ? 1 : 0) - v.air) * 0.4;
  if (p.onGround && !v.wasGround && v.lastVy > 5) v.land = Math.min(1, v.lastVy / 13);   // 落地瞬间按下落速度蹲一下
  else v.land = v.land < 0.02 ? 0 : v.land * 0.82;
  v.wasGround = p.onGround; v.lastVy = p.vy;
  v.lean += ((p.dead ? 0 : clamp(p.vx * p.facing * 1.1, -6, 10)) - v.lean) * 0.25;
  if (!p.dead) v.tumble = 0;
  else if (!p.onGround) v.tumble += 0.3;
  else { const rest = Math.ceil(v.tumble / (Math.PI * 2) - 0.25) * Math.PI * 2; v.tumble += (rest - v.tumble) * 0.3; }
  if (v.muzzle > 0) v.muzzle--;
  if (!p.dead && p.animType === 'gun' && p.anim > 0 && p.anim === p.animMax) v.muzzle = 4;   // 刚开火的那一帧

  const pose = rigPose(p, v, true);
  v.hist.unshift(pose); if (v.hist.length > 5) v.hist.length = 5;
  for (const seg of v.trail) seg.age++;
  while (v.trail.length && v.trail[v.trail.length - 1].age > 7) v.trail.pop();
  if (pose.striking && pose.blade) v.trail.unshift({ base: pose.blade.base, tip: pose.blade.tip, age: 0,
    first: !v.striking, variant: pose.variant, weapon: p.weapon });
  v.striking = pose.striking;
}
