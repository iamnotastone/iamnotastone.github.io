// Gap Zigzag — the gaps as a mountain line, one up, the next down.
//
// The line runs left to right. Each gap is a 45° diagonal whose length along x
// (and along y) is half the gap: a gap of 2 climbs one unit, a gap of 6 three.
// Gaps take turns: one climbs, the next descends. So the line's height is a
// running total of (this gap − next gap) / 2, a random walk that wanders but
// keeps coming back, while twins make tiny teeth and big gaps tall spikes.
//
// It draws the run on screen with the app's Speed, like Gap Search: the live run
// moves flat out, so the line takes the Speed's worth of its newest gaps each
// second (Max: every gap the engine hands over); a replay moves at the Speed, so
// every gap it takes is drawn. The view scrolls to keep the newest point in sight.
(function() {
  const U = window.PrimeUtil;
  const MAX_POINTS = 1 << 20;   // points kept for drawing: about a million gaps, enough to zoom far out
  const MASK = MAX_POINTS - 1;
  const ENVELOPE_BELOW = 1;     // under this many px per unit, draw each pixel column's low-to-high span
  const HEAD_AT = 0.88;         // newest point sits this far across the view
  const TOP = 30;               // px above the plot, for the readout line
  const FOLLOW = 0.08;          // how quickly the view's height follows the line

  const COLOR = {
    up: "rgb(70,255,100)",
    down: "rgb(60,170,255)",
    twin: "rgb(0,255,255)",
    record: "rgb(255,60,60)",
    zero: "rgba(255,255,255,0.18)",
  };

  const mode = {
    label: "Gap Zigzag",
    controls: [
      { type: "select", id: "zz-zoom", label: "Zoom", default: "3", options: [
        { value: "12", label: "12 px per unit" },
        { value: "6", label: "6 px" },
        { value: "3", label: "3 px" },
        { value: "1", label: "1 px" },
        { value: "0.5", label: "1 px per 2 units" },
        { value: "0.1", label: "1 px per 10" },
        { value: "0.02", label: "1 px per 50" },
        { value: "0.01", label: "1 px per 100" },
        { value: "0.002", label: "1 px per 500" },
        { value: "0.001", label: "1 px per 1,000" },
        { value: "0.0001", label: "1 px per 10,000" },
        { value: "fit", label: "Fit all kept gaps" },
        { value: "whole", label: "Whole run, first gap to latest" },
      ] },
      { type: "select", id: "zz-stretch", label: "Height", default: "1", options: [
        { value: "1", label: "Same as width" },
        { value: "2", label: "Stretch ×2" },
        { value: "5", label: "×5" },
        { value: "10", label: "×10" },
        { value: "30", label: "×30" },
        { value: "100", label: "×100" },
        { value: "300", label: "×300" },
        { value: "fill", label: "Fill the view" },
      ] },
      { type: "select", id: "zz-color", label: "Color", default: "dir", options: [
        { value: "dir", label: "Up / down" },
        { value: "size", label: "By gap size" },
      ] },
    ],

    init() {
      this._zoom = 3;
      this._colorBy = "dir";
      this._stretch = 1;
      this._fillScale = 0;                       // the smoothed height scale when filling the view
      // Points of the line, in units (half-gaps), in a ring
      this._x = new Float64Array(MAX_POINTS);
      this._y = new Float64Array(MAX_POINTS);
      this._gap = new Uint16Array(MAX_POINTS);   // the gap that ends at this point
      this._rec = new Uint8Array(MAX_POINTS);    // 1 if that gap was a record
      this._head = 0;                            // ring slot of the newest point
      this._count = 1;                           // points in the ring (the start counts)
      this._up = true;                           // the next gap climbs
      this._viewY = 0;
      this._owed = 0;
      this._lastTime = 0;
      this._seenRecords = -1;
      this._readout = null;
      this._live = true;
      this._drawn = 0;                           // gaps drawn so far
    },

    onControl(id, value) {
      if (id === "zz-zoom") this._zoom = value === "fit" || value === "whole" ? value : Number(value);
      if (id === "zz-color") this._colorBy = value;
      if (id === "zz-stretch") this._stretch = value === "fill" ? "fill" : Number(value);
    },

    /** Extend the line by one gap. */
    _push(gap, record) {
      const half = gap / 2;
      const x = this._x[this._head] + half;
      const y = this._y[this._head] + (this._up ? half : -half);
      this._up = !this._up;
      this._head = (this._head + 1) & MASK;
      this._x[this._head] = x;
      this._y[this._head] = y;
      this._gap[this._head] = gap;
      this._rec[this._head] = record ? 1 : 0;
      this._count = Math.min(this._count + 1, MAX_POINTS);
      this._drawn++;
    },

    update(primes) {
      const run = primes.run;
      this._run = run;
      const now = performance.now();
      const elapsedMs = this._lastTime ? Math.min(now - this._lastTime, 100) : 0;
      this._lastTime = now;
      this._live = run.live;
      if (this._seenRecords < 0) this._seenRecords = run.records.length; // found before the view opened: not news

      // A replay moves at the Speed, so each gap it took this frame is drawn. The live
      // run moves flat out, so it gives the Speed's worth of its newest gaps.
      let n = run.recentCount;
      if (run.live && run.speed !== Infinity) {
        this._owed = Math.min(this._owed + (run.speed * elapsedMs) / 1000, run.recentCount + 1);
        n = Math.min(Math.floor(this._owed), run.recentCount);
        this._owed -= n;
      }
      for (let k = run.recentCount - n; k < run.recentCount; k++) this._push(run.recent[k], false);
      if (n > 0) {
        const gap = run.recent[run.recentCount - 1];
        this._readout = { gap, start: run.prime - gap, up: !this._up };
      }

      // A record among this frame's gaps gets its own red stroke, drawn or skipped
      if (run.records.length > this._seenRecords) {
        this._seenRecords = run.records.length;
        const r = run.records[run.records.length - 1];
        this._push(r.gap, true);
        this._readout = { gap: r.gap, start: r.p, up: !this._up, record: true };
      }
    },

    _strokeColor(gap, record, up) {
      if (record) return COLOR.record;
      if (gap === 2) return COLOR.twin;
      if (this._colorBy === "size") {
        const t = Math.min(1, Math.log2(gap) / 8); // 2 → blue … 256 → red
        return `hsl(${220 - 220 * t}, 85%, ${55 + 10 * t}%)`;
      }
      return up ? COLOR.up : COLOR.down;
    },

    /** Zoomed far out, many gaps share a pixel column: gather each column's lowest
     *  and highest height (in units), in one pass over the points on screen. Returns
     *  the height range of the whole screen. */
    _buildEnvelope(cols, first, headAt, headX, z) {
      if (!this._lo || this._lo.length < cols) {
        this._lo = new Float64Array(cols);
        this._hi = new Float64Array(cols);
        this._big = new Uint16Array(cols);   // the largest gap in the column
      }
      const lo = this._lo, hi = this._hi, big = this._big;
      lo.fill(Infinity, 0, cols);
      hi.fill(-Infinity, 0, cols);
      big.fill(0, 0, cols);
      const records = this._envRecords = [];
      const X = this._x, Y = this._y, G = this._gap, R = this._rec;
      const x0 = headAt - headX * z;               // screen x = x0 + x * z
      let ya = Y[(this._head - first) & MASK];
      for (let k = first - 1; k >= 0; k--) {
        const b = (this._head - k) & MASK;
        const yb = Y[b];
        const c = (x0 + X[b] * z) | 0;
        if (c >= 0 && c < cols) {
          // Both ends of the stroke into point b, so neighbouring columns join up
          if (ya < lo[c]) lo[c] = ya;
          if (yb < lo[c]) lo[c] = yb;
          if (ya > hi[c]) hi[c] = ya;
          if (yb > hi[c]) hi[c] = yb;
          const g = G[b];
          if (g > big[c]) big[c] = g;
          if (R[b]) records.push({ c, y: ya > yb ? ya : yb, gap: g });
        }
        ya = yb;
      }
      let minY = Infinity, maxY = -Infinity;
      for (let c = 0; c < cols; c++) {
        if (lo[c] < minY) minY = lo[c];
        if (hi[c] > maxY) maxY = hi[c];
      }
      return [minY, maxY];
    },

    /** Paint the columns gathered by _buildEnvelope, each one vertical stroke from
     *  its lowest point to its highest, like an audio waveform. */
    _paintEnvelope(ctx, cols, sy) {
      const lo = this._lo, hi = this._hi, big = this._big;
      ctx.lineCap = "butt";
      ctx.lineWidth = 1;
      if (this._colorBy === "size") {
        for (let c = 0; c < cols; c++) {
          if (lo[c] === Infinity) continue;
          ctx.strokeStyle = this._strokeColor(big[c], false, true);
          ctx.beginPath();
          ctx.moveTo(c + 0.5, sy(hi[c]) - 0.5);
          ctx.lineTo(c + 0.5, sy(lo[c]) + 0.5);
          ctx.stroke();
        }
      } else {
        // Up and down blur together out here: one colour, in a single path
        ctx.strokeStyle = "rgb(90,215,190)";
        ctx.beginPath();
        for (let c = 0; c < cols; c++) {
          if (lo[c] === Infinity) continue;
          ctx.moveTo(c + 0.5, sy(hi[c]) - 0.5);
          ctx.lineTo(c + 0.5, sy(lo[c]) + 0.5);
        }
        ctx.stroke();
      }
      // Records: a red tick above the line, labelled
      ctx.fillStyle = ctx.strokeStyle = COLOR.record;
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "center";
      for (const r of this._envRecords) {
        const y = sy(r.y);
        ctx.beginPath();
        ctx.moveTo(r.c + 0.5, y - 2);
        ctx.lineTo(r.c + 0.5, y - 10);
        ctx.stroke();
        ctx.fillText(`record ${r.gap}`, r.c, y - 14);
      }
    },

    /** The whole run on one screen, from the engine's summary: it walks every gap
     *  from 2 onward, with gap 0 climbing, gap 1 falling and so on, and keeps each
     *  slice's lowest and highest height. Across is linear in p. */
    _drawWhole(ctx, w, h) {
      const run = this._run;
      if (!run || !run.stats) return;
      const S = run.layout, st = run.stats;
      const span = st[S.zzSpan], N = S.ZZ_BUCKETS;
      const along = run.prime - 2;                  // twice the distance across so far
      const used = Math.min(N, Math.floor(along / span) + 1);
      const left = 12, right = w - 16, bottom = h - 26;
      const plotW = right - left, plotH = bottom - TOP;
      const zx = along > 0 ? plotW / (along / 2) : 1; // px per unit across
      const cols = Math.ceil(plotW) + 1;

      // Slices into pixel columns
      if (!this._lo || this._lo.length < cols) {
        this._lo = new Float64Array(cols);
        this._hi = new Float64Array(cols);
        this._big = new Uint16Array(cols);
      }
      const lo = this._lo, hi = this._hi, big = this._big;
      lo.fill(Infinity, 0, cols);
      hi.fill(-Infinity, 0, cols);
      big.fill(0, 0, cols);
      const hNow = st[S.zzH];
      let minY = Math.min(0, hNow), maxY = Math.max(0, hNow);
      for (let b = 0; b < used; b++) {
        const g = st[S.zzBig + b];
        if (g === 0) continue;
        const c = Math.min(cols - 1, Math.floor(((b * span) / 2) * zx));
        const l = st[S.zzLo + b], u = st[S.zzHi + b];
        if (l < lo[c]) lo[c] = l;
        if (u > hi[c]) hi[c] = u;
        if (g > big[c]) big[c] = g;
        if (l < minY) minY = l;
        if (u > maxY) maxY = u;
      }

      // Heights: the width's scale, stretched; or fill the view
      const zy = this._stretch === "fill" || maxY === minY
        ? (0.85 * plotH) / Math.max(1e-9, maxY - minY)
        : zx * this._stretch;
      const mid = (minY + maxY) / 2;
      const sy = (y) => TOP + plotH / 2 - (y - mid) * zy;

      // Where the line started (height 0)
      const y0 = sy(0);
      if (y0 > TOP && y0 < bottom) {
        ctx.strokeStyle = COLOR.zero;
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(left, y0); ctx.lineTo(right, y0); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#666";
        ctx.font = "10px monospace";
        ctx.textAlign = "left";
        ctx.fillText("starting height", left + 4, y0 - 4);
      }

      ctx.save();
      ctx.beginPath(); ctx.rect(0, TOP, w, plotH); ctx.clip();
      ctx.translate(left, 0);
      this._envRecords = [];
      this._paintEnvelope(ctx, cols, sy);
      // Records: a red tick at each, labelled where there's room
      ctx.fillStyle = ctx.strokeStyle = COLOR.record;
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "center";
      let lastLabel = -Infinity;
      for (const r of run.records) {
        const c = Math.min(cols - 1, Math.floor(((r.p + r.gap - 2) / 2) * zx));
        if (hi[c] === -Infinity) continue;
        const y = sy(hi[c]);
        ctx.beginPath(); ctx.moveTo(c + 0.5, y - 2); ctx.lineTo(c + 0.5, y - 8); ctx.stroke();
        if (c - lastLabel >= 34) {
          ctx.fillText(String(r.gap), c, y - 11);
          lastLabel = c;
        }
      }
      // The newest point
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(plotW, sy(hNow), 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // Across: p, linear
      ctx.fillStyle = "#888";
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.font = "10px monospace";
      for (let k = 0; k <= 4; k++) {
        const x = left + (plotW * k) / 4;
        const p = 2 + (along * k) / 4;
        ctx.beginPath(); ctx.moveTo(x, bottom + 2); ctx.lineTo(x, bottom + 6); ctx.stroke();
        ctx.textAlign = k === 0 ? "left" : k === 4 ? "right" : "center";
        ctx.fillText(Math.round(p).toLocaleString(), x, bottom + 18);
      }

      // Readout
      ctx.textAlign = "left";
      ctx.font = "13px monospace";
      ctx.fillStyle = "#ddd";
      ctx.fillText(`the whole run: ${run.index.toLocaleString()} gaps, from 2 to ${run.prime.toLocaleString()}`, 10, 19);
      ctx.textAlign = "right";
      ctx.font = "10px monospace";
      ctx.fillStyle = "#888";
      const notes = [`${used.toLocaleString()} slices of ${span.toLocaleString()}`, `height ${hNow >= 0 ? "+" : ""}${hNow.toLocaleString()}`];
      const stretch = zy / zx;
      if (Math.abs(stretch - 1) > 0.01) notes.push(`heights ×${stretch < 10 ? stretch.toFixed(1) : Math.round(stretch).toLocaleString()}`);
      if (!this._live) notes.push("replay");
      if (w > 520) ctx.fillText(notes.join("   "), w - 10, 18);
    },

    draw(ctx, w, h) {
      U.clear(ctx, w, h);
      if (this._zoom === "whole") { this._drawWhole(ctx, w, h); return; }
      const plotH = h - TOP;
      const headX = this._x[this._head];
      let z = this._zoom;
      if (z === "fit") {
        // Every kept point across the view, oldest at the left edge
        const oldest = (this._head - (this._count - 1)) & MASK;
        const span = headX - this._x[oldest];
        z = span > 0 ? Math.min(12, (w * HEAD_AT) / span) : 3;
      }
      const sx = (x) => w * HEAD_AT - (headX - x) * z;

      // Visible points: x only grows, so find the first one off the left edge by
      // halving, then take the height range of those on screen
      const leftX = headX - (w * HEAD_AT) / z;
      let lo = 0, hi = this._count - 1;          // k counts back from the newest
      if (this._x[(this._head - hi) & MASK] >= leftX) lo = hi;
      else {
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (this._x[(this._head - mid) & MASK] >= leftX) lo = mid; else hi = mid;
        }
        lo = hi;                                 // one point past the edge, so the line reaches it
      }
      const first = lo;
      const envelope = z < ENVELOPE_BELOW;
      const cols = Math.ceil(w) + 1;
      let minY = Infinity, maxY = -Infinity;
      if (envelope) [minY, maxY] = this._buildEnvelope(cols, first, w * HEAD_AT, headX, z);
      else {
        const Y = this._y;
        for (let k = 0; k <= first; k++) {
          const y = Y[(this._head - k) & MASK];
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      // The view follows the middle of what is on screen, smoothly
      // Height scale: the width's, stretched; or whatever makes what is on screen
      // fill most of the height, eased so it doesn't jump with each new gap
      let zy;
      if (this._stretch === "fill") {
        const want = maxY > minY ? (0.8 * plotH) / (maxY - minY) : z;
        this._fillScale = this._fillScale ? this._fillScale + (want - this._fillScale) * FOLLOW : want;
        zy = this._fillScale;
      } else {
        zy = z * this._stretch;
        this._fillScale = 0;
      }
      this._zy = zy;
      // The view follows the middle of what is on screen: smoothly, or at once if
      // the line has got well away (a zoom or stretch change, or a fast climb)
      if (this._count > 1) {
        const target = (minY + maxY) / 2;
        if (Math.abs(target - this._viewY) * zy > plotH * 0.25) this._viewY = target;
        else this._viewY += (target - this._viewY) * FOLLOW;
      }
      const sy = (y) => TOP + plotH / 2 - (y - this._viewY) * zy;

      // Where the line started (height 0)
      const y0 = sy(0);
      if (y0 > TOP && y0 < h) {
        ctx.strokeStyle = COLOR.zero;
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(w, y0); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#666";
        ctx.font = "10px monospace";
        ctx.textAlign = "left";
        ctx.fillText("starting height", 6, y0 - 4);
      }

      // The line, oldest visible segment first
      ctx.save();
      ctx.beginPath(); ctx.rect(0, TOP, w, plotH); ctx.clip();
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1, Math.min(2.5, z * 0.6));
      if (envelope) this._paintEnvelope(ctx, cols, sy);
      else for (let k = first; k >= 1; k--) {
        const a = (this._head - k + MAX_POINTS) & MASK;
        const b = (a + 1) & MASK;
        const up = this._y[b] > this._y[a];
        ctx.strokeStyle = this._strokeColor(this._gap[b], this._rec[b], up);
        ctx.beginPath();
        ctx.moveTo(sx(this._x[a]), sy(this._y[a]));
        ctx.lineTo(sx(this._x[b]), sy(this._y[b]));
        ctx.stroke();
        if (this._rec[b]) {
          // Label the record at its tip
          ctx.fillStyle = COLOR.record;
          ctx.font = "bold 11px monospace";
          ctx.textAlign = "center";
          ctx.fillText(`record ${this._gap[b]}`, sx(this._x[b]), sy(this._y[b]) + (up ? -8 : 16));
        }
      }
      // The newest point
      if (this._count > 1) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(sx(headX), sy(this._y[this._head]), 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Readout
      ctx.textAlign = "left";
      ctx.font = "13px monospace";
      ctx.fillStyle = "#ddd";
      const r = this._readout;
      ctx.fillText(r
        ? `(${(r.start + r.gap).toLocaleString()} − ${r.start.toLocaleString()}) = ${r.gap} ${r.up ? "↗" : "↘"}`
        : "one gap up, the next gap down", 10, 19);
      ctx.textAlign = "right";
      ctx.font = "10px monospace";
      ctx.fillStyle = "#888";
      const height = this._y[this._head];
      const notes = [`${first.toLocaleString()} on screen`, `${this._drawn.toLocaleString()} gaps drawn`,`height ${height >= 0 ? "+" : ""}${height.toLocaleString()}`];
      const stretch = zy / z;
      if (Math.abs(stretch - 1) > 0.01) notes.push(`heights ×${stretch < 10 ? stretch.toFixed(1) : Math.round(stretch).toLocaleString()}`);
      if (!this._live) notes.push("replay");
      if (w > 520) ctx.fillText(notes.join("   "), w - 10, 18);
    },

    resize() {},
    cleanup() { this._x = null; this._y = null; this._gap = null; this._rec = null; }
  };

  window.PRIME_MODES["gap-zigzag"] = mode;
})();
