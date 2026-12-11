// Gilbreath Triangle — keep taking differences, and every row starts with 1.
//
// Write the primes in a row. Under each neighbouring pair write their difference
// (ignoring sign), and do the same to that row, and so on:
//   2  3  5  7  11  13  17 …
//    1  2  2  4   2   4 …
//     1  0  2   2   2 …
//      1  2   0   0 …
// Gilbreath's conjecture (1958; Proth had it in 1878) says every row after the first
// starts with 1. Odlyzko checked it for the primes below 10^13 in 1993; nobody has
// proved it. The reason it works is visible here: big values die out within a few
// rows, leaving only 0s and 2s, and a row of 0s and 2s after a leading 1 can only
// produce another one.
//
// Each cell is one number: row 1 is the gaps between primes, row 2 their differences…
(function() {
  const U = window.PrimeUtil;
  const BG = [10, 10, 26];

  function color(v) {
    if (v === 0) return [18, 18, 46];
    if (v === 1) return [255, 205, 60];
    if (v === 2) return [60, 185, 170];
    const t = Math.min(1, Math.log2(v / 2) / 6);   // 4 … 128 and beyond
    return [255, 150 - 110 * t | 0, 40 + 150 * t | 0];
  }

  const mode = {
    label: "Gilbreath Triangle",
    controls: [
      { type: "select", id: "gb-cell", label: "Cell", default: "3", options: [
        { value: "1", label: "1 px" }, { value: "2", label: "2 px" }, { value: "3", label: "3 px" },
        { value: "5", label: "5 px" }, { value: "8", label: "8 px" }, { value: "14", label: "14 px" },
      ] },
    ],

    init(ctx, canvas) {
      this._cell = 3;
      this._key = "";
      this._off = document.createElement("canvas");
      this._mouse = U.trackMouse(canvas);
      this._primes = null;
    },
    onControl(id, v) { if (id === "gb-cell") this._cell = Number(v); },
    update(primes) { this._primes = primes; },

    /** Difference the first cols + 1 primes `rows` times, keeping every value. */
    _build(cols, rows) {
      const primes = this._primes;
      const row = new Float64Array(cols + 1);
      for (let i = 0; i <= cols; i++) row[i] = primes.at(i);
      this._lastPrime = row[cols];
      const vals = this._vals = new Uint32Array(cols * rows);
      const img = new ImageData(cols, rows);
      const px = img.data;
      for (let i = 0; i < px.length; i += 4) { px[i] = BG[0]; px[i + 1] = BG[1]; px[i + 2] = BG[2]; px[i + 3] = 255; }
      this._allOnes = true;
      this._settled = 0;      // first row with nothing above 2
      this._unsettled = 0;    // last row with something above 2
      let len = cols + 1;
      for (let r = 0; r < rows; r++) {
        len--;
        let max = 0;
        for (let i = 0; i < len; i++) {
          const v = Math.abs(row[i + 1] - row[i]);
          row[i] = v;
          vals[r * cols + i] = v;
          if (v > max) max = v;
          const c = color(v), at = (r * cols + i) * 4;
          px[at] = c[0]; px[at + 1] = c[1]; px[at + 2] = c[2];
        }
        if (row[0] !== 1) this._allOnes = false;
        if (max > 2) this._unsettled = r + 1;
      }
      this._settled = this._unsettled + 1;
      this._off.width = cols;
      this._off.height = rows;
      this._off.getContext("2d").putImageData(img, 0, 0);
      this._cols = cols;
      this._rows = rows;
    },

    draw(ctx, w, h) {
      U.clear(ctx, w, h);
      const A = U.area(w, h, { l: 46, r: 16, t: 52, b: 44 });
      if (!A || !this._primes) return;
      const cell = this._cell;
      const cols = Math.floor(A.w / cell);
      const rows = Math.min(cols, Math.floor(A.h / cell));
      if (this._primes.length < cols + 1) {
        U.title(ctx, "waiting for the first primes…", w / 2, h / 2);
        return;
      }
      const key = cols + "x" + rows;
      if (key !== this._key) { this._build(cols, rows); this._key = key; }

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._off, A.x, A.y, cols * cell, rows * cell);

      // Axes
      ctx.fillStyle = "#555";
      ctx.font = "10px monospace";
      ctx.textAlign = "right";
      const rstep = U.niceStep(rows / 6);
      for (let r = rstep; r <= rows; r += rstep) ctx.fillText(String(r), A.x - 5, A.y + (r - 0.5) * cell + 3);
      ctx.fillText("1", A.x - 5, A.y + 0.5 * cell + 3);
      ctx.save();
      ctx.translate(12, A.y + rows * cell / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = "center";
      ctx.fillText("← times differenced", 0, 0);
      ctx.restore();
      ctx.textAlign = "center";
      const cstep = U.niceStep(cols / 8);
      for (let c = cstep; c <= cols; c += cstep) ctx.fillText(String(c), A.x + (c - 0.5) * cell, A.y + rows * cell + 13);
      ctx.fillText("position in the row →", A.x + cols * cell / 2, A.y + rows * cell + 28);

      // Key
      const keyY = 38;
      let kx = A.x;
      ctx.textAlign = "left";
      ctx.font = "10px monospace";
      for (const [v, text] of [[1, "1"], [0, "0"], [2, "2"], [6, "4 or more (redder = bigger)"]]) {
        const c = color(v);
        ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
        ctx.fillRect(kx, keyY - 8, 9, 9);
        ctx.fillStyle = "#888";
        ctx.fillText(text, kx + 13, keyY);
        kx += 13 + ctx.measureText(text).width + 14;
      }
      ctx.textAlign = "right";
      ctx.fillStyle = this._allOnes ? "rgb(255,205,60)" : "#ff5a4a";
      ctx.fillText(this._allOnes
        ? `all ${rows.toLocaleString()} rows start with 1`
        : "a row does not start with 1!", A.x + cols * cell, keyY);
      if (kx < A.x + cols * cell - 330) {
        ctx.fillStyle = "#888";
        ctx.fillText(this._unsettled < rows
          ? `nothing above 2 from row ${this._settled} down`
          : "values above 2 reach the bottom row", A.x + cols * cell - 180, keyY);
      }

      // Hover
      const m = this._mouse;
      if (m.inside) {
        const c = Math.floor((m.x - A.x) / cell), r = Math.floor((m.y - A.y) / cell);
        if (c >= 0 && r >= 0 && r < rows && c < cols - r) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1;
          ctx.strokeRect(A.x + c * cell - 0.5, A.y + r * cell - 0.5, cell + 1, cell + 1);
          const text = `row ${r + 1}, position ${c + 1}: ${this._vals[r * cols + c]}`;
          ctx.font = "11px monospace";
          const tw = ctx.measureText(text).width + 10;
          const tx = Math.min(m.x + 12, w - tw - 4), ty = Math.max(m.y - 10, A.y + 14);
          ctx.fillStyle = "rgba(10,10,26,0.9)";
          ctx.fillRect(tx, ty - 12, tw, 17);
          ctx.fillStyle = "#aaf";
          ctx.textAlign = "left";
          ctx.fillText(text, tx + 5, ty);
        }
      }

      U.title(ctx, `Gilbreath triangle: the first ${(cols + 1).toLocaleString()} primes (to ${this._lastPrime.toLocaleString()}), differenced ${rows.toLocaleString()} times`, w / 2);
    },

    resize() {},
    cleanup() { if (this._mouse) this._mouse.stop(); this._vals = null; this._key = ""; }
  };
  window.PRIME_MODES["gilbreath"] = mode;
})();
