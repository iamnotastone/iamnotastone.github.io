// Spectrum of the Primes — the zeta zeros, heard in the primes.
//
// Add one wave per prime power n = p^k up to X:
//   f(t) = −Σ (ln p / √n) · cos(t · ln n)
// and peaks appear at t = 14.13, 21.02, 25.01, …: the imaginary parts of the zeros of
// the Riemann zeta function. This is Riemann's explicit formula run backwards (the
// Riemann's Staircase view builds the primes from the zeros; this builds the zeros
// from the primes). Mazur & Stein's "Prime Numbers and the Riemann Hypothesis" calls
// it the spectrum of the primes.
//
// The sum also carries one big smooth wave that has nothing to do with the zeros
// (from the pole of zeta at 1): Re[X^(½−it) / (½−it)]. It grows like √X and would
// bury the peaks, so it is taken out unless "Smooth part" is set to "Left in".
// What is left is about Σ sin((γ−t)·ln X)/(γ−t) over the zeros ½+iγ: a peak of
// height ln X at each one, narrowing as X grows.
(function() {
  const U = window.PrimeUtil;
  const DT = 0.05;                       // spacing of the frequencies t
  const T_MAX = 100;
  const N = Math.round(T_MAX / DT) + 1;
  const BUDGET_MS = 7;                   // time spent adding waves each frame
  // Imaginary parts of the first zeta zeros (for the markers; nothing is computed from them)
  const ZEROS = [14.1347, 21.0220, 25.0109, 30.4249, 32.9351, 37.5862, 40.9187, 43.3271,
    48.0052, 49.7738, 52.9703, 56.4462, 59.3470, 60.8318, 65.1125, 67.0798, 69.5464,
    72.0672, 75.7047, 77.1448, 79.3374, 82.9104, 84.7355, 87.4253, 88.8091, 92.4919,
    94.6513, 95.8706, 98.8312];

  const mode = {
    label: "Spectrum of the Primes",
    controls: [
      { type: "select", id: "sp-range", label: "t up to", default: "60",
        options: [{ value: "40", label: "40" }, { value: "60", label: "60" }, { value: "100", label: "100" }] },
      { type: "select", id: "sp-main", label: "Smooth part", default: "off",
        options: [{ value: "off", label: "Removed" }, { value: "on", label: "Left in" }] },
    ],

    init(ctx, canvas) {
      this._s = { idx: 0, caughtUp: false };
      this._acc = new Float64Array(N);   // Σ weight · cos(t · ln n), per frequency
      this._v = new Float64Array(N);     // what is drawn
      this._x = 2;                       // the sum runs over prime powers up to here
      this._count = 0;
      this._pow = [{ k: 2, at: 0, q: 2 }, { k: 3, at: 0, q: 2 }]; // next prime whose square / cube is still to come
      this._tmax = 60;
      this._raw = false;
      this._mouse = U.trackMouse(canvas);
    },

    onControl(id, v) {
      if (id === "sp-range") this._tmax = Number(v);
      if (id === "sp-main") this._raw = v === "on";
    },

    /** Add weight · cos(t · L) at every frequency. The cosines come from turning a
     *  unit vector by the same small angle each step, not from N calls to cos. */
    _add(weight, L) {
      const cd = Math.cos(DT * L), sd = Math.sin(DT * L);
      const a = this._acc;
      let c = 1, s = 0;
      for (let k = 0; k < N; k++) {
        a[k] += weight * c;
        const c2 = c * cd - s * sd;
        s = s * cd + c * sd;
        c = c2;
      }
    },

    update(primes, currentIndex) {
      U.scanPrimes(this._s, primes, currentIndex, (p) => {
        // Squares and cubes of earlier primes that fall below p
        for (const w of this._pow) {
          while (w.q !== undefined && Math.pow(w.q, w.k) <= p) {
            const lq = Math.log(w.q);
            this._add(lq / Math.pow(w.q, w.k / 2), w.k * lq);
            w.q = primes.peek(++w.at);
          }
        }
        const lp = Math.log(p);
        this._add(lp / Math.sqrt(p), lp);
        this._x = p;
        this._count++;
      }, BUDGET_MS, 128);
    },

    draw(ctx, w, h) {
      U.clear(ctx, w, h);
      const panelW = w > 820 ? 210 : 0;
      const A = U.area(w, h, { l: 56, r: 20 + panelW, t: 34, b: 54 });
      if (!A || this._count < 10) { U.reading(ctx, w, h, this._s); return; }
      const n = Math.round(this._tmax / DT) + 1;
      const X = this._x, lnX = Math.log(X), rootX = Math.sqrt(X);
      const v = this._v;

      let lo = 0, hi = this._raw ? 1 : lnX * 1.12;
      for (let k = 0; k < n; k++) {
        const t = k * DT;
        let y = -this._acc[k];
        if (!this._raw) y += rootX * (0.5 * Math.cos(t * lnX) + t * Math.sin(t * lnX)) / (0.25 + t * t);
        v[k] = y;
        if (t >= 2) { if (y < lo) lo = y; if (y > hi) hi = y; }
      }
      const pad = (hi - lo) * 0.05;
      lo -= pad; hi += pad;

      const py = U.yAxis(ctx, A, lo, hi, { label: "strength", format: (y) => String(+y.toPrecision(3)) });
      const px = (t) => A.x + (t / this._tmax) * A.w;

      // Across: t
      ctx.fillStyle = "#555";
      ctx.font = "10px monospace";
      ctx.textAlign = "center";
      for (let t = 0; t <= this._tmax; t += 10) ctx.fillText(String(t), px(t), A.y + A.h + 14);
      ctx.fillText("t (frequency of the wave cos(t · ln n))", A.x + A.w / 2, A.y + A.h + 30);

      // Where the zeta zeros are
      ctx.strokeStyle = "rgba(255,200,60,0.38)";
      ctx.fillStyle = "rgba(255,200,60,0.85)";
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1;
      let lastLabel = -Infinity;
      for (const g of ZEROS) {
        if (g > this._tmax) break;
        const x = px(g);
        ctx.beginPath(); ctx.moveTo(x, A.y + 12); ctx.lineTo(x, A.y + A.h); ctx.stroke();
        if (x - lastLabel >= 36) { ctx.fillText(g.toFixed(2), x, A.y + 8); lastLabel = x; }
      }
      ctx.setLineDash([]);

      // Zero line, and the height the peaks should reach
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.beginPath(); ctx.moveTo(A.x, py(0)); ctx.lineTo(A.x + A.w, py(0)); ctx.stroke();
      if (!this._raw) {
        ctx.strokeStyle = "rgba(255,255,255,0.45)";
        ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(A.x, py(lnX)); ctx.lineTo(A.x + A.w, py(lnX)); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#aaa";
        ctx.textAlign = "left";
        ctx.fillText(`ln X = ${lnX.toFixed(1)}: predicted peak height`, A.x + 6, py(lnX) - 4);
      }

      // The spectrum
      ctx.save();
      ctx.beginPath(); ctx.rect(A.x, A.y, A.w, A.h); ctx.clip();
      ctx.strokeStyle = "rgb(90,215,190)";
      ctx.lineWidth = 1.5;
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const x = px(k * DT), y = py(v[k]);
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Hover: the value under the pointer
      const m = this._mouse;
      if (m.inside && m.x >= A.x && m.x <= A.x + A.w && m.y >= A.y && m.y <= A.y + A.h) {
        const k = Math.max(0, Math.min(n - 1, Math.round(((m.x - A.x) / A.w) * this._tmax / DT)));
        const x = px(k * DT);
        ctx.strokeStyle = "rgba(170,170,255,0.5)";
        ctx.beginPath(); ctx.moveTo(x, A.y); ctx.lineTo(x, A.y + A.h); ctx.stroke();
        ctx.fillStyle = "#aaf";
        ctx.font = "11px monospace";
        ctx.textAlign = x > A.x + A.w - 150 ? "right" : "left";
        ctx.fillText(`t = ${(k * DT).toFixed(2)}   strength ${v[k].toFixed(2)}`, x + (ctx.textAlign === "left" ? 6 : -6), A.y + A.h - 8);
      }

      // Side panel: each zero, and where the nearest peak actually is
      if (panelW) {
        const x0 = w - panelW + 6;
        ctx.font = "11px monospace";
        ctx.textAlign = "left";
        ctx.fillStyle = "#888";
        ctx.fillText("zeta zero   peak found", x0, A.y + 4);
        let row = 0;
        for (const g of ZEROS) {
          if (g > this._tmax || row >= 14) break;
          const peak = this._raw ? null : this._peakNear(g, n);
          ctx.fillStyle = "rgba(255,200,60,0.9)";
          ctx.fillText(g.toFixed(3).padStart(7), x0, A.y + 22 + row * 15);
          ctx.fillStyle = peak === null ? "#555" : "rgb(90,215,190)";
          ctx.fillText(peak === null ? "    —" : peak.toFixed(2).padStart(7), x0 + 84, A.y + 22 + row * 15);
          row++;
        }
        ctx.fillStyle = "#666";
        const notes = this._raw
          ? ["With the smooth part", "left in, one wave of", "size √X swamps the", "peaks."]
          : ["Peaks sharpen and rise", "like ln X as more", "primes are added."];
        notes.forEach((t, k) => ctx.fillText(t, x0, A.y + 40 + row * 15 + k * 14));
      }

      U.title(ctx, `Spectrum of the primes: ${this._count.toLocaleString()} primes, up to ${X.toLocaleString()}`, A.x + A.w / 2);
      U.reading(ctx, w, h, this._s);
    },

    /** The highest point within 0.6 of t = g, if it stands out; its place is refined
     *  with a parabola through it and its neighbours. */
    _peakNear(g, n) {
      const v = this._v;
      const k0 = Math.max(1, Math.round((g - 0.6) / DT)), k1 = Math.min(n - 2, Math.round((g + 0.6) / DT));
      let best = k0;
      for (let k = k0; k <= k1; k++) if (v[k] > v[best]) best = k;
      if (best === k0 || best === k1 || v[best] < 0.4 * Math.log(this._x)) return null;
      const a = v[best - 1], b = v[best], c = v[best + 1];
      return (best + 0.5 * (a - c) / (a - 2 * b + c)) * DT;
    },

    resize() {},
    cleanup() { if (this._mouse) this._mouse.stop(); this._acc = null; this._v = null; }
  };
  window.PRIME_MODES["prime-spectrum"] = mode;
})();
