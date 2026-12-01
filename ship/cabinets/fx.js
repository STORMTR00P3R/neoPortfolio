// Shared visual effects for the Rec Deck games, matching the solar system: hex-dot planets that slowly
// rotate, glowing light trails and spark bursts. Drawing only — none of this touches the game physics.

const LEVELS = 6; // dots are batched into this many brightness levels, so a planet is a handful of fills

function hash(i, seed) {
  let h = Math.imul(i ^ seed, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
// smooth-ish value noise on the sphere, for continents (or sunspots)
function blotch(x, y, z, seed) {
  let v = 0;
  for (let k = 0; k < 6; k++) {
    const cx = hash(k * 3 + 1, seed) * 2 - 1, cy = hash(k * 3 + 2, seed) * 2 - 1, cz = hash(k * 3 + 3, seed) * 2 - 1;
    const d = Math.hypot(x - cx, y - cy, z - cz);
    v = Math.max(v, 1 - d / (0.55 + hash(k + 40, seed) * 0.4));
  }
  return v;
}

const hexPath = (ctx, x, y, r) => {
  ctx.moveTo(x + r, y);
  for (let k = 1; k < 6; k++) ctx.lineTo(x + r * Math.cos((k * Math.PI) / 3), y + r * Math.sin((k * Math.PI) / 3));
  ctx.closePath();
};

// a planet of hex dots: create once, draw every frame at any position and size
export function hexPlanet({ color, seed = 1, count = 320, landShare = 0.45 }) {
  const pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
    const x = Math.cos(th) * r, z = Math.sin(th) * r;
    pts.push({ x, y, z, land: blotch(x, y, z, seed) });
  }
  const sorted = pts.map((p) => p.land).sort((a, b) => a - b);
  const cut = sorted[Math.floor(count * (1 - landShare))];
  pts.forEach((p) => { p.land = p.land >= cut ? 1 : 0; });
  const paths = Array.from({ length: LEVELS }, () => []);

  return {
    color,
    // spin: radians around the vertical axis; glow 0–1 brightens it (hits, lit bumpers)
    draw(ctx, cx, cy, R, { spin = 0, glow = 0, alpha = 1 } = {}) {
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
      for (const p of pts) {
        const x = p.x * cs + p.z * sn, z = -p.x * sn + p.z * cs, y = p.y;
        if (z < 0.05) continue;
        const light = Math.max(0, -0.45 * x - 0.5 * y + 0.74 * z);
        let b = (p.land ? 0.45 + 0.55 * light : 0.1 + 0.18 * light) + glow * 0.35;
        const lv = Math.min(LEVELS - 1, Math.floor(Math.min(1, b) * LEVELS));
        paths[lv].push(cx + x * R, cy + y * R, dot * (0.55 + 0.45 * z));
      }
      paths.forEach((list, lv) => {
        if (!list.length) return;
        ctx.fillStyle = hexA(color, ((lv + 1) / LEVELS) * alpha);
        ctx.beginPath();
        for (let i = 0; i < list.length; i += 3) hexPath(ctx, list[i], list[i + 1], list[i + 2]);
        ctx.fill();
      });
    },
  };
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
