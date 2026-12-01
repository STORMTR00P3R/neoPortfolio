// The Rec Deck as a 3D room, built the same way as the solar system (three.js, hex-dot surfaces, bloom):
// wireframe arcade cabinets with live attract-mode screens, a hex-dot floor, a window onto the stars, and
// the two exhibits as rotating hex-dot models. It renders only between start() and stop().
//
// ship.js owns the interaction: it lays real <button>s over the cabinets using the screen rectangles this
// module reports every frame (onFrame), so keyboard, touch and screen readers work as before.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PLANETS } from '../data.js';

const SPACING = 2.4; // between cabinets
const CAB_W = 1.1;

/* ---------- hex-dot points, like the planets ---------- */
function hexMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uScale: { value: 400 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aSize; attribute float aPhase;
      uniform float uScale, uTime;
      varying vec3 vColor; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vColor = aColor;
        vA = 0.8 + 0.2 * sin(uTime * 1.6 + aPhase * 6.283);
        gl_PointSize = aSize * uScale * projectionMatrix[1][1] / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor; varying float vA;
      void main() {
        vec2 p = abs(gl_PointCoord - 0.5);
        float hex = max(dot(p, normalize(vec2(1.0, 1.7320508))), p.x);
        if (hex > 0.42) discard;
        gl_FragColor = vec4(vColor * vA, smoothstep(0.42, 0.34, hex));
      }`,
  });
}
function hexPoints(pts) {
  // pts: [{ x, y, z, color: THREE.Color, size, phase }]
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p.color.r, p.color.g, p.color.b]), 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(pts.map((p) => p.size), 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(pts.map((p) => p.phase ?? Math.random()), 1));
  return new THREE.Points(g, hexMaterial());
}

/* ---------- the exhibits as flat silhouettes filled with hex dots, two layers deep ---------- */
const inPoly = (x, y, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const circle = (cx, cy, r, n = 14) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)]);
const MODELS = {
  // a legendary blade (tribute): long blade, winged guard, wrapped grip, gem
  blade: [
    { color: '#8fb4ba', poly: [[0, -0.95], [0.065, -0.8], [0.065, 0.2], [-0.065, 0.2], [-0.065, -0.8]] },
    { color: '#9a72e8', poly: [[-0.32, 0.42], [-0.06, 0.2], [0.06, 0.2], [0.32, 0.42], [0.13, 0.31], [0, 0.36], [-0.13, 0.31]] },
    { color: '#6e58a8', poly: rect(-0.04, 0.34, 0.04, 0.64) },
    { color: '#3fc9d6', poly: circle(0, 0.7, 0.065) },
  ],
  // a field rifle (tribute): stock, receiver, rail, barrel, magazine, grip
  rifle: [
    { color: '#6f8a8e', poly: [[-0.78, 0.02], [-0.78, 0.15], [-0.46, 0.13], [-0.46, 0.0]] },
    { color: '#86a3a8', poly: rect(-0.46, -0.02, 0.26, 0.15) },
    { color: '#3fc9d6', poly: rect(-0.3, 0.15, 0.2, 0.19) },
    { color: '#6f8a8e', poly: rect(0.26, 0.05, 0.78, 0.09) },
    { color: '#58686b', poly: [[-0.04, -0.02], [0.08, -0.02], [0.11, -0.32], [0.01, -0.32]] },
    { color: '#58686b', poly: [[-0.29, -0.02], [-0.18, -0.02], [-0.22, -0.24], [-0.33, -0.24]] },
  ],
};
function exhibitModel(id) {
  const pts = [], step = 0.024;
  for (const part of MODELS[id]) {
    const xs = part.poly.map((p) => p[0]), ys = part.poly.map((p) => p[1]);
    const col = new THREE.Color(part.color);
    for (let y = Math.min(...ys), r = 0; y <= Math.max(...ys); y += step * 0.866, r++) {
      for (let x = Math.min(...xs) + (r % 2 ? step / 2 : 0); x <= Math.max(...xs); x += step) {
        if (!inPoly(x, y, part.poly)) continue;
        for (const z of [-0.018, 0.018]) pts.push({ x, y, z, color: col, size: step * 0.9 });
      }
    }
  }
  return hexPoints(pts);
}

/* ---------- a cabinet: a wireframe body (side profile extruded) with a live screen and a marquee ---------- */
function cabinetBody(color) {
  const prof = [[-0.42, 0], [0.42, 0], [0.42, 0.88], [0.6, 0.98], [0.58, 1.04], [0.3, 1.06], [0.24, 1.72], [0.4, 1.78], [0.4, 2.08], [-0.42, 2.08]];
  const shape = new THREE.Shape(prof.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: CAB_W, bevelEnabled: false });
  geo.rotateY(-Math.PI / 2); // profile depth → world z (front is +z), extrusion → world x
  geo.translate(CAB_W / 2, 0, 0);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.06), transparent: true, opacity: 0.92 })));
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 15), new THREE.LineBasicMaterial({ color })));
  return g;
}
function canvasPlane(w, h, cw, ch) {
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  return { mesh, c, ctx: c.getContext('2d'), tex };
}

/* ---------- attract-mode screens: a tiny looping preview of each game ---------- */
const SCREENS = {
  pinball(x, t, col) {
    const W = x.canvas.width, H = x.canvas.height;
    x.fillStyle = '#03141a'; x.fillRect(0, 0, W, H);
    x.strokeStyle = '#4cf0ff'; x.lineWidth = 3;
    x.beginPath(); x.moveTo(40, H); x.lineTo(40, 70); x.arc(W / 2, 70, W / 2 - 40, Math.PI, 0); x.lineTo(W - 40, H); x.stroke();
    const sun = x.createRadialGradient(W / 2, 110, 2, W / 2, 110, 30);
    sun.addColorStop(0, '#fff1c4'); sun.addColorStop(0.5, '#ffc857'); sun.addColorStop(1, 'rgba(255,140,60,0)');
    x.fillStyle = sun; x.beginPath(); x.arc(W / 2, 110, 30, 0, Math.PI * 2); x.fill();
    PLANETS.forEach((p, i) => {
      const a = (-200 + 55 * i) * (Math.PI / 180);
      const hit = Math.max(0, Math.sin(t * 2 - i)) > 0.96;
      x.strokeStyle = p.color; x.lineWidth = hit ? 5 : 2.5;
      x.beginPath(); x.arc(W / 2 + 62 * Math.cos(a), 110 + 62 * Math.sin(a), 11, 0, Math.PI * 2); x.stroke();
    });
    const flap = Math.sin(t * 5) > 0.6 ? -0.4 : 0.45;
    x.strokeStyle = '#ffc857'; x.lineWidth = 7; x.lineCap = 'round';
    x.beginPath(); x.moveTo(78, 200); x.lineTo(78 + 40 * Math.cos(flap), 200 + 40 * Math.sin(flap)); x.stroke();
    x.beginPath(); x.moveTo(W - 78, 200); x.lineTo(W - 78 - 40 * Math.cos(flap), 200 + 40 * Math.sin(flap)); x.stroke();
    const bx = W / 2 + Math.sin(t * 1.7) * 70, by = 120 + Math.cos(t * 2.3) * 70;
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(bx, by, 6, 0, Math.PI * 2); x.fill();
    if (Math.floor(t * 2) % 2) { x.fillStyle = col; x.font = '700 18px Inconsolata, monospace'; x.textAlign = 'center'; x.fillText('INSERT COIN', W / 2, H - 14); }
  },
  pong(x, t, col) {
    const W = x.canvas.width, H = x.canvas.height;
    x.fillStyle = '#03141a'; x.fillRect(0, 0, W, H);
    const p = PLANETS[Math.floor(t / 8) % PLANETS.length];
    const g = x.createRadialGradient(W / 2 - 6, H / 2 - 6, 2, W / 2, H / 2, 34);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, p.color); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.beginPath(); x.arc(W / 2, H / 2, 34, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(76,240,255,.25)'; x.setLineDash([6, 8]); x.beginPath(); x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.stroke(); x.setLineDash([]);
    const u = (t * 0.6) % 2, s = u < 1 ? u : 2 - u; // ball goes back and forth, curving round the planet
    const bx = 30 + s * (W - 60), by = H / 2 + Math.sin(s * Math.PI) * 70 * (Math.floor(t * 0.3) % 2 ? 1 : -1);
    x.fillStyle = col; x.fillRect(16, by - 26, 8, 52);
    x.fillStyle = '#ff3cac'; x.fillRect(W - 24, by - 26, 8, 52);
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(bx, by, 6, 0, Math.PI * 2); x.fill();
    if (Math.floor(t * 2) % 2) { x.fillStyle = col; x.font = '700 18px Inconsolata, monospace'; x.textAlign = 'center'; x.fillText('INSERT COIN', W / 2, H - 14); }
  },
  broken(x, t) {
    const W = x.canvas.width, H = x.canvas.height;
    const img = x.createImageData(W, H), d = img.data;
    const on = Math.random() > 0.08;
    for (let i = 0; i < d.length; i += 4) { const v = on ? Math.random() * 70 : 0; d[i] = v * 0.9; d[i + 1] = v; d[i + 2] = v * 1.1; d[i + 3] = 255; }
    x.putImageData(img, 0, 0);
    x.fillStyle = '#ff5d73'; x.font = '700 24px Rajdhani, sans-serif'; x.textAlign = 'center';
    if (Math.sin(t * 9) > -0.6) x.fillText('OUT OF ORDER', W / 2, H / 2 + 8);
  },
};

export function createDeck3D({ canvas, cabinets, reduceMotion = false, onFrame = null }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000306);
  scene.fog = new THREE.FogExp2(0x000306, 0.045);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 200);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.75, 0.5, 0.18);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const materials = [];

  /* the room */
  {
    // hex-dot floor, fading out with distance
    const pts = [], step = 0.22, cyan = new THREE.Color('#4cf0ff');
    for (let z = -2.6, r = 0; z < 3.2; z += step * 0.866, r++) {
      for (let x = -9 + (r % 2 ? step / 2 : 0); x < 9; x += step) {
        const d = Math.hypot(x * 0.55, z);
        const b = Math.max(0, 0.22 - d * 0.03) * Math.min(1, (3.2 - z) / 1.8); // dims near the camera too
        if (b <= 0.012) continue;
        pts.push({ x, y: 0, z, color: cyan.clone().multiplyScalar(b), size: 0.05 });
      }
    }
    const floor = hexPoints(pts); materials.push(floor.material); scene.add(floor);
    // a wide window in the back wall, with the stars beyond
    const frame = [];
    const wl = (x0, y0, x1, y1) => frame.push(x0, y0, -2.6, x1, y1, -2.6);
    wl(-6, 0.4, 6, 0.4); wl(-6, 3.7, 6, 3.7); wl(-6, 0.4, -6, 3.7); wl(6, 0.4, 6, 3.7);
    [-2, 2].forEach((x) => wl(x, 0.4, x, 3.7));
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(frame, 3));
    scene.add(new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ color: 0x2a6d78 })));
    // stars through the window
    const star = [], scol = [];
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1400; i++) {
      star.push((rnd() - 0.5) * 70, rnd() * 34 - 8, -8 - rnd() * 40);
      const t = rnd(), c = t < 0.75 ? [0.55, 0.85, 0.9] : t < 0.92 ? [1, 1, 1] : [1, 0.8, 0.5], b = 0.35 + rnd() * 0.65;
      scol.push(c[0] * b, c[1] * b, c[2] * b);
    }
    const stg = new THREE.BufferGeometry();
    stg.setAttribute('position', new THREE.Float32BufferAttribute(star, 3));
    stg.setAttribute('color', new THREE.Float32BufferAttribute(scol, 3));
    scene.add(new THREE.Points(stg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false })));
  }

  /* the cabinets, on a gentle arc facing you */
  const cabs = cabinets.map((c, i) => {
    const off = i - (cabinets.length - 1) / 2;
    const group = new THREE.Group();
    group.position.set(off * SPACING, 0, -Math.abs(off) * 0.45);
    group.rotation.y = -off * 0.16;
    group.add(cabinetBody(c.color));
    const screen = canvasPlane(0.86, 0.6, 256, 180);
    screen.mesh.position.set(0, 1.39, 0.285);
    screen.mesh.rotation.x = -0.09;
    group.add(screen.mesh);
    const marquee = canvasPlane(0.98, 0.26, 256, 68);
    marquee.mesh.position.set(0, 1.93, 0.405);
    const m = marquee.ctx;
    m.fillStyle = '#020b0e'; m.fillRect(0, 0, 256, 68);
    m.font = '700 30px Rajdhani, sans-serif'; m.textAlign = 'center'; m.fillStyle = c.color;
    m.shadowColor = c.color; m.shadowBlur = 12;
    m.fillText(c.broken ? '▒▒▒▒▒▒' : c.title, 128, 44);
    marquee.tex.needsUpdate = true;
    group.add(marquee.mesh);
    // control panel: a joystick and two buttons
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), new THREE.MeshBasicMaterial({ color: '#ff3cac' }));
    knob.position.set(-0.2, 1.08, 0.46); group.add(knob);
    [0.1, 0.22].forEach((x) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12), new THREE.MeshBasicMaterial({ color: c.color })); b.position.set(x, 1.06, 0.46); group.add(b); });
    scene.add(group);
    return { data: c, group, screen, kind: c.broken ? 'broken' : c.id };
  });

  /* the exhibits on wall mounts either side */
  const exhibits = [
    { id: 'blade', pos: [-1.2, 3.5, -2.1], ry: 0, scale: 0.8 },
    { id: 'rifle', pos: [1.25, 3.3, -2.1], ry: 0 },
  ].map((e) => {
    const mount = new THREE.Group();
    mount.position.set(...e.pos);
    mount.rotation.y = e.ry;
    mount.scale.setScalar(e.scale ?? 1);
    const model = exhibitModel(e.id);
    materials.push(model.material);
    mount.add(model);
    // a glowing ring the model floats over, and a dim backplate frame
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.45, 48), new THREE.MeshBasicMaterial({ color: '#ffc857', side: THREE.DoubleSide, transparent: true, opacity: 0.6 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = e.id === 'blade' ? -1.0 : -0.42; mount.add(ring);
    scene.add(mount);
    return { ...e, mount, model, anchor: new THREE.Vector3(0, e.id === 'blade' ? -1.08 : -0.5, 0) };
  });

  /* camera: glides to the selected cabinet, flies into a screen to play */
  let sel = 0, running = false, raf = 0, last = 0, T = 0, fly = null, stopAfterFrame = false;
  const camPos = new THREE.Vector3(0, 1.7, 5.6), camLook = new THREE.Vector3(0, 1.1, 0);
  const goalPos = new THREE.Vector3(), goalLook = new THREE.Vector3();
  let W = 1, H = 1, portrait = false;
  function goals() {
    const g = cabs[sel].group;
    const x = g.position.x;
    const dist = portrait ? 5.2 : 6.6;
    goalPos.set(x * (portrait ? 0.95 : 0.3), portrait ? 1.8 : 2.0, dist);
    goalLook.set(x * (portrait ? 0.95 : 0.35), portrait ? 1.45 : 1.55, g.position.z);
  }
  // the screen's centre and the point just in front of it, in world space
  function screenPose(i) {
    const s = cabs[i].screen.mesh;
    s.updateWorldMatrix(true, false);
    const centre = new THREE.Vector3().setFromMatrixPosition(s.matrixWorld);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(s.matrixWorld);
    return { centre, front: centre.clone().addScaledVector(normal, 0.42) };
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    portrait = H > W * 1.05;
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    composer.setSize(W, H);
    camera.aspect = W / H;
    camera.fov = portrait ? 62 : 48;
    camera.updateProjectionMatrix();
    materials.forEach((m) => (m.uniforms.uScale.value = (H * dpr) / 2));
    goals();
  }
  window.addEventListener('resize', () => { if (running) resize(); });

  // where things are on screen, for the buttons and plaques laid over them
  const _v = new THREE.Vector3();
  const box = new THREE.Box3(new THREE.Vector3(-0.6, 0, -0.42), new THREE.Vector3(0.6, 2.1, 0.62));
  function project(v) { _v.copy(v).project(camera); return { x: (_v.x * 0.5 + 0.5) * W, y: (-_v.y * 0.5 + 0.5) * H, z: _v.z }; }
  function cabRect(c) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < 8; k++) {
      const p = new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
      c.group.localToWorld(p);
      const s = project(p);
      x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function tick(now) {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); // a frame's timestamp can predate start()
    last = now; T += dt;
    if (fly) {
      // real elapsed time, not frames: the flight takes the same time on a slow device
      fly.t = Math.min(1, (now - (fly.t0 ??= now)) / 1000 / fly.dur);
      const e = fly.t * fly.t * (3 - 2 * fly.t);
      camPos.lerpVectors(fly.fromPos, fly.toPos, e);
      camLook.lerpVectors(fly.fromLook, fly.toLook, e);
      if (fly.t >= 1) { const done = fly.done; fly = null; done(); }
    } else {
      const k = reduceMotion ? 1 : 1 - Math.pow(0.04, dt);
      camPos.lerp(goalPos, k); camLook.lerp(goalLook, k);
    }
    const sway = reduceMotion || fly ? 0 : 0.06;
    camera.position.set(camPos.x + Math.sin(T * 0.35) * sway, camPos.y + Math.sin(T * 0.5) * sway * 0.5, camPos.z);
    camera.lookAt(camLook);
    materials.forEach((m) => (m.uniforms.uTime.value = T));
    if (!reduceMotion) exhibits.forEach((e) => { e.model.rotation.y = T * 0.45; });
    // attract screens (the selected one at full rate, the others every other frame)
    cabs.forEach((c, i) => {
      if (i !== sel && Math.floor(T * 60) % 2) return;
      SCREENS[c.kind]?.(c.screen.ctx, reduceMotion ? T * 0.3 : T, c.data.color);
      c.screen.tex.needsUpdate = true;
    });
    composer.render();
    if (stopAfterFrame) { stopAfterFrame = false; running = false; cancelAnimationFrame(raf); }
    if (onFrame) {
      onFrame({
        cabinets: cabs.map(cabRect),
        exhibits: exhibits.map((e) => { const p = e.anchor.clone(); e.mount.localToWorld(p); const s = project(p); return { ...s, visible: s.z < 1 && s.x > -40 && s.x < W + 40 }; }),
      });
    }
  }

  return {
    start() {
      stopAfterFrame = false;
      if (running) return;
      running = true;
      resize();
      last = performance.now();
      raf = requestAnimationFrame(tick);
    },
    stop() { running = false; stopAfterFrame = false; cancelAnimationFrame(raf); if (fly) { const d = fly.done; fly = null; d(); } },
    // draw one more frame (so the room shows behind a game), then stop
    freeze() { if (running) stopAfterFrame = true; },
    select(i) { sel = i; goals(); },
    // jump the camera straight to the selected cabinet (no glide), e.g. when first boarding
    snap() { goals(); camPos.copy(goalPos); camLook.copy(goalLook); },
    // fly into cabinet i's screen; resolves when the screen fills the view
    flyInto(i) {
      sel = i;
      if (reduceMotion) return Promise.resolve();
      const { centre, front } = screenPose(i);
      return new Promise((resolve) => {
        fly = { t: 0, dur: 0.65, fromPos: camPos.clone(), fromLook: camLook.clone(), toPos: front, toLook: centre, done: resolve };
      });
    },
    // coming back from a game: start right at the screen and glide back out
    pullBackFrom(i) {
      sel = i; goals();
      if (reduceMotion) { camPos.copy(goalPos); camLook.copy(goalLook); return; }
      const { centre, front } = screenPose(i);
      camPos.copy(front); camLook.copy(centre);
    },
  };
}
