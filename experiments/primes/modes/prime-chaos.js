// Chaos Game — do primes remember the last digit of the primes before them?
//
// Past 5, every prime ends in 1, 3, 7 or 9. Give each digit a corner of a square.
// Start anywhere; for each prime, jump halfway to its digit's corner and mark the
// spot. The spot's address encodes history: the quarter of the square it lands in is
// the newest prime's digit, the quarter of that quarter is the digit before, and so
// on. So each small cell collects one exact sequence of last digits.
//
// If last digits came like coin flips, every cell would fill equally and the square
// would be flat grey. It isn't. Consecutive primes avoid repeating a last digit
// (Lemke Oliver & Soundararajan, 2016), so cells on the diagonals of each quarter
// run cold (blue) and others hot (red). Lacasa, Luque, Gómez & Miramontes (2018)
// used this picture to study the primes as a dynamical system.
//
// Color = how full a cell is against an equal share: red more, blue less.
(function() {
  const U = window.PrimeUtil;
  const MAX_DEPTH = 8;                 // digits of history kept: 256 × 256 cells
  const SIDE = 1 << MAX_DEPTH;
  const MIN_EXPECTED = 25;             // grey out cells with too little data to judge
  // Four classes per modulus, placed top-left, top-right, bottom-left, bottom-right
  const SETS = { 10: [1, 3, 7, 9], 8: [1, 3, 5, 7], 12: [1, 5, 7, 11], 5: [1, 2, 3, 4] };

  const mode = {
    label: "Chaos Game",
    controls: [
      { type: "select", id: "cg-mod", label: "Corners", default: "10", options: [
        { value: "10", label: "Last digit: 1, 3, 7, 9" },
        { value: "8", label: "Remainder mod 8: 1, 3, 5, 7" },
        { value: "12", label: "Remainder mod 12: 1, 5, 7, 11" },
        { value: "5", label: "Remainder mod 5: 1, 2, 3, 4" },
      ] },
      { type: "select", id: "cg-depth", label: "History", default: "4", options: [
        { value: "1", label: "1 prime" }, { value: "2", label: "2 in a row" }, { value: "3", label: "3 in a row" },
        { value: "4", label: "4 in a row" }, { value: "5", label: "5 in a row" }, { value: "6", label: "6 in a row" },
        { value: "7", label: "7 in a row" }, { value: "8", label: "8 in a row" },
      ] },
    ],

    init(ctx, canvas) {
      this._mod = 10;
      this._depth = 4;
      this._off = document.createElement("canvas");
      this._mouse = U.trackMouse(canvas);
      this._frame = 0;
      this._reset();
    },

    _reset() {
      this._s = { idx: 0, caughtUp: false };
      this._c = new Float64Array(SIDE * SIDE);
      this._n = 0;          // sequences counted
      this._seen = 0;       // primes taken so far, up to MAX_DEPTH
      this._xb = 0;
      this._yb = 0;
      this._x = 2;
      const map = this._map = new Int8Array(this._mod).fill(-1);
      SETS[this._mod].forEach((r, j) => { map[r] = j; });
      this._agg = null;
    },

    onControl(id, v) {
      if (id === "cg-mod") { this._mod = Number(v); this._reset(); }
      if (id === "cg-depth") { this._depth = Number(v); this._agg = null; }
    },

    update(primes, currentIndex) {
      const map = this._map, mod = this._mod, C = this._c, top = MAX_DEPTH - 1;
      let xb = this._xb, yb = this._yb, seen = this._seen, n = this._n, last = this._x;
      U.scanPrimes(this._s, primes, currentIndex, (p) => {
        const j = map[p % mod];
        if (j < 0) return;                      // 2, 3 or 5: no corner
        // Halfway to the corner: its bit becomes the top bit of each coordinate
        xb = (xb >> 1) | ((j & 1) << top);
        yb = (yb >> 1) | ((j >> 1) << top);
        if (seen < MAX_DEPTH) { if (++seen < MAX_DEPTH) return; }
        C[yb * SIDE + xb]++;
        n++;
        last = p;
      });
      this._xb = xb; this._yb = yb; this._seen = seen; this._n = n; this._x = last;
    },

    /** Counts gathered to the chosen depth, and the image of them. */
    _aggregate() {
      const d = this._depth, S = 1 << d, sh = MAX_DEPTH - d;
      if (!this._agg || this._agg.length !== S * S) this._agg = new Float64Array(S * S);
      const agg = this._agg, C = this._c;
      agg.fill(0);
      for (let y = 0; y < SIDE; y++) {
        const row = (y >> sh) * S;
        for (let x = 0; x < SIDE; x++) agg[row + (x >> sh)] += C[y * SIDE + x];
      }
      const E = this._n / (S * S);
      const img = new ImageData(S, S);
      const px = img.data;
      let lo = 0, hi = 0;
      for (let i = 0; i < S * S; i++) {
        let r, g, b;
        if (E < MIN_EXPECTED) { r = 20; g = 20; b = 40; }
        else {
          if (agg[i] < agg[lo]) lo = i;
          if (agg[i] > agg[hi]) hi = i;
          const v = Math.max(-1, Math.min(1, Math.log2((agg[i] + 0.5) / E)));
          const t = Math.abs(v);
          if (v > 0) { r = 40 + 215 * t; g = 40 + 30 * t; b = 55 + 5 * t; }
          else { r = 40 - 10 * t; g = 40 + 90 * t; b = 55 + 200 * t; }
        }
        px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = 255;
      }
      this._off.width = S;
      this._off.height = S;
      this._off.getContext("2d").putImageData(img, 0, 0);
      this._lo = lo; this._hi = hi; this._E = E;
    },

    /** The digits a cell stands for, oldest first. */
    _sequence(cx, cy) {
      const d = this._depth, set = SETS[this._mod], out = [];
      for (let l = d - 1; l >= 0; l--) {         // bit 0 is the oldest, bit d − 1 the newest
        out.unshift(set[(((cy >> l) & 1) << 1) | ((cx >> l) & 1)]);
      }
      return out.join(" → ");
    },

    draw(ctx, w, h) {
      U.clear(ctx, w, h);
      const panelW = w > 760 ? 250 : 0;
      const A = U.area(w, h, { l: 40, r: 40 + panelW, t: 50, b: 40 });
      if (!A || this._n < 100) { U.reading(ctx, w, h, this._s); return; }
      if (this._frame++ % 10 === 0 || !this._agg) this._aggregate();
      const d = this._depth, S = 1 << d;
      const side = Math.floor(Math.min(A.w, A.h) / S) * S || Math.min(A.w, A.h);
      const ox = A.x + Math.floor((A.w - side) / 2), oy = A.y;
      const cell = side / S;

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._off, ox, oy, side, side);

      // The four quarters, and the corners' names
      ctx.strokeStyle = "rgba(255,255,255,0.3)";
      ctx.lineWidth = 1;
      ctx.strokeRect(ox - 0.5, oy - 0.5, side + 1, side + 1);
      if (d > 1) {
        ctx.beginPath();
        ctx.moveTo(ox + side / 2, oy); ctx.lineTo(ox + side / 2, oy + side);
        ctx.moveTo(ox, oy + side / 2); ctx.lineTo(ox + side, oy + side / 2);
        ctx.stroke();
      }
      const set = SETS[this._mod];
      ctx.fillStyle = "#ddd";
      ctx.font = "bold 14px monospace";
      ctx.textAlign = "right";
      ctx.fillText(String(set[0]), ox - 8, oy + 12);
      ctx.fillText(String(set[2]), ox - 8, oy + side);
      ctx.textAlign = "left";
      ctx.fillText(String(set[1]), ox + side + 8, oy + 12);
      ctx.fillText(String(set[3]), ox + side + 8, oy + side);

      // Hover
      const m = this._mouse;
      let hover = null;
      if (m.inside && m.x >= ox && m.x < ox + side && m.y >= oy && m.y < oy + side) {
        const cx = Math.floor((m.x - ox) / cell), cy = Math.floor((m.y - oy) / cell);
        hover = { cx, cy };
        ctx.strokeStyle = "#fff";
        ctx.strokeRect(ox + cx * cell - 0.5, oy + cy * cell - 0.5, cell + 1, cell + 1);
      }

      if (panelW) {
        const x0 = w - panelW + 4;
        const kind = this._mod === 10 ? "last digits" : `remainders mod ${this._mod}`;
        U.legend(ctx, x0, A.y + 10, [
          { color: "#ff5a4a", text: "■ more than an equal share" },
          { color: "#ff5a4a", text: "  (up to 2×)" },
          { color: "#5a8cff", text: "■ less (down to ½×)" },
          { color: "#666", text: "■ too few to judge" },
        ]);
        ctx.font = "11px monospace";
        ctx.textAlign = "left";
        const E = this._E, agg = this._agg;
        const line = (text, y, color = "#ccc") => { ctx.fillStyle = color; ctx.fillText(text, x0, A.y + y); };
        line(`${S * S} possible runs of ${d}`, 84);
        line(`${kind}; an equal share`, 99);
        line(`is ${Math.round(E).toLocaleString()} each.`, 114);
        if (E >= MIN_EXPECTED) {
          line("Most common:", 142, "#888");
          line(this._sequence(this._hi % S, (this._hi / S) | 0), 157, "#ff8a7a");
          line(`${(agg[this._hi] / E).toFixed(2)}× its share`, 172, "#ff8a7a");
          line("Least common:", 198, "#888");
          line(this._sequence(this._lo % S, (this._lo / S) | 0), 213, "#7aa8ff");
          line(`${(agg[this._lo] / E).toFixed(2)}× its share`, 228, "#7aa8ff");
        }
        if (hover) {
          const c = agg[hover.cy * S + hover.cx];
          line(this._sequence(hover.cx, hover.cy), 264, "#aaf");
          line(`seen: ${c.toLocaleString()}`, 279, "#aaf");
          line(`${(c / E).toFixed(3)}× its share`, 294, "#aaf");
        } else line("hover a cell", 264, "#666");
      }

      U.title(ctx, `Chaos game: ${this._n.toLocaleString()} primes, up to ${this._x.toLocaleString()}`, w / 2);
      ctx.fillStyle = "#666";
      ctx.font = "10px monospace";
      ctx.textAlign = "center";
      ctx.fillText("each prime jumps halfway to its corner; a cell is one exact run of corners, newest = biggest quarter", w / 2, 34);
      U.reading(ctx, w, h, this._s);
    },

    resize() {},
    cleanup() { if (this._mouse) this._mouse.stop(); this._c = null; this._agg = null; }
  };
  window.PRIME_MODES["prime-chaos"] = mode;
})();
