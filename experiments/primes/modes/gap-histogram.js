// Gap Histogram — how often each gap size happens, one row per size.
//
// Turned on its side: gap sizes run down the page and each bar reaches right as
// far as that size is common. The list goes all the way to the widest gap found
// so far, so scroll down (wheel or drag) through rarer and rarer large gaps.
(function() {
  const ROW_H = 16;        // px per gap size
  const HEAD = 52;         // px above the list: title and count axis
  const LABEL_W = 44;      // px for the gap size at the left of each row
  const TEXT_W = 190;      // px kept at the right for the count text
  const BG = "#0a0a1a";

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const mode = {
    label: "Gap Histogram",
    controls: [
      { type: "select", id: "hist-yscale", label: "Scale", default: "log",
        options: [
          { value: "log", label: "Logarithmic" },
          { value: "linear", label: "Linear" }
        ]
      }
    ],

    init(ctx, canvas, primes) {
      this._canvas = canvas;
      this._counts = null;
      this._maxGap = 2;
      this._total = 0;
      this._yScale = "log";
      this._scroll = 0;
      this._maxScroll = 0;
      this._dragY = null;
      this._onWheel = (e) => {
        if (this._maxScroll === 0) return;
        e.preventDefault();
        this._scroll = clamp(this._scroll + e.deltaY, 0, this._maxScroll);
      };
      this._onDown = (e) => { this._dragY = e.clientY; };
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
      if (id === "hist-yscale") this._yScale = value;
    },
    update(primes) {
      // The engine keeps a count per gap size, indexed by half the gap
      this._counts = primes.run.gapCounts;
      this._maxGap = Math.max(2, primes.run.maxGap);
      this._total = primes.run.index;
    },
    draw(ctx, w, h) {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, w, h);
      const gc = this._counts;
      if (!gc) return;

      const rows = this._maxGap / 2; // gaps 2, 4, ... maxGap
      let maxCount = 1;
      for (let k = 1; k <= rows; k++) if (gc[k] > maxCount) maxCount = gc[k];
      const log = this._yScale === "log";
      const scale = (v) => v <= 0 ? 0 : log ? Math.log(v + 1) / Math.log(maxCount + 1) : v / maxCount;

      const x0 = LABEL_W;
      const barRoom = Math.max(40, w - x0 - TEXT_W);
      const room = Math.max(ROW_H, h - HEAD);
      this._maxScroll = Math.max(0, rows * ROW_H - room);
      this._scroll = clamp(this._scroll, 0, this._maxScroll);

      // Count axis: grid lines through the list, values in the header
      ctx.font = "10px monospace";
      ctx.textAlign = "center";
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const x = Math.round(x0 + t * barRoom) + 0.5;
        const val = log ? Math.round(Math.pow(maxCount + 1, t) - 1) : Math.round(maxCount * t);
        ctx.strokeStyle = "#1a1a3a";
        ctx.beginPath(); ctx.moveTo(x, HEAD - 6); ctx.lineTo(x, h); ctx.stroke();
        ctx.fillStyle = "#555";
        ctx.fillText(val.toLocaleString(), clamp(x, x0 + 20, w - 30), HEAD - 10);
      }

      // Rows
      ctx.save();
      ctx.beginPath(); ctx.rect(0, HEAD, w, room); ctx.clip();
      const first = Math.max(1, Math.floor(this._scroll / ROW_H) + 1);
      const last = Math.min(rows, Math.ceil((this._scroll + room) / ROW_H) + 1);
      for (let k = first; k <= last; k++) {
        const gap = 2 * k;
        const count = gc[k];
        const y = HEAD + (k - 1) * ROW_H - this._scroll;
        const t = scale(count);
        ctx.textAlign = "right";
        ctx.font = "11px monospace";
        ctx.fillStyle = count ? "#aaa" : "#444";
        ctx.fillText(String(gap), x0 - 8, y + 12);
        if (count) {
          const hue = 240 - Math.min(1, gap / 240) * 180;
          ctx.fillStyle = `hsl(${hue}, 75%, ${30 + t * 30}%)`;
          ctx.fillRect(x0, y + 2, Math.max(1, t * barRoom), ROW_H - 3);
        }
        ctx.textAlign = "left";
        ctx.fillStyle = count ? "#888" : "#444";
        const text = count ? count.toLocaleString() : "not yet found";
        ctx.fillText(text, x0 + Math.max(1, t * barRoom) + 6, y + 12);
      }
      ctx.restore();

      // Scroll position
      if (this._maxScroll > 0) {
        const track = room - 4;
        const thumb = Math.max(20, track * room / (rows * ROW_H));
        ctx.fillStyle = "rgba(255,255,255,0.25)";
        ctx.fillRect(w - 5, HEAD + 2 + (track - thumb) * this._scroll / this._maxScroll, 3, thumb);
      }

      // Title
      ctx.fillStyle = "#888";
      ctx.font = "13px monospace";
      ctx.textAlign = "center";
      ctx.fillText(`Gap Size Distribution: ${this._total.toLocaleString()} gaps, widest ${this._maxGap}`, w / 2, 18);
      ctx.fillStyle = "#555";
      ctx.font = "10px monospace";
      ctx.textAlign = "left";
      ctx.fillText("gap ↓   how often →" + (this._maxScroll > 0 ? "   (scroll for larger gaps)" : ""), 8, 32);
    },
    resize() {},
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
      this._counts = null;
    }
  };
  window.PRIME_MODES["gap-histogram"] = mode;
})();
