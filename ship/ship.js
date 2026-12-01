// THE SHIP — the Rec Deck arcade. main.js handles docking (the camera flight, pausing the solar system and
// the #/ship links); this module runs everything once you're aboard: the 3D deck (deck3d.js), cabinet
// selection, and the game screen each cabinet plays in. Cabinets come from cabinets.js.
//
// The cabinets are real <button>s laid over their 3D models every frame, so mouse, touch, keyboard and
// screen readers all work; the 3D is decoration that follows the same selection.

import { CABINETS } from './cabinets.js';
import { topScores, bestScore, qualifies, addScore, promptInitials, MAX_ENTRIES } from './scores.js';
import { EXHIBITS } from './art.js';
import { createDeck3D } from './deck3d.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');

export function createShip({ root, reduceMotion = false, onLeave, onRoute }) {
  const list = root.querySelector('.deck-cabinets');
  const deck = root.querySelector('.deck');
  const gameView = root.querySelector('.ship-game');
  const gameTitle = root.querySelector('.game-title');
  const gameCredit = root.querySelector('.game-credit');
  const gameMsg = root.querySelector('.game-msg');
  const stage = root.querySelector('.game-stage');
  let isOpen = false, sel = 0, current = null, launching = false;
  let game = null, loadSeq = 0, pointerType = 'mouse';

  /* ---------- the 3D room; buttons and plaques follow it every frame ---------- */
  const plaques = EXHIBITS.map((ex) => {
    const el = document.createElement('div');
    el.className = 'deck-plaque';
    el.innerHTML = `<span class="plaque-title">${esc(ex.plaque)}</span><span class="plaque-note">${esc(ex.note)}</span>`;
    root.querySelector('.deck-plaques').appendChild(el);
    return el;
  });
  const room = createDeck3D({
    canvas: root.querySelector('.deck-3d'),
    cabinets: CABINETS,
    reduceMotion,
    onFrame({ cabinets, exhibits }) {
      cabinets.forEach((r, i) => {
        const b = buttons[i];
        b.style.transform = `translate(${r.x.toFixed(1)}px, ${r.y.toFixed(1)}px)`;
        b.style.width = `${r.w.toFixed(1)}px`; b.style.height = `${r.h.toFixed(1)}px`;
      });
      exhibits.forEach((p, i) => {
        plaques[i].classList.toggle('off', !p.visible);
        plaques[i].style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, 0)`;
      });
    },
  });

  /* ---------- games ---------- */
  // a cabinet's game module exports createGame({ stage, ... }) → { start(), destroy() }. Only the open
  // cabinet's game exists; it is destroyed (loop stopped, listeners removed) as soon as you leave it.
  async function startGame(c) {
    const seq = ++loadSeq;
    stopGame();
    const mod = await c.load();
    if (seq !== loadSeq || current !== c.id || !isOpen) return; // left before it finished loading
    const scores = {
      best: () => bestScore(c.id),
      qualifies: (v) => qualifies(c.id, v),
      add: (entry) => addScore(c.id, entry),
      prompt: (opts) => promptInitials(stage, opts),
    };
    game = mod.createGame({ stage, reduceMotion, title: c.title, color: c.color, scores });
    game.start();
  }
  function stopGame() {
    if (game) { game.destroy(); game = null; }
  }

  /* ---------- the high-score board (a HUD panel), refreshed whenever you return to the deck ---------- */
  const board = root.querySelector('.deck-scores');
  function renderBoard() {
    board.innerHTML = `<div class="panel-head"><span>HIGH SCORES</span><span class="dim">TOP ${MAX_ENTRIES}</span></div><div class="board-cols">${CABINETS.filter((c) => !c.broken).map((c) => {
      const entries = topScores(c.id);
      const rows = Array.from({ length: MAX_ENTRIES }, (_, k) => {
        const e = entries[k];
        return e
          ? `<li><span class="b-rank">${pad(k + 1)}</span><span class="b-name">${esc(e.name)}</span><span class="b-val">${esc(e.label)}</span></li>`
          : `<li class="empty"><span class="b-rank">${pad(k + 1)}</span><span class="b-name">---</span><span class="b-val">—</span></li>`;
      }).join('');
      return `<div class="board-col" style="--c:${c.color}"><div class="board-game">${esc(c.title)}</div><ol>${rows}</ol></div>`;
    }).join('')}</div>`;
  }

  /* ---------- cabinets ---------- */
  const buttons = CABINETS.map((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cabinet' + (c.broken ? ' broken' : '');
    b.style.setProperty('--c', c.color);
    b.setAttribute('aria-label', c.broken ? `Cabinet ${i + 1}: out of order` : `Play ${c.title}, ${c.tag}`);
    b.innerHTML = `<span class="cab-label" aria-hidden="true">
        <span class="cab-num">CAB ${pad(i + 1)}</span>
        <span class="cab-title">${esc(c.broken ? 'OUT OF ORDER' : c.title)}</span>
        <span class="cab-tag">${esc(c.broken ? 'NO SERVICE' : c.tag)}</span>
        <span class="cab-coin">${c.broken ? '— — —' : '▶ INSERT COIN'}</span>
      </span>`;
    b.addEventListener('pointerdown', (e) => { pointerType = e.pointerType; });
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') select(i); });
    b.addEventListener('focus', () => select(i));
    b.addEventListener('click', () => {
      // touch: the first tap on another cabinet just brings it into view; tapping the selected one plays
      if (pointerType === 'touch' && i !== sel) { select(i); return; }
      launch(i);
    });
    list.appendChild(b);
    return b;
  });

  function select(i, { focus = false } = {}) {
    sel = (i + CABINETS.length) % CABINETS.length;
    buttons.forEach((b, k) => b.classList.toggle('sel', k === sel));
    room.select(sel);
    if (focus) buttons[sel].focus({ preventScroll: true });
  }

  // play: the camera flies into the cabinet's screen, then the game takes over
  async function launch(i) {
    const c = CABINETS[i];
    if (launching) return;
    if (c.broken) {
      const b = buttons[i];
      b.classList.remove('denied'); void b.offsetWidth; b.classList.add('denied');
      return;
    }
    launching = true;
    select(i);
    root.classList.add('flying');
    await room.flyInto(i);
    launching = false;
    root.classList.remove('flying');
    if (!isOpen) return;
    showCabinet(c.id);
    onRoute(`#/ship/${c.id}`);
  }

  function showCabinet(id) {
    const i = CABINETS.findIndex((c) => c.id === id && !c.broken);
    if (i < 0) return showDeck();
    const c = CABINETS[i];
    current = c.id;
    select(i);
    room.freeze(); // the room finishes its frame and stays on screen, frozen, behind the game
    gameView.style.setProperty('--c', c.color);
    gameTitle.textContent = c.title;
    gameCredit.textContent = c.credit;
    gameMsg.innerHTML = c.load ? '' : `CABINET ${pad(i + 1)} IS STILL BEING INSTALLED<br><span>CHECK BACK SOON · [ESC] BACK TO THE DECK</span>`;
    root.classList.add('playing');
    deck.setAttribute('inert', ''); gameView.removeAttribute('inert');
    root.querySelector('.game-back').focus({ preventScroll: true });
    if (c.load) startGame(c); // the game takes keyboard focus once it's running
  }

  function showDeck() {
    loadSeq++;
    stopGame();
    renderBoard();
    const fromGame = current !== null;
    current = null;
    root.classList.remove('playing');
    gameView.setAttribute('inert', ''); deck.removeAttribute('inert');
    if (fromGame) room.pullBackFrom(sel); // glide back out of the screen you were playing
    room.start();
    select(sel, { focus: isOpen });
  }

  root.querySelector('.game-back').addEventListener('click', () => { showDeck(); onRoute('#/ship'); });

  return {
    get isOpen() { return isOpen; },
    get cabinet() { return current; },
    titleOf: (id) => CABINETS.find((c) => c.id === id)?.title ?? '',
    // called by main.js once the docking transition finishes
    open(cabinetId = null) {
      isOpen = true;
      root.classList.add('open');
      root.removeAttribute('inert');
      room.select(sel);
      room.snap();
      if (cabinetId) { room.start(); showCabinet(cabinetId); } else showDeck();
    },
    // leaving the ship: stop whatever is running and hide everything
    close() {
      loadSeq++;
      stopGame();
      room.stop();
      isOpen = false;
      launching = false;
      current = null;
      root.classList.remove('open', 'playing', 'flying');
      root.setAttribute('inert', '');
    },
    // the #/ship links changed while aboard (browser back / forward)
    route(cabinetId) { cabinetId ? showCabinet(cabinetId) : showDeck(); },
    // keyboard while aboard; returns true if handled (main.js stops there, so nothing leaks to the planets)
    handleKey(e) {
      if (launching) return true;
      if (e.key === 'Escape') {
        if (current) { showDeck(); onRoute('#/ship'); } else onLeave();
        return true;
      }
      if (current) return true; // the game has its own keys
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); select(sel + 1, { focus: true }); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); select(sel - 1, { focus: true }); }
      else if (e.key === 'Enter' || e.key === ' ') {
        // a focused cabinet button already presses itself on Enter / Space
        if (!e.target.closest?.('.cabinet')) { e.preventDefault(); launch(sel); }
      }
      return true;
    },
  };
}
