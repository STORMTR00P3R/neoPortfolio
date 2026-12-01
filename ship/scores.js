// High scores for the Rec Deck: the top 5 per game, kept in localStorage. If storage is unavailable
// (private mode, blocked site data) or its contents are unreadable, scores live in memory for the visit.
//
// An entry is { name: 'ABC', value: <number to rank by>, label: <what to display> }.

const KEY = 'eb-ship-scores-v1';
export const MAX_ENTRIES = 5;
let memory = {};

function readAll() {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? JSON.parse(raw) : {};
    return all && typeof all === 'object' ? all : {};
  } catch {
    return memory;
  }
}
function writeAll(all) {
  memory = all;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* memory only */ }
}

// whatever is in storage is untrusted: keep only well-formed entries
const cleanName = (n) => (String(n ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || '---');
function clean(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e && Number.isFinite(e.value) && e.value > 0)
    .map((e) => ({ name: cleanName(e.name), value: e.value, label: String(e.label ?? e.value).slice(0, 16) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, MAX_ENTRIES);
}

export function topScores(game) { return clean(readAll()[game]); }
export function bestScore(game) { return topScores(game)[0] ?? null; }
export function qualifies(game, value) {
  const t = topScores(game);
  return value > 0 && (t.length < MAX_ENTRIES || value > t[t.length - 1].value);
}
// adds an entry and returns its rank (1-based), or 0 if it didn't make the board
export function addScore(game, { name, value, label }) {
  const all = readAll();
  const entry = { name: cleanName(name), value, label: String(label ?? value) };
  const list = clean([...(all[game] || []), entry]);
  all[game] = list;
  writeAll(all);
  return list.findIndex((x) => x.value === value && x.name === entry.name) + 1;
}

// the initials prompt shown over a game when a score makes the board. Resolves with the initials
// ('' when skipped or left blank, which saves as ---). cancel() closes it early (e.g. leaving the game).
export function promptInitials(stage, { color = '#4cf0ff', headline = 'NEW HIGH SCORE', valueText = '' } = {}) {
  const form = document.createElement('form');
  form.className = 'hs-entry';
  form.style.setProperty('--c', color);
  form.innerHTML = `<div class="hs-kicker">${headline}</div>
    <div class="hs-value"></div>
    <label class="hs-label">ENTER YOUR INITIALS
      <input class="hs-input" maxlength="3" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text" aria-describedby="hsHint" />
    </label>
    <button type="submit" class="hs-save">SAVE</button>
    <div class="hs-hint" id="hsHint">ENTER TO SAVE · LEAVE BLANK TO SKIP</div>`;
  form.querySelector('.hs-value').textContent = valueText;
  stage.appendChild(form);
  const input = form.querySelector('input');
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3); });
  let done;
  const promise = new Promise((r) => (done = r));
  const finish = (v) => { if (!form.isConnected) return; form.remove(); done(v); };
  form.addEventListener('submit', (e) => { e.preventDefault(); finish(input.value); });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // typing goes to the box, not the game
    if (e.key === 'Escape') { e.preventDefault(); finish(''); }
  });
  setTimeout(() => input.focus({ preventScroll: true }), 30);
  return { promise, cancel: () => finish('') };
}
