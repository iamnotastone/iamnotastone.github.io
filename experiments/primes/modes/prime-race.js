// Prime Race — Chebyshev's bias.
//
// Sort the primes by their remainder mod 4. Both kinds, 4k+3 and 4k+1, get half of
// all primes in the long run (Dirichlet), yet the 4k+3 team is ahead almost all the
// time: Chebyshev noticed in 1853. The 4k+1 team first takes the lead at 26,861
// (Leech, 1957) and holds it for one prime. Littlewood proved in 1914 that the lead
// changes hands infinitely often all the same.
//
// Rubinstein & Sarnak (1994) explained it, assuming the Riemann Hypothesis and more:
// the lead, measured in units of √x / ln x, wanders around 1, not 0, because the
// losing team's numbers can be squares and the winners' cannot. On a log scale of x
// the 4k+3 team leads 99.59% of the time; mod 3, the 3k+2 team leads 99.9%, and
// first falls behind at 608,981,813,029 (Bays & Hudson, 1978), beyond what is kept
// here.
//
// The line is the lead; the band is its lowest to highest within each sliver of x.
(function() {
  const U = window.PrimeUtil;
  const PER_DECADE = 200;              // slivers of x per power of ten
  const DECADES = 10;                  // the kept primes end below 10^10
  const BUCKETS = PER_DECADE * DECADES;
  const RACES = {
    4: { mod: 4, ahead: [3], behind: [1], a: "4k+3", b: "4k+1", note: "first change: 26,861 (Leech, 1957)" },
    3: { mod: 3, ahead: [2], behind: [1], a: "3k+2", b: "3k+1", note: "first change: 608,981,813,029, past 2³²" },
    10: { mod: 10, ahead: [3, 7], behind: [1, 9], a: "ending in 3 or 7", b: "ending in 1 or 9", note: "1 and 9 are the squares mod 10" },
  };

  const mode = {
    label: "Prime Race",
    controls: [
      { type: "select", id: "pr-race", label: "Race", default: "4", options: [
        { value: "4", label: "4k+3 against 4k+1" },
        { value: "3", label: "3k+2 against 3k+1" },
        { value: "10", label: "Last digit 3, 7 against 1, 9" },
      ] },
      { type: "select", id: "pr-view", label: "Show", default: "norm", options: [
        { value: "norm", label: "Lead in units of √x / ln x" },
        { value: "raw", label: "Lead in primes" },
      ] },
    ],

    init(ctx, canvas) {
      this._race = RACES[4];
      this._view = "norm";
      this._mouse = U.trackMouse(canvas);
      this._reset();
    },

    _reset() {
      this._s = { idx: 0, caughtUp: false };
      this._lo = new Float64Array(BUCKETS).fill(Infinity);
      this._hi = new Float64Array(BUCKETS).fill(-Infinity);
      this._b = 0;                      // current sliver
      this._nextX = Math.pow(10, 1 / PER_DECADE);
      this._d = 0;                      // the lead: ahead team − behind team
      this._a = 0;
      this._bCount = 0;
      this._x = 2;
      this._firstBehind = 0;            // first prime at which the "behind" team leads
      this._behindN = 0;                // primes at which it leads
      this._changes = 0;                // times the leader changed
      this._leader = 0;
      const tab = this._tab = new Int8Array(this._race.mod);
      for (const r of this._race.ahead) tab[r] = 1;
      for (const r of this._race.behind) tab[r] = -1;
    },

    onControl(id, v) {
      if (id === "pr-race") { this._race = RACES[v]; this._reset(); }
      if (id === "pr-view") this._view = v;
    },

    update(primes, currentIndex) {
      const tab = this._tab, mod = this._race.mod, lo = this._lo, hi = this._hi;
      let d = this._d, b = this._b, nextX = this._nextX, a = this._a, bc = this._bCount;
      let leader = this._leader, last = this._x;
      U.scanPrimes(this._s, primes, currentIndex, (p) => {
        const s = tab[p % mod];
        if (s > 0) a++; else if (s < 0) bc++;
        d += s;
        while (p >= nextX && b < BUCKETS - 1) { b++; nextX = Math.pow(10, (b + 1) / PER_DECADE); }
        if (d < lo[b]) lo[b] = d;
        if (d > hi[b]) hi[b] = d;
        if (d < 0) {
          this._behindN++;
          if (!this._firstBehind) this._firstBehind = p;
        }
        const now = d > 0 ? 1 : d < 0 ? -1 : 0;
        if (now !== 0 && now !== leader) { if (leader !== 0) this._changes++; leader = now; }
        last = p;
      });
      this._d = d; this._b = b; this._nextX = nextX; this._a = a; this._bCount = bc;
      this._leader = leader; this._x = last;
    },

    draw(ctx, w, h) {
      U.clear(ctx, w, h);
      const A = U.area(w, h, { l: 62, r: 34, t: 88, b: 54 });
      if (!A || this._s.idx < 30) { U.reading(ctx, w, h, this._s); return; }
      const R = this._race, norm = this._view === "norm";
      const lo = this._lo, hi = this._hi;
      const bx = (b) => Math.pow(10, (b + 0.5) / PER_DECADE);
      const unit = (x) => Math.sqrt(x) / Math.log(x);
      const scale = (b) => norm ? 1 / unit(bx(b)) : 1;
      const first = PER_DECADE;         // drawn from x = 10

      let ymin = norm ? -0.5 : 0, ymax = norm ? 2 : 1;
      for (let b = first + (norm ? PER_DECADE : 0); b <= this._b; b++) {
        if (lo[b] === Infinity) continue;
        const k = scale(b);
        if (lo[b] * k < ymin) ymin = lo[b] * k;
        if (hi[b] * k > ymax) ymax = hi[b] * k;
      }
      const pad = (ymax - ymin) * 0.06;
      ymin -= pad; ymax += pad;

      const lx0 = 1, lx1 = Math.max(3, Math.ceil(Math.log10(this._x) + 0.05));
      const px = U.logPrimeAxis(ctx, A, lx0, lx1, "x (log scale)");
      const py = U.yAxis(ctx, A, ymin, ymax, {
        label: norm ? `lead of ${R.a}, in units of √x / ln x` : `lead of ${R.a}, in primes`,
        format: (v) => norm ? v.toFixed(1) : U.fmt(Math.abs(v)).replace(/^/, v < 0 ? "−" : ""),
      });

      ctx.save();
      ctx.beginPath(); ctx.rect(A.x, A.y, A.w, A.h); ctx.clip();

      // Level, and the size the lead is expected to have
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(A.x, py(0)); ctx.lineTo(A.x + A.w, py(0)); ctx.stroke();
      ctx.strokeStyle = "rgba(255,200,60,0.7)";
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (norm) { ctx.moveTo(A.x, py(1)); ctx.lineTo(A.x + A.w, py(1)); }
      else for (let b = first; b <= this._b; b++) {
        const x = px(bx(b)), y = py(unit(bx(b)));
        if (b === first) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Band: lowest to highest lead in each sliver; line: its middle
      ctx.fillStyle = "rgba(90,215,190,0.28)";
      ctx.beginPath();
      let started = false;
      for (let b = first; b <= this._b; b++) {
        if (lo[b] === Infinity) continue;
        const x = px(bx(b)), y = py(hi[b] * scale(b));
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      for (let b = this._b; b >= first; b--) {
        if (lo[b] === Infinity) continue;
        ctx.lineTo(px(bx(b)), py(lo[b] * scale(b)));
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgb(90,215,190)";
      ctx.lineWidth = 1.5;
      ctx.lineJoin = "round";
      ctx.beginPath();
      started = false;
      for (let b = first; b <= this._b; b++) {
        if (lo[b] === Infinity) continue;
        const x = px(bx(b)), y = py((lo[b] + hi[b]) / 2 * scale(b));
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Slivers where the other team got in front
      ctx.fillStyle = "#ff5a4a";
      for (let b = first; b <= this._b; b++) {
        if (lo[b] < 0) ctx.fillRect(px(bx(b)) - 1, py(0) - 1, 2, Math.max(3, py(lo[b] * scale(b)) - py(0) + 1));
      }
      if (this._firstBehind) {
        const x = px(this._firstBehind);
        ctx.strokeStyle = "rgba(255,90,74,0.7)";
        ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(x, A.y); ctx.lineTo(x, A.y + A.h); ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = "11px monospace";
        ctx.textAlign = x > A.x + A.w - 220 ? "right" : "left";
        ctx.fillText(`${R.b} first leads at ${this._firstBehind.toLocaleString()}`, x + (ctx.textAlign === "left" ? 5 : -5), A.y + A.h - 8);
      }
      ctx.restore();

      // Scoreboard
      const total = this._s.idx;
      const lines = [
        { color: "rgb(90,215,190)", text: `${R.a}: ${this._a.toLocaleString()}` },
        { color: "#aaa", text: `${R.b}: ${this._bCount.toLocaleString()}` },
        { color: "#ddd", text: `lead: ${this._d >= 0 ? "+" : "−"}${Math.abs(this._d).toLocaleString()}  (${(this._d / unit(this._x)).toFixed(2)} × √x / ln x)` },
        { color: this._firstBehind ? "#ff8a7a" : "#888", text: this._firstBehind
          ? `${R.b} led at ${this._behindN.toLocaleString()} primes (${(100 * this._behindN / total).toPrecision(2)}%); ${this._changes} lead changes`
          : `${R.b} has never led so far` },
        { color: "rgba(255,200,60,0.9)", text: norm ? "- - 1: where the lead hovers (Rubinstein–Sarnak)" : "- - √x / ln x: the lead's typical size" },
        { color: "#666", text: R.note },
      ];
      ctx.font = "11px monospace";
      ctx.textAlign = "left";
      // Two columns of three, between the title and the plot
      lines.forEach((l, k) => {
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, A.x + (k < 3 ? 0 : Math.max(250, A.w * 0.45)), 40 + (k % 3) * 15);
      });

      // Hover: the lead in the sliver under the pointer
      const m = this._mouse;
      if (m.inside && m.x >= A.x && m.x <= A.x + A.w && m.y >= A.y && m.y <= A.y + A.h) {
        const b = Math.floor((lx0 + (m.x - A.x) / A.w * (lx1 - lx0)) * PER_DECADE);
        if (b >= first && b <= this._b && lo[b] !== Infinity) {
          ctx.strokeStyle = "rgba(170,170,255,0.5)";
          ctx.beginPath(); ctx.moveTo(m.x, A.y); ctx.lineTo(m.x, A.y + A.h); ctx.stroke();
          ctx.fillStyle = "#aaf";
          ctx.textAlign = m.x > A.x + A.w - 260 ? "right" : "left";
          ctx.fillText(`near ${U.fmt(bx(b))}: lead ${lo[b]} to ${hi[b]}`, m.x + (ctx.textAlign === "left" ? 6 : -6), A.y + A.h - 24);
        }
      }

      U.title(ctx, `Prime race: ${R.a} against ${R.b}, up to ${this._x.toLocaleString()}`, A.x + A.w / 2);
      U.reading(ctx, w, h, this._s);
    },

    resize() {},
    cleanup() { if (this._mouse) this._mouse.stop(); this._lo = null; this._hi = null; }
  };
  window.PRIME_MODES["prime-race"] = mode;
})();
