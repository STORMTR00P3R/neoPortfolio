// SOLAR PINBALL — cabinet 1 on the Rec Deck. The table is the solar system: the five planets are bumpers
// (their names and colours come from data.js) and the sun is the centre target. Everything is canvas 2D
// with hand-written physics: a fixed 480 Hz step, circle-vs-capsule collisions, and flippers whose swing
// speed is transferred to the ball.
//
// createSim() is the physics alone (no DOM), so it can be tested by itself; createGame() wraps it with
// drawing, input, the start / pause / game-over screens and the touch controls.

import { PLANETS } from '../../data.js';
import { hexPlanet, glowTrail, glowBall, sparks, hexA } from './fx.js';

export const TW = 400, TH = 720; // table units; the canvas scales them to fit
const BALL_R = 8, GRAVITY = 1000, STEP = 1 / 480, MAX_V = 1800;
const LANE_X = 368; // the launch lane is right of this
const FIELD_CX = 189;

/* ---------------- geometry ---------------- */
const seg = (ax, ay, bx, by, o = {}) => ({ ax, ay, bx, by, e: o.e ?? 0.45, kick: o.kick ?? 0, oneWay: !!o.oneWay, sling: !!o.sling });
function arcSegs(cx, cy, r, a0, a1, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n, t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    out.push(seg(cx + r * Math.cos(t0), cy + r * Math.sin(t0), cx + r * Math.cos(t1), cy + r * Math.sin(t1), { e: 0.5 }));
  }
  return out;
}

function buildTable(planets) {
  const walls = [
    ...arcSegs(201, 200, 191, Math.PI, Math.PI * 2, 32), // the dome over the field and the lane
    seg(10, 200, 10, 560), // left wall
    seg(392, 200, 392, 720), // lane, outer
    seg(LANE_X, 262, LANE_X, 720), // field's right wall / lane, inner
    seg(LANE_X, 700, 392, 700), // plunger floor
    seg(392, 232, LANE_X, 262, { oneWay: true }), // gate: lets the launch out, stops the ball falling back in
    seg(10, 560, 106, 640, { e: 0.55, kick: 160, sling: true }), // left inlane slope (springy)
    seg(LANE_X, 560, 272, 640, { e: 0.55, kick: 160, sling: true }), // right inlane slope
  ];
  // planets as bumpers on an arc above the sun; size follows each planet's radius in data.js
  const n = planets.length;
  const bumpers = planets.map((p, i) => {
    const a = (-200 + (220 * i) / Math.max(1, n - 1)) * (Math.PI / 180);
    return {
      kind: 'planet', name: p.name, color: p.color,
      x: FIELD_CX + 118 * Math.cos(a), y: 300 + 118 * Math.sin(a), r: 12 + p.radius * 3.2,
      kick: 430, points: 100, lit: false, flash: 0, cool: 0,
    };
  });
  const sun = { kind: 'sun', name: 'SUN', color: '#ffc857', x: FIELD_CX, y: 300, r: 30, kick: 360, points: 500, flash: 0, cool: 0 };
  const flippers = [
    { side: 'L', px: 115, py: 650, len: 68, rest: 0.52, up: -0.5, angle: 0.52, omega: 0, pressed: false },
    { side: 'R', px: 263, py: 650, len: 68, rest: Math.PI - 0.52, up: Math.PI + 0.5, angle: Math.PI - 0.52, omega: 0, pressed: false },
  ];
  return { walls, bumpers, sun, flippers };
}

/* ---------------- physics ---------------- */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createSim({ planets = PLANETS, rand = Math.random } = {}) {
  const t = buildTable(planets);
  const s = {
    ...t,
    ball: { x: 380, y: 700 - BALL_R, vx: 0, vy: 0 },
    score: 0, balls: 3, inLane: true, charge: 0, charging: false, drained: false,
    events: [], // { type, ... } for the renderer (score popups, flashes)
    stillTime: 0, ballsAligned: 0,
  };

  function addScore(pts, text, x, y, color) {
    s.score += pts;
    s.events.push({ type: 'pop', text, pts, x, y, color });
  }

  function collideCapsule(ax, ay, bx, by, rad, e, vcFn, kick = 0) {
    const b = s.ball;
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy || 1e-9;
    const tt = clamp(((b.x - ax) * dx + (b.y - ay) * dy) / L2, 0, 1);
    const qx = ax + tt * dx, qy = ay + tt * dy;
    let nx = b.x - qx, ny = b.y - qy;
    const d = Math.hypot(nx, ny);
    const r = BALL_R + rad(tt);
    if (d >= r || d === 0) return false;
    nx /= d; ny /= d;
    b.x += nx * (r - d); b.y += ny * (r - d); // push out of the surface
    const [cvx, cvy] = vcFn ? vcFn(qx, qy) : [0, 0];
    const rvx = b.vx - cvx, rvy = b.vy - cvy;
    const vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
      if (kick) { b.vx += nx * kick; b.vy += ny * kick; }
    }
    return true;
  }

  function collideCircle(o) {
    const b = s.ball;
    let nx = b.x - o.x, ny = b.y - o.y;
    const d = Math.hypot(nx, ny), r = BALL_R + o.r;
    if (d >= r || d === 0) return false;
    nx /= d; ny /= d;
    b.x = o.x + nx * r; b.y = o.y + ny * r;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) { b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny; }
    // bumpers always kick the ball away at a minimum speed
    const out = b.vx * nx + b.vy * ny;
    if (out < o.kick) { b.vx += nx * (o.kick - out); b.vy += ny * (o.kick - out); }
    return true;
  }

  function stepFlipper(f, dt) {
    const target = f.pressed ? f.up : f.rest;
    const speed = f.pressed ? 26 : 16; // rad/s, snappy up, slower down
    const prev = f.angle;
    const diff = target - f.angle;
    const move = clamp(diff, -speed * dt, speed * dt);
    f.angle += move;
    f.omega = (f.angle - prev) / dt;
  }

  function step(dt) {
    const b = s.ball;
    s.flippers.forEach((f) => stepFlipper(f, dt));
    s.bumpers.forEach((o) => { o.cool = Math.max(0, o.cool - dt); o.flash = Math.max(0, o.flash - dt); });
    s.sun.cool = Math.max(0, s.sun.cool - dt); s.sun.flash = Math.max(0, s.sun.flash - dt);

    if (s.inLane && b.vy === 0 && b.vx === 0) return; // resting on the plunger

    b.vy += GRAVITY * dt;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > MAX_V) { b.vx *= MAX_V / sp; b.vy *= MAX_V / sp; }
    b.x += b.vx * dt; b.y += b.vy * dt;

    for (const w of s.walls) {
      if (w.oneWay && (b.vy <= 0 || b.x < LANE_X - BALL_R)) continue; // gate only stops a falling ball in the lane
      if (collideCapsule(w.ax, w.ay, w.bx, w.by, () => 0, w.e, null, w.kick) && w.sling && !s.inLane) {
        // slings score a little; the event is throttled by the renderer
        s.events.push({ type: 'sling', x: b.x, y: b.y });
      }
    }
    for (const f of s.flippers) {
      const ex = f.px + f.len * Math.cos(f.angle), ey = f.py + f.len * Math.sin(f.angle);
      // contact velocity of a point on the rotating flipper: ω × r
      const vc = (qx, qy) => [-f.omega * (qy - f.py), f.omega * (qx - f.px)];
      collideCapsule(f.px, f.py, ex, ey, (tt) => 9 - 4 * tt, 0.35, vc);
    }
    for (const o of [...s.bumpers, s.sun]) {
      if (collideCircle(o) && o.cool === 0) {
        o.cool = 0.12; o.flash = 0.35;
        if (o.kind === 'sun') addScore(o.points, 'SOLAR BONUS', o.x, o.y - o.r - 10, o.color);
        else {
          o.lit = true;
          addScore(o.points, o.name, o.x, o.y - o.r - 8, o.color);
          if (s.bumpers.every((p) => p.lit)) {
            // every planet lit: a big bonus, then they reset
            s.ballsAligned++;
            addScore(2000, 'SYSTEM ALIGNED', FIELD_CX, 200, '#ffffff');
            s.bumpers.forEach((p) => { p.lit = false; p.flash = 0.6; });
          }
        }
      }
    }

    s.inLane = b.x > LANE_X;
    // a ball that settles in the field (rare: wedged on a slope) gets a nudge
    if (!s.inLane && Math.hypot(b.vx, b.vy) < 12) {
      s.stillTime += dt;
      if (s.stillTime > 2) { b.vy -= 380; b.vx += (rand() - 0.5) * 200; s.stillTime = 0; }
    } else s.stillTime = 0;
    // back on the plunger after a weak launch: park it so it can be launched again
    if (s.inLane && b.y >= 700 - BALL_R - 0.5 && Math.abs(b.vy) < 60) { b.y = 700 - BALL_R; b.vx = 0; b.vy = 0; b.x = 380; }

    if (b.y > TH + 30) s.drained = true;
  }

  return {
    state: s,
    // advance by `dt` seconds in fixed physics steps
    update(dt) {
      if (s.charging) s.charge = Math.min(1, s.charge + dt / 0.8);
      let acc = Math.min(dt, 0.05);
      while (acc > 1e-9) { const h = Math.min(STEP, acc); step(h); acc -= h; if (s.drained) break; }
    },
    setFlipper(side, down) { s.flippers.forEach((f) => { if (f.side === side) f.pressed = down; }); },
    get canLaunch() { return s.inLane && s.ball.vx === 0 && s.ball.vy === 0; },
    beginCharge() { if (this.canLaunch) { s.charging = true; s.charge = 0; } },
    // release the plunger: a quick tap still reaches the field; a full charge rockets round the dome
    launch() {
      if (!s.charging) return;
      s.charging = false;
      const power = 1150 + 600 * s.charge;
      s.ball.vy = -power; s.ball.vx = 0;
      s.charge = 0;
    },
    // after a drain: next ball onto the plunger
    newBall() {
      Object.assign(s.ball, { x: 380, y: 700 - BALL_R, vx: 0, vy: 0 });
      s.inLane = true; s.drained = false; s.charging = false; s.charge = 0;
    },
  };
}

/* ---------------- the game: drawing, input, screens ---------------- */
const pad = (n, w) => String(n).padStart(w, '0');

export function createGame({ stage, reduceMotion = false, title = 'SOLAR PINBALL', color = '#ffc857', scores = null }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  canvas.tabIndex = -1;
  canvas.setAttribute('aria-label', `${title}: use the left and right arrow keys or Z and slash for the flippers, hold Space to launch, P to pause`);
  stage.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  // touch controls: two flipper zones, a launch button and pause (shown on touch screens only, via CSS)
  const touch = document.createElement('div');
  touch.className = 'game-touch';
  touch.innerHTML = `<button type="button" class="tz tz-left" aria-label="Left flipper"></button>
    <button type="button" class="tz tz-right" aria-label="Right flipper"></button>
    <button type="button" class="tz-launch">LAUNCH</button>
    <button type="button" class="tz-pause" aria-label="Pause">II</button>`;
  stage.appendChild(touch);

  let sim = createSim();
  let mode = 'title'; // title | play | paused | lost | entry (typing initials) | over
  let entry = null, lastRank = 0, high = scores?.best()?.value ?? 0;
  let raf = 0, last = 0, running = false, lostTimer = 0, slingCool = 0;
  let W = 0, H = 0, dpr = 1, scale = 1, ox = 0, oy = 0, layer = null;
  const pops = []; // floating score text
  // looks (drawing only): hex-dot planets and sun, a light trail on the ball, sparks on hits
  // each planet uses its own seed from data.js, so its continents follow the same pattern as in the system
  const planetFx = PLANETS.map((p, i) => hexPlanet({ color: p.color, seed: p.seed ?? i * 7 + 3, count: 260 }));
  const sunFx = hexPlanet({ color: '#ffc857', seed: 91, count: 420, landShare: 1 }); // a sun: every dot drawn, just mottled (no oceans)
  const trail = glowTrail(reduceMotion ? 1 : 14);
  const fx = sparks();
  let frameDt = 1 / 60;

  /* ---- sizing + the static layer (walls, field, lane) drawn once per size ---- */
  function resize() {
    // layout size, not the on-screen box: the stage may be mid-animation (scaled) when the game starts
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = stage.clientWidth; H = stage.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    scale = Math.min(W / TW, H / TH) * 0.96;
    ox = (W - TW * scale) / 2; oy = (H - TH * scale) / 2;
    layer = drawLayer();
  }
  const toPx = (c) => { c.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy); };

  function drawLayer() {
    const l = document.createElement('canvas');
    l.width = canvas.width; l.height = canvas.height;
    const c = l.getContext('2d');
    toPx(c);
    // the table: a dark field under the dome, faint stars, then glowing walls
    c.save();
    c.beginPath();
    c.moveTo(10, 720); c.lineTo(10, 200); c.arc(201, 200, 191, Math.PI, Math.PI * 2); c.lineTo(392, 720); c.closePath();
    const g = c.createLinearGradient(0, 0, 0, TH);
    g.addColorStop(0, 'rgba(10, 30, 40, .85)'); g.addColorStop(1, 'rgba(2, 10, 14, .9)');
    c.fillStyle = g; c.fill();
    c.clip();
    let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 140; i++) { c.fillStyle = `rgba(160, 230, 240, ${0.15 + rnd() * 0.45})`; c.fillRect(rnd() * TW, rnd() * TH, 1.3, 1.3); }
    // orbit rings around the sun, echoing the solar system view
    c.strokeStyle = 'rgba(76, 240, 255, .08)'; c.lineWidth = 1;
    [70, 118, 166].forEach((r) => { c.beginPath(); c.arc(FIELD_CX, 300, r, 0, Math.PI * 2); c.stroke(); });
    c.restore();
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.shadowColor = 'rgba(76, 240, 255, .8)'; c.shadowBlur = 8 * dpr;
    for (const w of sim.state.walls) {
      c.strokeStyle = w.sling ? '#ffc857' : w.oneWay ? 'rgba(76, 240, 255, .45)' : '#4cf0ff';
      c.lineWidth = w.sling ? 3 : 2;
      c.beginPath(); c.moveTo(w.ax, w.ay); c.lineTo(w.bx, w.by); c.stroke();
    }
    c.shadowBlur = 0;
    c.fillStyle = 'rgba(108, 154, 161, .9)'; c.font = '600 9px Inconsolata, monospace'; c.textAlign = 'center';
    c.save(); c.translate(380, 560); c.rotate(-Math.PI / 2); c.fillText('LAUNCH', 0, 3); c.restore();
    return l;
  }

  /* ---- drawing each frame ---- */
  function render() {
    // if the canvas ever disagrees with the size of its screen (e.g. it was measured mid-transition),
    // re-measure now rather than drawing a stretched picture
    const want = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(stage.clientWidth * want) || canvas.height !== Math.round(stage.clientHeight * want)) resize();
    const s = sim.state;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (layer) ctx.drawImage(layer, 0, 0);
    toPx(ctx);
    const T = performance.now() / 1000;

    const spin = reduceMotion ? 0.4 : T * 0.35;
    // the sun target: a hex-dot sun with a warm glow that swells when hit
    const sun = s.sun;
    const sg = ctx.createRadialGradient(sun.x, sun.y, sun.r * 0.4, sun.x, sun.y, sun.r * 2.6);
    sg.addColorStop(0, `rgba(255, 220, 140, ${0.55 + sun.flash})`); sg.addColorStop(0.4, 'rgba(255, 150, 60, .28)'); sg.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(sun.x, sun.y, sun.r * (2.6 + sun.flash), 0, Math.PI * 2); ctx.fill();
    sunFx.draw(ctx, sun.x, sun.y, sun.r, { spin: spin * 0.6, glow: 0.35 + sun.flash * 2 });

    // planet bumpers. Once lit (counts towards SYSTEM ALIGNED) a slow pulse ripples out from it
    s.bumpers.forEach((o, i) => {
      const pulse = reduceMotion ? 0.5 : (T * 0.9 + i * 0.2) % 1;
      if (o.lit) {
        ctx.strokeStyle = hexA(o.color, 0.55 * (1 - pulse)); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r + 6 + pulse * 14, 0, Math.PI * 2); ctx.stroke();
      }
      planetFx[i % planetFx.length].draw(ctx, o.x, o.y, o.r * (1 + o.flash * 0.18), {
        spin: spin + i, glow: o.flash * 2.4,
      });
      ctx.strokeStyle = hexA(o.color, 0.35 + o.flash * 1.5); ctx.lineWidth = 1 + o.flash * 4;
      ctx.beginPath(); ctx.arc(o.x, o.y, o.r + 4 + o.flash * 8, 0, Math.PI * 2); ctx.stroke();
    });

    // flippers: gold bars with a soft glow
    ctx.lineCap = 'round';
    for (const f of s.flippers) {
      const ex = f.px + f.len * Math.cos(f.angle), ey = f.py + f.len * Math.sin(f.angle);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255, 200, 87, .18)'; ctx.lineWidth = 26;
      ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#ffc857'; ctx.lineWidth = 15;
      ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = '#fff1c4'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(ex, ey); ctx.stroke();
    }

    // the plunger spring under the lane (it squashes as you charge) and a charge meter up the lane
    const coils = 7, top = 702, bot = 718, squash = s.charge * 0.6;
    ctx.strokeStyle = 'rgba(255, 200, 87, .85)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= coils; i++) ctx.lineTo(374 + (i % 2) * 12, top + squash * 10 + (i * (bot - top - squash * 10)) / coils);
    ctx.stroke();
    if (s.charging) {
      ctx.fillStyle = `rgba(255, 200, 87, ${0.25 + 0.5 * s.charge})`;
      ctx.fillRect(371, 690 - s.charge * 110, 18, s.charge * 110);
    }

    // sparks, then the ball with its light trail
    if (!reduceMotion) fx.draw(ctx, frameDt);
    const b = s.ball;
    if (mode === 'play' && !reduceMotion) trail.push(b.x, b.y);
    trail.draw(ctx, BALL_R);
    glowBall(ctx, b.x, b.y, BALL_R);

    // score popups (planet names flash up from the bumper)
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i];
      p.t += 1 / 60;
      if (p.t > 1.1) { pops.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, 1 - p.t / 1.1);
      ctx.fillStyle = p.color; ctx.textAlign = 'center';
      ctx.font = `700 ${p.big ? 16 : 11}px Rajdhani, sans-serif`;
      ctx.fillText(p.text, p.x, p.y - p.t * 26);
      ctx.font = '600 9px Inconsolata, monospace';
      ctx.fillText(`+${p.pts}`, p.x, p.y - p.t * 26 + 11);
      ctx.globalAlpha = 1;
    }

    // HUD in the dome
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff';
    ctx.font = '700 26px Rajdhani, sans-serif';
    ctx.fillText(pad(s.score, 7), FIELD_CX, 72);
    ctx.font = '600 9px Inconsolata, monospace'; ctx.fillStyle = '#6c9aa1';
    ctx.fillText(`BALL ${Math.min(3, 4 - s.balls)}/3  ·  ALIGNED ×${s.ballsAligned}  ·  HIGH ${pad(Math.max(high, s.score), 7)}`, FIELD_CX, 88);
    // the alignment tracker: one dot per planet, filled in its colour once lit
    const litCount = s.bumpers.filter((o) => o.lit).length;
    const gap = 14, x0 = FIELD_CX - ((s.bumpers.length - 1) * gap) / 2;
    s.bumpers.forEach((o, i) => {
      ctx.beginPath(); ctx.arc(x0 + i * gap, 103, 4, 0, Math.PI * 2);
      if (o.lit) { ctx.fillStyle = o.color; ctx.fill(); }
      else { ctx.strokeStyle = hexA(o.color, 0.5); ctx.lineWidth = 1; ctx.stroke(); }
    });
    ctx.fillStyle = '#6c9aa1'; ctx.font = '600 8px Inconsolata, monospace';
    ctx.fillText(`${litCount}/${s.bumpers.length} TO ALIGN`, FIELD_CX, 120);
    if (mode === 'play' && sim.canLaunch && !s.charging) {
      // written up the lane, like the LAUNCH label
      ctx.save(); ctx.translate(380, 640); ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = `rgba(255, 200, 87, ${0.5 + 0.5 * Math.sin(T * 5)})`;
      ctx.fillText(isTouch ? 'HOLD LAUNCH' : 'HOLD SPACE', 0, 3);
      ctx.restore();
    }

    if (mode !== 'play') overlay();
  }

  function overlay() {
    ctx.fillStyle = 'rgba(0, 3, 6, .72)';
    ctx.fillRect(10, 0, TW - 10, TH);
    ctx.textAlign = 'center';
    const line = (txt, y, font, col) => { ctx.font = font; ctx.fillStyle = col; ctx.fillText(txt, FIELD_CX + 10, y); };
    const key = isTouch ? 'TAP LAUNCH' : 'PRESS SPACE';
    if (mode === 'title') {
      line(title, 250, '700 34px Rajdhani, sans-serif', color);
      line('THE SOLAR SYSTEM IS THE TABLE', 278, '600 10px Inconsolata, monospace', '#cfeff2');
      line('PLANETS 100 · SUN 500 · LIGHT ALL 5 FOR 2000', 300, '600 9px Inconsolata, monospace', '#6c9aa1');
      line(isTouch ? 'TAP LEFT / RIGHT FOR FLIPPERS' : '← → OR Z / FOR FLIPPERS', 340, '600 10px Inconsolata, monospace', '#cfeff2');
      line(isTouch ? 'HOLD LAUNCH, RELEASE TO FIRE' : 'HOLD SPACE, RELEASE TO LAUNCH', 358, '600 10px Inconsolata, monospace', '#cfeff2');
      line(isTouch ? 'II PAUSE' : 'P PAUSE · ESC BACK TO THE DECK', 376, '600 10px Inconsolata, monospace', '#6c9aa1');
      line(`${key} TO START`, 430, '700 13px Inconsolata, monospace', `rgba(255, 200, 87, ${0.55 + 0.45 * Math.sin(performance.now() / 200)})`);
    } else if (mode === 'paused') {
      line('PAUSED', 330, '700 34px Rajdhani, sans-serif', color);
      line(isTouch ? 'TAP II TO RESUME' : 'P TO RESUME · ESC FOR THE DECK', 360, '600 10px Inconsolata, monospace', '#cfeff2');
    } else if (mode === 'lost') {
      line('BALL LOST', 330, '700 30px Rajdhani, sans-serif', '#ff5d73');
    } else if (mode === 'over') {
      line('GAME OVER', 270, '700 36px Rajdhani, sans-serif', '#ff5d73');
      line('FINAL SCORE', 310, '600 10px Inconsolata, monospace', '#6c9aa1');
      line(pad(sim.state.score, 7), 342, '700 30px Rajdhani, sans-serif', '#ffffff');
      if (lastRank) line(`#${lastRank} ON THE BOARD`, 368, '700 11px Inconsolata, monospace', color);
      line(`${key} TO PLAY AGAIN`, 410, '700 13px Inconsolata, monospace', `rgba(255, 200, 87, ${0.55 + 0.45 * Math.sin(performance.now() / 200)})`);
    }
  }

  /* ---- game flow ---- */
  // the last ball is gone: if the score makes the board, ask for initials first
  function gameOver() {
    const value = sim.state.score;
    lastRank = 0;
    mode = 'over';
    if (!scores || !scores.qualifies(value)) return;
    mode = 'entry';
    entry = scores.prompt({ color, valueText: pad(value, 7) });
    entry.promise.then((name) => {
      entry = null;
      lastRank = scores.add({ name, value, label: pad(value, 7) });
      high = Math.max(high, value);
      if (mode === 'entry') { mode = 'over'; canvas.focus({ preventScroll: true }); }
    });
  }
  function newGame() {
    sim = createSim();
    layer = drawLayer();
    pops.length = 0; trail.clear(); fx.clear();
    mode = 'play';
  }

  function tick(now) {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); // a frame's timestamp can predate start()
    last = now; frameDt = dt;
    const s = sim.state;
    if (mode === 'play') {
      sim.update(dt);
      slingCool = Math.max(0, slingCool - dt);
      for (const ev of s.events) {
        if (ev.type === 'pop') { pops.push({ ...ev, t: 0, big: ev.pts >= 500 }); fx.burst(ev.x, ev.y + (ev.big || ev.pts >= 500 ? 40 : 20), ev.color, ev.pts >= 2000 ? 40 : 14); }
        else if (ev.type === 'sling' && slingCool === 0) { s.score += 10; slingCool = 0.15; }
      }
      s.events.length = 0;
      if (s.drained) {
        s.balls--;
        trail.clear();
        if (s.balls <= 0) gameOver();
        else { mode = 'lost'; lostTimer = 1.1; }
      }
    } else if (mode === 'lost') {
      lostTimer -= dt;
      if (lostTimer <= 0) { sim.newBall(); mode = 'play'; }
    }
    render();
  }

  /* ---- input ---- */
  const isTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const LEFT = new Set(['ArrowLeft', 'z', 'Z']), RIGHT = new Set(['ArrowRight', '/']);
  function press(kind, down) {
    if (kind === 'launch') {
      if (down) {
        if (mode === 'title' || mode === 'over') { newGame(); return; }
        if (mode === 'play') sim.beginCharge();
      } else if (mode === 'play') sim.launch();
      return;
    }
    if (mode === 'play') sim.setFlipper(kind, down);
  }
  function togglePause() {
    if (mode === 'play') { mode = 'paused'; sim.setFlipper('L', false); sim.setFlipper('R', false); }
    else if (mode === 'paused') { mode = 'play'; last = performance.now(); }
  }
  function onKey(e) {
    if (mode === 'entry' || e.target.closest?.('input, form')) return; // typing initials
    const down = e.type === 'keydown';
    if (LEFT.has(e.key)) { e.preventDefault(); press('L', down); }
    else if (RIGHT.has(e.key)) { e.preventDefault(); press('R', down); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) press('launch', down); }
    else if ((e.key === 'p' || e.key === 'P') && down) togglePause();
  }
  // pause when the tab is hidden or the window loses focus, so you don't lose a ball while away
  function onHide() { if (mode === 'play') togglePause(); }
  function onVis() { if (document.hidden) onHide(); }

  const holds = (el, kind) => {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); press(kind, true); });
    const up = () => press(kind, false);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  holds(touch.querySelector('.tz-left'), 'L');
  holds(touch.querySelector('.tz-right'), 'R');
  holds(touch.querySelector('.tz-launch'), 'launch');
  touch.querySelector('.tz-pause').addEventListener('click', () => (mode === 'title' || mode === 'over' ? null : togglePause()));

  const ro = new ResizeObserver(() => resize());

  return {
    start() {
      resize();
      ro.observe(stage);
      window.addEventListener('keydown', onKey);
      window.addEventListener('keyup', onKey);
      window.addEventListener('blur', onHide);
      document.addEventListener('visibilitychange', onVis);
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
      canvas.focus({ preventScroll: true }); // so Space reaches the game, not the ‹ DECK button
    },
    destroy() {
      running = false;
      if (entry) entry.cancel(); // leaving mid-entry still saves the score (as ---)
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onHide);
      document.removeEventListener('visibilitychange', onVis);
      canvas.remove(); touch.remove();
    },
    // for tests
    get mode() { return mode; },
    get sim() { return sim; },
  };
}
