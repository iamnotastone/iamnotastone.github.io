// Gap Pairs vs Hardy–Littlewood — how much of the Gap Grid does the conjecture explain?
//
// A gap of a followed by a gap of b means p, p+a and p+a+b are all prime. Hardy and
// Littlewood's conjecture says how often three numbers of that shape are all prime:
// in proportion to the "singular series"
//   S(a, b) = Π over primes q of (1 − ν/q) / (1 − 1/q)³,
// where ν is how many different remainders 0, a and a+b leave mod q. It is 0 when
// the three cover every remainder mod 3 (one of them is then divisible by 3), and
// large when a and b share many small prime factors.
//
// To leading order the count of the pair (a, b) is S(a, b) times a smooth factor
// that depends only on the total a+b (the chance that the stretch holds no other
// prime). That smooth factor is fitted here, one number per anti-diagonal; S is
// not fitted at all. The default view divides the observed counts by that
// prediction. Flat grey = the lattice of the Gap Grid is fully explained. What
// colour is left is the part leading-order Hardy–Littlewood misses.
(function() {
  const U = window.PrimeUtil;
  const MAX_GAP = 200;               // gaps 2..200
  const K = MAX_GAP / 2;             // class k ↔ gap 2(k+1)
  const MIN_EXPECTED = 25;
  const FIT_EVERY = 15;              // frames between refits
  const gapOf = (k) => 2 * (k + 1);

  // Primes below a million, for the tail of the product
  const SMALL = [];
  let TAIL = 1;                      // Π over q ≥ 5 of (1 − 3/q) / (1 − 1/q)³
  (function() {
    const LIMIT = 1000000, comp = new Uint8Array(LIMIT + 1);
    for (let q = 2; q <= LIMIT; q++) {
      if (comp[q]) continue;
      for (let m = q * q; m <= LIMIT; m += q) comp[m] = 1;
      if (q >= 5) {
        TAIL *= (1 - 3 / q) / Math.pow(1 - 1 / q, 3);
        if (q <= 2 * MAX_GAP) SMALL.push(q);
      }
    }
  })();

  /** The singular series of {0, a, a+b}, for even a and b. */
  function singular(a, b) {
    const s = a + b;
    const a3 = a % 3 === 0, b3 = b % 3 === 0;
    let v;
    if (a3 && b3) v = (2 / 3) / (8 / 27);
    else if (a3 || b3 || s % 3 === 0) v = (1 / 3) / (8 / 27);
    else return 0;
    v *= 4 * TAIL;                   // q = 2 (all three odd), and every q ≥ 5 as if ν = 3
    for (const q of SMALL) {
      if (q > s) break;
      const da = a % q === 0, db = b % q === 0;
      if (da && db) v *= (1 - 1 / q) / (1 - 3 / q);
      else if (da || db || s % q === 0) v *= (1 - 2 / q) / (1 - 3 / q);
    }
    return v;
  }
  const S = new Float64Array(K * K);
  for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) S[a * K + b] = singular(gapOf(a), gapOf(b));

  const mode = {
    label: "Gap Pairs vs Hardy–Littlewood",
    controls: [
      { type: "select", id: "hl-range", label: "Gaps up to", default: "60",
        options: [{ value: "30", label: "30" }, { value: "60", label: "60" }, { value: "100", label: "100" }, { value: "200", label: "200" }] },
      { type: "select", id: "hl-view", label: "Show", default: "ratio", options: [
        { value: "ratio", label: "Observed ÷ predicted" },
        { value: "obs", label: "Observed" },
        { value: "pred", label: "Predicted" },
        { value: "s", label: "Singular series alone" },
      ] },
      { type: "select", id: "hl-contrast", label: "Full colour at", default: "0.2", options: [
        { value: "1", label: "2× off" }, { value: "0.5", label: "1.41× off" },
        { value: "0.2", label: "15% off" }, { value: "0.07", label: "5% off" },
      ] },
    ],

    init(ctx, canvas) {
      this._c = new Float64Array(K * K);
      this._P = new Float64Array(K * K);
      this._n = 0;
      this._range = 60;
      this._view = "ratio";
      this._contrast = 0.2;
      this._frame = 0;
      this._mouse = U.trackMouse(canvas);
      this._s = { idx: 0, caughtUp: true };
    },
    onControl(id, v) {
      if (id === "hl-range") this._range = Number(v);
      if (id === "hl-view") this._view = v;
      if (id === "hl-contrast") this._contrast = Number(v);
    },

    update(primes) {
      // Pair counts from the engine's grid: cell (gap / 2, next gap / 2)
      const F = primes.run.freq, G = primes.run.gridSize, C = this._c;
      let n = 0;
      for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) {
        const v = F[(b + 1) * G + (a + 1)];
        C[a * K + b] = v;
        n += v;
      }
      this._n = n;
    },

    /** Predicted counts: S(a, b) × one fitted factor per total a + b. */
    _fit() {
      const C = this._c, P = this._P;
      const obs = new Float64Array(2 * K), wgt = new Float64Array(2 * K);
      for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) {
        obs[a + b] += C[a * K + b];
        wgt[a + b] += S[a * K + b];
      }
      let miss = 0, tot = 0;
      for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) {
        const i = a * K + b;
        P[i] = wgt[a + b] > 0 ? S[i] * obs[a + b] / wgt[a + b] : 0;
        if (P[i] >= MIN_EXPECTED) { miss += Math.abs(C[i] - P[i]); tot += P[i]; }
      }
      this._miss = tot > 0 ? miss / tot : 0;   // average miss, weighted by count
    },

    draw(ctx, w, h) {
      U.clear(ctx, w, h);
      const A = U.area(w, h, { l: 70, r: 220, t: 34, b: 46 });
      if (!A || this._n < 100) { U.scanning(ctx, w, h, { idx: this._n, caughtUp: false }); return; }
      if (this._frame++ % FIT_EVERY === 0) this._fit();
      const D = this._range / 2;
      const cell = Math.max(1, Math.floor(Math.min(A.w, A.h) / D));
      const ox = A.x, oy = A.y;
      const C = this._c, P = this._P, view = this._view, lim = this._contrast;
      const gapPx = cell > 4 ? 1 : 0;

      // Scale for the count views: log, to the largest cell on show
      let top = 0;
      if (view !== "ratio") for (let a = 0; a < D; a++) for (let b = 0; b < D; b++) {
        const i = a * K + b, v = view === "obs" ? C[i] : view === "pred" ? P[i] : S[i];
        if (v > top) top = v;
      }
      const heat = (v) => {
        if (v <= 0) return "#050510";
        const t = view === "s" ? v / top : Math.log(v + 1) / Math.log(top + 1);
        return `hsl(${240 - 240 * t}, 90%, ${10 + 50 * t}%)`;
      };

      let hover = null;
      const m = this._mouse;
      for (let a = 0; a < D; a++) {
        for (let b = 0; b < D; b++) {
          const i = a * K + b;
          const x = ox + a * cell, y = oy + b * cell;
          const impossible = S[i] === 0;
          if (view === "ratio") {
            if (impossible) ctx.fillStyle = C[i] > 0 ? "#6a5a20" : "#050510";
            else if (P[i] < MIN_EXPECTED) ctx.fillStyle = "#141428";
            else {
              const r = Math.max(-1, Math.min(1, Math.log2((C[i] + 0.5) / P[i]) / lim));
              const t = Math.abs(r);
              ctx.fillStyle = r > 0
                ? `rgb(${40 + 215 * t | 0},${40 + 30 * t | 0},${55 + 5 * t | 0})`
                : `rgb(${40 - 10 * t | 0},${40 + 90 * t | 0},${55 + 200 * t | 0})`;
            }
          } else ctx.fillStyle = heat(view === "obs" ? C[i] : view === "pred" ? P[i] : S[i]);
          ctx.fillRect(x, y, cell - gapPx, cell - gapPx);
          if (impossible && cell > 6 && view !== "obs") {
            ctx.strokeStyle = "#2a2a40";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x + 2, y + 2); ctx.lineTo(x + cell - 3, y + cell - 3);
            ctx.moveTo(x + cell - 3, y + 2); ctx.lineTo(x + 2, y + cell - 3);
            ctx.stroke();
          }
          if (m.inside && m.x >= x && m.x < x + cell && m.y >= y && m.y < y + cell) hover = { a, b, i };
        }
      }

      // Axes
      ctx.fillStyle = "#555";
      ctx.font = "10px monospace";
      const step = this._range <= 30 ? 2 : this._range <= 60 ? 6 : this._range <= 100 ? 10 : 30;
      ctx.textAlign = "center";
      for (let g = step; g <= this._range; g += step) ctx.fillText(String(g), ox + (g / 2 - 0.5) * cell, oy + D * cell + 13);
      ctx.fillText("this gap →", ox + D * cell / 2, oy + D * cell + 28);
      ctx.textAlign = "right";
      for (let g = step; g <= this._range; g += step) ctx.fillText(String(g), ox - 5, oy + (g / 2 - 0.5) * cell + 3);
      ctx.save();
      ctx.translate(14, oy + D * cell / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = "center";
      ctx.fillText("next gap →", 0, 0);
      ctx.restore();

      // Side panel
      const sx = ox + D * cell + 20;
      const pct = Math.round((Math.pow(2, lim) - 1) * 100);
      U.legend(ctx, sx, oy + 10, view === "ratio" ? [
        { color: "#ff5a4a", text: "■ more often than predicted" },
        { color: "#5a8cff", text: "■ less often" },
        { color: "#888", text: `  full colour: ${pct}% off` },
        { color: "#666", text: "■ too few to judge" },
        { color: "#555", text: "× predicted never" },
      ] : [
        { color: "#ffb060", text: view === "obs" ? "pairs counted" : view === "pred" ? "pairs predicted" : "singular series S(a, b)" },
        { color: "#888", text: view === "s" ? "blue: small → red: large" : "blue: few → red: many (log)" },
        { color: "#555", text: view === "obs" ? "" : "× predicted never" },
      ]);
      ctx.font = "11px monospace";
      ctx.textAlign = "left";
      ctx.fillStyle = "#ccc";
      ctx.fillText("Average miss of the", sx, oy + 92);
      ctx.fillText("prediction, by count:", sx, oy + 107);
      ctx.fillStyle = "#ffd070";
      ctx.font = "bold 13px monospace";
      ctx.fillText(`${(this._miss * 100).toFixed(2)}%`, sx, oy + 125);
      ctx.font = "11px monospace";
      if (hover) {
        const ga = gapOf(hover.a), gb = gapOf(hover.b), i = hover.i;
        const lines = [`gap ${ga}, then ${gb}`, `S = ${S[i].toFixed(3)}`, `seen:      ${C[i].toLocaleString()}`];
        if (S[i] > 0) lines.push(`predicted: ${Math.round(P[i]).toLocaleString()}`, `ratio:     ${P[i] > 0 ? (C[i] / P[i]).toFixed(3) + "×" : "—"}`);
        else lines.push("never: one of p, p+a,", "p+a+b is divisible by 3", C[i] > 0 ? "(except 3, 5, 7 itself)" : "");
        ctx.fillStyle = "#aaf";
        lines.forEach((t, k) => ctx.fillText(t, sx, oy + 160 + k * 15));
      } else {
        ctx.fillStyle = "#666";
        ctx.fillText("hover a cell", sx, oy + 160);
      }

      U.title(ctx, `Gap pairs against Hardy–Littlewood: ${this._n.toLocaleString()} pairs`, w / 2);
    },
    resize() {},
    cleanup() { if (this._mouse) this._mouse.stop(); this._c = null; this._P = null; }
  };
  window.PRIME_MODES["gap-pair-hl"] = mode;
})();
