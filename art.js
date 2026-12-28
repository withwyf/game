// 火柴人大乱斗 · 场景美术：把每一关画成多层贴图，交给 view.js 做视差滚动与动态演出。
// 这里只用 Canvas 2D 画静态图与预烘焙零件，每次换关画一遍；不涉及任何游戏规则。
'use strict';

// 每层贴图四周多画一圈，镜头平移、震屏和视差错位时不会露出边
const ART_M = 80;
const AX0 = -ART_M, AX1 = W + ART_M, AY0 = -ART_M, AY1 = H + ART_M, AW = W + ART_M * 2, AH = H + ART_M * 2;
// factor：镜头移动 1 像素时这一层跟着动多少。越小越远；大于 1 的是挡在角色前面的近景
const ART_LAYERS = [
  { key: 'sky', factor: 0, depth: -60 },
  { key: 'far', factor: 0.25, depth: -50 },
  { key: 'mid', factor: 0.55, depth: -40 },
  { key: 'near', factor: 0.85, depth: -30 },
  { key: 'stage', factor: 1, depth: -20 },
  { key: 'front', factor: 1.2, depth: 50 },
];

/* ================= 画笔 ================= */
function artRR(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
function artSky(g, colors) {
  const sky = g.createLinearGradient(0, AY0, 0, AY1);
  colors.forEach((color, i) => sky.addColorStop(i / (colors.length - 1), color));
  g.fillStyle = sky; g.fillRect(AX0, AY0, AW, AH);
}
function artHills(g, color, base, amp, freq, phase) {
  g.fillStyle = color; g.beginPath(); g.moveTo(AX0, AY1);
  for (let x = AX0; x <= AX1; x += 16) g.lineTo(x, base + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1 + phase * 2) * amp * 0.35);
  g.lineTo(AX1, AY1); g.closePath(); g.fill();
}
function artOrb(g, x, y, r, color, blur) {
  g.save(); g.shadowColor = color; g.shadowBlur = blur; g.fillStyle = color;
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.restore();
}
function artStars(g, n, maxY) {
  for (let i = 0; i < n; i++) {
    const r = rand(0.8, 2.5), x = rand(AX0, AX1), y = rand(AY0, maxY);
    g.fillStyle = `rgba(255,255,255,${rand(0.25, 0.95)})`;
    g.fillRect(x, y, r, r);
    if (r > 2.1 && Math.random() < 0.35) {
      g.fillStyle = 'rgba(200,235,255,.35)';
      g.fillRect(x - 3, y + r * 0.3, r + 6, 1);
      g.fillRect(x + r * 0.3, y - 3, 1, r + 6);
    }
  }
}
function artFog(g, y, h, rgb, alpha) {
  const fog = g.createLinearGradient(0, y - h, 0, y + h);
  fog.addColorStop(0, `rgba(${rgb},0)`); fog.addColorStop(0.5, `rgba(${rgb},${alpha})`); fog.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = fog; g.fillRect(AX0, y - h, AW, h * 2);
}
function artPine(g, x, base, h, color, snow, shade) {
  g.fillStyle = '#2c1f15'; g.fillRect(x - h * 0.04, base - h * 0.22, h * 0.08, h * 0.22);
  for (let i = 0; i < 3; i++) {
    const top = base - h + i * h * 0.24, bottom = top + h * 0.43, half = h * (0.16 + i * 0.075);
    g.fillStyle = color; g.beginPath(); g.moveTo(x, top); g.lineTo(x + half, bottom); g.lineTo(x - half, bottom); g.closePath(); g.fill();
    if (shade) {
      g.fillStyle = shade; g.beginPath(); g.moveTo(x, top); g.lineTo(x + half, bottom); g.lineTo(x + half * 0.1, bottom); g.closePath(); g.fill();
    }
    if (snow) {
      g.fillStyle = snow; g.beginPath(); g.moveTo(x, top); g.lineTo(x + half * 0.52, top + h * 0.2); g.lineTo(x, top + h * 0.14); g.lineTo(x - half * 0.52, top + h * 0.2); g.closePath(); g.fill();
    }
  }
}
function artTree(g, x, base, h, trunk, leaf, leafLight) {
  g.fillStyle = trunk; g.fillRect(x - h * 0.055, base - h * 0.52, h * 0.11, h * 0.52);
  g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + h * 0.01, base - h * 0.52, h * 0.045, h * 0.52);
  for (const [dx, dy, r] of [[0, -0.72, 0.3], [-0.21, -0.58, 0.22], [0.21, -0.58, 0.24], [0, -0.5, 0.26]]) {
    g.fillStyle = leaf; g.beginPath(); g.arc(x + dx * h, base + dy * h, r * h, 0, 7); g.fill();
  }
  g.fillStyle = leafLight;
  g.beginPath(); g.arc(x - h * 0.09, base - h * 0.8, h * 0.14, 0, 7); g.fill();
  g.beginPath(); g.arc(x - h * 0.2, base - h * 0.64, h * 0.09, 0, 7); g.fill();
}
function artCloud(g, x, y, s, color, shade) {
  g.fillStyle = color;
  g.beginPath(); g.ellipse(x, y, 82 * s, 24 * s, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(x - 40 * s, y - 14 * s, 44 * s, 26 * s, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(x + 30 * s, y - 22 * s, 52 * s, 32 * s, 0, 0, 7); g.fill();
  if (shade) {
    g.fillStyle = shade;
    g.beginPath(); g.ellipse(x + 6 * s, y + 10 * s, 68 * s, 11 * s, 0, 0, 7); g.fill();
  }
}
function artBlades(g, x0, x1, y, minH, maxH, colors, step) {
  for (let x = x0; x < x1; x += rand(step * 0.6, step * 1.4)) {
    const h = rand(minH, maxH), lean = rand(-4, 4);
    g.fillStyle = pick(colors); g.beginPath(); g.moveTo(x - 2.5, y); g.lineTo(x + lean, y - h); g.lineTo(x + 2.5, y); g.closePath(); g.fill();
  }
}
function artRock(g, x, base, w, h, color, rim) {
  const pts = [[-0.5, 0], [-0.42, -0.55], [-0.18, -0.92], [0.08, -1], [0.34, -0.7], [0.5, -0.25], [0.52, 0]];
  g.fillStyle = color; g.beginPath();
  pts.forEach(([px, py], i) => { const X = x + px * w, Y = base + py * h; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
  g.closePath(); g.fill();
  if (rim) { g.strokeStyle = rim; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 0.42 * w, base - 0.55 * h); g.lineTo(x - 0.18 * w, base - 0.92 * h); g.lineTo(x + 0.08 * w, base - h); g.stroke(); }
}
const artEdge = x => Math.max(0, 1 - Math.min(x - AX0, AX1 - x) / 300);
function artFrontBlades(g, colors, tall) {
  for (let x = AX0; x < AX1; x += rand(5, 11)) {
    const h = 26 + artEdge(x) * tall + rand(0, 16), lean = rand(-10, 10);
    g.fillStyle = pick(colors); g.beginPath(); g.moveTo(x - 4, AY1); g.lineTo(x + lean, AY1 - ART_M + 34 - h); g.lineTo(x + 4, AY1); g.closePath(); g.fill();
  }
}
function artBottomGlow(g, rgb, alpha, height) {
  const glow = g.createLinearGradient(0, AY1 - height, 0, AY1);
  glow.addColorStop(0, `rgba(${rgb},0)`); glow.addColorStop(1, `rgba(${rgb},${alpha})`);
  g.fillStyle = glow; g.fillRect(AX0, AY1 - height, AW, height);
}
// 古风屋檐：用来画雷暴古殿的塔楼和飞檐
function artPagodaRoof(g, cx, y, w, h, color, rim) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(cx - w * 0.58, y + h * 0.72);
  g.quadraticCurveTo(cx - w * 0.3, y + h * 0.55, cx, y);
  g.quadraticCurveTo(cx + w * 0.3, y + h * 0.55, cx + w * 0.58, y + h * 0.72);
  g.lineTo(cx + w * 0.45, y + h);
  g.lineTo(cx - w * 0.45, y + h);
  g.closePath(); g.fill();
  if (rim) {
    g.strokeStyle = rim; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx - w * 0.58, y + h * 0.72);
    g.quadraticCurveTo(cx - w * 0.3, y + h * 0.55, cx, y);
    g.quadraticCurveTo(cx + w * 0.3, y + h * 0.55, cx + w * 0.58, y + h * 0.72);
    g.stroke();
  }
}

/* ================= 各关的远景 → 近景 ================= */
const ART = {
  Forest: {
    sky(g) {
      artSky(g, ['#081c20', '#195042', '#7ec484', '#c5e8a6']);
      artOrb(g, 240, 130, 56, 'rgba(255,252,210,.65)', 95);
      artOrb(g, 240, 130, 115, 'rgba(255,248,195,.16)', 120);
      g.save(); g.globalAlpha = 0.065; g.fillStyle = '#fffbd0';
      for (let i = 0; i < 7; i++) { const x = 60 + i * 190; g.beginPath(); g.moveTo(x, AY0); g.lineTo(x + 70, AY0); g.lineTo(x + 380, AY1); g.lineTo(x + 200, AY1); g.closePath(); g.fill(); }
      g.restore();
    },
    far(g) {
      artHills(g, '#337966', 475, 42, 0.0045, 1.3);
      for (let x = AX0; x < AX1 + 30; x += 32) artPine(g, x + rand(-8, 8), 520, rand(155, 240), '#2d715d', null, 'rgba(8,28,22,.16)');
      artHills(g, '#286651', 505, 14, 0.009, 2);
      artFog(g, 500, 95, '200,245,205', 0.25);
    },
    mid(g) {
      for (let x = AX0; x < AX1 + 40; x += 44) artPine(g, x + rand(-10, 10), 572, rand(235, 340), '#1a493a', null, 'rgba(5,18,14,.22)');
      artHills(g, '#163d2d', 548, 18, 0.008, 1);
      artFog(g, 565, 76, '155,220,165', 0.17);
    },
    near(g) {
      for (let x = AX0; x < AX1 + 60; x += 88) artPine(g, x + rand(-18, 18), 652, rand(325, 445), '#0e2d21', null, 'rgba(0,0,0,.22)');
      for (const x of [-30, 300, 640, 990, 1300]) {
        g.fillStyle = '#1b120c'; g.fillRect(x - 19, AY0, 38, AH);
        g.fillStyle = 'rgba(255,245,200,.06)'; g.fillRect(x - 19, AY0, 9, AH);
        g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x + 8, AY0, 11, AH);
        // 树皮横纹与苔藓点缀
        g.fillStyle = '#2d5c34';
        for (let y = 180; y < 620; y += rand(70, 140)) { g.beginPath(); g.ellipse(x - 12, y, 7, 16, 0.2, 0, 7); g.fill(); }
      }
      // 垂落藤蔓
      g.strokeStyle = '#17402a'; g.lineWidth = 2.5;
      for (const vx of [130, 470, 820, 1160]) {
        g.beginPath(); g.moveTo(vx, AY0 + 60); g.quadraticCurveTo(vx + 22, 160, vx - 6, 250 + rand(0, 60)); g.stroke();
      }
      g.fillStyle = '#0a2017';
      for (let x = AX0; x < AX1 + 80; x += 76) { g.beginPath(); g.arc(x + rand(-20, 20), AY0 + 70 + rand(-20, 20), rand(60, 105), 0, 7); g.fill(); }
      artHills(g, '#0a2017', 646, 10, 0.02, 3);
    },
    front(g) {
      artFrontBlades(g, ['#05120d', '#091d15', '#0d2b1f'], 66);
      g.fillStyle = '#05140e';
      for (const x of [AX0 + 40, AX0 + 135, AX1 - 135, AX1 - 30]) {
        for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(x + rand(-55, 55), AY0 + rand(18, 86), rand(28, 48), rand(10, 18), rand(-0.8, 0.8), 0, 7); g.fill(); }
      }
    },
  },
  Meadow: {
    sky(g) {
      artSky(g, ['#2280eb', '#79cbff', '#e4f8ff']);
      artOrb(g, 1080, 110, 52, '#fff5a6', 90);
      g.save(); g.globalAlpha = 0.28; artOrb(g, 1080, 110, 130, '#fff9ce', 120); g.restore();
    },
    far(g) {
      for (const [x, y, s] of [[160, 130, 1.2], [520, 82, 0.85], [800, 178, 1.05], [1180, 248, 0.72], [-20, 260, 0.9]]) artCloud(g, x, y, s, 'rgba(255,255,255,.94)', 'rgba(180,215,245,.32)');
      artHills(g, '#96c2df', 420, 65, 0.004, 4);
      artHills(g, '#b9e4aa', 462, 44, 0.005, 1.5);
      artFog(g, 470, 64, '255,255,255', 0.32);
    },
    mid(g) {
      artHills(g, '#94d775', 480, 50, 0.005, 0.5);
      // 远景风车塔身（旋转扇叶在 view.js 动态渲染于 x=245, y=382，匹配 mid 的 scrollFactor 0.55）
      g.fillStyle = '#c88c58';
      g.beginPath(); g.moveTo(228, 495); g.lineTo(238, 382); g.lineTo(252, 382); g.lineTo(262, 495); g.closePath(); g.fill();
      g.fillStyle = '#9e5038';
      g.beginPath(); g.arc(245, 384, 10, Math.PI, 0); g.fill();
      g.fillStyle = '#fff0b3'; g.fillRect(241, 422, 8, 12);
      for (let x = AX0 + 30; x < AX1; x += rand(150, 250)) {
        if (Math.abs(x - 245) < 75) continue;
        artTree(g, x, 500 + rand(-6, 16), rand(82, 125), '#6b4a2b', '#5bb352', '#86d472');
      }
    },
    near(g) {
      artHills(g, '#6bc058', 548, 36, 0.007, 2.4);
      // 乡村木栅栏剪影
      g.strokeStyle = 'rgba(110,76,42,.55)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(AX0, 594); g.lineTo(AX1, 594); g.moveTo(AX0, 606); g.lineTo(AX1, 606); g.stroke();
      for (let x = AX0; x < AX1; x += 36) { g.fillStyle = 'rgba(110,76,42,.6)'; g.fillRect(x, 586, 4, 30); }
      for (let x = AX0 + 90; x < AX1; x += rand(250, 400)) artTree(g, x, 592 + rand(-6, 10), rand(142, 194), '#5a3d22', '#3d9848', '#64bd5c');
      artHills(g, '#4ca346', 616, 20, 0.011, 4);
      for (let i = 0; i < 120; i++) {
        const x = rand(AX0, AX1), y = rand(630, 656);
        g.fillStyle = '#2f7d32'; g.fillRect(x, y, 2, 10);
        g.fillStyle = pick(['#ff6b9d', '#ffffff', '#ffd23f', '#c98bff']); g.beginPath(); g.arc(x + 1, y, rand(3, 5), 0, 7); g.fill();
        g.fillStyle = '#fff3a0'; g.beginPath(); g.arc(x + 1, y, 1.5, 0, 7); g.fill();
      }
    },
    front(g) {
      artFrontBlades(g, ['#1f6b2a', '#2a8236', '#17531f'], 58);
      for (let i = 0; i < 16; i++) {
        const x = i % 2 ? rand(AX0, AX0 + 250) : rand(AX1 - 250, AX1), y = AY1 - rand(60, 125);
        g.strokeStyle = '#17531f'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, AY1); g.lineTo(x, y); g.stroke();
        g.fillStyle = pick(['#ff6b9d', '#ffd23f', '#ffffff']); g.beginPath(); g.arc(x, y, rand(7, 11), 0, 7); g.fill();
        g.fillStyle = '#ffb000'; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill();
      }
    },
  },
  Snowfield: {
    sky(g) {
      artSky(g, ['#355586', '#86b2d8', '#eef8fe']);
      artStars(g, 55, 220);
      artOrb(g, 980, 130, 42, 'rgba(255,255,255,.94)', 85);
      g.save(); g.globalAlpha = 0.2;
      for (const [x, color] of [[200, '#6effc8'], [520, '#8cc8ff'], [860, '#c69eff']]) {
        const band = g.createLinearGradient(0, AY0, 0, 310); band.addColorStop(0, color); band.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = band; g.beginPath(); g.moveTo(x - 160, AY0); g.lineTo(x + 160, AY0); g.lineTo(x + 240, 310); g.lineTo(x - 80, 310); g.closePath(); g.fill();
      }
      g.restore();
    },
    far(g) {
      for (const [x, h, color] of [[120, 340, '#84a2c6'], [470, 440, '#7291b8'], [860, 370, '#84a2c6'], [1190, 320, '#7291b8'], [-90, 270, '#7291b8'], [1400, 290, '#84a2c6']]) {
        const base = 580;
        g.fillStyle = color; g.beginPath(); g.moveTo(x - h * 0.9, base); g.lineTo(x, base - h); g.lineTo(x + h * 0.9, base); g.closePath(); g.fill();
        g.fillStyle = 'rgba(35,55,95,.22)'; g.beginPath(); g.moveTo(x, base - h); g.lineTo(x + h * 0.9, base); g.lineTo(x + h * 0.18, base); g.closePath(); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x, base - h); g.lineTo(x + h * 0.28, base - h * 0.68); g.lineTo(x + h * 0.1, base - h * 0.75); g.lineTo(x, base - h * 0.64); g.lineTo(x - h * 0.12, base - h * 0.76); g.lineTo(x - h * 0.28, base - h * 0.68); g.closePath(); g.fill();
      }
      artFog(g, 560, 84, '255,255,255', 0.48);
    },
    mid(g) {
      artHills(g, '#d6e7f5', 548, 28, 0.006, 1);
      // 雪地温暖小木屋剪影，给冷色雪景一点暖光锚点
      const cx = 1045, cy = 548;
      g.fillStyle = '#4a3a35'; g.fillRect(cx - 26, cy - 30, 52, 32);
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx - 34, cy - 28); g.lineTo(cx, cy - 52); g.lineTo(cx + 34, cy - 28); g.closePath(); g.fill();
      g.save(); g.shadowColor = '#ffb84d'; g.shadowBlur = 16; g.fillStyle = '#ffda7a';
      g.fillRect(cx - 14, cy - 20, 10, 10); g.fillRect(cx + 4, cy - 20, 10, 10); g.restore();
      for (let x = AX0 + 20; x < AX1; x += 118) {
        if (Math.abs(x - cx) < 60) continue;
        artPine(g, x + rand(-22, 22), 585 + rand(-10, 10), rand(110, 175), '#366870', '#fff', 'rgba(15,40,55,.2)');
      }
    },
    near(g) {
      artHills(g, '#e8f3fb', 598, 18, 0.009, 2);
      // 冰晶簇
      for (const ix of [180, 620, 1140]) {
        g.fillStyle = 'rgba(150,220,255,.55)';
        g.beginPath(); g.moveTo(ix - 12, 645); g.lineTo(ix - 4, 595); g.lineTo(ix + 6, 645); g.closePath(); g.fill();
        g.fillStyle = 'rgba(220,248,255,.8)';
        g.beginPath(); g.moveTo(ix + 2, 645); g.lineTo(ix + 14, 608); g.lineTo(ix + 20, 645); g.closePath(); g.fill();
      }
      for (let x = AX0 + 70; x < AX1; x += rand(200, 320)) artPine(g, x, 640 + rand(-6, 8), rand(190, 260), '#244e58', '#fff', 'rgba(10,30,45,.22)');
      artHills(g, '#f7fbfe', 628, 14, 0.012, 3);
    },
    front(g) {
      g.fillStyle = '#ffffff';
      for (let x = AX0; x < AX1; x += rand(50, 110)) { const e = artEdge(x); g.beginPath(); g.ellipse(x, AY1 - 20, rand(70, 130), 26 + e * 70 + rand(0, 14), 0, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(150,190,225,.35)';
      for (let x = AX0; x < AX1; x += rand(90, 160)) { g.beginPath(); g.ellipse(x, AY1 - 6, rand(60, 110), 18 + artEdge(x) * 30, 0, 0, 7); g.fill(); }
    },
  },
  Space: {
    sky(g) {
      artSky(g, ['#02030e', '#0a092a', '#1e1044', '#0e173a']);
      for (const [x, y, r, color] of [[290, 220, 360, '125,80,255'], [960, 370, 420, '255,75,180'], [680, 130, 280, '55,215,255'], [180, 480, 260, '40,120,255']]) {
        const nebula = g.createRadialGradient(x, y, 0, x, y, r);
        nebula.addColorStop(0, `rgba(${color},.26)`); nebula.addColorStop(0.55, `rgba(${color},.08)`); nebula.addColorStop(1, `rgba(${color},0)`);
        g.fillStyle = nebula; g.fillRect(AX0, AY0, AW, AH);
      }
      artStars(g, 360, AY1);
    },
    far(g) {
      artOrb(g, 1020, 170, 80, '#e8a55c', 45);
      g.fillStyle = 'rgba(120,55,18,.32)'; for (const dy of [-34, -8, 18, 38]) g.fillRect(946, 170 + dy, 148, 8);
      g.strokeStyle = 'rgba(255,232,185,.78)'; g.lineWidth = 10; g.beginPath(); g.ellipse(1020, 170, 144, 31, -0.35, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(170,225,255,.35)'; g.lineWidth = 3; g.beginPath(); g.ellipse(1020, 170, 162, 36, -0.35, 0, 7); g.stroke();
      g.fillStyle = '#e8a55c'; g.beginPath(); g.arc(1020, 170, 80, Math.PI - 0.35, -0.35); g.fill();
      artOrb(g, 210, 150, 36, '#4898ff', 36);
      g.fillStyle = '#5fd08a'; g.beginPath(); g.arc(200, 142, 12, 0, 7); g.fill(); g.beginPath(); g.arc(222, 162, 9, 0, 7); g.fill();
      g.strokeStyle = 'rgba(160,235,255,.6)'; g.lineWidth = 2; g.beginPath(); g.arc(210, 150, 38, -2.5, -0.3); g.stroke();
      artStars(g, 70, 420);
    },
    mid(g) {
      artHills(g, '#393d58', 600, 22, 0.006, 2);
      // 远景太空基地雷达塔与管道
      g.strokeStyle = 'rgba(95,240,255,.22)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(140, 565); g.lineTo(1150, 565); g.stroke();
      for (const x of [140, 470, 820, 1150]) {
        g.fillStyle = '#2b2f46'; g.fillRect(x - 6, 514, 12, 90); g.fillRect(x - 28, 508, 56, 10);
        g.fillStyle = '#3c4260'; g.fillRect(x - 2, 488, 4, 20);
        g.fillStyle = '#5ff0ff'; g.shadowColor = '#5ff0ff'; g.shadowBlur = 16; g.beginPath(); g.arc(x, 486, 4.5, 0, 7); g.fill(); g.shadowBlur = 0;
      }
    },
    near(g) {
      artHills(g, '#272a3f', 636, 10, 0.013, 5);
      for (let i = 0; i < 20; i++) { g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(rand(AX0, AX1), rand(628, 655), rand(14, 42), rand(3, 7), 0, 0, 7); g.fill(); }
    },
    front(g) {
      for (let i = 0; i < 9; i++) {
        const left = i % 2 === 0, x = left ? rand(AX0, AX0 + 200) : rand(AX1 - 200, AX1), y = i < 4 ? AY0 + rand(10, 110) : AY1 - rand(10, 70);
        artRock(g, x, y + 30, rand(70, 130), rand(50, 90), '#080915', 'rgba(120,240,255,.42)');
      }
    },
  },
  Desert: {
    sky(g) {
      artSky(g, ['#d94d2f', '#f69148', '#ffd584', '#fff0be']);
      g.save(); g.globalAlpha = 0.34; artOrb(g, 640, 425, 220, '#fff7ce', 150); g.restore();
      artOrb(g, 640, 425, 112, '#fff1b8', 120);
    },
    far(g) {
      for (const [x, h] of [[290, 235], [470, 155], [1020, 200]]) {
        g.fillStyle = '#cf8c4b'; g.beginPath(); g.moveTo(x - h, 570); g.lineTo(x, 570 - h); g.lineTo(x + h, 570); g.closePath(); g.fill();
        g.fillStyle = 'rgba(90,42,10,.34)'; g.beginPath(); g.moveTo(x, 570 - h); g.lineTo(x + h, 570); g.lineTo(x + h * 0.25, 570); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(255,235,175,.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - h, 570); g.lineTo(x, 570 - h); g.stroke();
      }
      // 远景方尖碑剪影
      g.fillStyle = '#b47034'; g.beginPath(); g.moveTo(780, 560); g.lineTo(787, 470); g.lineTo(793, 458); g.lineTo(799, 470); g.lineTo(806, 560); g.closePath(); g.fill();
      artHills(g, '#efbb70', 540, 22, 0.004, 0.4);
      artFog(g, 545, 65, '255,228,165', 0.38);
    },
    mid(g) {
      artHills(g, '#e3a557', 560, 26, 0.005, 1.2);
      g.strokeStyle = 'rgba(150,80,20,.26)'; g.lineWidth = 2;
      for (let i = 0; i < 18; i++) { const x = rand(AX0, AX1), y = rand(575, 620); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 40, y - 8, x + 90, y); g.stroke(); }
    },
    near(g) {
      artHills(g, '#cf8b42', 606, 20, 0.008, 3.5);
      g.strokeStyle = '#2d6838'; g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
      for (const x of [90, 560, 860, 1210]) {
        const h = rand(72, 112), y = 650;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - h);
        g.moveTo(x - 24, y - h * 0.75); g.lineTo(x - 24, y - h * 0.45); g.lineTo(x, y - h * 0.45);
        g.moveTo(x + 24, y - h * 0.9); g.lineTo(x + 24, y - h * 0.6); g.lineTo(x, y - h * 0.6); g.stroke();
      }
      g.lineCap = 'butt';
      artHills(g, '#b87535', 644, 8, 0.015, 0);
    },
    front(g) {
      for (let i = 0; i < 8; i++) { const x = i % 2 ? rand(AX0, AX0 + 260) : rand(AX1 - 260, AX1); artRock(g, x, AY1, rand(120, 200), 70 + artEdge(x) * 60, '#3a1f0c', 'rgba(255,205,125,.55)'); }
      artFrontBlades(g, ['#4a2a10', '#5c3615'], 26);
    },
  },
  Volcano: {
    sky(g) {
      artSky(g, ['#0e0308', '#420a10', '#be4018', '#e66a22']);
      for (let i = 0; i < 48; i++) { g.fillStyle = `rgba(255,${rand(120, 200) | 0},60,${rand(0.2, 0.72)})`; g.fillRect(rand(AX0, AX1), rand(AY0, 380), 2, 2); }
    },
    far(g) {
      g.fillStyle = '#260e12'; g.beginPath(); g.moveTo(190, 620); g.lineTo(535, 208); g.lineTo(745, 208); g.lineTo(1090, 620); g.closePath(); g.fill();
      artOrb(g, 640, 204, 78, 'rgba(255,140,40,.6)', 100);
      g.fillStyle = '#ff7a1a'; g.beginPath(); g.ellipse(640, 211, 104, 13, 0, 0, 7); g.fill();
      g.strokeStyle = '#ff8a2a'; g.lineWidth = 9; g.lineCap = 'round'; g.shadowColor = '#ff5a00'; g.shadowBlur = 20;
      for (const c of [[590, 215, 560, 330, 590, 430, 520, 600], [680, 215, 720, 320, 690, 440, 790, 600], [640, 215, 635, 300, 660, 380, 640, 480]]) {
        g.beginPath(); g.moveTo(c[0], c[1]); g.bezierCurveTo(c[2], c[3], c[4], c[5], c[6], c[7]); g.stroke();
      }
      g.shadowBlur = 0; g.lineCap = 'butt';
      g.fillStyle = 'rgba(28,16,22,.55)';
      for (let i = 0; i < 10; i++) { g.beginPath(); g.arc(640 + rand(-40, 40) + i * 22, 168 - i * 22, 42 + i * 7, 0, 7); g.fill(); }
    },
    mid(g) {
      // 尖锐黑曜石山脊
      artHills(g, '#1c0a0d', 585, 32, 0.007, 2);
      for (const [sx, sw, sh] of [[180, 90, 120], [1080, 110, 140]]) artRock(g, sx, 605, sw, sh, '#18080b', 'rgba(255,115,35,.35)');
      artFog(g, 590, 65, '255,90,20', 0.24);
    },
    near(g) {
      artHills(g, '#120608', 632, 14, 0.014, 4);
      for (let x = AX0 + 40; x < AX1; x += rand(170, 300)) artRock(g, x, 650, rand(60, 110), rand(50, 110), '#0c0405', 'rgba(255,125,40,.5)');
      artBottomGlow(g, '255,90,0', 0.38, 225);
    },
    front(g) {
      for (let i = 0; i < 10; i++) { const x = i % 2 ? rand(AX0, AX0 + 280) : rand(AX1 - 280, AX1); artRock(g, x, AY1, rand(110, 190), 80 + artEdge(x) * 70, '#050102', 'rgba(255,135,45,.75)'); }
      artBottomGlow(g, '255,80,0', 0.24, 125);
    },
  },
  'Neon City': {
    sky(g) {
      artSky(g, ['#050614', '#120c2c', '#2a124c', '#13254a']);
      artStars(g, 110, 260);
      // 城市天际线底部的赛博粉青光污染
      for (const [x, y, r, col] of [[320, 480, 380, '255,55,195'], [980, 470, 400, '40,235,255'], [640, 360, 320, '130,70,255']]) {
        const glow = g.createRadialGradient(x, y, 0, x, y, r);
        glow.addColorStop(0, `rgba(${col},.24)`); glow.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = glow; g.fillRect(AX0, AY0, AW, AH);
      }
    },
    far(g) {
      // 超远景摩天楼群
      const towers = [[-40, 90, 380], [65, 115, 460], [195, 80, 340], [290, 130, 510], [435, 95, 400], [545, 150, 540], [710, 105, 420], [830, 135, 490], [980, 95, 370], [1090, 140, 520], [1245, 110, 410]];
      for (const [x, w, h] of towers) {
        const top = 660 - h;
        g.fillStyle = '#141530'; g.fillRect(x, top, w, h + 80);
        g.fillStyle = 'rgba(70,230,255,.12)'; g.fillRect(x, top, 3, h);
        // 顶天线与红灯
        if (h > 440) {
          g.fillStyle = '#252850'; g.fillRect(x + w * 0.5 - 2, top - 42, 4, 42);
          artOrb(g, x + w * 0.5, top - 44, 3.5, '#ff3a6e', 14);
        }
        // 窗户点阵
        for (let wy = top + 18; wy < 610; wy += 16) {
          for (let wx = x + 10; wx < x + w - 12; wx += 14) {
            if (Math.random() < 0.36) {
              g.fillStyle = Math.random() < 0.7 ? 'rgba(130,235,255,.32)' : 'rgba(255,105,215,.32)';
              g.fillRect(wx, wy, 7, 5);
            }
          }
        }
      }
      artFog(g, 530, 95, '165,70,255', 0.2);
    },
    mid(g) {
      const blocks = [[-50, 140, 310, '#ff47c2'], [120, 120, 390, '#35f2ff'], [310, 150, 290, '#ffcf48'], [560, 165, 360, '#35f2ff'], [790, 130, 330, '#ff47c2'], [990, 155, 400, '#7d6bff'], [1180, 150, 320, '#35f2ff']];
      for (const [x, w, h, neon] of blocks) {
        const top = 660 - h;
        g.fillStyle = '#0d0e22'; g.fillRect(x, top, w, h + 80);
        g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1; g.strokeRect(x + 1, top + 1, w - 2, h);
        // 屋顶霓虹边条与发光招牌
        g.save(); g.shadowColor = neon; g.shadowBlur = 16; g.fillStyle = neon;
        g.fillRect(x + 8, top + 6, w - 16, 3);
        const sx = x + w * 0.22, sy = top + 34, sw = w * 0.56, sh = 24;
        g.strokeStyle = neon; g.lineWidth = 2.5; g.strokeRect(sx, sy, sw, sh);
        g.fillStyle = neon; g.globalAlpha = 0.22; g.fillRect(sx, sy, sw, sh);
        g.globalAlpha = 0.9; g.fillRect(sx + 8, sy + 9, sw - 16, 5);
        g.restore();
      }
      // 远景高架单轨梁
      g.fillStyle = '#141730'; g.fillRect(AX0, 540, AW, 14);
      g.save(); g.shadowColor = '#35f2ff'; g.shadowBlur = 10; g.fillStyle = 'rgba(53,242,255,.55)'; g.fillRect(AX0, 546, AW, 2); g.restore();
    },
    near(g) {
      // 近景高架立柱与街灯
      for (const x of [90, 440, 840, 1190]) {
        g.fillStyle = '#0a0b1a'; g.fillRect(x - 14, 540, 28, 160);
        g.fillStyle = 'rgba(255,71,194,.3)'; g.fillRect(x - 14, 558, 3, 110);
      }
      artBottomGlow(g, '45,230,255', 0.2, 160);
      artBottomGlow(g, '255,55,195', 0.14, 90);
    },
    front(g) {
      // 左右下角赛博工业管线与金属护栏剪影
      g.fillStyle = '#05060e';
      g.fillRect(AX0, AY1 - 95, 220, 95);
      g.fillRect(AX1 - 220, AY1 - 95, 220, 95);
      g.save(); g.strokeStyle = 'rgba(53,242,255,.45)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(AX0, AY1 - 95); g.lineTo(AX0 + 220, AY1 - 95); g.moveTo(AX1 - 220, AY1 - 95); g.lineTo(AX1, AY1 - 95); g.stroke();
      g.strokeStyle = 'rgba(255,71,194,.35)';
      g.beginPath(); g.moveTo(AX0, AY0 + 62); g.quadraticCurveTo(220, AY0 + 110, 440, AY0 + 24); g.moveTo(AX1, AY0 + 58); g.quadraticCurveTo(AX1 - 240, AY0 + 106, AX1 - 450, AY0 + 20); g.stroke();
      g.restore();
    },
  },
  'Storm Temple': {
    sky(g) {
      artSky(g, ['#090c1c', '#1c2442', '#39466d', '#222842']);
      // 翻涌雷暴乌云团
      for (const [x, y, s, a] of [[180, 110, 2.2, 0.45], [520, 80, 2.6, 0.52], [900, 115, 2.4, 0.48], [1220, 90, 2.1, 0.42], [350, 180, 1.8, 0.3], [780, 175, 2.0, 0.32]]) {
        artCloud(g, x, y, s, `rgba(14,18,36,${a})`);
      }
      // 云隙冷白雷光
      for (const [x, y, r] of [[380, 150, 240], [920, 170, 260]]) {
        const glow = g.createRadialGradient(x, y, 0, x, y, r);
        glow.addColorStop(0, 'rgba(170,220,255,.22)'); glow.addColorStop(1, 'rgba(170,220,255,0)');
        g.fillStyle = glow; g.fillRect(AX0, AY0, AW, AH);
      }
    },
    far(g) {
      // 远景奇峰与云端古塔
      for (const [x, h] of [[140, 340], [490, 410], [880, 380], [1210, 310]]) {
        g.fillStyle = '#1b2138';
        g.beginPath(); g.moveTo(x - h * 0.72, 600); g.lineTo(x - h * 0.14, 600 - h); g.lineTo(x + h * 0.14, 600 - h * 0.94); g.lineTo(x + h * 0.72, 600); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(170,210,255,.18)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x - h * 0.72, 600); g.lineTo(x - h * 0.14, 600 - h); g.stroke();
      }
      // 远山古宝塔剪影
      const px = 640;
      g.fillStyle = '#161b2f'; g.fillRect(px - 34, 290, 68, 280);
      for (let i = 0; i < 4; i++) artPagodaRoof(g, px, 250 + i * 56, 130 + i * 28, 34, '#14192c', 'rgba(230,195,120,.32)');
      g.fillStyle = '#e6c37a'; g.fillRect(px - 3, 212, 6, 40);
      artFog(g, 525, 95, '165,190,235', 0.25);
    },
    mid(g) {
      // 云端牌坊与石柱
      artHills(g, '#161829', 565, 24, 0.006, 1.5);
      for (const x of [240, 1040]) {
        g.fillStyle = '#1d1c2d'; g.fillRect(x - 16, 390, 32, 220);
        g.fillStyle = 'rgba(230,195,120,.25)'; g.fillRect(x - 16, 390, 4, 220);
        artPagodaRoof(g, x, 360, 118, 32, '#211d30', 'rgba(230,195,120,.5)');
      }
      // 石栏桥
      g.fillStyle = '#1b1a2a'; g.fillRect(AX0, 588, AW, 16);
      for (let x = AX0 + 20; x < AX1; x += 68) g.fillRect(x, 566, 8, 24);
      artFog(g, 595, 65, '140,170,220', 0.18);
    },
    near(g) {
      artHills(g, '#10101c', 636, 12, 0.014, 3);
      for (const x of [80, 1200]) artRock(g, x, 660, 140, 90, '#0d0c17', 'rgba(220,190,120,.32)');
      artBottomGlow(g, '120,165,255', 0.18, 140);
    },
    front(g) {
      // 两侧古松暗影与石台角
      for (let i = 0; i < 8; i++) {
        const x = i % 2 ? rand(AX0, AX0 + 230) : rand(AX1 - 230, AX1);
        artRock(g, x, AY1, rand(100, 170), 65 + artEdge(x) * 65, '#07060d', 'rgba(230,195,120,.35)');
      }
      artFrontBlades(g, ['#090a14', '#101222'], 44);
    },
  },
};

/* ================= 地面和平台 ================= */
// 每关给地面 / 平台底部 / 平台顶部各加一点主题装饰；碰撞用的平台位置不变
const STAGE_DECO = {
  Forest: {
    ground(g, lv) { artBlades(g, AX0, AX1, GROUND_Y + 1, 5, 13, [lv.ground[2], '#58b85c', '#2f7d3a'], 7); },
    under(g, p) { g.strokeStyle = '#3b2a20'; g.lineWidth = 2; for (let x = p.x + 12; x < p.x + p.w - 8; x += rand(14, 30)) { g.beginPath(); g.moveTo(x, p.y + p.h); g.lineTo(x + rand(-3, 3), p.y + p.h + rand(6, 20)); g.stroke(); } },
    top(g, p, lv) { artBlades(g, p.x + 4, p.x + p.w - 4, p.y - 1, 3, 8, [lv.plat[1], '#8fd47a'], 8); },
  },
  Meadow: {
    ground(g, lv) {
      artBlades(g, AX0, AX1, GROUND_Y + 1, 5, 13, [lv.ground[2], '#86d86a', '#3f9a3a'], 6);
      for (let x = AX0; x < AX1; x += rand(30, 70)) { g.fillStyle = pick(['#ff6b9d', '#ffffff', '#ffd23f']); g.beginPath(); g.arc(x, GROUND_Y - rand(3, 9), 3, 0, 7); g.fill(); }
    },
    under(g, p) { g.strokeStyle = '#5a3d22'; g.lineWidth = 2; for (let x = p.x + 14; x < p.x + p.w - 8; x += rand(18, 34)) { g.beginPath(); g.moveTo(x, p.y + p.h); g.lineTo(x + rand(-3, 3), p.y + p.h + rand(5, 14)); g.stroke(); } },
    top(g, p, lv) {
      artBlades(g, p.x + 4, p.x + p.w - 4, p.y - 1, 3, 9, [lv.plat[1], '#a6ec86'], 7);
      for (let x = p.x + 20; x < p.x + p.w - 10; x += rand(40, 80)) { g.fillStyle = pick(['#ff6b9d', '#ffffff', '#ffd23f']); g.beginPath(); g.arc(x, p.y - 7, 2.6, 0, 7); g.fill(); }
    },
  },
  Snowfield: {
    ground(g) {
      g.fillStyle = '#ffffff'; for (let x = AX0; x < AX1; x += rand(30, 60)) { g.beginPath(); g.ellipse(x, GROUND_Y + 3, rand(22, 40), rand(4, 7), 0, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(120,170,215,.5)'; for (let i = 0; i < 55; i++) g.fillRect(rand(AX0, AX1), rand(GROUND_Y + 16, AY1), rand(20, 60), 2);
    },
    under(g, p) {
      for (let x = p.x + 10; x < p.x + p.w - 6; x += rand(12, 24)) {
        const h = rand(8, 24);
        g.fillStyle = '#e8f6ff'; g.beginPath(); g.moveTo(x - 4, p.y + p.h - 1); g.lineTo(x, p.y + p.h + h); g.lineTo(x + 4, p.y + p.h - 1); g.closePath(); g.fill();
        g.fillStyle = 'rgba(120,180,230,.6)'; g.beginPath(); g.moveTo(x, p.y + p.h - 1); g.lineTo(x, p.y + p.h + h); g.lineTo(x + 4, p.y + p.h - 1); g.closePath(); g.fill();
      }
    },
    top(g, p) { g.fillStyle = '#ffffff'; for (let x = p.x + 14; x < p.x + p.w - 8; x += rand(24, 44)) { g.beginPath(); g.ellipse(x, p.y - 1, rand(14, 24), rand(3, 5), 0, 0, 7); g.fill(); } },
  },
  Space: {
    ground(g) {
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2;
      for (let x = AX0; x < AX1; x += 80) { g.beginPath(); g.moveTo(x, GROUND_Y + 11); g.lineTo(x, AY1); g.stroke(); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x + 6, GROUND_Y + 18, 3, 3); g.fillRect(x + 68, GROUND_Y + 18, 3, 3); }
      g.save(); g.shadowColor = '#5ff0ff'; g.shadowBlur = 14; g.fillStyle = '#5ff0ff'; g.fillRect(AX0, GROUND_Y + 30, AW, 3); g.restore();
    },
    under(g, p) {
      for (const x of [p.x + 34, p.x + p.w - 34]) {
        const jet = g.createLinearGradient(0, p.y + p.h, 0, p.y + p.h + 34);
        jet.addColorStop(0, 'rgba(120,255,255,.85)'); jet.addColorStop(1, 'rgba(120,255,255,0)');
        g.fillStyle = jet; g.beginPath(); g.moveTo(x - 11, p.y + p.h); g.lineTo(x + 11, p.y + p.h); g.lineTo(x, p.y + p.h + 34); g.closePath(); g.fill();
        g.fillStyle = '#20253a'; g.fillRect(x - 13, p.y + p.h - 2, 26, 5);
      }
    },
    top(g, p) { g.save(); g.shadowColor = '#5ff0ff'; g.shadowBlur = 12; g.fillStyle = 'rgba(190,255,255,.9)'; g.fillRect(p.x + 6, p.y - 1, p.w - 12, 2); g.restore(); },
  },
  Desert: {
    ground(g) { g.strokeStyle = 'rgba(110,60,20,.3)'; g.lineWidth = 2; for (let i = 0; i < 44; i++) { const x = rand(AX0, AX1), y = rand(GROUND_Y + 16, AY1); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 30, y - 6, x + 70, y); g.stroke(); } },
    under(g, p) { g.strokeStyle = 'rgba(80,40,10,.4)'; g.lineWidth = 1.5; for (let x = p.x + 30; x < p.x + p.w - 10; x += 34) { g.beginPath(); g.moveTo(x, p.y + 5); g.lineTo(x, p.y + p.h); g.stroke(); } },
    top(g, p) { g.fillStyle = '#f7d896'; for (let x = p.x + 18; x < p.x + p.w - 10; x += rand(36, 70)) { g.beginPath(); g.ellipse(x, p.y - 1, rand(10, 20), 3, 0, 0, 7); g.fill(); } },
  },
  Volcano: {
    ground(g) {
      g.save(); g.strokeStyle = '#ff8a2a'; g.shadowColor = '#ff4a00'; g.shadowBlur = 12; g.lineWidth = 2.5; g.lineCap = 'round';
      for (let x = AX0; x < AX1; x += rand(70, 150)) { let px = x, py = GROUND_Y + 12; g.beginPath(); g.moveTo(px, py); for (let i = 0; i < 4; i++) { px += rand(-22, 22); py += rand(14, 28); g.lineTo(px, py); } g.stroke(); }
      g.fillStyle = 'rgba(255,170,60,.9)'; g.fillRect(AX0, GROUND_Y, AW, 3);
      g.restore();
    },
    under(g, p) {
      const drip = g.createLinearGradient(0, p.y + p.h, 0, p.y + p.h + 30);
      drip.addColorStop(0, 'rgba(255,110,20,.65)'); drip.addColorStop(1, 'rgba(255,110,20,0)');
      g.fillStyle = drip; g.fillRect(p.x + 8, p.y + p.h, p.w - 16, 30);
    },
    top(g, p) { g.save(); g.shadowColor = '#ff6a00'; g.shadowBlur = 14; g.fillStyle = 'rgba(255,200,90,.9)'; g.fillRect(p.x + 6, p.y - 1, p.w - 12, 2); g.restore(); },
  },
  'Neon City': {
    ground(g) {
      // 湿滑赛博路面霓虹倒影与网格线
      g.strokeStyle = 'rgba(53,242,255,.18)'; g.lineWidth = 1.5;
      for (let x = AX0; x < AX1; x += 64) { g.beginPath(); g.moveTo(x, GROUND_Y + 10); g.lineTo(x - 16, AY1); g.stroke(); }
      g.save(); g.shadowColor = '#35f2ff'; g.shadowBlur = 14; g.fillStyle = '#35f2ff'; g.fillRect(AX0, GROUND_Y + 2, AW, 2.5);
      g.shadowColor = '#ff47c2'; g.fillStyle = 'rgba(255,71,194,.65)';
      for (let x = AX0 + 40; x < AX1; x += 170) g.fillRect(x, GROUND_Y + 24, 92, 4);
      g.restore();
    },
    under(g, p) {
      g.fillStyle = '#121428';
      g.fillRect(p.x + 18, p.y + p.h - 1, 14, 7); g.fillRect(p.x + p.w - 32, p.y + p.h - 1, 14, 7);
      const glow = g.createLinearGradient(0, p.y + p.h, 0, p.y + p.h + 24);
      glow.addColorStop(0, 'rgba(53,242,255,.55)'); glow.addColorStop(1, 'rgba(53,242,255,0)');
      g.fillStyle = glow; g.fillRect(p.x + 14, p.y + p.h, p.w - 28, 24);
    },
    top(g, p) {
      g.save(); g.shadowColor = '#ff47c2'; g.shadowBlur = 12; g.fillStyle = '#ff85d8'; g.fillRect(p.x + 5, p.y - 1, p.w - 10, 2.5);
      g.shadowColor = '#35f2ff'; g.fillStyle = '#8ef8ff'; g.fillRect(p.x + 12, p.y + p.h - 3, p.w - 24, 2); g.restore();
    },
  },
  'Storm Temple': {
    ground(g) {
      // 古殿青石砖纹与金色符纹边
      g.strokeStyle = 'rgba(0,0,0,.38)'; g.lineWidth = 2;
      for (let x = AX0; x < AX1; x += 56) { g.beginPath(); g.moveTo(x, GROUND_Y + 11); g.lineTo(x, AY1); g.stroke(); }
      g.beginPath(); g.moveTo(AX0, GROUND_Y + 34); g.lineTo(AX1, GROUND_Y + 34); g.stroke();
      g.save(); g.shadowColor = '#ffd86b'; g.shadowBlur = 10; g.fillStyle = 'rgba(255,216,110,.85)'; g.fillRect(AX0, GROUND_Y + 1, AW, 2.5); g.restore();
    },
    under(g, p) {
      // 石台木梁与两端微翘角装饰
      g.fillStyle = '#251f30';
      g.fillRect(p.x + 16, p.y + p.h - 1, p.w - 32, 6);
      g.fillStyle = '#c8a86b';
      g.beginPath(); g.moveTo(p.x - 10, p.y + 4); g.lineTo(p.x + 2, p.y - 3); g.lineTo(p.x + 2, p.y + 7); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(p.x + p.w + 10, p.y + 4); g.lineTo(p.x + p.w - 2, p.y - 3); g.lineTo(p.x + p.w - 2, p.y + 7); g.closePath(); g.fill();
    },
    top(g, p) {
      g.save(); g.shadowColor = '#ffd86b'; g.shadowBlur = 10; g.fillStyle = 'rgba(255,232,160,.9)'; g.fillRect(p.x + 6, p.y - 1, p.w - 12, 2); g.restore();
    },
  },
};

function paintStage(g, lv) {
  const [soilTop, soilBottom, cap, capShade] = lv.ground, [body, top, dot] = lv.plat, deco = STAGE_DECO[lv.name] || {};
  const soil = g.createLinearGradient(0, GROUND_Y, 0, AY1);
  soil.addColorStop(0, soilTop); soil.addColorStop(1, soilBottom);
  g.fillStyle = soil; g.fillRect(AX0, GROUND_Y, AW, AY1 - GROUND_Y);
  for (let i = 0; i < 260; i++) { g.fillStyle = i % 2 ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.07)'; g.fillRect(rand(AX0, AX1), rand(GROUND_Y + 14, AY1), rand(2, 7), rand(1.5, 3)); }
  g.fillStyle = cap; g.fillRect(AX0, GROUND_Y, AW, 8);
  g.fillStyle = capShade; g.fillRect(AX0, GROUND_Y + 8, AW, 3);
  g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(AX0, GROUND_Y, AW, 1.5);
  if (deco.ground) deco.ground(g, lv);
  for (const p of PLATFORMS) {
    if (p.solid) continue;
    if (deco.under) deco.under(g, p, lv);
    g.fillStyle = 'rgba(0,0,0,.3)'; artRR(g, p.x + 4, p.y + 7, p.w, p.h, 6); g.fill();
    g.fillStyle = body; artRR(g, p.x, p.y, p.w, p.h, 6); g.fill();
    const shade = g.createLinearGradient(0, p.y, 0, p.y + p.h);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.4)');
    g.fillStyle = shade; artRR(g, p.x, p.y, p.w, p.h, 6); g.fill();
    g.fillStyle = top; artRR(g, p.x, p.y - 2, p.w, 6, 3); g.fill();
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(p.x + 4, p.y - 2, p.w - 8, 1.5);
    g.fillStyle = dot;
    for (let x = p.x + 20; x < p.x + p.w; x += 60) { g.beginPath(); g.arc(x, p.y + 10, 2, 0, 7); g.fill(); }
    if (deco.top) deco.top(g, p, lv);
  }
}

function paintLayer(g, lv, key) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1; g.shadowBlur = 0; g.globalCompositeOperation = 'source-over'; g.lineCap = 'butt'; g.lineJoin = 'miter';
  g.clearRect(0, 0, AW, AH);
  g.save(); g.translate(ART_M, ART_M);
  if (key === 'stage') paintStage(g, lv);
  else { const art = ART[lv.name] || ART.Forest; if (art[key]) art[key](g); }
  g.restore();
}

function paintVignette(g, w, h) {
  const shade = g.createRadialGradient(w / 2, h / 2, h * 0.44, w / 2, h / 2, h * 1.06);
  shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,12,.58)');
  g.clearRect(0, 0, w, h); g.fillStyle = shade; g.fillRect(0, 0, w, h);
}

/* ================= 小零件贴图 ================= */
const PART_RES = 2;
const DISC_R = 60, SOFT_R = 64, RING_R = 120, BURST_R = 60, STAR_R = 30, BAR_LEN = 16, BAR_THICK = 12, WEDGE_LEN = 128, RAYS_R = 76, BEAM_W = 4, BEAM_H = 64;
const SLASH_LEN = 96, SMOKE_R = 48, SCORCH_R = 54, CRACK_R = 56, SPEED_LEN = 128, AURORA_W = 64, AURORA_H = 128, CROSS_R = 26, DEBRIS_R = 16, SHELL_W = 12;

const PARTS = {
  'p-disc': [-64, -64, 128, 128, g => { g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, DISC_R, 0, 7); g.fill(); }],
  'p-soft': [-64, -64, 128, 128, g => {
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, SOFT_R);
    glow.addColorStop(0, 'rgba(255,255,255,1)'); glow.addColorStop(0.35, 'rgba(255,255,255,.5)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow; g.fillRect(-64, -64, 128, 128);
  }, 1],
  'p-ring': [-128, -128, 256, 256, g => { g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, RING_R, 0, 7); g.stroke(); }, 1],
  'p-bar': [0, -8, BAR_LEN, 16, g => { g.fillStyle = '#fff'; g.fillRect(0, -BAR_THICK / 2, BAR_LEN, BAR_THICK); }, 1],
  'p-star4': [-32, -32, 64, 64, g => {
    const r = STAR_R; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -r);
    g.quadraticCurveTo(0, 0, r, 0); g.quadraticCurveTo(0, 0, 0, r); g.quadraticCurveTo(0, 0, -r, 0); g.quadraticCurveTo(0, 0, 0, -r); g.fill();
  }],
  'p-burst': [-64, -64, 128, 128, g => {
    g.fillStyle = '#fff'; g.beginPath();
    for (let i = 0; i < 20; i++) { const a = i * Math.PI / 10, d = i % 2 ? BURST_R * 0.36 : BURST_R; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
    g.closePath(); g.fill();
  }],
  'p-wedge': [-WEDGE_LEN, -16, WEDGE_LEN, 32, g => {
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-WEDGE_LEN, -5); g.lineTo(-18, -13); g.quadraticCurveTo(8, 0, -18, 13); g.lineTo(-WEDGE_LEN, 5); g.closePath(); g.fill();
  }],
  // 交叉斩击弧光
  'p-slash': [-SLASH_LEN / 2, -20, SLASH_LEN, 40, g => {
    const grad = g.createLinearGradient(-SLASH_LEN / 2, 0, SLASH_LEN / 2, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(0.5, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-SLASH_LEN / 2, 2); g.quadraticCurveTo(0, -16, SLASH_LEN / 2, 2);
    g.quadraticCurveTo(0, -4, -SLASH_LEN / 2, 2); g.closePath(); g.fill();
  }],
  // 柔边多层烟团
  'p-smoke': [-52, -52, 104, 104, g => {
    for (const [dx, dy, r, a] of [[0, 0, 40, 0.72], [-14, -8, 28, 0.48], [15, -6, 26, 0.48], [0, 12, 26, 0.42]]) {
      const gr = g.createRadialGradient(dx, dy, 2, dx, dy, r);
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.65, `rgba(255,255,255,${a * 0.45})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(dx, dy, r, 0, 7); g.fill();
    }
  }, 1],
  // 爆炸地面焦痕
  'p-scorch': [-60, -24, 120, 48, g => {
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, SCORCH_R);
    gr.addColorStop(0, 'rgba(15,10,12,.92)'); gr.addColorStop(0.55, 'rgba(25,18,20,.55)'); gr.addColorStop(1, 'rgba(25,18,20,0)');
    g.save(); g.scale(1, 0.34); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, SCORCH_R, 0, 7); g.fill(); g.restore();
  }, 1],
  // 重击地面裂纹
  'p-crack': [-60, -24, 120, 48, g => {
    g.strokeStyle = '#fff'; g.lineCap = 'round';
    const branches = [[0, 0, -28, -5, -52, 2], [0, 0, -18, 8, -42, 14], [0, 0, 26, -6, 54, 3], [0, 0, 18, 7, 40, 15], [0, 0, 2, 10, -4, 18]];
    for (const b of branches) {
      g.lineWidth = 3.2; g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[2], b[3]); g.stroke();
      g.lineWidth = 1.8; g.beginPath(); g.moveTo(b[2], b[3]); g.lineTo(b[4], b[5]); g.stroke();
    }
  }, 1],
  // 漫画辐射速度线
  'p-speedline': [0, -6, SPEED_LEN, 12, g => {
    const gr = g.createLinearGradient(0, 0, SPEED_LEN, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.75, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(SPEED_LEN, -4.5); g.lineTo(SPEED_LEN, 4.5); g.closePath(); g.fill();
  }, 1],
  // 动态光柱 / 极光丝带
  'p-aurora': [-AURORA_W / 2, 0, AURORA_W, AURORA_H, g => {
    const v = g.createLinearGradient(0, 0, 0, AURORA_H);
    v.addColorStop(0, 'rgba(255,255,255,0)'); v.addColorStop(0.32, 'rgba(255,255,255,.85)'); v.addColorStop(0.78, 'rgba(255,255,255,.45)'); v.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = v; g.fillRect(-AURORA_W / 2, 0, AURORA_W, AURORA_H);
    g.globalCompositeOperation = 'destination-in';
    const h = g.createLinearGradient(-AURORA_W / 2, 0, AURORA_W / 2, 0);
    h.addColorStop(0, 'rgba(255,255,255,0)'); h.addColorStop(0.5, 'rgba(255,255,255,1)'); h.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = h; g.fillRect(-AURORA_W / 2, 0, AURORA_W, AURORA_H);
  }, 1],
  // 治疗十字
  'p-cross': [-28, -28, 56, 56, g => {
    g.fillStyle = '#fff';
    artRR(g, -6, -CROSS_R, 12, CROSS_R * 2, 3); g.fill();
    artRR(g, -CROSS_R, -6, CROSS_R * 2, 12, 3); g.fill();
  }],
  // 碎石 / 碎片
  'p-debris': [-18, -18, 36, 36, g => {
    g.fillStyle = '#fff'; g.beginPath();
    g.moveTo(-14, -4); g.lineTo(-4, -14); g.lineTo(12, -8); g.lineTo(15, 6); g.lineTo(2, 14); g.lineTo(-12, 10);
    g.closePath(); g.fill();
  }],
  // 抛出的黄铜弹壳
  'p-shell': [-8, -5, 16, 10, g => {
    g.fillStyle = '#201810'; g.fillRect(-7, -3.5, 14, 7);
    g.fillStyle = '#f2c14e'; g.fillRect(-6, -2.5, 10, 5);
    g.fillStyle = '#ffe999'; g.fillRect(-5, -2, 8, 1.5);
    g.fillStyle = '#c88a28'; g.fillRect(4, -2.5, 2, 5);
  }],
  // 古殿摇曳灯笼
  'p-lantern': [-14, 0, 28, 38, g => {
    g.strokeStyle = '#c8a86b'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 8); g.stroke();
    g.fillStyle = '#33221a'; g.fillRect(-5, 7, 10, 3); g.fillRect(-5, 26, 10, 3);
    g.fillStyle = '#ff9838'; g.beginPath(); g.ellipse(0, 18, 9, 10, 0, 0, 7); g.fill();
    g.fillStyle = '#fff1a8'; g.beginPath(); g.ellipse(0, 18, 4.5, 6.5, 0, 0, 7); g.fill();
    g.strokeStyle = '#ff5a1f'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, 29); g.lineTo(0, 36); g.stroke();
  }],
  // 风车四扇叶
  'p-windmill': [-46, -46, 92, 92, g => {
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.fillStyle = '#6b4226'; g.fillRect(-2, -44, 4, 44);
      g.fillStyle = '#fff4e0'; g.fillRect(2, -42, 11, 32);
      g.strokeStyle = '#9b6b43'; g.lineWidth = 1; g.strokeRect(2, -42, 11, 32);
    }
    g.fillStyle = '#5a321a'; g.beginPath(); g.arc(0, 0, 4.5, 0, 7); g.fill();
  }],
  // 蝴蝶 / 飞鸟剪影
  'p-wing': [-18, -12, 36, 24, g => {
    g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(-7, -2, 8, 5, -0.45, 0, 7); g.ellipse(7, -2, 8, 5, 0.45, 0, 7); g.fill();
    g.beginPath(); g.ellipse(-5, 4, 5, 3.5, 0.35, 0, 7); g.ellipse(5, 4, 5, 3.5, -0.35, 0, 7); g.fill();
  }],
  'p-crown': [-30, -24, 60, 46, g => {
    g.shadowColor = '#ffd700'; g.shadowBlur = 10 * PART_RES; g.fillStyle = '#ffd700'; g.beginPath();
    [[-14, 8], [-16, -6], [-7, 1], [0, -10], [7, 1], [16, -6], [14, 8]].forEach(([x, y]) => g.lineTo(x, y));
    g.closePath(); g.fill();
    g.shadowBlur = 0; g.fillStyle = '#ff4757'; g.beginPath(); g.arc(0, 2, 2.3, 0, 7); g.fill();
  }],
  'p-rays': [-80, -80, 160, 160, g => {
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 4); g.fillStyle = `rgba(255,230,120,${i % 2 ? 0.14 : 0.32})`;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(-11, -RAYS_R); g.lineTo(11, -RAYS_R); g.closePath(); g.fill();
    }
  }, 1],
  'p-beam': [-BEAM_W / 2, -BEAM_H, BEAM_W, BEAM_H, g => {
    const beam = g.createLinearGradient(0, -BEAM_H, 0, 0);
    beam.addColorStop(0, 'rgba(255,255,255,0)'); beam.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = beam; g.fillRect(-BEAM_W / 2, -BEAM_H, BEAM_W, BEAM_H);
  }, 1],
  'p-cloud': [-94, -36, 208, 62, g => {
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(0, 0, 90, 22, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(50, -12, 60, 20, 0, 0, 7); g.fill();
  }, 1],
  'p-rocket': [-18, -10, 40, 20, g => {
    g.fillStyle = '#10101e'; g.fillRect(-16, -6, 28, 12);
    g.fillStyle = '#6b7d4a'; g.fillRect(-14.5, -4.5, 25, 9);
    g.fillStyle = '#92a868'; g.fillRect(-13, -3.5, 22, 2.5);
    g.fillStyle = '#ffd23f'; g.fillRect(-8, -4.5, 3, 9);
    g.fillStyle = '#ff4b2b'; g.beginPath(); g.moveTo(10, -4.5); g.lineTo(19, 0); g.lineTo(10, 4.5); g.closePath(); g.fill();
    g.fillStyle = '#333b28'; g.beginPath(); g.moveTo(-14, -4); g.lineTo(-17, -8.5); g.lineTo(-9, -4); g.moveTo(-14, 4); g.lineTo(-17, 8.5); g.lineTo(-9, 4); g.fill();
  }],
  'p-grenade': [-13, -15, 26, 28, g => {
    g.fillStyle = '#10101e'; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill();
    g.fillStyle = '#3e5e2a'; g.beginPath(); g.arc(0, 0, 7.3, 0, 7); g.fill();
    g.fillStyle = '#5c8340'; g.beginPath(); g.arc(-2, -2, 3, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-6, 0); g.lineTo(6, 0); g.moveTo(0, -6); g.lineTo(0, 6); g.stroke();
    g.fillStyle = '#bbb'; g.fillRect(-3, -11.5, 6, 5);
    g.strokeStyle = '#ffd23f'; g.lineWidth = 1.5; g.beginPath(); g.arc(5, -10, 3, 0, 7); g.stroke();
  }],
};

// 拿在手里的武器，(0,0) 是握把。长度与握把原点保持与判定一致，增加金属高光与能量细节
function paintWeapon(g, id) {
  const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  g.lineCap = 'round'; g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 2 * PART_RES;
  if (id === 'sword') {
    g.shadowColor = '#38f6ff'; g.shadowBlur = 18 * PART_RES;
    g.strokeStyle = '#4ff8ff'; g.lineWidth = 7.5; line(7, 0, 56, 0);
    g.strokeStyle = '#ffffff'; g.lineWidth = 3.2; line(7, 0, 55, 0);
    g.shadowBlur = 0;
    g.fillStyle = '#182032'; g.fillRect(-7, -3.5, 13, 7);
    g.strokeStyle = '#cfd8e6'; g.lineWidth = 4; line(5, -9, 5, 9);
    g.fillStyle = '#55ffff'; g.beginPath(); g.arc(5, 0, 2.6, 0, 7); g.fill();
    g.strokeStyle = '#5e3d24'; g.lineWidth = 4.2; line(-7, 0, 4, 0);
  } else if (id === 'hammer') {
    g.strokeStyle = '#18100c'; g.lineWidth = 7.5; line(-9, 0, 38, 0);
    g.strokeStyle = '#8b5a2b'; g.lineWidth = 5; line(-8, 0, 38, 0);
    g.strokeStyle = '#d4a359'; g.lineWidth = 2; line(-4, -2, -4, 2); line(6, -2, 6, 2);
    g.fillStyle = '#10101e'; artRR(g, 32, -17, 24, 34, 3); g.fill();
    g.shadowColor = '#ffd66b'; g.shadowBlur = 10 * PART_RES;
    g.fillStyle = '#9aa6b4'; artRR(g, 33.5, -15.5, 21, 31, 2); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#cfd9e3'; g.fillRect(35, -12, 6, 24);
    g.fillStyle = '#ffd66b'; g.fillRect(33.5, -15.5, 21, 5); g.fillRect(33.5, 10.5, 21, 5);
    g.fillStyle = '#7ff8ff'; g.fillRect(42, -5, 4, 10);
  } else if (id === 'pistol') {
    g.fillStyle = '#10101e'; g.fillRect(-4.5, -7.5, 27, 10.5); g.fillRect(-4.5, -2, 9.5, 13.5);
    g.fillStyle = '#2d313d'; g.fillRect(-3, -6, 24, 8); g.fillRect(-3, -2, 7, 11);
    g.shadowBlur = 0; g.fillStyle = '#95a0b3'; g.fillRect(-1, -5.5, 20, 2.6);
    g.fillStyle = '#ff9f43'; g.fillRect(19, -5.5, 2, 2);
  } else if (id === 'shotgun') {
    g.fillStyle = '#10101e'; g.fillRect(-23.5, -5.5, 18.5, 11.5); g.fillRect(-7.5, -7.5, 47, 10);
    g.fillStyle = '#854e25'; g.fillRect(-22, -4, 16, 9);
    g.fillStyle = '#a86936'; g.fillRect(-20, -3, 12, 2.5);
    g.fillStyle = '#2a2e38'; g.fillRect(-6, -6, 44, 7);
    g.shadowBlur = 0; g.fillStyle = '#7c8696'; g.fillRect(-3, -5.5, 38, 2);
    g.fillStyle = '#5a3a20'; g.fillRect(5, 1, 18, 4.5);
  } else if (id === 'rocket') {
    g.fillStyle = '#10101e'; g.fillRect(-27.5, -9.5, 61, 17);
    g.fillStyle = '#4b5f39'; g.fillRect(-26, -8, 58, 14);
    g.fillStyle = '#6c8553'; g.fillRect(-24, -6.5, 52, 3.5);
    g.fillStyle = '#2d3822'; g.fillRect(-6, 6, 8, 8); g.fillRect(-26, -9.5, 5, 17);
    g.shadowBlur = 0; g.fillStyle = '#ffd23f'; g.fillRect(14, -8, 4, 14);
    g.fillStyle = '#ff5232'; g.beginPath(); g.moveTo(31, -6.5); g.lineTo(38, -1); g.lineTo(31, 4.5); g.closePath(); g.fill();
  } else if (id === 'grenade') {
    g.fillStyle = '#10101e'; g.beginPath(); g.arc(4, 0, 9.5, 0, 7); g.fill();
    g.fillStyle = '#3d5c2a'; g.beginPath(); g.arc(4, 0, 8, 0, 7); g.fill();
    g.shadowBlur = 0; g.fillStyle = '#5d8542'; g.beginPath(); g.arc(2, -2, 3, 0, 7); g.fill();
    g.fillStyle = '#bbb'; g.fillRect(1, -12, 6, 5);
    g.strokeStyle = '#ffd23f'; g.lineWidth = 1.5; g.beginPath(); g.arc(9, -10, 3, 0, 7); g.stroke();
  }
}
for (const id of ['sword', 'hammer', 'pistol', 'shotgun', 'rocket', 'grenade']) PARTS['w-' + id] = [-44, -34, 128, 68, g => paintWeapon(g, id)];

// 礼物盒和降落伞按颜色各画一张
const giftPart = (color, premium) => [-24, -46, 48, 52, g => {
  g.fillStyle = '#10101e'; artRR(g, -19, -34, 38, 36, 5); g.fill();
  g.fillStyle = color; artRR(g, -17, -32, 34, 32, 4); g.fill();
  g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(-17, -8, 34, 8);
  g.fillStyle = premium ? 'rgba(255,255,255,.52)' : 'rgba(255,255,255,.22)'; artRR(g, -14, -29, 9, 26, 3); g.fill();
  g.fillStyle = premium ? '#e8323c' : '#ffe66d'; g.fillRect(-3, -32, 6, 32); g.fillRect(-17, -19, 34, 6);
  g.beginPath(); g.ellipse(-7, -36, 7.5, 4.2, -0.4, 0, 7); g.ellipse(7, -36, 7.5, 4.2, 0.4, 0, 7); g.fill();
}];
const chutePart = color => [-40, -120, 80, 120, g => {
  g.strokeStyle = 'rgba(255,255,255,.72)'; g.lineWidth = 1.5;
  for (const [x1, x2, y2] of [[-15, -32, -78], [15, 32, -78], [0, 0, -80]]) { g.beginPath(); g.moveTo(x1, -32); g.lineTo(x2, y2); g.stroke(); }
  for (let i = 0; i < 4; i++) {
    g.fillStyle = i % 2 ? '#ffffff' : color;
    g.beginPath(); g.moveTo(0, -80); g.arc(0, -80, 36, Math.PI + i * Math.PI / 4, Math.PI + (i + 1) * Math.PI / 4); g.closePath(); g.fill();
  }
}];
