/* 绘画游戏 —— 描摹挑战 / 记忆临摹
   两个游戏都用同一套「把画的像素和目标的像素叠起来比」的打分方式，
   区别在于目标露不露出来、以及给多少时间。 */
(function () {
  'use strict';

  /* ============ 常量 ============ */

  const W = 900;
  const H = 600;
  const ROUNDS = 5;

  // 5 档难度，第 3 档是原来的手感
  const difficulty = { value: 3 };

  const DIFF = {
    traceTime: [45, 35, 25, 18, 12],   // 描摹挑战每关时间
    memShow:   [3, 2.5, 2, 1.6, 1.2],  // 记忆临摹亮几秒
    memTime:   [32, 25, 18, 14, 10],   // 记忆临摹作画时间
    guide:     [24, 20, 16, 13, 10],   // 引导线粗细
    mask:      [36, 30, 24, 20, 16],   // 打分容差带
    tol:       [10, 8, 6, 4, 3],       // 允许描歪多少像素
  };

  // 保护小人：在每关的基础配置上按难度缩放
  // shots 发数 / speed 速度 / gap 出怪间隔（越大越简单）/ ink 墨水 / hole 洞口
  const DIFF_PROTECT = [
    { shots: 0.6, speed: 0.85, gap: 1.25, ink: 1.30, hole: 0.80 },
    { shots: 0.8, speed: 0.93, gap: 1.12, ink: 1.15, hole: 0.90 },
    { shots: 1.0, speed: 1.00, gap: 1.00, ink: 1.00, hole: 1.00 },
    { shots: 1.2, speed: 1.08, gap: 0.90, ink: 0.90, hole: 1.10 },
    { shots: 1.4, speed: 1.18, gap: 0.80, ink: 0.80, hole: 1.20 },
  ];

  let GUIDE_WIDTH = DIFF.guide[2];   // 屏幕上看到的引导线粗细（细一点更难描准）
  let MASK_WIDTH = DIFF.mask[2];     // 打分用的容差带，只比引导线宽一点点
  const ALPHA_TARGET = 100; // 目标像素的 alpha 阈值
  const ALPHA_USER = 40;    // 自己笔画的 alpha 阈值（抗锯齿边缘不算）

  function times() {
    const i = difficulty.value - 1;
    return {
      trace: { draw: DIFF.traceTime[i] },
      memory: { show: DIFF.memShow[i], draw: DIFF.memTime[i] },
    };
  }

  const PALETTE = [
    '#111827', '#4b5563', '#ef4444', '#f97316', '#eab308', '#22c55e',
    '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#78350f',
  ];

  /* ============ 元素 ============ */

  const canvas = document.getElementById('gameBoard');
  const ctx = canvas.getContext('2d');
  const swatchesEl = document.getElementById('swatches');
  const sizeSlider = document.getElementById('sizeSlider');
  const sizeValue = document.getElementById('sizeValue');
  const undoBtn = document.getElementById('undoBtn');
  const clearBtn = document.getElementById('clearBtn');
  const submitBtn = document.getElementById('submitBtn');
  const restartBtn = document.getElementById('restartBtn');
  const modeList = document.getElementById('modeList');
  const roundListEl = document.getElementById('roundList');

  const hud = document.getElementById('hud');
  const hudRound = document.getElementById('hudRound');
  const hudScore = document.getElementById('hudScore');
  const hudTime = document.getElementById('hudTime');

  const overlay = document.getElementById('overlay');
  const ovTitle = document.getElementById('ovTitle');
  const ovText = document.getElementById('ovText');
  const ovStats = document.getElementById('ovStats');
  const ovActions = document.getElementById('ovActions');

  const brushGroup = document.getElementById('brushGroup');
  const sizeGroup = document.getElementById('sizeGroup');
  const inkGroup = document.getElementById('inkGroup');
  const levelGroup = document.getElementById('levelGroup');
  const inkValue = document.getElementById('inkValue');
  const inkFill = document.getElementById('inkFill');
  const levelNum = document.getElementById('levelNum');
  const levelHint = document.getElementById('levelHint');
  const panelHint = document.getElementById('panelHint');
  const diffList = document.getElementById('diffList');
  const diffValue = document.getElementById('diffValue');
  const musicBtn = document.getElementById('musicBtn');

  canvas.width = W;
  canvas.height = H;

  /* ============ 背景音乐 ============ */

  const MUSIC_SRC = '东南苦行山片段.mp3';
  const MUSIC_STORE = 'huaban.game.music';
  let musicWanted = true;       // 用户想不想放（开关状态，存 localStorage）
  let bgm = null;

  function loadMusicPref() {
    try { musicWanted = localStorage.getItem(MUSIC_STORE) !== '0'; } catch (_) {}
    syncMusicButton();
  }

  function syncMusicButton() {
    musicBtn.textContent = musicWanted ? '🔊' : '🔇';
    musicBtn.title = musicWanted ? '关掉背景音乐' : '打开背景音乐';
  }

  function playMusic() {
    if (!musicWanted) return;
    if (!bgm) {
      bgm = new Audio(MUSIC_SRC);
      bgm.loop = true;
      bgm.volume = 0.55;
      bgm.preload = 'auto';
    }
    // play() 返回 Promise；没获得自动播放许可时用一次点击兜底
    const p = bgm.play();
    if (p && p.catch) p.catch(() => {
      const unlock = () => {
        if (!musicWanted) return;
        bgm.play().catch(() => {});
        document.removeEventListener('pointerdown', unlock);
        document.removeEventListener('keydown', unlock);
      };
      document.addEventListener('pointerdown', unlock);
      document.addEventListener('keydown', unlock);
    });
  }

  musicBtn.addEventListener('click', () => {
    musicWanted = !musicWanted;
    try { localStorage.setItem(MUSIC_STORE, musicWanted ? '1' : '0'); } catch (_) {}
    syncMusicButton();
    if (musicWanted) playMusic();
    else if (bgm) bgm.pause();
  });

  const DIFF_STORE = 'huaban.game.diff';

  function loadDifficulty() {
    try {
      const v = Number(localStorage.getItem(DIFF_STORE));
      if (v >= 1 && v <= 5) difficulty.value = v;
    } catch (_) {}
  }

  /** 难度只影响「下一次开始的那一关」，正在玩的这一关不会中途变样 */
  function applyDifficulty() {
    const i = difficulty.value - 1;
    GUIDE_WIDTH = DIFF.guide[i];
    MASK_WIDTH = DIFF.mask[i];
    TOLERANCE = DIFF.tol[i];
    diffValue.textContent = difficulty.value;
    for (const b of diffList.querySelectorAll('.diff-btn')) {
      b.classList.toggle('active', Number(b.dataset.diff) === difficulty.value);
    }
    try { localStorage.setItem(DIFF_STORE, String(difficulty.value)); } catch (_) {}
    updatePanelText();
  }

  /* ============ 状态 ============ */

  const state = {
    mode: 'trace',      // trace | memory | protect
    phase: 'idle',      // idle | show | draw | scored | done
    round: 0,
    scores: [],         // { name, score, coverage, precision }
    shape: null,        // { name, path }
    tool: 'brush',
    color: '#111827',
    size: 10,
  };

  let strokes = [];     // { points:[x,y,...], size, color, eraser }
  let current = null;
  let drawing = false;
  let pointerId = null;

  let clock = 0;

  /* ============ 形状 ============ */

  function starPath(cx, cy, outer, inner, spikes) {
    const p = new Path2D();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 ? inner : outer;
      const a = -Math.PI / 2 + (i * Math.PI) / spikes;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
    p.closePath();
    return p;
  }

  const SHAPES = [
    {
      name: '圆形',
      level: 1,
      build: () => {
        const p = new Path2D();
        p.arc(450, 300, 205, 0, Math.PI * 2);
        return p;
      },
    },
    {
      name: '三角形',
      level: 1,
      build: () => {
        const p = new Path2D();
        p.moveTo(450, 90);
        p.lineTo(765, 505);
        p.lineTo(135, 505);
        p.closePath();
        return p;
      },
    },
    {
      name: '五角星',
      level: 2,
      build: () => starPath(450, 305, 230, 92, 5),
    },
    {
      name: '爱心',
      level: 3,
      build: () => {
        const p = new Path2D();
        p.moveTo(450, 505);
        p.bezierCurveTo(150, 330, 190, 115, 450, 240);
        p.bezierCurveTo(710, 115, 750, 330, 450, 505);
        return p;
      },
    },
    {
      name: '房子',
      level: 3,
      build: () => {
        const p = new Path2D();
        p.rect(295, 280, 310, 220);
        p.moveTo(250, 290);
        p.lineTo(450, 110);
        p.lineTo(650, 290);
        return p;
      },
    },
    {
      name: '波浪线',
      level: 2,
      build: () => {
        const p = new Path2D();
        for (let x = 120; x <= 780; x += 8) {
          const y = 300 - Math.sin(((x - 120) / 660) * Math.PI * 3) * 115;
          if (x === 120) p.moveTo(x, y);
          else p.lineTo(x, y);
        }
        return p;
      },
    },
    {
      name: '螺旋',
      level: 3,
      build: () => {
        const p = new Path2D();
        const steps = 260;
        for (let i = 0; i <= steps; i++) {
          const t = (i / steps) * Math.PI * 2 * 3.1;
          const r = 20 + (205 * i) / steps;
          const x = 450 + Math.cos(t) * r * 1.3;
          const y = 300 + Math.sin(t) * r;
          if (i === 0) p.moveTo(x, y);
          else p.lineTo(x, y);
        }
        return p;
      },
    },
    {
      name: '8 字',
      level: 3,
      build: () => {
        const p = new Path2D();
        const steps = 220;
        for (let i = 0; i <= steps; i++) {
          const t = (i / steps) * Math.PI * 2;
          const d = 1 + Math.sin(t) * Math.sin(t);
          const x = 450 + (255 * Math.cos(t)) / d;
          const y = 300 + (170 * Math.cos(t) * Math.sin(t)) / d;
          if (i === 0) p.moveTo(x, y);
          else p.lineTo(x, y);
        }
        p.closePath();
        return p;
      },
    },
    {
      name: '箭头',
      level: 2,
      build: () => {
        const p = new Path2D();
        p.moveTo(170, 300);
        p.lineTo(700, 300);
        p.moveTo(625, 175);
        p.lineTo(760, 300);
        p.lineTo(625, 425);
        return p;
      },
    },
    {
      name: '雨伞',
      level: 3,
      build: () => {
        const p = new Path2D();
        p.moveTo(250, 320);
        p.quadraticCurveTo(450, 60, 650, 320);
        p.quadraticCurveTo(450, 275, 250, 320);
        p.closePath();
        p.moveTo(450, 275);
        p.lineTo(450, 470);
        p.quadraticCurveTo(450, 520, 375, 505);
        return p;
      },
    },
  ];

  /** 第几关就抽对应难度的形状：前两关轻松热身，后面开始上螺旋、8 字、雨伞这种 */
  function pickShape() {
    const round = state.round;
    const min = round >= 4 ? 3 : round >= 3 ? 2 : 1;
    const pool = SHAPES.filter((s) => s.level >= min && (round <= 2 ? s.level <= 2 : true));
    const usable = pool.length ? pool : SHAPES;
    let next = usable[Math.floor(Math.random() * usable.length)];
    if (usable.length > 1 && state.shape && next.name === state.shape.name) {
      next = usable[(usable.indexOf(next) + 1) % usable.length];
    }
    return { name: next.name, path: next.build() };
  }

  /* ============ 绘制 ============ */

  function paintPath(c2d, path, width, color) {
    c2d.lineWidth = width;
    c2d.lineCap = 'round';
    c2d.lineJoin = 'round';
    c2d.strokeStyle = color;
    c2d.stroke(path);
  }

  /** extra：额外加粗多少像素（打分时把笔画加粗一圈用） */
  function drawStrokeOn(g, s, extra) {
    const pts = s.points;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = s.size + (extra || 0);
    g.strokeStyle = s.eraser ? '#000000' : s.color;
    g.globalCompositeOperation = s.eraser ? 'destination-out' : 'source-over';
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    if (pts.length === 2) {
      // 只点了一下：画一个点
      g.lineTo(pts[0] + 0.01, pts[1]);
    } else {
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    }
    g.stroke();
    g.globalCompositeOperation = 'source-over';
  }

  function drawStroke(s) {
    drawStrokeOn(ctx, s, 0);
  }

  /** guide: 'none' 只看自己的画；'trace' 淡灰引导；'show' 记忆关里亮出来的那 3 秒 */
  function render(guide) {
    if (state.mode === 'protect') {
      renderProtect();
      return;
    }
    ctx.clearRect(0, 0, W, H);
    if (state.shape) {
      if (guide === 'trace') paintPath(ctx, state.shape.path, GUIDE_WIDTH, '#d5d9e8');
      else if (guide === 'show') paintPath(ctx, state.shape.path, GUIDE_WIDTH, '#6d6fe0');
    }
    for (const s of strokes) drawStroke(s);
  }

  /* ============ 打分 ============ */

  // 目标和自己各算两套像素：
  //   目标：thinMask 是中心线（问「描到了多少」），thickMask 是宽容差带（问「你画的有多少在目标附近」）
  //   自己：原样的，和加粗 TOLERANCE 一圈的
  // 这样描歪十来像素不会被判错；但整片乱涂时「画在点上」会掉下来。
  let TOLERANCE = DIFF.tol[2];

  let thinMask = null;
  let thickMask = null;

  function alphaOf(path, width) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    paintPath(g, path, width, '#000000');
    const d = g.getImageData(0, 0, W, H).data;
    const a = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) a[p] = d[i + 3];
    return a;
  }

  function buildMasks() {
    thinMask = alphaOf(state.shape.path, 6);
    thickMask = alphaOf(state.shape.path, MASK_WIDTH);
  }

  function scoreRound() {
    render('none');
    const uData = ctx.getImageData(0, 0, W, H).data;

    // 把笔画整体加粗一圈再画一遍，当作「描歪了也算描到」的宽容版本
    const wideCv = document.createElement('canvas');
    wideCv.width = W;
    wideCv.height = H;
    const wg = wideCv.getContext('2d', { willReadFrequently: true });
    for (const s of strokes) {
      if (!s.eraser) drawStrokeOn(wg, s, TOLERANCE * 2);
    }
    const wData = wg.getImageData(0, 0, W, H).data;

    // 顺手把「没描到的地方」涂红，当场给反馈
    const diffCv = document.createElement('canvas');
    diffCv.width = W;
    diffCv.height = H;
    const dg = diffCv.getContext('2d');
    const diff = dg.createImageData(W, H);

    let tThin = 0;
    let covered = 0;
    let uThin = 0;
    let onTarget = 0;

    for (let p = 0, i = 3; i < uData.length; i += 4, p++) {
      const userHere = uData[i] > ALPHA_USER;

      if (thinMask[p] > ALPHA_TARGET) {
        tThin++;
        if (wData[i] > ALPHA_USER) {
          covered++;
        } else {
          diff.data[p * 4] = 239;
          diff.data[p * 4 + 1] = 82;
          diff.data[p * 4 + 2] = 82;
          diff.data[p * 4 + 3] = 150;
        }
      }

      if (userHere) {
        uThin++;
        if (thickMask[p] > ALPHA_TARGET) onTarget++;
      }
    }
    dg.putImageData(diff, 0, 0);

    const coverage = tThin ? covered / tThin : 0;     // 描到了目标的多少（召回）
    const precision = uThin ? onTarget / uThin : 0;   // 画的东西有多少落在目标附近（准确率）

    // 用两者的调和平均（F1）而不是加权求和：
    // 「描到」和「画准」必须同时好才能拿高分，把整块画布涂满虽然描到了 100%，
    // 但绝大多数像素都画在目标外面，准确率接近 0，调和平均会直接把分数拉下来。
    const score = coverage + precision > 0
      ? Math.round(100 * (2 * coverage * precision) / (coverage + precision))
      : 0;
    return { score, coverage, precision, drew: uThin > 0, diff: diffCv };
  }

  /* ============ 计时 ============ */

  function stopClock() {
    if (clock) clearInterval(clock);
    clock = 0;
  }

  function startClock(seconds, onEnd) {
    stopClock();
    state.timeLeft = seconds;
    let last = performance.now();
    updateHud();
    clock = setInterval(() => {
      const now = performance.now();
      state.timeLeft = Math.max(0, state.timeLeft - (now - last) / 1000);
      last = now;
      updateHud();
      if (state.timeLeft <= 0) {
        stopClock();
        onEnd();
      }
    }, 100);
  }

  /* ============ 保护小人 ============ */

  const FIG = { x: 450, y: 288 };

  // 中间站着的这位：优先用图片，加载不出来就退回火柴人
  const HERO_H = 200;
  const hero = { img: new Image(), ready: false, w: 153, h: HERO_H };
  hero.img.onload = () => {
    hero.ready = true;
    hero.w = Math.round(HERO_H * (hero.img.naturalWidth / hero.img.naturalHeight));
  };
  hero.img.onerror = () => { hero.ready = false; };
  hero.img.src = encodeURI('蒋介石.png');

  // 这么近的地方不许画，否则一圈小墙就无敌了（跟着小人多大走）
  const safeRadius = () => Math.max(hero.w, hero.h) / 2 + 16;
  const WALL = 12;      // 画出来的墙有多厚
  const HOLE_BASE = 12;  // 被打穿一个多大的洞（每关不一样，见 LEVELS）

  // 每关：几发攻击 / 飞行速度 / 出怪间隔 / 给多少墨水 / 一发能凿多大的洞
  // 洞越大，相邻两发的弹坑越容易连成一片，晚到的攻击就能顺着缺口钻进来
  const LEVELS = [
    { shots: 12, speed: 165, gap: 0.90, ink: 2400, hole: 12 },
    { shots: 18, speed: 195, gap: 0.75, ink: 2200, hole: 13 },
    { shots: 26, speed: 225, gap: 0.62, ink: 2000, hole: 14 },
    { shots: 34, speed: 265, gap: 0.52, ink: 1700, hole: 16 },
    { shots: 44, speed: 290, gap: 0.42, ink: 1500, hole: 18 },
  ];

  /** 第 i 关（默认当前关）按当前难度缩放后的实际配置 */
  function levelCfg(i) {
    const base = LEVELS[typeof i === 'number' ? i : protect.level] || LEVELS[0];
    const k = DIFF_PROTECT[difficulty.value - 1];
    return {
      shots: Math.max(3, Math.round(base.shots * k.shots)),
      speed: Math.round(base.speed * k.speed),
      gap: Math.round(base.gap * k.gap * 100) / 100,
      ink: Math.round(base.ink * k.ink),
      hole: Math.max(8, Math.round(base.hole * k.hole)),
    };
  }

  const protect = {
    level: 0,
    phase: 'idle',      // idle | build | wave | won | lost
    ink: 0,
    used: 0,
    spawned: 0,
    spawnTimer: 0,
    shots: [],
    bits: [],
    holes: [],
    walls: [],          // { points: [x,y,...] }
    cur: null,
    records: [],
    warn: 0,            // 提示「不能贴着小画」的闪烁计时
  };

  // 防线单独画在一张离屏画布上，每帧贴过来；同时在 JS 里留一份 alpha 表用于碰撞
  const shieldCv = document.createElement('canvas');
  shieldCv.width = W;
  shieldCv.height = H;
  const sctx = shieldCv.getContext('2d');
  const shieldA = new Uint8Array(W * H);

  function nearFigure(x, y, dist) {
    const dx = x - FIG.x;
    const dy = y - FIG.y;
    return Math.sqrt(dx * dx + dy * dy) < dist;
  }

  function hitFigure(x, y, r) {
    // 用椭圆近似小人的身体：比圆形贴合竖着的照片
    const a = hero.w / 2 + r * 0.6;
    const b = hero.h / 2 + r * 0.6;
    const dx = (x - FIG.x) / a;
    const dy = (y - FIG.y) / b;
    return dx * dx + dy * dy < 1;
  }

  function paintWall(g, pts) {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = WALL;
    g.strokeStyle = '#5b5ff0';
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    if (pts.length === 2) g.lineTo(pts[0] + 0.01, pts[1]);
    else for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.stroke();
  }

  /** 把一段线的范围记进 alpha 表（碰撞用），只扫这一段的包围盒 */
  function stampSegment(x0, y0, x1, y1) {
    const hw = WALL / 2;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - hw - 1));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + hw + 1));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - hw - 1));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + hw + 1));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1;
    const hw2 = hw * hw;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        let t = ((x - x0) * dx + (y - y0) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = x0 + dx * t - x;
        const py = y0 + dy * t - y;
        if (px * px + py * py <= hw2) shieldA[y * W + x] = 255;
      }
    }
  }

  function stampCircle(cx, cy, r, value) {
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(W - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(H - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) shieldA[y * W + x] = value;
      }
    }
  }

  function rebuildShield() {
    sctx.clearRect(0, 0, W, H);
    shieldA.fill(0);
    for (const w of protect.walls) {
      paintWall(sctx, w.points);
      if (w.points.length === 2) {
        stampSegment(w.points[0], w.points[1], w.points[0] + 0.01, w.points[1]);
      } else {
        for (let i = 2; i < w.points.length; i += 2) {
          stampSegment(w.points[i - 2], w.points[i - 1], w.points[i], w.points[i + 1]);
        }
      }
    }
    for (const h of protect.holes) punchHole(h.x, h.y, h.r, false);
  }

  function punchHole(x, y, r, record) {
    sctx.globalCompositeOperation = 'destination-out';
    sctx.beginPath();
    sctx.arc(x, y, r, 0, Math.PI * 2);
    sctx.fill();
    sctx.globalCompositeOperation = 'source-over';
    stampCircle(x, y, r, 0);
    if (record) protect.holes.push({ x: x, y: y, r: r });
  }

  function wallLength(walls) {
    let n = 0;
    for (const w of walls) {
      for (let i = 2; i < w.points.length; i += 2) {
        n += Math.hypot(w.points[i] - w.points[i - 2], w.points[i + 1] - w.points[i - 1]);
      }
    }
    return n;
  }

  /* ---- 流程 ---- */

  function protectReset() {
    protect.level = 0;
    protect.phase = 'idle';
    protect.walls = [];
    protect.holes = [];
    protect.shots = [];
    protect.bits = [];
    protect.cur = null;
    protect.records = [];
    protect.used = 0;
    protect.ink = levelCfg(0).ink;
    drawing = false;
    rebuildShield();
    updateInkUi();
    updatePanelText();
    renderProtectList();
    renderProtect();
  }

  function protectStart() {
    playMusic();
    protect.level = 0;
    protect.records = [];
    renderProtectList();
    startProtectLevel();
  }

  function startProtectLevel() {
    protect.phase = 'build';
    protect.ink = levelCfg().ink;
    protect.used = 0;
    protect.spawned = 0;
    protect.spawnTimer = 0;
    protect.shots = [];
    protect.bits = [];
    protect.holes = [];
    protect.walls = [];
    protect.cur = null;
    protect.warn = 0;
    drawing = false;
    rebuildShield();
    updateInkUi();
    updatePanelText();
    updateHud();
    setToolsEnabled(true);
    overlay.hidden = true;
  }

  function protectStartWave() {
    if (protect.phase !== 'build') return;
    protect.phase = 'wave';
    protect.spawned = 0;
    protect.spawnTimer = 0.45;
    protect.cur = null;
    drawing = false;
    setToolsEnabled(false);
    updateHud();
  }

  function protectWin() {
    protect.phase = 'won';
    protect.records.push(true);
    renderProtectList();
    const last = protect.level >= LEVELS.length - 1;

    ovTitle.textContent = '第 ' + (protect.level + 1) + ' 关 · 守住了';
    ovText.textContent = last
      ? '五关全部守住，小人表示谢谢你。'
      : '防线撑住了。下一关来的攻击更多、更快，墨水还更少。';
    ovStats.hidden = true;
    ovStats.innerHTML = '';
    ovActions.innerHTML = '';
    if (last) {
      addAction('再来一局', protectStart, true);
    } else {
      addAction('下一关', () => {
        protect.level++;
        startProtectLevel();
      }, true);
    }
    overlay.hidden = false;
    updateHud();
  }

  function protectLose() {
    protect.phase = 'lost';
    protect.records.push(false);
    renderProtectList();
    burst(FIG.x, FIG.y - 20);
    burst(FIG.x, FIG.y - 20);

    ovTitle.textContent = '小人被打中了';
    ovText.textContent = '第 ' + (protect.level + 1) + ' 关没守住。下一把记得把防线画得完整一点 —— ' +
      '子弹打在墙上会炸掉一小块，有缺口就会被钻进来。';
    ovStats.hidden = false;
    ovStats.innerHTML =
      '<div class="score-big" style="color:#dc2626">失败</div>' +
      '<div class="stat-row"><span>关卡</span><b>第 ' + (protect.level + 1) + ' 关</b></div>' +
      '<div class="stat-row"><span>挡下的攻击</span><b>' + Math.max(0, protect.spawned - 1) + ' 发</b></div>';
    ovActions.innerHTML = '';
    addAction('重来这一关', () => {
      protect.records.pop();
      renderProtectList();
      startProtectLevel();
    }, true);
    if (protect.level > 0) {
      addAction('从头来', protectStart);
    }
    overlay.hidden = false;
    updateHud();
  }

  /* ---- 画墙 ---- */

  function protectDown(e) {
    if (protect.phase !== 'build') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 一笔至少要花得起点一下的墨水
    if (protect.ink - protect.used < WALL) {
      protect.warn = 0.9;
      return;
    }
    const p = toCanvas(e);
    if (nearFigure(p.x, p.y, safeRadius())) {
      protect.warn = 0.9;
      return;
    }
    e.preventDefault();
    protect.cur = { points: [p.x, p.y] };
    drawing = true;
    pointerId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    paintWall(sctx, protect.cur.points);
    stampSegment(p.x, p.y, p.x + 0.01, p.y);
  }

  function protectMove(e) {
    if (!protect.cur) return;
    const merged = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const list = merged.length ? merged : [e];
    const cur = protect.cur;

    for (const ev of list) {
      const p = toCanvas(ev);
      const pts = cur.points;
      const lx = pts[pts.length - 2];
      const ly = pts[pts.length - 1];
      const seg = Math.hypot(p.x - lx, p.y - ly);
      if (seg < 0.8) continue;
      if (nearFigure(p.x, p.y, safeRadius())) {
        protect.warn = 0.9;
        continue;
      }
      if (protect.used + seg > protect.ink) {
        protect.warn = 0.9;
        break;
      }
      protect.used += seg;
      pts.push(p.x, p.y);
      paintWall(sctx, [lx, ly, p.x, p.y]);
      stampSegment(lx, ly, p.x, p.y);
    }
    updateInkUi();
  }

  function protectUp(e) {
    if (!protect.cur) {
      drawing = false;
      return;
    }
    // 只有落笔没有拖动：这一笔就是个墨点，按一个笔宽的长度扣墨水
    if (protect.cur.points.length === 2) {
      protect.used = Math.min(protect.ink, protect.used + WALL);
      updateInkUi();
    }
    protect.walls.push(protect.cur);
    protect.cur = null;
    drawing = false;
    if (e && canvas.hasPointerCapture && canvas.hasPointerCapture(pointerId)) {
      canvas.releasePointerCapture(pointerId);
    }
    pointerId = null;
    setToolsEnabled(protect.phase === 'build');
  }

  function protectUndo() {
    if (protect.phase !== 'build' || !protect.walls.length) return;
    protect.walls.pop();
    protect.used = wallLength(protect.walls);
    rebuildShield();
    updateInkUi();
    setToolsEnabled(true);
  }

  function protectClear() {
    if (protect.phase !== 'build') return;
    protect.walls = [];
    protect.holes = [];
    protect.used = 0;
    rebuildShield();
    updateInkUi();
    setToolsEnabled(true);
  }

  /* ---- 这一波的动起来的东西 ---- */

  // 攻击方向完全随机（每个角度都可能来），出怪点落在画布边缘外面一点
  function spawnShot() {
    const cfg = levelCfg();
    const ang = Math.random() * Math.PI * 2;

    // 出怪点 = 沿这个角度从小人往外走，走出画布边缘 30px 的地方
    // （注意别放到太远的地方，超出画面的处理会把刚生成的子弹直接删掉）
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const tx = dx > 0 ? (W + 30 - FIG.x) / dx : dx < 0 ? (-30 - FIG.x) / dx : Infinity;
    const ty = dy > 0 ? (H + 30 - FIG.y) / dy : dy < 0 ? (-30 - FIG.y) / dy : Infinity;
    const t = Math.min(tx, ty);
    const x = FIG.x + dx * t;
    const y = FIG.y + dy * t;
    const speed = cfg.speed * (0.9 + Math.random() * 0.2);

    // 朝小人飞
    protect.shots.push({
      x: x,
      y: y,
      vx: -dx * speed,
      vy: -dy * speed,
      r: 9 + Math.random() * 3,
    });
  }

  function burst(x, y) {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 190;
      protect.bits.push({
        x: x,
        y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.35,
        max: 0.8,
        r: 2 + Math.random() * 3,
      });
    }
  }

  function updateProtect(dt) {
    if (protect.warn > 0) protect.warn = Math.max(0, protect.warn - dt);

    if (protect.phase === 'wave') {
      const cfg = levelCfg();

      if (protect.spawned < cfg.shots) {
        protect.spawnTimer -= dt;
        if (protect.spawnTimer <= 0) {
          spawnShot();
          protect.spawned++;
          protect.spawnTimer = cfg.gap;
          updateHud();
        }
      }

      for (let i = protect.shots.length - 1; i >= 0; i--) {
        const s = protect.shots[i];
        // 速度快的子弹分几小步走，别一步跨过墙
        const move = Math.hypot(s.vx, s.vy) * dt;
        const steps = Math.max(1, Math.ceil(move / 4));
        let gone = false;

        for (let k = 0; k < steps; k++) {
          s.x += (s.vx * dt) / steps;
          s.y += (s.vy * dt) / steps;

          if (hitFigure(s.x, s.y, s.r)) {
            protect.shots.splice(i, 1);
            protectLose();
            return;
          }

          const ax = Math.round(s.x);
          const ay = Math.round(s.y);
          if (ax >= 0 && ay >= 0 && ax < W && ay < H && shieldA[ay * W + ax] > 60) {
            punchHole(s.x, s.y, cfg.hole || HOLE_BASE, true);
            burst(s.x, s.y);
            protect.shots.splice(i, 1);
            gone = true;
            break;
          }

          if (s.x < -60 || s.x > W + 60 || s.y < -60 || s.y > H + 60) {
            protect.shots.splice(i, 1);
            gone = true;
            break;
          }
        }
        if (gone) updateHud();
      }

      if (protect.spawned >= cfg.shots && protect.shots.length === 0) {
        protectWin();
        return;
      }
    }

    for (let i = protect.bits.length - 1; i >= 0; i--) {
      const b = protect.bits[i];
      b.life -= dt;
      if (b.life <= 0) {
        protect.bits.splice(i, 1);
        continue;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= 0.97;
      b.vy *= 0.97;
    }
  }

  /* ---- 画面 ---- */

  function drawStickman() {
    ctx.save();
    ctx.strokeStyle = '#232838';
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(FIG.x, FIG.y - 38, 17, 0, Math.PI * 2);       // 头
    ctx.moveTo(FIG.x, FIG.y - 21);
    ctx.lineTo(FIG.x, FIG.y + 16);                        // 身体
    ctx.moveTo(FIG.x - 26, FIG.y - 6);
    ctx.lineTo(FIG.x + 26, FIG.y - 6);                    // 手
    ctx.moveTo(FIG.x, FIG.y + 16);
    ctx.lineTo(FIG.x - 20, FIG.y + 48);                   // 腿
    ctx.moveTo(FIG.x, FIG.y + 16);
    ctx.lineTo(FIG.x + 20, FIG.y + 48);
    ctx.stroke();
    ctx.restore();
  }

  function drawHero() {
    if (hero.ready) {
      ctx.save();
      ctx.shadowColor = 'rgba(20,24,40,.28)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.drawImage(hero.img, FIG.x - hero.w / 2, FIG.y - hero.h / 2, hero.w, hero.h);
      ctx.restore();
      return;
    }
    drawStickman();
  }

  function drawShot(s) {
    const len = Math.hypot(s.vx, s.vy) || 1;
    const ux = s.vx / len;
    const uy = s.vy / len;

    ctx.strokeStyle = 'rgba(239,68,68,.32)';
    ctx.lineWidth = s.r * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x - ux * 26, s.y - uy * 26);
    ctx.lineTo(s.x, s.y);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath();
    ctx.arc(s.x - s.r * 0.3, s.y - s.r * 0.3, s.r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  function renderProtect() {
    ctx.clearRect(0, 0, W, H);

    // 淡淡的网格当背景，方便估计距离
    ctx.save();
    ctx.strokeStyle = 'rgba(99,102,241,.06)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 45) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 45) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
      ctx.stroke();
    }
    ctx.restore();

    // 布置阶段把「不能画」的圈子画出来
    if (protect.phase === 'build') {
      ctx.save();
      ctx.setLineDash([7, 9]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = protect.warn > 0 ? 'rgba(239,68,68,.65)' : 'rgba(99,102,241,.3)';
      ctx.beginPath();
      ctx.arc(FIG.x, FIG.y, safeRadius(), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.drawImage(shieldCv, 0, 0);
    drawHero();

    for (const s of protect.shots) drawShot(s);

    for (const b of protect.bits) {
      ctx.globalAlpha = Math.max(0, b.life / b.max);
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (protect.warn > 0 && protect.phase === 'build') {
      ctx.fillStyle = 'rgba(220,38,38,.9)';
      ctx.font = '600 15px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('不能贴着小人画，也不能超出墨水', FIG.x, FIG.y + safeRadius() + 30);
      ctx.textAlign = 'start';
    }
  }

  /* ---- 界面 ---- */

  function updateInkUi() {
    const left = Math.max(0, Math.round(protect.ink - protect.used));
    inkValue.textContent = left;
    const pct = protect.ink ? Math.max(0, (protect.ink - protect.used) / protect.ink) : 0;
    inkFill.style.width = (pct * 100).toFixed(1) + '%';
    inkFill.parentElement.classList.toggle('low', pct < 0.25);
  }

  function updatePanelText() {
    const cfg = levelCfg();
    levelNum.textContent = protect.level + 1;
    levelHint.textContent = '这一关会飞来 ' + cfg.shots + ' 发攻击，墨水 ' + cfg.ink + '。';
  }

  // HUD 每帧都会刷新，只有文字真的变了才写 DOM
  const hudCache = { round: '', ink: '', state: '' };
  function updateProtectHud() {
    const playing = protect.phase === 'build' || protect.phase === 'wave';
    hud.hidden = !playing;
    if (!playing) return;

    const cfg = levelCfg();
    const left = Math.max(0, cfg.shots - protect.spawned) + protect.shots.length;
    const roundText = '第 ' + (protect.level + 1) + ' / ' + LEVELS.length + ' 关';
    const inkText = '墨水 ' + Math.max(0, Math.round(protect.ink - protect.used));
    const stateText = protect.phase === 'wave' ? '还剩 ' + left + ' 发' : '布置中';

    if (hudCache.round !== roundText) { hudRound.textContent = roundText; hudCache.round = roundText; }
    if (hudCache.ink !== inkText) { hudScore.textContent = inkText; hudCache.ink = inkText; }
    if (hudCache.state !== stateText) { hudTime.textContent = stateText; hudCache.state = stateText; }
    hudTime.classList.toggle('urgent', protect.phase === 'wave' && left <= 3);
  }

  function renderProtectList() {
    roundListEl.innerHTML = '';
    protect.records.forEach((win, i) => {
      const li = document.createElement('li');
      li.className = 'round-row';
      li.innerHTML =
        '<span class="round-name">第 ' + (i + 1) + ' 关</span>' +
        '<span class="round-bar"><i style="width:' + (win ? 100 : 0) + '%' +
        (win ? '' : ';background:#fca5a5') + '"></i></span>' +
        '<b>' + (win ? '守住' : '失败') + '</b>';
      roundListEl.appendChild(li);
    });
  }

  /* ---- 主循环：只有保护小人模式才跑 ---- */

  let lastFrame = 0;
  function protectFrame(t) {
    const dt = lastFrame ? Math.min(0.05, (t - lastFrame) / 1000) : 0;
    lastFrame = t;
    if (state.mode === 'protect') {
      updateProtect(dt);
      renderProtect();
      updateProtectHud();
    }
    requestAnimationFrame(protectFrame);
  }

  /* ============ 流程 ============ */

  function startGame() {
    playMusic();
    if (state.mode === 'protect') {
      protectStart();
      return;
    }
    state.round = 0;
    state.scores = [];
    roundListEl.innerHTML = '';
    nextRound();
  }

  function nextRound() {
    if (state.round >= ROUNDS) {
      finishGame();
      return;
    }
    state.round++;
    state.shape = pickShape();
    beginRound();
  }

  /** 用当前这关的形状开一局（重来这一关也是走这里，形状不变） */
  function beginRound() {
    strokes = [];
    current = null;
    drawing = false;
    buildMasks();
    overlay.hidden = true;

    if (state.mode === 'memory') {
      state.phase = 'show';
      setToolsEnabled(false);
      render('show');
      startClock(times().memory.show, () => {
        state.phase = 'draw';
        render('none');
        setToolsEnabled(true);
        startClock(times().memory.draw, () => finishRound());
      });
    } else {
      state.phase = 'draw';
      setToolsEnabled(true);
      render('trace');
      startClock(times().trace.draw, () => finishRound());
    }
    updateHud();
  }

  function finishRound() {
    if (state.phase !== 'draw') return;
    stopClock();
    state.phase = 'scored';
    setToolsEnabled(false);
    current = null;
    drawing = false;

    const r = scoreRound();
    state.scores.push({ name: state.shape.name, score: r.score, coverage: r.coverage, precision: r.precision });
    renderRoundList();

    render('none');
    ctx.drawImage(r.diff, 0, 0);

    showRoundResult(r);
    updateHud();
  }

  function retryRound() {
    if (state.phase !== 'scored') return;
    state.scores.pop();       // 这一关原来的成绩作废，关数不变
    renderRoundList();
    beginRound();             // 形状不变，重画这一关
  }

  function finishGame() {
    stopClock();
    state.phase = 'done';
    setToolsEnabled(false);
    render('none');

    const n = state.scores.length || 1;
    const total = state.scores.reduce((a, b) => a + b.score, 0);
    const avg = Math.round(total / n);
    const best = state.scores.reduce((a, b) => Math.max(a, b.score), 0);

    ovTitle.textContent = '总成绩';
    ovText.textContent = avg >= 80 ? '离谱，你手是复印机吗。'
      : avg >= 60 ? '稳，形状抓得很准。'
      : avg >= 40 ? '及格线上下，还能再准一点。'
      : '别灰心，多玩两把就熟了。';

    ovStats.hidden = false;
    ovStats.innerHTML =
      '<div class="score-big">' + avg + '<span style="font-size:18px"> 分</span></div>' +
      '<div class="score-tag">五关平均分</div>' +
      '<div class="stat-row"><span>总分</span><b>' + total + ' 分</b></div>' +
      '<div class="stat-row"><span>最高一关</span><b>' + best + ' 分</b></div>';

    ovActions.innerHTML = '';
    addAction('再来一局', startGame, true);
    addAction('换个模式', () => {
      state.mode = state.mode === 'trace' ? 'memory' : 'trace';
      syncModeButtons();
      showStartCard();
    });
    overlay.hidden = false;
    updateHud();
  }

  function showRoundResult(r) {
    const last = state.round >= ROUNDS;
    ovTitle.textContent = '第 ' + state.round + ' 关 · ' + state.shape.name;
    ovText.textContent = r.score >= 80 ? '神了，几乎一模一样。'
      : r.score >= 60 ? '不错，形状基本对上了。'
      : r.score >= 35 ? '有点像了，再贴准一点。'
      : r.drew ? '差得有点远，红色的地方是没描到的。'
      : '一笔都没画，下一关认真点。';

    ovStats.hidden = false;
    ovStats.innerHTML =
      '<div class="score-big">' + r.score + '<span style="font-size:18px"> 分</span></div>' +
      '<div class="stat-row"><span>描到了</span><b>' + Math.round(r.coverage * 100) + '%</b></div>' +
      '<div class="stat-row"><span>画在点上</span><b>' + (r.drew ? Math.round(r.precision * 100) + '%' : '—') + '</b></div>';

    ovActions.innerHTML = '';
    addAction('重来这一关', retryRound);
    addAction(last ? '看总成绩' : '下一关', last ? finishGame : nextRound, true);
    overlay.hidden = false;
  }

  function showStartCard() {
    stopClock();
    state.phase = 'idle';
    state.shape = null;
    strokes = [];
    current = null;
    drawing = false;
    hud.hidden = true;
    syncPanels();

    if (state.mode === 'protect') {
      protectReset();
      ovTitle.textContent = '保护小人';
      ovText.textContent = '用画笔在他周围画出防线，挡住从四面八方飞来的攻击。子弹打中他就输了，' +
        '一共 ' + LEVELS.length + ' 关，越往后攻击越多、越快，墨水还越少。当前难度 ' + difficulty.value + '。';
      ovStats.hidden = true;
      ovStats.innerHTML = '';
      ovActions.innerHTML = '';
      addAction('开始游戏', startGame, true);
      overlay.hidden = false;
      updateHud();
      return;
    }

    render('none');
    setToolsEnabled(false);

    const isTrace = state.mode === 'trace';
    ovTitle.textContent = isTrace ? '描摹挑战' : '记忆临摹';
    ovText.textContent = isTrace
      ? '屏幕上会出现一个淡淡的形状，沿着它描一遍，描得越准分越高。一共 ' + ROUNDS + ' 关，每关 ' + times().trace.draw + ' 秒，当前难度 ' + difficulty.value + '。'
      : '形状会完整地亮出来 ' + times().memory.show + ' 秒，然后消失 —— 凭记忆把它画出来。一共 ' + ROUNDS + ' 关，每关 ' + times().memory.draw + ' 秒，当前难度 ' + difficulty.value + '。';

    ovStats.hidden = true;
    ovStats.innerHTML = '';
    ovActions.innerHTML = '';
    addAction('开始游戏', startGame, true);
    overlay.hidden = false;
    updateHud();
  }

  function addAction(label, onClick, primary) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn' + (primary ? ' btn-primary' : '');
    b.textContent = label;
    b.addEventListener('click', () => {
      // 防止连点：点完立刻把按钮锁上
      b.disabled = true;
      onClick();
    });
    ovActions.appendChild(b);
    return b;
  }

  /* ============ 界面同步 ============ */

  function updateHud() {
    if (state.mode === 'protect') {
      updateProtectHud();
      return;
    }
    const playing = state.phase !== 'idle' && state.phase !== 'done';
    hud.hidden = !playing;
    if (!playing) return;
    hudRound.textContent = '第 ' + state.round + ' / ' + ROUNDS + ' 关';
    hudScore.textContent = state.scores.reduce((a, b) => a + b.score, 0) + ' 分';

    const t = state.timeLeft || 0;
    if (state.phase === 'show') {
      hudTime.textContent = '记住它 · ' + Math.ceil(t) + '″';
    } else {
      hudTime.textContent = Math.ceil(t) + '″';
    }
    hudTime.classList.toggle('urgent', t <= 5 && state.phase === 'draw');
  }

  function setToolsEnabled(on) {
    if (state.mode === 'protect') {
      undoBtn.disabled = !on || protect.walls.length === 0;
      clearBtn.disabled = !on || protect.walls.length === 0;
      submitBtn.disabled = !on;
      return;
    }
    undoBtn.disabled = !on || strokes.length === 0;
    clearBtn.disabled = !on || strokes.length === 0;
    submitBtn.disabled = !on;
    sizeSlider.disabled = false;
  }

  function syncToolButtons() {
    for (const b of document.querySelectorAll('[data-tool]')) {
      b.classList.toggle('active', b.dataset.tool === state.tool);
    }
    sizeValue.textContent = state.size;
    sizeSlider.value = state.size;
  }

  function syncModeButtons() {
    for (const b of modeList.querySelectorAll('.mode-btn')) {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    }
  }

  function renderRoundList() {
    roundListEl.innerHTML = '';
    state.scores.forEach((s, i) => {
      const li = document.createElement('li');
      li.className = 'round-row';
      li.innerHTML =
        '<span class="round-name">第 ' + (i + 1) + ' 关 · ' + s.name + '</span>' +
        '<span class="round-bar"><i></i></span>' +
        '<b>' + s.score + '</b>';
      roundListEl.appendChild(li);
      // 下一帧再设宽度，让进度条有动画
      const bar = li.querySelector('i');
      requestAnimationFrame(() => { bar.style.width = s.score + '%'; });
    });
  }

  function buildSwatches() {
    const frag = document.createDocumentFragment();
    for (const c of PALETTE) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch' + (c === state.color ? ' active' : '');
      b.style.background = c;
      b.dataset.color = c;
      b.title = c;
      b.setAttribute('aria-label', c);
      frag.appendChild(b);
    }
    swatchesEl.appendChild(frag);
  }

  /* ============ 输入 ============ */

  let rectCache = null;
  function canvasRect() {
    if (!rectCache) rectCache = canvas.getBoundingClientRect();
    return rectCache;
  }
  window.addEventListener('resize', () => { rectCache = null; });

  function toCanvas(e) {
    const r = canvasRect();
    return {
      x: ((e.clientX - r.left) * W) / r.width,
      y: ((e.clientY - r.top) * H) / r.height,
    };
  }

  function onPointerDown(e) {
    if (state.mode === 'protect') {
      protectDown(e);
      return;
    }
    if (state.phase !== 'draw') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();

    const p = toCanvas(e);
    drawing = true;
    pointerId = e.pointerId;
    current = {
      points: [p.x, p.y],
      size: state.size,
      color: state.color,
      eraser: state.tool === 'eraser',
    };
    strokes.push(current);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    drawStroke(current);
    setToolsEnabled(true);
  }

  function onPointerMove(e) {
    if (state.mode === 'protect') {
      protectMove(e);
      return;
    }
    if (!drawing || !current) return;
    const merged = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const list = merged.length ? merged : [e];
    for (const ev of list) {
      const p = toCanvas(ev);
      const pts = current.points;
      const lx = pts[pts.length - 2];
      const ly = pts[pts.length - 1];
      if (Math.abs(p.x - lx) < 0.5 && Math.abs(p.y - ly) < 0.5) continue;
      pts.push(p.x, p.y);
      // 增量画这一段，不整幅重绘，跟手
      drawStrokeOn(ctx, {
        points: [lx, ly, p.x, p.y],
        size: current.size,
        color: current.color,
        eraser: current.eraser,
      }, 0);
    }
  }

  function onPointerUp(e) {
    if (state.mode === 'protect') {
      protectUp(e);
      return;
    }
    if (!drawing) return;
    drawing = false;
    current = null;
    if (e && canvas.hasPointerCapture && canvas.hasPointerCapture(pointerId)) {
      canvas.releasePointerCapture(pointerId);
    }
    pointerId = null;
  }

  function undo() {
    if (state.mode === 'protect') {
      protectUndo();
      return;
    }
    if (state.phase !== 'draw' || !strokes.length) return;
    strokes.pop();
    render(state.mode === 'trace' ? 'trace' : 'none');
    setToolsEnabled(true);
  }

  function clearAll() {
    if (state.mode === 'protect') {
      protectClear();
      return;
    }
    if (state.phase !== 'draw') return;
    strokes = [];
    render(state.mode === 'trace' ? 'trace' : 'none');
    setToolsEnabled(true);
  }

  /* ============ 事件绑定 ============ */

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('pointerup', onPointerUp);

  swatchesEl.addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (!b) return;
    state.color = b.dataset.color;
    state.tool = 'brush';
    syncToolButtons();
    for (const s of swatchesEl.querySelectorAll('.swatch')) {
      s.classList.toggle('active', s === b);
    }
  });

  for (const b of document.querySelectorAll('[data-tool]')) {
    b.addEventListener('click', () => {
      state.tool = b.dataset.tool;
      syncToolButtons();
    });
  }

  sizeSlider.addEventListener('input', () => {
    state.size = Number(sizeSlider.value);
    sizeValue.textContent = state.size;
  });

  undoBtn.addEventListener('click', undo);
  clearBtn.addEventListener('click', clearAll);
  submitBtn.addEventListener('click', () => {
    if (state.mode === 'protect') protectStartWave();
    else finishRound();
  });
  restartBtn.addEventListener('click', startGame);

  diffList.addEventListener('click', (e) => {
    const b = e.target.closest('.diff-btn');
    if (!b) return;
    const v = Number(b.dataset.diff);
    if (v === difficulty.value) return;
    difficulty.value = v;
    applyDifficulty();
    // 还没开始的话，把开始卡片上的数字也刷新一下
    if (state.phase === 'idle' && overlay.hidden === false) showStartCard();
  });

  modeList.addEventListener('click', (e) => {
    const b = e.target.closest('.mode-btn');
    if (!b || b.dataset.mode === state.mode) return;
    state.mode = b.dataset.mode;
    syncModeButtons();
    showStartCard();
  });

  /** 不同模式面板不一样：保护小人没有颜色和笔触，换成一个墨水条 */
  function syncPanels() {
    const isProtect = state.mode === 'protect';
    brushGroup.hidden = isProtect;
    sizeGroup.hidden = isProtect;
    inkGroup.hidden = !isProtect;
    levelGroup.hidden = !isProtect;
    submitBtn.textContent = isProtect ? '开始攻击' : '完成这一笔';
    submitBtn.title = isProtect ? '开始这一波攻击 (空格)' : '画好了，交卷 (Enter)';
    undoBtn.textContent = isProtect ? '撤回一道墙' : '撤回一笔';
    panelHint.textContent = isProtect
      ? '按住拖动就能画墙，多画几层更稳。小人周围 70px 内不能画，墨水用完就画不动了。'
      : '不用画满整条线，描到位就行。';
    if (isProtect) {
      updateInkUi();
      updatePanelText();
    }
  }

  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      undo();
    } else if (k === 'enter' || (k === ' ' && state.mode === 'protect')) {
      e.preventDefault();
      if (state.mode === 'protect') protectStartWave();
      else finishRound();
    } else if (k === 'b') {
      state.tool = 'brush';
      syncToolButtons();
    } else if (k === 'e') {
      state.tool = 'eraser';
      syncToolButtons();
    }
  });

  /* ============ 启动 ============ */

  loadDifficulty();
  loadMusicPref();
  applyDifficulty();
  buildSwatches();
  syncToolButtons();
  syncModeButtons();
  syncPanels();
  setToolsEnabled(false);
  renderRoundList();
  showStartCard();
  requestAnimationFrame(protectFrame);
})();
