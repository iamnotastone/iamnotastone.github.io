// ─── WASM Engine Import ──────────────────────────────────────
import init, { PrimeEngine } from './pkg/prime_engine.js';

const wasmModule = await init();
// The live run. It always sieves as fast as it can (see tickLive) and is what
// gets saved. A replay is a second engine, counting the same run again from the
// first prime at the chosen Speed; while one is on, it is the run on screen.
const engine = new PrimeEngine();
let shown = engine;        // the run every view draws: the live engine, or the replay
let replayEngine = null;

// The engine's statistics for the views: one block of numbers, laid out as stats_layout() says
const STATS_LEN = engine.stats_len();
const STATS_LAYOUT = (() => {
  const L = engine.stats_layout();
  const names = ["colHist", "colCount", "colGapSum", "colStart", "colEnd", "colSexy", "colRmax",
    "norm", "normN", "normSum", "change", "changeN", "changeSum",
    "runCount", "runFirstP", "runFirstGap", "runOpen", "colsUsed",
    "COLS", "COL_SLOTS", "NORM_BINS", "NORM_BIN", "CHANGE_RANGE", "RUN_MAX",
    "zzLo", "zzHi", "zzBig", "zzH", "zzSpan", "ZZ_BUCKETS"];
  const out = {};
  names.forEach((n, i) => { out[n] = L[i]; });
  return Object.freeze(out);
})();

// ─── Frequency Grid ─────────────────────────────────────────
const GRID_SIZE = engine.grid_size(); // 120: gaps up to 238
const GRID_CELLS = GRID_SIZE * GRID_SIZE;

// These get refreshed from WASM memory each frame
// (64-bit floats: past the history, counts and gap numbers outgrow 32 bits)
let freqArr = new Float64Array(wasmModule.memory.buffer, engine.freq_ptr(), GRID_CELLS);
let discAtArr = new Float64Array(wasmModule.memory.buffer, engine.disc_at_ptr(), GRID_CELLS);
let lastSeenArr = new Float64Array(wasmModule.memory.buffer, engine.last_seen_ptr(), GRID_CELLS);
let discoveryHistory = new Uint32Array(wasmModule.memory.buffer, engine.discovery_history_ptr(), engine.discovery_history_len());

// ─── The primes, on demand ───────────────────────────────────
// The engine keeps one byte per prime (half the gap to the next one), not the
// primes themselves, so there is no array of them to index. Instead:
//   primes.at(i)    reads through a window of decoded primes that follows
//                   whoever is scanning forward. Use this in loops.
//   primes.peek(i)  looks a single prime up without moving that window.
//   primes.length   how many primes the engine has found so far.
// Both return undefined past the end, as an array would.
const PRIME_WINDOW = 1 << 18; // primes decoded at a time (the engine's limit)
const PRIME_WINDOW_BACK = 8;  // kept behind the position asked for, so "i + 1, then i" does not reload
const primes = {
  length: engine.primes_len(),
  _from: 0,
  _count: 0,
  _values: new Uint32Array(PRIME_WINDOW),
  at(i) {
    const k = i - this._from;
    if (k >= 0 && k < this._count) return this._values[k];
    return this._load(i);
  },
  _load(i) {
    if (!(i >= 0 && i < this.length)) return undefined;
    const from = Math.max(0, i - PRIME_WINDOW_BACK);
    const count = engine.fill_window(from, PRIME_WINDOW);
    // Copied out, because the engine's memory moves whenever it grows
    this._values.set(new Uint32Array(wasmModule.memory.buffer, engine.window_ptr(), count));
    this._from = from;
    this._count = count;
    return this._values[i - from];
  },
  peek(i) {
    return i >= 0 && i < this.length ? engine.prime_at(i) : undefined;
  },
};

// ─── The run on screen, in totals ────────────────────────────
// The history stops at 2^32: there are too many primes after that to keep. The
// engine carries on to 2^48 all the same, counting each gap into running totals
// (and every view's statistics) and then dropping it. `primes.run` is those
// totals for the run on screen, live or replay, refreshed every frame. Views
// draw from it, so they open at the front of the run and keep going past the
// history. (primes.at() still reads the history, which both runs share.)
const SIZE_SLOTS = engine.size_slots(); // per-size totals are indexed by half the gap
const RECENT_SIZE = engine.recent_size();
primes.run = {
  index: 0,               // gaps counted so far
  prime: 2,               // the prime the next gap starts at
  historyComplete: false, // true once the run has gone past the history
  maxGap: 0,
  twins: 0,
  records: [],            // { gap, p }: each gap wider than all before it, in the order found
  gapCounts: null,        // Float64Array, by half the gap: how many gaps of that size
  firstAt: null,          // Float64Array, by half the gap: the prime it first follows, 0 if not met
  recent: new Uint16Array(RECENT_SIZE), // this frame's newest gaps, oldest first
  recentCount: 0,
  stats: null,            // Float64Array: the engine's statistics block, laid out as `layout` says
  layout: STATS_LAYOUT,
  dots: null,             // Float64Array of runs of 3+ equal gaps: starting prime, length, gap, ...
  freq: null,             // Float64Array: the grid's pair counts, key = (next gap / 2) * GRID_SIZE + gap / 2
  gridSize: GRID_SIZE,
  live: true,             // false while a replay is on screen
  liveIndex: 0,           // where the live run has got to, either way
  speed: 12000,           // the display Speed, in gaps a second (Infinity for Max)
};

let currentIndex = 0;
let maxFreq = 1;
let uniquePairs = 0;

function refreshViews() {
  const buf = wasmModule.memory.buffer;
  freqArr = new Float64Array(buf, shown.freq_ptr(), GRID_CELLS);
  discAtArr = new Float64Array(buf, shown.disc_at_ptr(), GRID_CELLS);
  lastSeenArr = new Float64Array(buf, shown.last_seen_ptr(), GRID_CELLS);
  discoveryHistory = new Uint32Array(buf, shown.discovery_history_ptr(), shown.discovery_history_len());
  primes.length = engine.primes_len(); // the history is the live engine's
  currentIndex = shown.current_index();
  maxFreq = shown.max_freq();
  uniquePairs = shown.unique_pairs();
  refreshRun(buf);
}

function refreshRun(buf) {
  const run = primes.run;
  run.index = currentIndex;
  run.prime = shown.current_prime();
  run.historyComplete = shown.history_complete();
  run.maxGap = shown.max_gap();
  run.twins = shown.twin_count();
  run.gapCounts = new Float64Array(buf, shown.gap_counts_ptr(), SIZE_SLOTS);
  run.firstAt = new Float64Array(buf, shown.first_at_ptr(), SIZE_SLOTS);
  run.stats = new Float64Array(buf, shown.stats_ptr(), STATS_LEN);
  run.dots = new Float64Array(buf, shown.dots_ptr(), 3 * shown.dots_len());
  run.freq = freqArr;
  run.live = shown === engine;
  run.liveIndex = engine.current_index();
  run.speed = displaySpeed > 0 ? displaySpeed : Infinity;

  const count = shown.records_len();
  if (count !== run.records.length) {
    const flat = new Float64Array(buf, shown.records_ptr(), 2 * count);
    run.records = [];
    for (let i = 0; i < count; i++) run.records.push({ gap: flat[2 * i], p: flat[2 * i + 1] });
  }

  // The newest gaps of this frame, straightened out of the engine's ring
  const total = shown.recent_total();
  const ring = new Uint16Array(buf, shown.recent_ptr(), RECENT_SIZE);
  const kept = Math.min(total, RECENT_SIZE);
  const from = total > RECENT_SIZE ? total % RECENT_SIZE : 0;
  for (let k = 0; k < kept; k++) run.recent[k] = ring[(from + k) % RECENT_SIZE];
  run.recentCount = kept;
}

// Visualization constants
const HIGHLIGHT_WINDOW = 800;
const TRAIL_LENGTH = 60;
const RIPPLE_DURATION = 600;
const CONNECTION_COUNT = 80;
const RATE_WINDOW = 3000;
const FLASH_FRAMES = 10;
const FLASH_COOLDOWN = 24;

// Activity flash: frame-based with refractory cooldown
let actStartFrame = new Int32Array(GRID_CELLS);
actStartFrame.fill(-1000);

// ─── State ───────────────────────────────────────────────────
// The live run always sieves flat out: each frame it takes as many gaps as fit in
// MAX_MS, steered by how long the last frame's took.
//
// Speed is how fast the display moves, in gaps a second: how fast a replay
// goes, and how many of the newest gaps the views that draw gaps one by one
// (Gap Search, Gap Staircase) take each second. 0 is Max.
const SPEEDS = [3, 15, 60, 300, 1500, 12000, 120000, 1200000, 6000000, 0];
const MAX_MS = 10;
let displaySpeed = 12000;
let maxPace = 100000;    // gaps a frame for the live run, steered to take about MAX_MS
let replayPace = 100000; // the same for a replay at Max
let unitHeight = 1;

// ─── DOM refs ────────────────────────────────────────────────
const canvas = document.getElementById("heatmap-canvas");
const ctx = canvas.getContext("2d");
const threeContainer = document.getElementById("three-container");
const btn2d = document.getElementById("btn-2d");
const btn3d = document.getElementById("btn-3d");
const btnReset = document.getElementById("btn-reset");
const infoIndex = document.getElementById("info-index");
const infoPrime = document.getElementById("info-prime");
const infoPairs = document.getElementById("info-pairs");
const infoShown = document.getElementById("info-shown");
const infoDiscRate = document.getElementById("info-disc-rate");
const tooltipEl = document.getElementById("tooltip");
const discoveryLogEl = document.getElementById("discovery-log");
const logEntriesEl = document.getElementById("log-entries");
const btnLog = document.getElementById("btn-log");

let activeView = "2d";

// ─── Mode Registry ──────────────────────────────────────────
let currentMode = "gap-grid";
let currentModeObj = null;
const mainModeSelect = document.getElementById("main-mode");
const gridControlsEl = document.getElementById("grid-controls");
const modeControlsEl = document.getElementById("mode-controls");
const infoGridOnly = document.getElementById("info-grid-only");

function buildModeControls(container, mode) {
  container.innerHTML = "";
  if (!mode.controls || mode.controls.length === 0) return;
  for (const ctrl of mode.controls) {
    const grp = document.createElement("div");
    grp.className = "filter-group";
    const lbl = document.createTextNode(ctrl.label + ": ");
    grp.appendChild(lbl);
    if (ctrl.type === "select") {
      const sel = document.createElement("select");
      sel.id = ctrl.id;
      for (const opt of ctrl.options) {
        const o = document.createElement("option");
        o.value = opt.value;
        o.textContent = opt.label;
        if (opt.value === String(ctrl.default)) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener("change", () => {
        if (mode.onControl) mode.onControl(ctrl.id, sel.value);
      });
      grp.appendChild(sel);
    } else if (ctrl.type === "range") {
      const inp = document.createElement("input");
      inp.type = "range";
      inp.id = ctrl.id;
      inp.min = ctrl.min; inp.max = ctrl.max; inp.step = ctrl.step || 1;
      inp.value = ctrl.default;
      inp.style.width = "80px";
      const valSpan = document.createElement("span");
      valSpan.textContent = ctrl.default;
      valSpan.style.marginLeft = "4px";
      inp.addEventListener("input", () => {
        valSpan.textContent = inp.value;
        if (mode.onControl) mode.onControl(ctrl.id, Number(inp.value));
      });
      grp.appendChild(inp);
      grp.appendChild(valSpan);
    }
    container.appendChild(grp);
  }
}

function switchMode(modeId) {
  if (currentModeObj && currentModeObj.cleanup) currentModeObj.cleanup();
  currentModeObj = null;
  currentMode = modeId;

  if (modeId === "gap-grid") {
    gridControlsEl.style.display = "";
    modeControlsEl.innerHTML = "";
    infoGridOnly.style.display = "";
    switchView(activeView);
  } else {
    gridControlsEl.style.display = "none";
    infoGridOnly.style.display = "none";
    canvas.style.display = "block";
    threeContainer.style.display = "none";

    const mode = window.PRIME_MODES[modeId];
    if (mode) {
      currentModeObj = mode;
      buildModeControls(modeControlsEl, mode);
      if (mode.init) mode.init(ctx, canvas, primes);
      if (mode.resize) mode.resize(cachedW, cachedH);
    }
  }
}

mainModeSelect.addEventListener("change", () => switchMode(mainModeSelect.value));

// ─── Replay ─────────────────────────────────────────────────
// A replay counts the run again from the first prime, in a second engine, at the
// display Speed. Every view shows it while it is on; the live run keeps going
// underneath. "Live" (or catching up with the live run) puts the live run back.
const btnReplay = document.getElementById("btn-replay");
let replayActive = false;
let replayOwed = 0; // gaps due to the replay but not yet taken
let lastFrameTime = 0;

/** Put `e` on screen. Everything drawn from the run on screen starts afresh. */
function setShown(e) {
  shown = e;
  actStartFrame.fill(-1000);
  discoveryLog = [];
  logEntriesEl.innerHTML = "";
  largestRecords.length = 0;
  primes.run.records = [];
  for (const rp of ripplePool) { rp.active = false; rp.mesh.visible = false; }
  ripplePoolIdx = 0;
  refreshViews();
  lastDiscoveryLen = discoveryHistory.length;
  switchMode(currentMode); // the open view starts again, on the run it now shows
}

function startReplay() {
  replayEngine = PrimeEngine.replay();
  replayOwed = 0;
  replayActive = true;
  setShown(replayEngine);
  btnReplay.textContent = "Live \u25B6";
  btnReplay.title = "Back to the live run, where it has got to";
  btnReplay.classList.add("active");
}

function stopReplay() {
  replayActive = false;
  setShown(engine);
  replayEngine.free();
  replayEngine = null;
  btnReplay.textContent = "Replay";
  btnReplay.title = "Watch the run again from the first prime, at the chosen Speed";
  btnReplay.classList.remove("active");
}

btnReplay.addEventListener("click", () => {
  if (replayActive) stopReplay(); else startReplay();
});

/** Move the replay on by the Speed's worth of gaps for `ms` milliseconds. */
function advanceReplay(ms) {
  const behind = engine.current_index() - replayEngine.current_index();
  if (behind <= 0) { stopReplay(); return; } // caught up with the live run
  if (displaySpeed > 0) {
    replayOwed = Math.min(replayOwed + displaySpeed * ms / 1000, 4000000);
    const n = Math.min(Math.floor(replayOwed), behind);
    replayOwed -= n;
    replayEngine.tick(n); // even 0: a tick also clears the last frame's events
  } else {
    const started = performance.now();
    replayEngine.tick(Math.min(replayPace, behind));
    const took = Math.max(performance.now() - started, 0.25);
    replayPace = Math.round(Math.min(4000000, Math.max(20000, replayPace * Math.min(2, Math.max(0.5, MAX_MS / took)))));
  }
}

/** The live run: flat out, one tick sized to take about MAX_MS. */
function tickLive() {
  const started = performance.now();
  engine.tick(maxPace);
  const took = Math.max(performance.now() - started, 0.25);
  maxPace = Math.round(Math.min(4000000, Math.max(20000, maxPace * Math.min(2, Math.max(0.5, MAX_MS / took)))));
}

// ─── Filtering & Viz Mode ───────────────────────────────────
let filterMin = 1;
let filterMax = Infinity;
const filterMinInput = document.getElementById("filter-min");
const filterMaxInput = document.getElementById("filter-max");

let scaleMode = "log";
const scaleSelect = document.getElementById("scale-mode");
scaleSelect.addEventListener("change", () => { scaleMode = scaleSelect.value; });

const speedSelect = document.getElementById("speed");
speedSelect.addEventListener("change", () => {
  displaySpeed = Number(speedSelect.value);
  replayOwed = 0;
  saveState();
});

const unitHeightInput = document.getElementById("unit-height");
unitHeightInput.addEventListener("input", () => {
  const v = parseFloat(unitHeightInput.value);
  if (v > 0) unitHeight = v;
});

let vizMode = "flash";
const vizSelect = document.getElementById("viz-mode");
vizSelect.addEventListener("change", () => {
  vizMode = vizSelect.value;
  connLine.visible = false;
  for (const rp of ripplePool) rp.mesh.visible = false;
});

filterMinInput.addEventListener("input", () => {
  const v = parseInt(filterMinInput.value, 10);
  filterMin = v >= 1 ? v : 1;
});
filterMaxInput.addEventListener("input", () => {
  const v = parseInt(filterMaxInput.value, 10);
  filterMax = v >= 1 ? v : Infinity;
});

btn2d.addEventListener("click", () => switchView("2d"));
btn3d.addEventListener("click", () => switchView("3d"));

function switchView(view) {
  activeView = view;
  btn2d.classList.toggle("active", view === "2d");
  btn3d.classList.toggle("active", view === "3d");
  canvas.style.display = view === "2d" ? "block" : "none";
  threeContainer.style.display = view === "3d" ? "block" : "none";
  if (view === "3d") onWindowResize();
}

// ─── Discovery Log Panel ─────────────────────────────────────
let discoveryLog = [];
let lastDiscoveryIdx = 0;
const DISCOVERY_LOG_MAX = 200;

function appendLogEntry(key, primeIdx, interval) {
  const x = key % GRID_SIZE;
  const y = (key / GRID_SIZE) | 0;
  const n = discoveryHistory.length;
  const line = document.createElement("div");
  line.textContent = `#${n}: (${x},${y}) at idx ${primeIdx.toLocaleString()} \u2014 gap ${interval.toLocaleString()} since last`;
  logEntriesEl.appendChild(line);
  while (logEntriesEl.children.length > DISCOVERY_LOG_MAX) {
    logEntriesEl.removeChild(logEntriesEl.firstChild);
  }
  discoveryLogEl.scrollTop = discoveryLogEl.scrollHeight;
}

btnLog.addEventListener("click", () => {
  const visible = discoveryLogEl.style.display !== "none" && discoveryLogEl.style.display !== "";
  discoveryLogEl.style.display = visible ? "none" : "block";
  btnLog.classList.toggle("active", !visible);
});

// ─── Tooltip Interaction ─────────────────────────────────────
canvas.addEventListener("mousemove", (e) => {
  if (activeView !== "2d" || currentMode !== "gap-grid") { tooltipEl.style.display = "none"; return; }
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const gx = Math.floor((mx - cachedOx) / cachedCell);
  const gy = Math.floor((my - cachedOy) / cachedCell);
  if (gx < 0 || gx >= GRID_SIZE || gy < 0 || gy >= GRID_SIZE || cachedCell <= 0) {
    tooltipEl.style.display = "none";
    return;
  }
  const key = gy * GRID_SIZE + gx;
  const freq = freqArr[key];
  if (freq === 0) {
    tooltipEl.style.display = "none";
    return;
  }
  const discAt = discAtArr[key];
  const discNum = discoveryHistory.indexOf(key) + 1;
  const lastSeen = lastSeenArr[key];
  let html = `<b>Cell (${gx}, ${gy})</b><br>`;
  html += `Frequency: ${freq.toLocaleString()}<br>`;
  html += `Discovered at: idx ${discAt >= 0 ? discAt.toLocaleString() : "\u2014"}<br>`;
  html += `Discovery #${discNum > 0 ? discNum : "\u2014"}<br>`;
  html += `Last seen at: idx ${lastSeen >= 0 ? lastSeen.toLocaleString() : "\u2014"}`;
  tooltipEl.innerHTML = html;
  tooltipEl.style.display = "block";
  const container = canvas.parentElement.getBoundingClientRect();
  let tx = e.clientX - container.left + 14;
  let ty = e.clientY - container.top + 14;
  if (tx + 200 > container.width) tx = e.clientX - container.left - 200;
  if (ty + 100 > container.height) ty = e.clientY - container.top - 100;
  tooltipEl.style.left = tx + "px";
  tooltipEl.style.top = ty + "px";
});

canvas.addEventListener("mouseleave", () => {
  tooltipEl.style.display = "none";
});

// ─── LocalStorage Persistence ───────────────────────────────
const STORAGE_KEY = "primeGapViz";

// Inside the history only the position is saved: every statistic is rebuilt from
// the primes on load, so saves stay tiny and survive grid-size changes.
// Older saves (v1–v3) also hold per-cell data; only their currentIndex is used.
//
// Past the history that will not do: rebuilding would mean running the whole
// stretch again. So the engine's running totals are saved too, under FAR_KEY, and
// put straight back once the history itself has been rebuilt (see restoreStep).
const FAR_KEY = "primeGapViz.far";
const HISTORY_GAPS = 203280219; // gap pairs the history covers: pi(2^32) - 2

function saveState() {
  if (resetting || restoreTarget > 0) return; // mid-restore the index is not yet where the run got to
  const data = { v: 6, currentIndex: engine.current_index(), unitHeight, displaySpeed };
  try {
    if (data.currentIndex > HISTORY_GAPS && engine.history_complete()) {
      localStorage.setItem(FAR_KEY, JSON.stringify(Array.from(engine.export_state())));
    } else {
      localStorage.removeItem(FAR_KEY);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {}
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (SPEEDS.includes(data.displaySpeed)) {
      displaySpeed = data.displaySpeed;
      speedSelect.value = String(displaySpeed);
    }
    const ci = Math.floor(Number(data.currentIndex));
    if (!(ci > 0)) return false;

    // The main loop rebuilds the run up to here, a slice per frame (see restoreStep)
    restoreTarget = ci;
    if (ci > HISTORY_GAPS) {
      try {
        const far = JSON.parse(localStorage.getItem(FAR_KEY));
        if (Array.isArray(far)) farState = Float64Array.from(far);
      } catch (e) {}
    }

    if (data.unitHeight != null) unitHeight = data.unitHeight;
    unitHeightInput.value = unitHeight;
    return true;
  } catch (e) { return false; }
}

// A saved run is rebuilt by sieving and counting its gaps again. A long one takes
// seconds, so it is done in slices that fit in a frame: the page stays responsive
// and the picture fills in as it goes.
let restoreTarget = 0; // gap index to rebuild up to; 0 when not restoring
let farState = null;   // the saved totals of a run that had gone past the history
const RESTORE_SLICE = 50000; // gaps between looks at the clock
const RESTORE_MS = 12; // time spent per frame

function restoreStep() {
  const started = performance.now();
  do {
    // A run saved past the history: once the history is back, its totals go straight in
    if (farState && engine.history_complete()) {
      const fits = engine.import_state(farState);
      farState = null;
      if (fits) {
        primes.run.records = []; // read afresh
        restoreTarget = 0;
        break;
      }
    }
    // Ticked like the live run (not catch_up), so the views see the newest gaps as it goes
    const left = restoreTarget - engine.current_index();
    if (left <= 0 || engine.tick(Math.min(left, RESTORE_SLICE)) === 0) { restoreTarget = 0; break; }
  } while (performance.now() - started < RESTORE_MS);
  refreshViews();
}

/** How far a restore has got, 0 to 100. With saved totals waiting, the history is all there is to rebuild. */
function restorePercent() {
  const goal = farState ? Math.min(restoreTarget, HISTORY_GAPS) : restoreTarget;
  return Math.min(100, Math.floor(100 * currentIndex / goal));
}

let saveTimer = null;
let resetting = false;

function resetState() {
  resetting = true;           // stop any save from re-writing the run before the reload
  clearInterval(saveTimer);
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  location.reload();
}

// Two-click confirm on the button itself: confirm() popups are silently
// cancelled in some embedded browsers, which made the reset do nothing.
let resetArmTimer = 0;
btnReset.addEventListener("click", () => {
  if (resetArmTimer) {
    clearTimeout(resetArmTimer);
    resetArmTimer = 0;
    resetState();
    return;
  }
  btnReset.textContent = "Click again to reset";
  btnReset.classList.add("active");
  resetArmTimer = setTimeout(() => {
    resetArmTimer = 0;
    btnReset.textContent = "Reset data";
    btnReset.classList.remove("active");
  }, 3000);
});

// ─── Largest on-grid gap (for the "Largest gap" overlay) ────
// The biggest single gap among gap pairs that fit the grid, recorded each time it
// grows. The engine keeps the list as it counts gaps, so it covers the whole run and
// works in replay (the record shown is the latest one at or before currentIndex).
const largestRecords = []; // { key, cell: max(x, y), idx }

function updateLargestRecords() {
  const len = shown.largest_len();
  if (len === largestRecords.length) return;
  const buf = wasmModule.memory.buffer;
  const keys = new Uint32Array(buf, shown.largest_keys_ptr(), len);
  const idxs = new Float64Array(buf, shown.largest_idxs_ptr(), len);
  const starts = new Float64Array(buf, shown.largest_primes_ptr(), len);
  largestRecords.length = 0;
  for (let i = 0; i < len; i++) {
    const k = keys[i];
    largestRecords.push({ key: k, cell: Math.max(k % GRID_SIZE, (k / GRID_SIZE) | 0), idx: idxs[i], prime: starts[i] });
  }
}

function currentLargest() {
  for (let i = largestRecords.length - 1; i >= 0; i--) {
    if (largestRecords[i].idx <= currentIndex) return largestRecords[i];
  }
  return null;
}

function largestPulse() { return 0.75 + 0.25 * Math.sin(frameCount * 0.12); }

// Earlier records stay red after a bigger one replaces them, fading slowly (by how
// many gaps ago they were replaced) down to a faint floor. The newest is brightest.
const LARGEST_FADE = 1500000; // gaps for a replaced record to fade most of the way
const LARGEST_FLOOR = 0.22;
function pastLargest() {
  const out = [];
  for (let i = 0; i + 1 < largestRecords.length; i++) {
    const next = largestRecords[i + 1];
    if (next.idx > currentIndex) break;
    const since = currentIndex - next.idx;
    out.push({ key: largestRecords[i].key, b: LARGEST_FLOOR + (0.75 - LARGEST_FLOOR) * Math.exp(-since / LARGEST_FADE) });
  }
  return out;
}

// ─── Shared helpers ─────────────────────────────────────────
function scaleCount(count) {
  if (count <= 0) return 0;
  switch (scaleMode) {
    case "linear": return count;
    case "log":    return Math.log(count + 1);
    case "sqrt":   return Math.sqrt(count);
    case "cbrt":   return Math.cbrt(count);
    case "pow4":   return Math.pow(count, 0.25);
    default:       return count;
  }
}

let cachedScaleMax = 0;

function getT(count) {
  if (maxFreq <= 1) return count > 0 ? 1 : 0;
  return scaleCount(count) / cachedScaleMax;
}

function passesFilter(count) {
  return count >= filterMin && count <= filterMax;
}

// ─── Color LUTs (256-entry, precomputed) ────────────────────
function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

const LUT_SIZE = 256;
function buildLUT(fn) {
  const lut = new Uint8Array(LUT_SIZE * 3);
  for (let i = 0; i < LUT_SIZE; i++) {
    const t = i / (LUT_SIZE - 1);
    const [r, g, b] = fn(t);
    lut[i * 3] = r; lut[i * 3 + 1] = g; lut[i * 3 + 2] = b;
  }
  return lut;
}

const freqLUT      = buildLUT(t => hslToRgb(240 - t * 240, 90, 10 + t * 50));
const rippleDimLUT = buildLUT(t => hslToRgb(240 - t * 240, 70, 8 + t * 25));
const connDimLUT   = buildLUT(t => hslToRgb(240 - t * 240, 60, 6 + t * 18));
const discoveryLUT = buildLUT(t => hslToRgb(300 - t * 120, 80, 20 + t * 30));
const rateLUT      = buildLUT(t => hslToRgb(200 - t * 80, 80, 15 + t * 50));

function lutIndex(t) { return Math.min(255, (t * 255 + 0.5) | 0) * 3; }

// ─── 2D: Offscreen ImageData buffer (1px per cell) ─────────
const offCanvas = document.createElement("canvas");
offCanvas.width = GRID_SIZE;
offCanvas.height = GRID_SIZE;
const offCtx = offCanvas.getContext("2d");
const imgData = offCtx.createImageData(GRID_SIZE, GRID_SIZE);
const pixels = imgData.data;

const BG_R = 10, BG_G = 10, BG_B = 26;
const bgBuf = new Uint8Array(GRID_CELLS * 4);
for (let i = 0; i < bgBuf.length; i += 4) {
  bgBuf[i] = BG_R; bgBuf[i + 1] = BG_G; bgBuf[i + 2] = BG_B; bgBuf[i + 3] = 255;
}

function clearPixels() { pixels.set(bgBuf); }

// ─── 2D: Cached layout ─────────────────────────────────────
let cachedW = 0, cachedH = 0, cachedCell = 0, cachedOx = 0, cachedOy = 0, cachedGridPx = 0;

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cachedW = rect.width;
  cachedH = rect.height;
  cachedCell = Math.floor(Math.min(cachedW, cachedH) / GRID_SIZE);
  cachedGridPx = cachedCell * GRID_SIZE;
  cachedOx = Math.floor((cachedW - cachedGridPx) / 2);
  cachedOy = Math.floor((cachedH - cachedGridPx) / 2);
}
resizeCanvas();

function blitToMain() {
  offCtx.putImageData(imgData, 0, 0);
  ctx.fillStyle = "#0a0a1a";
  ctx.fillRect(0, 0, cachedW, cachedH);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(offCanvas, cachedOx, cachedOy, cachedGridPx, cachedGridPx);
}

// ─── 2D Drawing ─────────────────────────────────────────────
function drawHeatmap() {
  cachedScaleMax = scaleCount(maxFreq);

  let shownCount = 0;
  switch (vizMode) {
    case "normal":      shownCount = draw2dNormal(); break;
    case "flash":       shownCount = draw2dFlash(); break;
    case "trail":       shownCount = draw2dTrail(); break;
    case "discovery":   shownCount = draw2dDiscovery(); break;
    case "ripples":     shownCount = draw2dRipples(); break;
    case "connections": shownCount = draw2dConnections(); break;
    case "rate":        shownCount = draw2dRate(); break;
    case "activity":    shownCount = draw2dActivity(); break;
    case "largest":     shownCount = draw2dLargest(); break;
  }
  lastShownCount = shownCount;

  ctx.fillStyle = "#555";
  ctx.font = "11px monospace";
  ctx.fillText("gap(n)\u2192", cachedOx + 4, cachedOy + cachedGridPx - 6);
  ctx.save();
  ctx.translate(cachedOx + 12, cachedOy + cachedGridPx - 20);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("gap(n+1)\u2192", 0, 0);
  ctx.restore();
}

function draw2dNormal() {
  clearPixels();
  let n = 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const li = lutIndex(getT(count));
    const pi = key * 4;
    pixels[pi] = freqLUT[li]; pixels[pi + 1] = freqLUT[li + 1]; pixels[pi + 2] = freqLUT[li + 2];
  }
  blitToMain();
  return n;
}

function draw2dFlash() {
  clearPixels();
  let n = 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const li = lutIndex(getT(count));
    let r = freqLUT[li], g = freqLUT[li + 1], b = freqLUT[li + 2];
    const age = currentIndex - discAtArr[key];
    if (age < HIGHLIGHT_WINDOW) {
      const fade = (1 - age / HIGHLIGHT_WINDOW) * 0.85;
      r = r + (180 - r) * fade;
      g = g + (220 - g) * fade;
      b = b + (255 - b) * fade;
    }
    const pi = key * 4;
    pixels[pi] = r; pixels[pi + 1] = g; pixels[pi + 2] = b;
  }
  blitToMain();
  return n;
}

function draw2dTrail() {
  clearPixels();
  const start = Math.max(0, discoveryHistory.length - TRAIL_LENGTH);
  const len = discoveryHistory.length - start;
  let n = 0;
  for (let i = start; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const recency = (i - start + 1) / len;
    const a = 0.3 + 0.7 * recency;
    const r = 80 + 175 * recency;
    const g = 100 + 155 * recency;
    const b = 160 + 95 * recency;
    const pi = key * 4;
    pixels[pi]     = BG_R + (r - BG_R) * a;
    pixels[pi + 1] = BG_G + (g - BG_G) * a;
    pixels[pi + 2] = BG_B + (b - BG_B) * a;
  }
  blitToMain();
  return n;
}

function draw2dDiscovery() {
  clearPixels();
  let n = 0;
  const invIdx = currentIndex > 0 ? 1 / currentIndex : 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const t = discAtArr[key] * invIdx;
    const li = lutIndex(t);
    const pi = key * 4;
    pixels[pi] = discoveryLUT[li]; pixels[pi + 1] = discoveryLUT[li + 1]; pixels[pi + 2] = discoveryLUT[li + 2];
  }
  blitToMain();
  return n;
}

function draw2dRipples() {
  clearPixels();
  let n = 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const li = lutIndex(getT(count));
    const pi = key * 4;
    pixels[pi] = rippleDimLUT[li]; pixels[pi + 1] = rippleDimLUT[li + 1]; pixels[pi + 2] = rippleDimLUT[li + 2];
  }
  blitToMain();
  const c = cachedCell;
  for (let i = discoveryHistory.length - 1; i >= 0; i--) {
    const key = discoveryHistory[i];
    const age = currentIndex - discAtArr[key];
    if (age >= RIPPLE_DURATION) break;
    const gx = key % GRID_SIZE;
    const gy = (key / GRID_SIZE) | 0;
    const progress = age / RIPPLE_DURATION;
    const radius = progress * c * 8;
    const fade = 1 - progress;
    ctx.beginPath();
    ctx.arc(cachedOx + (gx + 0.5) * c, cachedOy + (gy + 0.5) * c, radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(180,220,255,${(fade * 0.6).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, 2 * fade);
    ctx.stroke();
  }
  return n;
}

function draw2dConnections() {
  clearPixels();
  let n = 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const li = lutIndex(getT(count));
    const pi = key * 4;
    pixels[pi] = connDimLUT[li]; pixels[pi + 1] = connDimLUT[li + 1]; pixels[pi + 2] = connDimLUT[li + 2];
  }
  blitToMain();
  const c = cachedCell;
  const ox = cachedOx, oy = cachedOy;
  const start = Math.max(0, discoveryHistory.length - CONNECTION_COUNT);
  const len = discoveryHistory.length - start;
  for (let i = start; i < discoveryHistory.length - 1; i++) {
    const k1 = discoveryHistory[i], k2 = discoveryHistory[i + 1];
    const x1 = k1 % GRID_SIZE, y1 = (k1 / GRID_SIZE) | 0;
    const x2 = k2 % GRID_SIZE, y2 = (k2 / GRID_SIZE) | 0;
    const recency = (i - start + 1) / len;
    ctx.beginPath();
    ctx.moveTo(ox + (x1 + 0.5) * c, oy + (y1 + 0.5) * c);
    ctx.lineTo(ox + (x2 + 0.5) * c, oy + (y2 + 0.5) * c);
    ctx.strokeStyle = `rgba(140,180,255,${(0.15 + 0.85 * recency).toFixed(3)})`;
    ctx.lineWidth = 0.5 + 2 * recency;
    ctx.stroke();
  }
  if (len > 0) {
    const nk = discoveryHistory[discoveryHistory.length - 1];
    const nx = nk % GRID_SIZE, ny = (nk / GRID_SIZE) | 0;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fillRect(ox + nx * c, oy + ny * c, c, c);
  }
  return n;
}

function draw2dRate() {
  clearPixels();
  let n = 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const pi = key * 4;
    const age = currentIndex - discAtArr[key];
    if (age < RATE_WINDOW) {
      const t = 1 - age / RATE_WINDOW;
      const li = lutIndex(t);
      pixels[pi] = rateLUT[li]; pixels[pi + 1] = rateLUT[li + 1]; pixels[pi + 2] = rateLUT[li + 2];
    } else {
      pixels[pi] = 18; pixels[pi + 1] = 18; pixels[pi + 2] = 40;
    }
  }
  blitToMain();
  return n;
}

function draw2dLargest() {
  clearPixels();
  let n = 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const li = lutIndex(getT(count));
    const pi = key * 4;
    pixels[pi] = connDimLUT[li]; pixels[pi + 1] = connDimLUT[li + 1]; pixels[pi + 2] = connDimLUT[li + 2];
  }
  blitToMain();

  const c = cachedCell;
  // Replaced records: dimmer red, fading with time since they were beaten
  for (const old of pastLargest()) {
    const ox = old.key % GRID_SIZE, oy = (old.key / GRID_SIZE) | 0;
    const ocx = cachedOx + (ox + 0.5) * c, ocy = cachedOy + (oy + 0.5) * c;
    const orad = c * (1 + 1.2 * old.b);
    const og = ctx.createRadialGradient(ocx, ocy, 0, ocx, ocy, orad);
    og.addColorStop(0, `rgba(255,60,45,${(0.7 * old.b).toFixed(3)})`);
    og.addColorStop(1, "rgba(255,0,0,0)");
    ctx.fillStyle = og;
    ctx.fillRect(ocx - orad, ocy - orad, 2 * orad, 2 * orad);
    ctx.fillStyle = `rgba(255,59,47,${old.b.toFixed(3)})`;
    ctx.fillRect(cachedOx + ox * c, cachedOy + oy * c, c, c);
  }

  const rec = currentLargest();
  if (!rec) return n;
  const gx = rec.key % GRID_SIZE, gy = (rec.key / GRID_SIZE) | 0;
  const cx = cachedOx + (gx + 0.5) * c, cy = cachedOy + (gy + 0.5) * c;
  // Glow: bigger right after the record is set, then a steady pulse
  const age = currentIndex - rec.idx;
  const fresh = Math.max(0, 1 - age / (HIGHLIGHT_WINDOW * 4));
  const r = c * (2.2 + 4 * fresh) * largestPulse();
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  grad.addColorStop(0, "rgba(255,70,50,0.95)");
  grad.addColorStop(0.35, "rgba(255,40,30,0.4)");
  grad.addColorStop(1, "rgba(255,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  ctx.fillStyle = "#ff3b2f";
  ctx.fillRect(cachedOx + gx * c, cachedOy + gy * c, c, c);

  // Label: the gap pair and where it happened
  {
    // A cell is half its gap; the one gap of 1 sits in cell 1
    const g1 = rec.idx === 0 ? 1 : gx * 2, g2 = gy * 2;
    ctx.font = "12px monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = "#ff6a5a";
    ctx.fillText(`largest gap on grid: ${Math.max(g1, g2)}`, cachedOx + 6, cachedOy + 16);
    ctx.fillStyle = "#aaa";
    ctx.fillText(`pair (${g1}, ${g2}) after prime ${rec.prime.toLocaleString()}`, cachedOx + 6, cachedOy + 31);
  }
  return n;
}

function draw2dActivity() {
  clearPixels();
  let n = 0;
  for (let i = 0; i < discoveryHistory.length; i++) {
    const key = discoveryHistory[i];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    n++;
    const li = lutIndex(getT(count));
    let r = freqLUT[li], g = freqLUT[li + 1], b = freqLUT[li + 2];
    const elapsed = frameCount - actStartFrame[key];
    if (elapsed >= 0 && elapsed < FLASH_FRAMES) {
      const f = 1 - elapsed / FLASH_FRAMES;
      const ff = f * f;
      r = r + (255 - r) * ff;
      g = g + (240 - g) * ff;
      b = b + (180 - b) * ff;
    }
    const pi = key * 4;
    pixels[pi] = r; pixels[pi + 1] = g; pixels[pi + 2] = b;
  }
  blitToMain();
  return n;
}

// ─── Three.js 3D Heightmap ───────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0a1a);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
camera.position.set(GRID_SIZE * 0.8, GRID_SIZE * 1.2, GRID_SIZE * 1.4);
camera.lookAt(GRID_SIZE / 2, 0, GRID_SIZE / 2);

const renderer = new THREE.WebGLRenderer({ antialias: true });
threeContainer.appendChild(renderer.domElement);

const orbitControls = new THREE.OrbitControls(camera, renderer.domElement);
orbitControls.target.set(GRID_SIZE / 2, 0, GRID_SIZE / 2);
orbitControls.enableDamping = true;
orbitControls.dampingFactor = 0.08;

const ambient = new THREE.AmbientLight(0x404060, 0.6);
scene.add(ambient);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(GRID_SIZE, GRID_SIZE * 2, GRID_SIZE);
scene.add(dirLight);

const groundGeo = new THREE.PlaneGeometry(GRID_SIZE, GRID_SIZE);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x111128, side: THREE.DoubleSide });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.set(GRID_SIZE / 2, -0.01, GRID_SIZE / 2);
scene.add(ground);

// All bars are one InstancedMesh: one draw call instead of one per bar.
// Visible bars are packed into instance slots 0..count-1 each frame; each slot has a
// matrix (position + height), a color, and an emissive glow. Three.js has no
// per-instance emissive, so the material's shader is patched to add one.
const barGeo = new THREE.BoxGeometry(0.85, 1, 0.85);
const barEmissive = new THREE.InstancedBufferAttribute(new Float32Array(GRID_CELLS * 3), 3);
barEmissive.setUsage(THREE.DynamicDrawUsage);
barGeo.setAttribute("instanceEmissive", barEmissive);
const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
barMat.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec3 instanceEmissive;\nvarying vec3 vInstanceEmissive;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvInstanceEmissive = instanceEmissive;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vInstanceEmissive;")
    .replace("vec3 totalEmissiveRadiance = emissive;", "vec3 totalEmissiveRadiance = emissive + vInstanceEmissive;");
};
const barMesh = new THREE.InstancedMesh(barGeo, barMat, GRID_CELLS);
barMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
barMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(GRID_CELLS * 3), 3);
barMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
barMesh.count = 0;
barMesh.frustumCulled = false; // bounds would need recomputing as bars grow
scene.add(barMesh);
const barHeights = new Float32Array(GRID_CELLS); // per cell, for the connection line

// Red beam over the largest-gap bar ("Largest gap" overlay)
const largestBeam = new THREE.Mesh(
  new THREE.CylinderGeometry(0.3, 0.3, 1, 16, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
);
largestBeam.visible = false;
scene.add(largestBeam);
const _c = new THREE.Color();

function getBarColor(t) {
  _c.setHSL((240 - t * 240) / 360, 0.85, 0.25 + t * 0.35);
  return _c;
}

const RIPPLE_POOL_SIZE = 30;
const rippleRingGeo = new THREE.RingGeometry(0.4, 0.6, 32);
const ripplePool = [];
for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xbbddff, transparent: true, opacity: 0, side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(rippleRingGeo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  scene.add(mesh);
  ripplePool.push({ mesh, active: false, born: 0 });
}
let ripplePoolIdx = 0;
let lastDiscoveryLen = 0;

const CONN_MAX = CONNECTION_COUNT;
const connPositions = new Float32Array(CONN_MAX * 3);
const connColors = new Float32Array(CONN_MAX * 3);
const connGeo = new THREE.BufferGeometry();
connGeo.setAttribute("position", new THREE.BufferAttribute(connPositions, 3));
connGeo.setAttribute("color", new THREE.BufferAttribute(connColors, 3));
const connMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 });
const connLine = new THREE.Line(connGeo, connMat);
connLine.visible = false;
scene.add(connLine);

function updateBars() {
  cachedScaleMax = scaleCount(maxFreq);
  let shownCount = 0;

  const mats = barMesh.instanceMatrix.array;
  const cols = barMesh.instanceColor.array;
  const emis = barEmissive.array;

  let trailMap = null;
  let trailStart = 0;
  if (vizMode === "trail") {
    trailStart = Math.max(0, discoveryHistory.length - TRAIL_LENGTH);
    trailMap = new Map();
    for (let i = trailStart; i < discoveryHistory.length; i++) {
      trailMap.set(discoveryHistory[i], i);
    }
  }

  const largest = vizMode === "largest" ? currentLargest() : null;
  const pastLarge = vizMode === "largest" ? new Map(pastLargest().map(o => [o.key, o.b])) : null;
  largestBeam.visible = false;

  let slot = 0;
  for (let di = 0; di < discoveryHistory.length; di++) {
    const key = discoveryHistory[di];
    const count = freqArr[key];
    if (!passesFilter(count)) continue;
    const t = getT(count);
    let er = 0, eg = 0, eb = 0;

    switch (vizMode) {
      case "normal":
        getBarColor(t);
        break;

      case "flash": {
        getBarColor(t);
        const age = currentIndex - discAtArr[key];
        if (age < HIGHLIGHT_WINDOW) {
          const fade = 1 - age / HIGHLIGHT_WINDOW;
          er = 0.7 * fade; eg = 0.85 * fade; eb = fade;
        }
        break;
      }

      case "trail": {
        const idx = trailMap.get(key);
        if (idx === undefined) continue;
        const recency = (idx - trailStart + 1) / TRAIL_LENGTH;
        _c.setRGB(0.3 + 0.7 * recency, 0.4 + 0.6 * recency, 0.6 + 0.4 * recency);
        er = 0.1 * recency; eg = 0.15 * recency; eb = 0.2 * recency;
        break;
      }

      case "discovery": {
        const born = discAtArr[key];
        const dt = currentIndex > 0 ? born / currentIndex : 0;
        _c.setHSL((300 - dt * 120) / 360, 0.8, 0.25 + dt * 0.25);
        break;
      }

      case "ripples":
        getBarColor(t * 0.5);
        break;

      case "connections":
        getBarColor(t * 0.4);
        break;

      case "rate": {
        const age = currentIndex - discAtArr[key];
        if (age < RATE_WINDOW) {
          const recency = 1 - age / RATE_WINDOW;
          _c.setHSL((200 - recency * 80) / 360, 0.8, 0.2 + recency * 0.4);
          er = 0.1 * recency; eg = 0.15 * recency; eb = 0.25 * recency;
        } else {
          _c.setRGB(0.07, 0.07, 0.16);
        }
        break;
      }

      case "largest": {
        if (largest && key === largest.key) {
          const p = largestPulse();
          _c.setRGB(1, 0.15, 0.1);
          er = 0.9 * p; eg = 0.08 * p; eb = 0.05 * p;
        } else if (pastLarge.has(key)) {
          const b = pastLarge.get(key); // replaced record: dimmer, fading red
          _c.setRGB(0.25 + 0.6 * b, 0.07, 0.05);
          er = 0.6 * b; eg = 0.04 * b; eb = 0.03 * b;
        } else {
          getBarColor(t * 0.4);
        }
        break;
      }

      case "activity": {
        getBarColor(t);
        const elapsed = frameCount - actStartFrame[key];
        if (elapsed >= 0 && elapsed < FLASH_FRAMES) {
          const f = 1 - elapsed / FLASH_FRAMES;
          const ff = f * f;
          er = 0.9 * ff; eg = 0.85 * ff; eb = 0.5 * ff;
        }
        break;
      }
    }

    const height = Math.max(0.01, scaleCount(count) * unitHeight * 0.85);
    barHeights[key] = height;
    if (largest && key === largest.key) {
      // Beam from the bar's top up into the sky
      const beamH = 25;
      largestBeam.position.set(key % GRID_SIZE + 0.5, height + beamH / 2, ((key / GRID_SIZE) | 0) + 0.5);
      largestBeam.scale.set(largestPulse(), beamH, largestPulse());
      largestBeam.visible = true;
    }
    // Column-major matrix: scale y by height, translate to the cell's center
    const m = slot * 16;
    mats[m] = 1;      mats[m + 1] = 0;          mats[m + 2] = 0;  mats[m + 3] = 0;
    mats[m + 4] = 0;  mats[m + 5] = height;     mats[m + 6] = 0;  mats[m + 7] = 0;
    mats[m + 8] = 0;  mats[m + 9] = 0;          mats[m + 10] = 1; mats[m + 11] = 0;
    mats[m + 12] = key % GRID_SIZE + 0.5;
    mats[m + 13] = height / 2;
    mats[m + 14] = ((key / GRID_SIZE) | 0) + 0.5;
    mats[m + 15] = 1;
    const c3 = slot * 3;
    cols[c3] = _c.r; cols[c3 + 1] = _c.g; cols[c3 + 2] = _c.b;
    emis[c3] = er; emis[c3 + 1] = eg; emis[c3 + 2] = eb;
    slot++;
  }
  barMesh.count = slot;
  barMesh.instanceMatrix.needsUpdate = true;
  barMesh.instanceColor.needsUpdate = true;
  barEmissive.needsUpdate = true;
  shownCount = slot;

  // 3D ripple rings
  if (vizMode === "ripples") {
    while (lastDiscoveryLen < discoveryHistory.length) {
      const key = discoveryHistory[lastDiscoveryLen];
      const gx = key % GRID_SIZE;
      const gy = (key / GRID_SIZE) | 0;
      const rp = ripplePool[ripplePoolIdx % RIPPLE_POOL_SIZE];
      rp.active = true;
      rp.born = currentIndex;
      rp.mesh.position.set(gx + 0.5, 0.05, gy + 0.5);
      rp.mesh.scale.set(1, 1, 1);
      rp.mesh.material.opacity = 0.7;
      rp.mesh.visible = true;
      ripplePoolIdx++;
      lastDiscoveryLen++;
    }
    for (const rp of ripplePool) {
      if (!rp.active) continue;
      const age = currentIndex - rp.born;
      if (age >= RIPPLE_DURATION) {
        rp.active = false;
        rp.mesh.visible = false;
        continue;
      }
      const progress = age / RIPPLE_DURATION;
      const scale = 1 + progress * 16;
      rp.mesh.scale.set(scale, scale, scale);
      rp.mesh.material.opacity = 0.7 * (1 - progress);
    }
  } else {
    lastDiscoveryLen = discoveryHistory.length;
    for (const rp of ripplePool) {
      rp.active = false;
      rp.mesh.visible = false;
    }
  }

  // 3D connection line
  if (vizMode === "connections") {
    connLine.visible = true;
    const start = Math.max(0, discoveryHistory.length - CONN_MAX);
    const len = discoveryHistory.length - start;
    for (let i = 0; i < CONN_MAX; i++) {
      if (i < len) {
        const key = discoveryHistory[start + i];
        const gx = key % GRID_SIZE;
        const gy = (key / GRID_SIZE) | 0;
        const py = barHeights[key] > 0 ? barHeights[key] : 0.5;
        connPositions[i * 3] = gx + 0.5;
        connPositions[i * 3 + 1] = py;
        connPositions[i * 3 + 2] = gy + 0.5;
        const recency = (i + 1) / len;
        connColors[i * 3] = 0.4 * recency;
        connColors[i * 3 + 1] = 0.6 * recency;
        connColors[i * 3 + 2] = 0.9 * recency;
      } else {
        connPositions[i * 3] = 0;
        connPositions[i * 3 + 1] = -10;
        connPositions[i * 3 + 2] = 0;
      }
    }
    connGeo.setDrawRange(0, len);
    connGeo.attributes.position.needsUpdate = true;
    connGeo.attributes.color.needsUpdate = true;
  } else {
    connLine.visible = false;
  }

  lastShownCount = shownCount;
}

function onWindowResize() {
  const rect = threeContainer.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  renderer.setSize(rect.width, rect.height);
}

window.addEventListener("resize", () => {
  resizeCanvas();
  onWindowResize();
  if (currentModeObj && currentModeObj.resize) currentModeObj.resize(cachedW, cachedH);
});

// ─── Startup ────────────────────────────────────────────────
loadState();
refreshViews();
onWindowResize();
saveTimer = setInterval(saveState, 5000);

// ─── Main Loop ───────────────────────────────────────────────
let frameCount = 0;
let lastShownCount = 0;
let limitReached = false;

function loop(now) {
  now = now || performance.now();
  const frameMs = lastFrameTime ? Math.min(now - lastFrameTime, 100) : 0;
  lastFrameTime = now;

  // The live run goes on flat out, replay or not (or rebuilds a saved run first)
  if (restoreTarget > 0) restoreStep();
  else tickLive();
  limitReached = engine.limit_reached();
  if (replayActive) advanceReplay(frameMs);
  refreshViews();

  // Bridge activity flash and the discovery log from the run on screen
  const updLen = shown.updated_keys_len();
  if (updLen > 0) {
    const buf = wasmModule.memory.buffer;
    const updKeys = new Uint32Array(buf, shown.updated_keys_ptr(), updLen);
    for (let i = 0; i < updLen; i++) {
      const key = updKeys[i];
      if (frameCount - actStartFrame[key] >= FLASH_COOLDOWN) {
        actStartFrame[key] = frameCount;
      }
    }
  }
  const newDiscLen = shown.new_disc_len();
  if (newDiscLen > 0) {
    const buf = wasmModule.memory.buffer;
    const ndKeys = new Uint32Array(buf, shown.new_disc_keys_ptr(), newDiscLen);
    const ndIdxs = new Float64Array(buf, shown.new_disc_idxs_ptr(), newDiscLen);
    const ndIntervals = new Float64Array(buf, shown.new_disc_intervals_ptr(), newDiscLen);
    for (let i = 0; i < newDiscLen; i++) {
      const key = ndKeys[i];
      const primeIdx = ndIdxs[i];
      const interval = ndIntervals[i];
      discoveryLog.push({ key, primeIdx, interval });
      if (discoveryLog.length > DISCOVERY_LOG_MAX) discoveryLog.shift();
      lastDiscoveryIdx = primeIdx;
      appendLogEntry(key, primeIdx, interval);
    }
  }

  updateLargestRecords();

  // Update info every 5 frames
  frameCount++;
  if (frameCount % 5 === 0) {
    infoIndex.textContent = currentIndex.toLocaleString();
    infoPrime.textContent = replayActive
      ? `${primes.run.prime.toLocaleString()}  (replay; the live run is at gap ${engine.current_index().toLocaleString()})`
      : restoreTarget > 0
      ? `restoring saved run (${restorePercent()}%)`
      : limitReached
      ? "done (all primes < 2⁴⁸)"
      : primes.run.prime.toLocaleString();
    infoPairs.textContent = uniquePairs.toLocaleString();
    infoShown.textContent = lastShownCount.toLocaleString();
    if (discoveryLog.length >= 2) {
      const last10 = discoveryLog.slice(-10);
      let sum = 0;
      for (const entry of last10) sum += entry.interval;
      const avg = Math.round(sum / last10.length);
      infoDiscRate.textContent = "1 per " + avg.toLocaleString();
    } else {
      infoDiscRate.textContent = "\u2014";
    }
  }

  if (currentMode === "gap-grid") {
    if (activeView === "2d") {
      drawHeatmap();
    } else {
      updateBars();
      orbitControls.update();
      renderer.render(scene, camera);
    }
  } else if (currentModeObj) {
    currentModeObj.update(primes, currentIndex);
    currentModeObj.draw(ctx, cachedW, cachedH);
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
