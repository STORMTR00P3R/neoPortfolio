// Shared visual effects for the Rec Deck games, matching the solar system: hex-dot planets that slowly
// rotate, glowing light trails and spark bursts. Drawing only — none of this touches the game physics.

const LEVELS = 6; // dots are batched into this many brightness levels, so a planet is a handful of fills

function hash(i, seed) {
  let h = Math.imul(i ^ seed, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
// the same layered (fbm) noise the solar system uses to carve its planets' continents
function hash3(x, y, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function valueNoise(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const s = (t) => t * t * (3 - 2 * t);
  const u = s(x - xi), v = s(y - yi), w = s(z - zi);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, seed);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
function fbm(x, y, z, seed) {
  let sum = 0, amp = 0.5, f = 1.6;
  for (let o = 0; o < 4; o++) { sum += amp * valueNoise(x * f, y * f, z * f, seed + o * 17); amp *= 0.5; f *= 2.1; }
  return sum;
}

const hexPath = (ctx, x, y, r) => {
  ctx.moveTo(x + r, y);
  for (let k = 1; k < 6; k++) ctx.lineTo(x + r * Math.cos((k * Math.PI) / 3), y + r * Math.sin((k * Math.PI) / 3));
  ctx.closePath();
};

// a planet of hex dots: create once, draw every frame at any position and size
export function hexPlanet({ color, seed = 1, count = 320, landShare = 0.48 }) {
  const pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
    const x = Math.cos(th) * r, z = Math.sin(th) * r;
    pts.push({ x, y, z, n: fbm(x + 10, y + 10, z + 10, seed), order: hash(i, seed + 99), i });
  }
  const cut = pts.map((p) => p.n).sort((a, b) => a - b)[Math.floor(count * (1 - landShare))];
  for (const p of pts) {
    p.land = p.n >= cut;
    p.height = p.land ? Math.min(1, (p.n - cut) * 4) : 0; // 0 at the coast → 1 on the highest ground
  }
  // oceans are left empty: only the land is drawn (the dark disc behind shows through)
  pts.forEach((p) => { p.shown = p.land; });
  const paths = Array.from({ length: LEVELS * 2 }, () => []);

  return {
    color,
    // spin: radians around the vertical axis; glow 0–1 brightens it (hits, lit bumpers).
    // Colour change: pass `from` (the old colour) and `mix` 0→1; each dot flips to `color` at its own
    // moment, so the planet changes cell by cell (like the core in Beyond) rather than all at once.
    // `fromPlanet` (another hexPlanet with the same dot count) switches the SURFACE too: each dot shows the
    // old planet's land / ocean / cities until its moment, then this planet's — a new world spreading over it.
    pts,
    draw(ctx, cx, cy, R, { spin = 0, glow = 0, alpha = 1, color: col = color, from = col, mix = 1, fromPlanet = null } = {}) {
      if (fromPlanet) from = fromPlanet.color;
      const oldPts = fromPlanet && fromPlanet.pts.length === pts.length ? fromPlanet.pts : pts;
      const color = mixHex(from, col, mix); // for the atmosphere, which blends smoothly
      // atmosphere
      const g = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.55);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.55, hexA(color, (0.22 + 0.4 * glow) * alpha));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.55, 0, Math.PI * 2); ctx.fill();
      // a dark disc so the far side doesn't show through
      ctx.fillStyle = `rgba(2, 10, 14, ${0.9 * alpha})`; ctx.beginPath(); ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2); ctx.fill();
      // the dots: rotate, keep the near side, light from the upper left
      const cs = Math.cos(spin), sn = Math.sin(spin);
      const dot = R * Math.sqrt(4 / count) * 1.05;
      paths.forEach((l) => (l.length = 0));
      for (let n = 0; n < pts.length; n++) {
        const isNew = pts[n].order < mix;
        const p = isNew ? pts[n] : oldPts[n]; // whose surface this dot shows right now
        if (!p.shown) continue;
        const x = p.x * cs + p.z * sn, z = -p.x * sn + p.z * cs, y = p.y;
        if (z < 0.05) continue;
        const light = Math.max(0, -0.45 * x - 0.5 * y + 0.74 * z);
        const size = dot * (0.55 + 0.45 * z);
        // land brightens with height (as in the system), softly lit from one side; the sparse ocean stays faint
        const b = (p.land ? (0.38 + 0.62 * p.height) * (0.6 + 0.4 * light) : 0.2) + glow * 0.3;
        const lv = Math.min(LEVELS - 1, Math.floor(Math.min(1, b) * LEVELS));
        paths[lv + (isNew ? LEVELS : 0)].push(cx + x * R, cy + y * R, size);
      }
      paths.forEach((list, k) => {
        if (!list.length) return;
        const lv = k % LEVELS;
        ctx.fillStyle = hexA(k >= LEVELS ? col : from, ((lv + 1) / LEVELS) * alpha);
        ctx.beginPath();
        for (let i = 0; i < list.length; i += 3) hexPath(ctx, list[i], list[i + 1], list[i + 2]);
        ctx.fill();
      });
    },
  };
}

// blend two '#rrggbb' colours, k = 0 → a, 1 → b
export function mixHex(a, b, k) {
  if (a === b || k >= 1) return b;
  if (k <= 0) return a;
  const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
  const ch = (sh) => Math.round(((A >> sh) & 255) * (1 - k) + ((B >> sh) & 255) * k);
  return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
}

// '#rrggbb' + alpha → rgba()
export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

// a glowing ball with a fading light trail behind it
export function glowTrail(maxLen = 16) {
  const pts = [];
  return {
    push(x, y) { pts.push(x, y); if (pts.length > maxLen * 2) pts.splice(0, 2); },
    clear() { pts.length = 0; },
    draw(ctx, r, color = '#9ff6ff') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const n = pts.length / 2;
      for (let i = 0; i < n; i++) {
        const k = (i + 1) / n;
        ctx.fillStyle = hexA(color, 0.22 * k * k);
        ctx.beginPath(); ctx.arc(pts[i * 2], pts[i * 2 + 1], r * (0.35 + 0.65 * k), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    },
  };
}
export function glowBall(ctx, x, y, r, color = '#9ff6ff') {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
  g.addColorStop(0, hexA(color, 0.55)); g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  const core = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
  core.addColorStop(0, '#ffffff'); core.addColorStop(1, color);
  ctx.fillStyle = core; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// little bursts of light where something gets hit
export function sparks() {
  const list = [];
  return {
    burst(x, y, color, n = 14, speed = 160) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.8);
        list.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.45 + Math.random() * 0.3, t: 0, color });
      }
      if (list.length > 300) list.splice(0, list.length - 300);
    },
    draw(ctx, dt) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.t += dt;
        if (p.t > p.life) { list.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94;
        const k = 1 - p.t / p.life;
        ctx.fillStyle = hexA(p.color, k);
        ctx.fillRect(p.x - 1.4, p.y - 1.4, 2.8, 2.8);
      }
      ctx.restore();
    },
    clear() { list.length = 0; },
  };
}
