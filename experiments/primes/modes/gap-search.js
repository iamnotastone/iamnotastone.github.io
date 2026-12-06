// Gap Search — the "Prime Gap Search" pen, as a mode
//
// Every bar is one gap between neighbouring primes, as tall as the gap is wide.
// Bars sweep from left to right; at the right edge the sweep starts again over a
// dimmed copy of the one before. Twin primes get a cyan edge. A gap wider than
// any before it is drawn in red and held on screen for a moment.
//
// It draws the run on screen, live or replay, from the engine's newest gaps and
// running totals. The app's Speed control sets the pace: the live run moves flat
// out, so the bars are the Speed's worth of its newest gaps each second (Max: a
// screenful a frame); a replay moves at the Speed, so every gap it takes is a bar.
// The records, first appearances and counts are the engine's, for the whole run.
//
// Views:
//   Search              the plot
//   First largest gaps  the records alone, as labelled bars
//   All gap sizes       every size up to the record: bright red if it was the
//                       widest gap when found, darker red if it first turned up
//                       after a wider one, grey if it has not turned up yet
//   All gaps, with counts  the same list, each label also saying how many times
//                       that size has happened (bars still show the gap size)
(function() {
  const U = window.PrimeUtil;

  const BAR_PITCH = 2;        // px from one bar to the next
  const DEPTH = 50;           // px each slab recedes behind its bar
  const LINE_WIDTH = 1.6;
  const MIN_BAR = 3;          // px, so a gap of 2 can still be seen once records set the scale
  const FULL_SCALE_GAP = 110; // the gap that fills the plot, until records outgrow it
  const HEADROOM = 1.1;       // ...after which the record gets this much room
  const MAX_BARS = 4096;
  const TOP = 30;             // px above the plot, for the readout line
  const HOLD_MS = { min: 150, max: 900 }; // how long a record stays on show

  // With log heights every doubling of a gap adds the same height. Ten doublings
  // reach 1024; the widest gap this app can meet (below 2^48) is 906.
  const LOG_DOUBLINGS = 10;
  const LOG_MARKS = [2, 8, 32, 128, 512];
  const LOG_TIP = 10;         // px of white at the top of a bar drawn with log heights

  const SIZE_SLOTS = 1024;    // gap sizes are looked up by half their size, as in the engine
  const ROW_H = 16;           // px per row in the list views

  const COLOR = {
    edge: "rgb(70,255,100)",
    face: "rgb(30,90,30)",
    top: "rgb(255,255,255)",
    stem: "rgb(38,120,50)",
    twin: "rgb(0,255,255)",
    recordEdge: "rgb(255,0,0)",
    recordFace: "rgb(100,0,0)",
    laterEdge: "rgb(150,0,0)",
    laterFace: "rgb(52,0,0)",
    missingEdge: "#6a6f6b",
    missingFace: "#262926",
    veil: "rgba(10,10,26,0.8)", // U.BG at 80%
  };

  const PLAIN = 0, TWIN = 1, RECORD = 2;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const newSweep = () => ({ gap: new Uint16Array(MAX_BARS), kind: new Uint8Array(MAX_BARS), length: 0 });

  const mode = {
    label: "Gap Search",
    controls: [
      { type: "select", id: "search-view", label: "View", default: "plot", options: [
        { value: "plot", label: "Search" },
        { value: "records", label: "First largest gaps" },
        { value: "sizes", label: "All gap sizes" },
        { value: "freq", label: "All gaps, with counts" },
      ] },
      { type: "select", id: "search-height", label: "Height", default: "linear", options: [
        { value: "linear", label: "In proportion" },
        { value: "log", label: "Log" },
      ] },
    ],

    init(ctx, canvas, primes) {
      this._canvas = canvas;
      this._view = "plot";
      this._log = false;

      // The plot is drawn bar by bar onto its own canvas and copied across each frame
      this._off = document.createElement("canvas");
      this._g = this._off.getContext("2d", { alpha: false });
      this._w = 0;
      this._h = 0;
      this._barRoom = 1;
      this._slots = 1;
      this._unit = 1;
      this._sweep = newSweep();
      this._before = newSweep();

      // The run, as the engine counts it
      this._records = [];                             // { gap, p }, in the order found
      this._maxGap = 0;
      this._twins = 0;
      this._firstAt = new Float64Array(SIZE_SLOTS);   // the prime each size first follows; 0 if not met
      this._wasRecord = new Uint8Array(SIZE_SLOTS);
      this._counts = new Float64Array(SIZE_SLOTS);    // how many gaps of each size, by half the gap
      this._readout = null;                           // { gap, start } of the newest bar
      this._seenRecords = -1;                         // records already shown (-1: not looked yet)
      this._live = true;

      // Pacing
      this._owed = 0;                                 // bars due but not yet drawn
      this._holdUntil = 0;
      this._searchingSince = performance.now();
      this._lastTime = 0;

      // The list views scroll with the wheel or a drag
      this._scroll = 0;
      this._maxScroll = 0;
      this._dragY = null;
      this._onWheel = (e) => {
        if (this._view === "plot" || this._maxScroll === 0) return;
        e.preventDefault();
        this._scroll = clamp(this._scroll + e.deltaY, 0, this._maxScroll);
      };
      this._onDown = (e) => { if (this._view !== "plot") this._dragY = e.clientY; };
      this._onMove = (e) => {
        if (this._dragY === null) return;
        this._scroll = clamp(this._scroll + this._dragY - e.clientY, 0, this._maxScroll);
        this._dragY = e.clientY;
      };
      this._onUp = () => { this._dragY = null; };
      canvas.addEventListener("wheel", this._onWheel, { passive: false });
      canvas.addEventListener("pointerdown", this._onDown);
      canvas.addEventListener("pointermove", this._onMove);
      canvas.addEventListener("pointerup", this._onUp);
      canvas.addEventListener("pointerleave", this._onUp);
      this._touchAction = canvas.style.touchAction;
      canvas.style.touchAction = "none";
    },

    onControl(id, value) {
      if (id === "search-view") { this._view = value; this._scroll = 0; }
      if (id === "search-height") {
        this._log = value === "log";
        this._rescale();
        this._redraw();
      }
    },

    // ── The search ────────────────────────────────────────────

    update(primes) {
      const run = primes.run;
      const now = performance.now();
      const elapsedMs = this._lastTime ? Math.min(now - this._lastTime, 100) : 0;
      this._lastTime = now;
      this._live = run.live;

      // The lists are the engine's totals for the whole run
      if (this._seenRecords < 0) this._seenRecords = run.records.length; // found before the view opened: not news
      if (this._records !== run.records) {
        this._records = run.records;
        this._wasRecord = new Uint8Array(SIZE_SLOTS);
        for (const r of run.records) this._wasRecord[r.gap >> 1] = 1;
      }
      this._firstAt = run.firstAt;
      this._counts = run.gapCounts;
      this._twins = run.twins;
      if (run.maxGap !== this._maxGap) {
        this._maxGap = run.maxGap;
        if (this._rescale()) this._redraw();
      }
      if (now < this._holdUntil) return;

      // Bars. A replay moves at the Speed, so each gap it took this frame is a bar.
      // The live run moves flat out, so it gives the Speed's worth of its newest gaps.
      const slots = this._slots;
      let bars = run.recentCount;
      if (run.live) {
        this._owed = Math.min(this._owed + (run.speed === Infinity ? slots : (run.speed * elapsedMs) / 1000), slots);
        bars = Math.min(Math.floor(this._owed), run.recentCount);
        this._owed -= bars;
      }
      bars = Math.min(bars, slots);
      const record = run.records.length > this._seenRecords ? run.records[run.records.length - 1] : null;
      if (bars < 1 && !record) return;

      if (bars >= slots) this._startSweep();
      for (let k = run.recentCount - bars; k < run.recentCount; k++) {
        this._addBar(run.recent[k], run.recent[k] === 2 ? TWIN : PLAIN);
      }
      if (bars > 0) {
        const gap = run.recent[run.recentCount - 1];
        this._readout = { gap, start: run.prime - gap };
      }
      if (record) {
        // A record turned up among this frame's gaps: give it its red bar and its moment,
        // held briefly if it came quickly, longer if it took a while to find
        this._seenRecords = run.records.length;
        this._addBar(record.gap, RECORD);
        this._readout = { gap: record.gap, start: record.p };
        const hold = clamp(now - this._searchingSince, HOLD_MS.min, HOLD_MS.max);
        this._holdUntil = now + hold;
        this._searchingSince = this._holdUntil;
      }
    },

    // ── The plot ──────────────────────────────────────────────
    // Drawn the way the pen drew it, bars growing along x and following one another
    // down y, on a canvas turned a quarter turn so they stand on a floor.

    _fit(w, h) {
      const dpr = window.devicePixelRatio || 1;
      const plotH = Math.max(1, h - TOP);
      this._w = w;
      this._h = h;
      this._off.width = Math.max(1, Math.round(w * dpr));
      this._off.height = Math.max(1, Math.round(plotH * dpr));
      this._g.setTransform(0, -dpr, dpr, 0, 0, plotH * dpr);
      this._barRoom = plotH;
      this._slots = clamp(Math.floor(w / BAR_PITCH), 1, MAX_BARS);
      this._rescale();
      this._redraw();
    },

    /** Keeps the widest gap on the plot. True if the scale changed. */
    _rescale() {
      const room = Math.max(1, this._barRoom - DEPTH - LINE_WIDTH);
      const next = this._log ? room / LOG_DOUBLINGS : room / Math.max(FULL_SCALE_GAP, this._maxGap * HEADROOM);
      const changed = next !== this._unit;
      this._unit = next;
      return changed;
    },

    _barLength(gap) {
      return Math.max((this._log ? Math.log2(gap) : gap) * this._unit, MIN_BAR);
    },

    _slab(x, y, edge, face) {
      const g = this._g;
      g.strokeStyle = edge;
      g.fillStyle = face;
      g.beginPath();
      g.moveTo(DEPTH, y + DEPTH);
      g.lineTo(x + DEPTH, y + DEPTH);
      g.lineTo(x, y);
      g.lineTo(0, y);
      g.stroke();
      g.fill();
      this._line(x, y, 0, edge);
    },

    _line(x, y, from, color) {
      const g = this._g;
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(from, y);
      g.stroke();
    },

    _drawBar(slot, gap, kind) {
      const x = this._barLength(gap);
      const y = slot * BAR_PITCH + 1;
      this._g.lineWidth = LINE_WIDTH;
      this._slab(x, y, COLOR.edge, COLOR.face);
      if (kind === TWIN) {
        this._line(x, y, 0, COLOR.twin);
      } else if (this._log && x > LOG_TIP) {
        // Log heights make most bars tall, and packed white bars would be a blank wall
        this._line(x, y, 0, COLOR.stem);
        this._line(x, y, x - LOG_TIP, COLOR.top);
      } else {
        this._line(x, y, 0, COLOR.top);
      }
      if (kind === RECORD) this._slab(x, y, COLOR.recordEdge, COLOR.recordFace);
    },

    _fill(color) {
      this._g.fillStyle = color;
      this._g.fillRect(0, 0, this._barRoom, this._w);
    },

    _redraw() {
      this._fill(U.BG);
      const ghosts = Math.min(this._before.length, this._slots);
      for (let s = 0; s < ghosts; s++) this._drawBar(s, this._before.gap[s], this._before.kind[s]);
      if (ghosts > 0) this._fill(COLOR.veil);
      const shown = Math.min(this._sweep.length, this._slots);
      for (let s = 0; s < shown; s++) this._drawBar(s, this._sweep.gap[s], this._sweep.kind[s]);
    },

    /** Starts a new sweep from the left, leaving the last one dimmed behind it. */
    _startSweep() {
      if (this._sweep.length === 0) return;
      const spent = this._sweep;
      this._sweep = this._before;
      this._before = spent;
      this._sweep.length = 0;
      this._fill(COLOR.veil);
    },

    _addBar(gap, kind) {
      if (this._sweep.length >= this._slots) this._startSweep();
      const slot = this._sweep.length++;
      this._sweep.gap[slot] = gap;
      this._sweep.kind[slot] = kind;
      this._drawBar(slot, gap, kind);
    },

    // ── Drawing ───────────────────────────────────────────────

    draw(ctx, w, h) {
      if (w !== this._w || h !== this._h) this._fit(w, h);
      U.clear(ctx, w, h);
      if (this._view === "plot") this._drawPlot(ctx, w, h);
      else this._drawList(ctx, w, h);
      this._drawReadout(ctx, w);
    },

    _drawPlot(ctx, w, h) {
      ctx.drawImage(this._off, 0, TOP, w, h - TOP);
      if (!this._log) return;
      // Log heights are not in proportion, so they get marks to read them by
      ctx.font = "10px monospace";
      ctx.textAlign = "left";
      ctx.lineWidth = 1;
      for (const gap of LOG_MARKS) {
        const y = Math.round(h - this._barLength(gap)) + 0.5;
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(10,10,26,0.75)";
        ctx.fillRect(0, y - 12, 8 + String(gap).length * 6, 11);
        ctx.fillStyle = "#ddd";
        ctx.fillText(String(gap), 4, y - 3);
      }
    },

    _drawReadout(ctx, w) {
      ctx.textAlign = "left";
      ctx.font = "13px monospace";
      ctx.fillStyle = "#ddd";
      const r = this._readout;
      ctx.fillText(r ? `(${(r.start + r.gap).toLocaleString()} − ${r.start.toLocaleString()}) = ${r.gap}` : "current prime − previous prime = gap", 10, 19);

      const notes = [`${this._records.length} records, widest ${this._maxGap}`];
      if (!this._live) notes.push("replay");
      ctx.textAlign = "right";
      ctx.font = "10px monospace";
      ctx.fillStyle = "#888";
      if (w > 520) ctx.fillText(notes.join("   "), w - 10, 18);
    },

    /** The list views: one labelled bar per gap, smallest first, in a single column
     *  that scrolls when it outgrows the view. */
    _drawList(ctx, w, h) {
      const withCounts = this._view === "freq";
      const everySize = this._view === "sizes" || withCounts;
      const rows = []; // { gap, at, kind }: kind 0 record, 1 found later, 2 not yet found
      if (everySize) {
        for (let gap = 1; gap <= this._maxGap; gap = gap === 1 ? 2 : gap + 2) {
          const at = this._firstAt[gap >> 1];
          rows.push({ gap, at, count: this._counts[gap >> 1], kind: at === 0 ? 2 : this._wasRecord[gap >> 1] ? 0 : 1 });
        }
      } else {
        for (const r of this._records) rows.push({ gap: r.gap, at: r.p, kind: 0 });
      }

      // Key
      const tones = [
        { edge: COLOR.recordEdge, face: COLOR.recordFace, ink: "#e2c9c9", text: "Widest gap so far when it was found" },
        { edge: COLOR.laterEdge, face: COLOR.laterFace, ink: "#b9a3a3", text: "First seen after a wider gap" },
        { edge: COLOR.missingEdge, face: COLOR.missingFace, ink: "#8d938e", text: "Not yet found" },
      ];
      ctx.font = "10px monospace";
      ctx.textAlign = "left";
      ctx.lineWidth = 1;
      let kx = 10;
      const keyY = TOP + 4;
      for (const tone of everySize ? tones : tones.slice(0, 1)) {
        ctx.fillStyle = tone.face;
        ctx.fillRect(kx, keyY, 9, 9);
        ctx.strokeStyle = tone.edge;
        ctx.strokeRect(kx + 0.5, keyY + 0.5, 9, 9);
        ctx.fillStyle = "#888";
        ctx.fillText(tone.text, kx + 15, keyY + 9);
        kx += 15 + ctx.measureText(tone.text).width + 18;
      }
      if (rows.length === 0) return;

      // One column, top to bottom, with a scroll if it does not fit
      const top = TOP + 22;
      const room = Math.max(ROW_H, h - top - 6);
      const columnW = Math.min(w, 640);
      const listH = rows.length * ROW_H;
      this._maxScroll = Math.max(0, listH - room);
      this._scroll = clamp(this._scroll, 0, this._maxScroll);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, w, room);
      ctx.clip();
      ctx.font = "11px monospace";
      const full = columnW - 16; // px a bar of the widest size takes
      for (let k = 0; k < rows.length; k++) {
        const row = rows[k];
        const y = top + k * ROW_H - this._scroll;
        if (y < top - ROW_H || y > top + room) continue;
        const x = 8;
        const tone = tones[row.kind];
        const share = this._log ? Math.log2(row.gap) / LOG_DOUBLINGS : row.gap / this._maxGap;
        const length = Math.max(3, share * full);
        ctx.fillStyle = tone.face;
        ctx.fillRect(x, y, length, ROW_H);
        ctx.strokeStyle = tone.edge;
        ctx.strokeRect(x + 0.5, y + 0.5, length - 1, ROW_H);
        ctx.fillStyle = row.kind === 0 ? "#fff" : tone.ink;
        ctx.fillText(String(row.gap).padStart(3), x + 5, y + 12);
        ctx.fillStyle = tone.ink;
        const label = row.kind === 2 ? "not yet found" : `after ${row.at.toLocaleString()}`;
        ctx.fillText(withCounts && row.kind !== 2 ? `${label} (${row.count.toLocaleString()}×)` : label, x + 31, y + 12);
      }
      ctx.restore();

      if (this._maxScroll > 0) {
        // A thin bar at the right shows how far down the list is
        const track = room - 4;
        const thumb = Math.max(20, track * room / listH);
        ctx.fillStyle = "rgba(255,255,255,0.25)";
        ctx.fillRect(w - 5, top + 2 + (track - thumb) * this._scroll / this._maxScroll, 3, thumb);
      }
    },

    resize(w, h) {},

    cleanup() {
      const canvas = this._canvas;
      if (canvas) {
        canvas.removeEventListener("wheel", this._onWheel);
        canvas.removeEventListener("pointerdown", this._onDown);
        canvas.removeEventListener("pointermove", this._onMove);
        canvas.removeEventListener("pointerup", this._onUp);
        canvas.removeEventListener("pointerleave", this._onUp);
        canvas.style.touchAction = this._touchAction;
      }
      this._off = null;
      this._g = null;
      this._sweep = null;
      this._before = null;
      this._records = [];
      this._firstAt = null;
      this._wasRecord = null;
      this._counts = null;
    }
  };

  window.PRIME_MODES["gap-search"] = mode;
})();
