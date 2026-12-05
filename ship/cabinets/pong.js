// ORBIT PONG — cabinet 2 on the Rec Deck. Classic pong, 1 player vs the CPU, first to 7, with one of the
// portfolio's planets (from data.js) sitting in the middle of the court. Its gravity bends the ball's path
// (direction only: the speed stays the same, so it can't slingshot out of control) and the ball bounces
// off its surface.
//
// createSim() is the rules and physics alone (no DOM), so it can be tested by itself; createGame() wraps it
// with drawing, input and the start / pause / game-over screens.

import { PLANETS } from '../../data.js';
import { hexPlanet, glowTrail, glowBall, sparks, hexA, mixHex } from './fx.js';

export const CW = 800, CH = 500; // court units; the canvas scales them to fit
const BALL_R = 7, PAD_W = 12, PAD_H = 92, PAD_X = 34;
const PLANET_R = 40, GM = 3.1e6, SOFT = 45; // gravity strength and softening (keeps it gentle up close)
const BASE_SPEED = 400, SPEED_UP = 1.045, MAX_SPEED = 820;
const PLAYER_SPEED = 560, CPU_SPEED = 260; // paddle speeds, units per second (CPU_SPEED is the difficulty knob)
const CPU_REACTION = 0.2; // seconds before the CPU starts tracking a ball coming its way
const MIN_VX = 0.38; // the ball always keeps at least this share of its speed sideways, so it can't orbit forever
export const WIN = 7;
const STEP = 1 / 240;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createSim({ rand = Math.random, planet = null } = {}) {
  const p = planet ?? PLANETS[Math.floor(rand() * PLANETS.length)];
  const s = {
    planet: { x: CW / 2, y: CH / 2, r: PLANET_R, name: p.name, color: p.color, flash: 0, swapCool: 0 },
    ball: { x: CW / 2, y: 80, vx: 0, vy: 0, speed: BASE_SPEED },
    player: { y: CH / 2, dir: 0, target: null }, // dir from keys (-1, 0, 1); target from dragging
    cpu: { y: CH / 2, aimOffset: 0, reaction: 0 },
    score: [0, 0], // player, cpu
    serveTimer: 0.9, server: rand() < 0.5 ? 0 : 1, rally: 0, longestRally: 0,
    events: [],
  };

  function serve() {
    const b = s.ball;
    // serve from above or below the planet, towards whoever lost the last point
    const top = rand() < 0.5;
    b.x = CW / 2; b.y = top ? 70 : CH - 70;
    b.speed = BASE_SPEED;
    const dir = s.server === 0 ? -1 : 1;
    const a = (top ? 1 : -1) * (0.15 + rand() * 0.3);
    b.vx = dir * Math.cos(a) * b.speed; b.vy = Math.sin(a) * b.speed;
    s.rally = 0;
    s.cpu.aimOffset = (rand() - 0.5) * PAD_H * 0.9; // where on its paddle the CPU tries to hit this rally
  }

  function paddleHit(px, py, side) {
    const b = s.ball;
    const facing = side === 0 ? b.vx < 0 : b.vx > 0;
    if (!facing) return false;
    const front = side === 0 ? px + PAD_W / 2 : px - PAD_W / 2;
    const reach = side === 0 ? b.x - BALL_R <= front && b.x > px - PAD_W : b.x + BALL_R >= front && b.x < px + PAD_W;
    if (!reach || Math.abs(b.y - py) > PAD_H / 2 + BALL_R) return false;
    // classic pong: where it hits the paddle sets the angle (up to 55°), and every hit speeds it up a little
    const off = clamp((b.y - py) / (PAD_H / 2), -1, 1);
    const ang = off * (55 * Math.PI / 180);
    b.speed = Math.min(MAX_SPEED, b.speed * SPEED_UP);
    const dir = side === 0 ? 1 : -1;
    b.vx = dir * Math.cos(ang) * b.speed; b.vy = Math.sin(ang) * b.speed;
    b.x = front + dir * BALL_R;
    s.rally++; s.longestRally = Math.max(s.longestRally, s.rally);
    s.events.push({ type: 'hit', side });
    return true;
  }

  function step(dt) {
    const b = s.ball;
    // player paddle: keys move it at a fixed speed; a drag pulls it towards your finger
    const pl = s.player;
    if (pl.target != null) pl.y += clamp(pl.target - pl.y, -PLAYER_SPEED * 1.6 * dt, PLAYER_SPEED * 1.6 * dt);
    else pl.y += pl.dir * PLAYER_SPEED * dt;
    pl.y = clamp(pl.y, PAD_H / 2, CH - PAD_H / 2);

    // CPU: follows the ball when it's coming (slower than you, aiming for a spot on its paddle), drifts
    // back to the middle when it's going away. It reacts late and can't keep up with sharp late angles.
    const c = s.cpu;
    const coming = b.vx > 0 && s.serveTimer <= 0;
    c.reaction = coming ? c.reaction + dt : 0;
    const goal = coming && c.reaction > CPU_REACTION ? b.y - c.aimOffset * 0.5 : CH / 2;
    c.y += clamp(goal - c.y, -CPU_SPEED * dt, CPU_SPEED * dt);
    c.y = clamp(c.y, PAD_H / 2, CH - PAD_H / 2);

    s.planet.flash = Math.max(0, s.planet.flash - dt);
    s.planet.swapCool = Math.max(0, s.planet.swapCool - dt);
    if (s.serveTimer > 0) {
      s.serveTimer -= dt;
      if (s.serveTimer <= 0) serve();
      return;
    }

    // gravity bends the direction only, then the speed is restored
    const dx = s.planet.x - b.x, dy = s.planet.y - b.y;
    const r2 = dx * dx + dy * dy + SOFT * SOFT;
    const a = GM / r2, r = Math.sqrt(r2);
    b.vx += (dx / r) * a * dt; b.vy += (dy / r) * a * dt;
    let sp = Math.hypot(b.vx, b.vy);
    b.vx *= b.speed / sp; b.vy *= b.speed / sp;
    // never let it go too vertical (or it could circle the planet)
    if (Math.abs(b.vx) < MIN_VX * b.speed) {
      const sx = Math.sign(b.vx) || (b.x < CW / 2 ? 1 : -1);
      b.vx = sx * MIN_VX * b.speed;
      b.vy = Math.sign(b.vy || 1) * Math.sqrt(b.speed * b.speed - b.vx * b.vx);
    }

    b.x += b.vx * dt; b.y += b.vy * dt;

    // walls
    if (b.y < BALL_R) { b.y = BALL_R; b.vy = Math.abs(b.vy); }
    if (b.y > CH - BALL_R) { b.y = CH - BALL_R; b.vy = -Math.abs(b.vy); }

    // the planet's surface: bounce off it
    const ex = b.x - s.planet.x, ey = b.y - s.planet.y, d = Math.hypot(ex, ey);
    if (d < PLANET_R + BALL_R) {
      const nx = ex / d, ny = ey / d;
      b.x = s.planet.x + nx * (PLANET_R + BALL_R); b.y = s.planet.y + ny * (PLANET_R + BALL_R);
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) { b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny; }
      s.planet.flash = 0.3;
      // every hit turns the centre into a different planet (one switch per bounce)
      if (s.planet.swapCool === 0 && PLANETS.length > 1) {
        const others = PLANETS.filter((q) => q.name !== s.planet.name);
        const q = others[Math.floor(rand() * others.length)];
        const fromName = s.planet.name, fromColor = s.planet.color;
        s.planet.name = q.name; s.planet.color = q.color; s.planet.swapCool = 0.25;
        s.events.push({ type: 'swap', fromName, fromColor });
      }
      s.events.push({ type: 'planet' });
    }

    paddleHit(PAD_X, pl.y, 0);
    paddleHit(CW - PAD_X, c.y, 1);

    // scoring
    if (b.x < -BALL_R * 2 || b.x > CW + BALL_R * 2) {
      const who = b.x < 0 ? 1 : 0; // ball past the player → CPU scores
      s.score[who]++;
      s.server = who === 0 ? 1 : 0; // serve towards whoever just conceded
      s.events.push({ type: 'point', who });
      s.serveTimer = 1.0;
      b.vx = 0; b.vy = 0; b.x = CW / 2; b.y = s.server ? CH - 70 : 70;
    }
  }

  return {
    state: s,
    update(dt) {
      let acc = Math.min(dt, 0.05);
      while (acc > 1e-9) { const h = Math.min(STEP, acc); step(h); acc -= h; }
    },
    get over() { return s.score[0] >= WIN || s.score[1] >= WIN; },
    get winner() { return s.score[0] >= WIN ? 0 : s.score[1] >= WIN ? 1 : -1; },
  };
}

/* ---------------- the game: drawing, input, screens ---------------- */
export function createGame({ stage, reduceMotion = false, title = 'ORBIT PONG', color = '#4cf0ff', scores = null }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  canvas.tabIndex = -1;
  canvas.setAttribute('aria-label', `${title}: W and S or the up and down arrows move your paddle, P to pause`);
  stage.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const touch = document.createElement('div');
  touch.className = 'game-touch';
  touch.innerHTML = `<button type="button" class="tz-pause" aria-label="Pause">II</button>`;
  stage.appendChild(touch);

  let sim = createSim();
  let mode = 'title'; // title | play | paused | entry (typing initials) | over
  let entry = null, lastRank = 0, portrait = false;
  let raf = 0, last = 0, running = false;
  let W = 0, H = 0, dpr = 1, scale = 1, ox = 0, oy = 0, layer = null;
  const keys = { up: false, down: false };
  // looks (drawing only): a hex-dot planet, a glowing trail that shows the curve, sparks on hits
  // a switch to a new planet fades in over
  // SWAP_TIME, dot by dot (fromColor → the planet's colour), while the old name fades out
  // every planet gets its own surface, from its seed in data.js, so it looks like itself in the system
  const planetFx = Object.fromEntries(PLANETS.map((p, i) => [p.name, hexPlanet({ color: p.color, seed: p.seed ?? i * 7 + 3, count: 900 })]));
  const SWAP_TIME = 0.7;
  let swapMix = 1, fromColor = null, fromName = null;
  const trail = glowTrail(reduceMotion ? 1 : 18);
  const fx = sparks();
  let frameDt = 1 / 60;
  let flashText = null; // { text, color, t }

  function resize() {
    // layout size, not the on-screen box: the stage may be mid-animation (scaled) when the game starts
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = stage.clientWidth; H = stage.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    portrait = H > W * 1.05;
    if (portrait) {
      scale = Math.min(W / CH, H / CW) * 0.96;
      ox = (W - CH * scale) / 2; oy = (H - CW * scale) / 2;
    } else {
      scale = Math.min(W / CW, H / CH) * 0.96;
      ox = (W - CW * scale) / 2; oy = (H - CH * scale) / 2;
    }
    layer = drawLayer();
  }
  // court → screen. Portrait: court x runs bottom-to-top (your paddle at the bottom), court y left-to-right
  const toPx = (c) => (portrait
    ? c.setTransform(0, -dpr * scale, dpr * scale, 0, dpr * ox, dpr * (oy + CW * scale))
    : c.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy));
  const screenOf = (x, y) => (portrait ? [ox + y * scale, oy + (CW - x) * scale] : [ox + x * scale, oy + y * scale]);
  // text is always drawn upright, at the screen position of a court point
  function label(txt, x, y, font, col) {
    const [sx, sy] = screenOf(x, y);
    ctx.save();
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * sx, dpr * sy);
    ctx.font = font; ctx.fillStyle = col; ctx.textAlign = 'center';
    ctx.fillText(txt, 0, 0);
    ctx.restore();
  }

  // the court: stars, gravity-well rings round the planet, the centre line and glowing walls
  function drawLayer() {
    const l = document.createElement('canvas');
    l.width = canvas.width; l.height = canvas.height;
    const c = l.getContext('2d');
    toPx(c);
    c.fillStyle = 'rgba(4, 18, 24, .75)'; c.fillRect(0, 0, CW, CH);
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(160, 230, 240, ${0.12 + rnd() * 0.4})`; c.fillRect(rnd() * CW, rnd() * CH, 1.3, 1.3); }
    const pl = sim.state.planet;
    c.setLineDash([8, 10]); c.strokeStyle = 'rgba(76, 240, 255, .25)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(CW / 2, 0); c.lineTo(CW / 2, pl.y - pl.r - 14); c.moveTo(CW / 2, pl.y + pl.r + 14); c.lineTo(CW / 2, CH); c.stroke();
    c.setLineDash([]);
    c.shadowColor = 'rgba(76, 240, 255, .8)'; c.shadowBlur = 8 * dpr;
    c.strokeStyle = '#4cf0ff'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(CW, 0); c.moveTo(0, CH); c.lineTo(CW, CH); c.stroke();
    c.shadowBlur = 0;
    return l;
  }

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

    // the planet: a slowly turning hex-dot planet that flares when the ball bounces off it
    const pl = s.planet;
    if (swapMix < 1) swapMix = Math.min(1, swapMix + frameDt / SWAP_TIME);
    const m = swapMix * swapMix * (3 - 2 * swapMix); // eased
    const from = swapMix < 1 && fromColor ? fromColor : pl.color;
    const tint = mixHex(from, pl.color, m);
    // its gravity-well rings, in the blended colour
    ctx.strokeStyle = tint; ctx.lineWidth = 1;
    [70, 110, 160, 220].forEach((r, i) => { ctx.globalAlpha = 0.16 - i * 0.03; ctx.beginPath(); ctx.arc(pl.x, pl.y, r, 0, Math.PI * 2); ctx.stroke(); });
    ctx.globalAlpha = 1;
    planetFx[pl.name].draw(ctx, pl.x, pl.y, pl.r * (1 + pl.flash * 0.12), { spin: reduceMotion ? 0.5 : T * 0.3, glow: 0.15 + pl.flash * 2.5, mix: m, fromPlanet: swapMix < 1 && fromName ? planetFx[fromName] : null });
    ctx.strokeStyle = hexA(tint, 0.4 + pl.flash * 1.5); ctx.lineWidth = 1 + pl.flash * 4;
    ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r + 6 + pl.flash * 8, 0, Math.PI * 2); ctx.stroke();
    // the planet's name sits under it on screen (in portrait that's towards your end of the court);
    // during a switch the old name fades out as the new one fades in
    const nameAt = (txt, col, a) => {
      if (a <= 0.01) return;
      ctx.globalAlpha = a;
      if (portrait) label(txt, pl.x - pl.r - 26, pl.y, '600 10px Inconsolata, monospace', col);
      else label(txt, pl.x, pl.y + pl.r + 22, '600 10px Inconsolata, monospace', col);
      ctx.globalAlpha = 1;
    };
    if (swapMix < 1 && fromName) nameAt(fromName, fromColor, 1 - m);
    nameAt(pl.name, pl.color, swapMix < 1 ? m : 1);

    // paddles: yours in the cabinet's colour, the CPU's in pink
    const paddle = (x, y, col) => {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = hexA(col, 0.18); ctx.fillRect(x - PAD_W * 1.4, y - PAD_H / 2 - 8, PAD_W * 2.8, PAD_H + 16);
      ctx.restore();
      const g = ctx.createLinearGradient(x, y - PAD_H / 2, x, y + PAD_H / 2);
      g.addColorStop(0, hexA(col, 0.7)); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, hexA(col, 0.7));
      ctx.fillStyle = col; ctx.fillRect(x - PAD_W / 2, y - PAD_H / 2, PAD_W, PAD_H);
      ctx.fillStyle = g; ctx.fillRect(x - 1.5, y - PAD_H / 2 + 4, 3, PAD_H - 8);
    };
    paddle(PAD_X, s.player.y, color);
    paddle(CW - PAD_X, s.cpu.y, '#ff3cac');

    // ball + trail (the trail shows the curve the planet puts on it)
    const b = s.ball;
    const live = mode === 'play' && s.serveTimer <= 0;
    if (!reduceMotion) fx.draw(ctx, frameDt);
    if (live && !reduceMotion) trail.push(b.x, b.y); else if (!live) trail.clear();
    trail.draw(ctx, BALL_R, '#cfeff2');
    if (live || mode !== 'play' || Math.sin(T * 14) > 0) glowBall(ctx, b.x, b.y, BALL_R, '#cfeff2');

    // score, big, either side of the centre line
    label(String(s.score[0]), CW / 2 - 70, 58, '700 44px Rajdhani, sans-serif', color);
    label(String(s.score[1]), CW / 2 + 70, 58, '700 44px Rajdhani, sans-serif', '#ff3cac');
    label('YOU', CW / 2 - 70, 74, '600 9px Inconsolata, monospace', '#6c9aa1');
    label('CPU', CW / 2 + 70, 74, '600 9px Inconsolata, monospace', '#6c9aa1');
    label(`FIRST TO ${WIN}`, CW / 2, portrait ? CH - 40 : 20, '600 9px Inconsolata, monospace', '#6c9aa1');

    if (flashText) {
      flashText.t -= 1 / 60;
      if (flashText.t <= 0) flashText = null;
      else {
        ctx.globalAlpha = Math.min(1, flashText.t * 2);
        label(flashText.text, CW / 2, CH - 30, '700 22px Rajdhani, sans-serif', flashText.color);
        ctx.globalAlpha = 1;
      }
    }

    if (mode !== 'play') overlay();
  }

  function overlay() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0, 3, 6, .72)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    // the screens are laid out on the landscape court; in portrait they're scaled to the phone's width
    const sp = portrait ? Math.min(1.1, W / 430) : scale;
    ctx.setTransform(dpr * sp, 0, 0, dpr * sp, dpr * (W / 2 - (CW / 2) * sp), dpr * (H / 2 - (CH / 2) * sp));
    ctx.textAlign = 'center';
    const line = (txt, y, font, col) => { ctx.font = font; ctx.fillStyle = col; ctx.fillText(txt, CW / 2, y); };
    const blink = `rgba(76, 240, 255, ${0.55 + 0.45 * Math.sin(performance.now() / 200)})`;
    const start = isTouch ? 'TAP TO START' : 'PRESS SPACE TO START';
    if (mode === 'title') {
      line(title, 170, '700 46px Rajdhani, sans-serif', color);
      line(`1P VS CPU · FIRST TO ${WIN}`, 200, '600 11px Inconsolata, monospace', '#cfeff2');
      line(`THE PLANET IN THE MIDDLE BENDS THE BALL WITH ITS GRAVITY`, 222, '600 10px Inconsolata, monospace', '#6c9aa1');
      line(isTouch ? 'DRAG ANYWHERE TO MOVE YOUR PADDLE' : 'W / S OR ↑ / ↓ TO MOVE · DRAG WORKS TOO', 270, '600 11px Inconsolata, monospace', '#cfeff2');
      line(isTouch ? 'II PAUSE' : 'P PAUSE · ESC BACK TO THE DECK', 290, '600 10px Inconsolata, monospace', '#6c9aa1');
      line(start, 350, '700 14px Inconsolata, monospace', blink);
    } else if (mode === 'paused') {
      line('PAUSED', 230, '700 46px Rajdhani, sans-serif', color);
      line(isTouch ? 'TAP II TO RESUME' : 'P TO RESUME · ESC FOR THE DECK', 262, '600 11px Inconsolata, monospace', '#cfeff2');
    } else if (mode === 'over') {
      const s = sim.state, won = sim.winner === 0;
      line(won ? 'YOU WIN' : 'CPU WINS', 190, '700 50px Rajdhani, sans-serif', won ? color : '#ff3cac');
      line(`${s.score[0]} — ${s.score[1]}`, 236, '700 30px Rajdhani, sans-serif', '#ffffff');
      line(`LONGEST RALLY ${s.longestRally}`, 262, '600 10px Inconsolata, monospace', '#6c9aa1');
      if (lastRank) line(`#${lastRank} ON THE BOARD`, 288, '700 11px Inconsolata, monospace', color);
      line(isTouch ? 'TAP TO PLAY AGAIN' : 'PRESS SPACE TO PLAY AGAIN', 330, '700 14px Inconsolata, monospace', blink);
    }
  }

  // a win can make the board: ranked by margin, then the longest rally
  function gameOver() {
    const s = sim.state;
    lastRank = 0;
    mode = 'over';
    if (!scores || sim.winner !== 0) return;
    const value = (s.score[0] - s.score[1]) * 100 + s.longestRally;
    if (!scores.qualifies(value)) return;
    const label = `${s.score[0]}–${s.score[1]}`;
    mode = 'entry';
    entry = scores.prompt({ color, headline: 'A WIN FOR THE BOARD', valueText: `${label} · RALLY ${s.longestRally}` });
    entry.promise.then((name) => {
      entry = null;
      lastRank = scores.add({ name, value, label });
      if (mode === 'entry') { mode = 'over'; canvas.focus({ preventScroll: true }); }
    });
  }
  function newGame() {
    sim = createSim();
    layer = drawLayer();
    trail.clear(); fx.clear(); flashText = null; swapMix = 1; fromColor = fromName = null;
    mode = 'play';
  }

  function tick(now) {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); // a frame's timestamp can predate start()
    last = now; frameDt = dt;
    if (mode === 'play') {
      const s = sim.state;
      if (s.player.target == null) s.player.dir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      sim.update(dt);
      for (const ev of s.events) {
        if (ev.type === 'hit') fx.burst(s.ball.x, s.ball.y, ev.side === 0 ? color : '#ff3cac', 10, 140);
        if (ev.type === 'planet') fx.burst(s.ball.x, s.ball.y, s.planet.color, 12, 120);
        if (ev.type === 'swap') { fromColor = ev.fromColor; fromName = ev.fromName; swapMix = reduceMotion ? 1 : 0; fx.burst(s.planet.x, s.planet.y, s.planet.color, 26, 150); }
        if (ev.type === 'point') flashText = ev.who === 0 ? { text: 'POINT · YOU', color, t: 1 } : { text: 'POINT · CPU', color: '#ff3cac', t: 1 };
      }
      s.events.length = 0;
      if (sim.over) gameOver();
    }
    render();
  }

  /* ---- input ---- */
  const isTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  function start() { if (mode === 'title' || mode === 'over') newGame(); }
  function togglePause() {
    if (mode === 'play') mode = 'paused';
    else if (mode === 'paused') { mode = 'play'; last = performance.now(); }
  }
  function onKey(e) {
    if (mode === 'entry' || e.target.closest?.('input, form')) return; // typing initials
    const down = e.type === 'keydown';
    if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') { e.preventDefault(); keys.up = down; }
    else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') { e.preventDefault(); keys.down = down; }
    else if ((e.key === ' ' || e.key === 'Enter') && down) { e.preventDefault(); if (!e.repeat) start(); }
    else if ((e.key === 'p' || e.key === 'P') && down) togglePause();
  }
  // drag (finger or mouse) moves the paddle towards the pointer; a tap starts the game
  const courtY = (e) => {
    const r = canvas.getBoundingClientRect();
    return portrait ? (e.clientX - r.left - ox) / scale : (e.clientY - r.top - oy) / scale;
  };
  function onDown(e) {
    if (mode === 'title' || mode === 'over') { start(); return; }
    if (mode !== 'play') return;
    canvas.setPointerCapture?.(e.pointerId);
    sim.state.player.target = courtY(e);
  }
  function onMove(e) { if (sim.state.player.target != null) sim.state.player.target = courtY(e); }
  function onUp() { sim.state.player.target = null; }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  touch.querySelector('.tz-pause').addEventListener('click', () => (mode === 'play' || mode === 'paused' ? togglePause() : null));
  function onHide() { if (mode === 'play') togglePause(); keys.up = keys.down = false; }
  function onVis() { if (document.hidden) onHide(); }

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
      canvas.focus({ preventScroll: true });
    },
    destroy() {
      running = false;
      if (entry) entry.cancel(); // leaving mid-entry still saves the win (as ---)
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onHide);
      document.removeEventListener('visibilitychange', onVis);
      canvas.remove(); touch.remove();
    },
    get mode() { return mode; },
    get sim() { return sim; },
  };
}
