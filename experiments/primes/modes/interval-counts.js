// Primes per Window — are the primes scattered like raindrops?
//
// Near x, about one number in ln x is prime. Cut the number line into windows of
// length λ · ln x, so each should hold λ primes on average, and count the primes in
// each. If primes fell independently at random, the counts would follow the Poisson
// distribution. Gallagher (1976) showed that the Hardy–Littlewood conjecture
// implies exactly that, in the limit.
//
// Short of the limit the fit is close but not exact: the counts are bunched nearer
// their average than Poisson allows (primes keep out of each other's way: no two
// are neighbours, no three fit in six numbers…). Montgomery & Soundararajan (2004)
// worked out by how much: the variance is about
//   1 − (ln H + γ + ln 2π) / ln x     of Poisson's, for windows of length H.
// The panel shows the measured figure next to that estimate.
(function() {
  const U = window.PrimeUtil;
  const K_MAX = 96;                    // counts above this share the last bin
  const START = 1000;                  // windows begin here: below it ln x changes too fast
  const MS_CONST = 0.5772156649 + Math.log(2 * Math.PI);

  const mode = {
    label: "Primes per Window",
    controls: [
      { type: "select", id: "iw-lambda", label: "Primes expected per window", default: "2", options: [
        { value: "0.5", label: "0.5" }, { value: "1", label: "1" }, { value: "2", label: "2" },
        { value: "5", label: "5" }, { value: "10", label: "10" }, { value: "30", label: "30" },
      ] },
      { type: "select", id: "iw-scale", label: "Scale", default: "lin",
        options: [{ value: "lin", label: "Linear" }, { value: "log", label: "Logarithmic" }] },
    ],

    init() {
      this._lambda = 2;
      this._log = false;
      this._reset();
    },

    _reset() {
      this._s = { idx: 0, caughtUp: false };
      this._hist = new Float64Array(K_MAX + 1);
      this._n = 0;                     // windows closed
      this._sum = 0;
      this._sumSq = 0;
      this._est = 0;                   // Σ of the estimated variance ratio, one per window
      this._start = START;
      this._end = START + this._lambda * Math.log(START);
      this._in = 0;                    // primes in the open window
      this._x = 2;
    },

    onControl(id, v) {
      if (id === "iw-lambda") { this._lambda = Number(v); this._reset(); }
      if (id === "iw-scale") this._log = v === "log";
    },

    update(primes, currentIndex) {
      const hist = this._hist, lambda = this._lambda;
      let start = this._start, end = this._end, c = this._in;
      U.scanPrimes(this._s, primes, currentIndex, (p) => {
        if (p < START) return;
        while (p >= end) {             // close this window (and any empty ones after it)
          hist[c < K_MAX ? c : K_MAX]++;
          this._n++;
          this._sum += c;
          this._sumSq += c * c;
          const ln = Math.log(start);
          this._est += Math.max(0, 1 - (Math.log(lambda * ln) + MS_CONST) / ln);
          start = end;
          end = start + lambda * Math.log(start);
          c = 0;
        }
        c++;
        this._x = p;
      });
      this._start = start; this._end = end; this._in = c;
    },

    draw(ctx, w, h) {
      U.clear(ctx, w, h);
      const panelW = w > 760 ? 250 : 0;
      const A = U.area(w, h, { l: 62, r: 20 + panelW, t: 34, b: 54 });
      const n = this._n;
      if (!A || n < 50) { U.reading(ctx, w, h, this._s); return; }
      const hist = this._hist;
      const mean = this._sum / n;
      const variance = this._sumSq / n - mean * mean;

      // Poisson with the same mean
      const pois = new Float64Array(K_MAX + 1);
      pois[0] = Math.exp(-mean);
      for (let k = 1; k <= K_MAX; k++) pois[k] = pois[k - 1] * mean / k;

      // Bars out to the last count that matters
      let kTop = 1;
      for (let k = 0; k <= K_MAX; k++) if (hist[k] > 0 || pois[k] * n > 0.5) kTop = k;
      const floor = 0.3 / n;           // log scale: below a third of one window
      let peak = 0;
      for (let k = 0; k <= kTop; k++) peak = Math.max(peak, hist[k] / n, pois[k]);
      const lo = this._log ? Math.pow(10, Math.floor(Math.log10(floor))) : 0;
      const hi = this._log ? 1 : peak * 1.08;
      const py = U.yAxis(ctx, A, lo, hi, {
        log: this._log, label: "share of windows",
        format: (v) => this._log ? (v >= 0.01 ? String(v) : v.toExponential(0)) : (v * 100).toFixed(peak < 0.1 ? 1 : 0) + "%",
      });
      const bw = A.w / (kTop + 1);
      const px = (k) => A.x + (k + 0.5) * bw;
      const yOf = (v) => py(this._log ? Math.max(v, lo) : v);

      // Measured: bars
      ctx.fillStyle = "rgba(90,215,190,0.75)";
      for (let k = 0; k <= kTop; k++) {
        if (hist[k] === 0) continue;
        const y = yOf(hist[k] / n);
        ctx.fillRect(px(k) - bw * 0.4, y, bw * 0.8, A.y + A.h - y);
      }
      // Poisson: a line with dots
      ctx.save();
      ctx.beginPath(); ctx.rect(A.x, A.y - 4, A.w, A.h + 5); ctx.clip();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k <= kTop; k++) { if (k === 0) ctx.moveTo(px(k), yOf(pois[k])); else ctx.lineTo(px(k), yOf(pois[k])); }
      ctx.stroke();
      ctx.fillStyle = "#fff";
      const dot = Math.max(1.5, Math.min(3.5, bw * 0.18));
      for (let k = 0; k <= kTop; k++) {
        ctx.beginPath(); ctx.arc(px(k), yOf(pois[k]), dot, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // Across: the count
      ctx.fillStyle = "#555";
      ctx.font = "10px monospace";
      ctx.textAlign = "center";
      const kstep = Math.max(1, U.niceStep((kTop + 1) / Math.max(2, A.w / 34)));
      for (let k = 0; k <= kTop; k += kstep) ctx.fillText(String(k), px(k), A.y + A.h + 14);
      ctx.fillText("primes in the window", A.x + A.w / 2, A.y + A.h + 30);

      U.legend(ctx, A.x + A.w - 190, A.y + 12, [
        { color: "rgb(90,215,190)", text: "■ windows counted" },
        { color: "#fff", text: "● Poisson, same average" },
      ]);

      if (panelW) {
        const x0 = w - panelW + 8;
        const ratio = variance / mean, est = this._est / n;
        ctx.font = "11px monospace";
        ctx.textAlign = "left";
        const line = (text, y, color = "#ccc") => { ctx.fillStyle = color; ctx.fillText(text, x0, A.y + y); };
        line(`${n.toLocaleString()} windows`, 4, "#888");
        line(`each ${this._lambda} × ln x long`, 19, "#888");
        line(`(now ${(this._lambda * Math.log(this._x)).toFixed(1)} numbers)`, 34, "#888");
        line(`average:   ${mean.toFixed(4)}`, 62);
        line(`variance:  ${variance.toFixed(4)}`, 77);
        line("variance ÷ average", 105);
        line(ratio.toFixed(4), 123, "rgb(90,215,190)");
        line("Poisson would give 1.", 141, "#888");
        line("Montgomery–Soundararajan", 169);
        line("estimate for this run:", 184);
        line(est.toFixed(4), 202, "#ffd070");
        line("(rough for short windows)", 217, "#666");
        const notes = ["The bars are narrower", "than the dots: primes", "are spread more evenly", "than chance would", "spread them."];
        notes.forEach((t, k) => line(t, 247 + k * 14, "#666"));
      }

      U.title(ctx, `Primes per window of ${this._lambda} × ln x, up to ${this._x.toLocaleString()}`, A.x + A.w / 2);
      U.reading(ctx, w, h, this._s);
    },

    resize() {},
    cleanup() { this._hist = null; }
  };
  window.PRIME_MODES["interval-counts"] = mode;
})();
