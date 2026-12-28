// TraceBrush - turns a stream of pointer samples into evenly spaced dabs.
//
// Samples are joined with quadratic curves through their midpoints, which
// smooths the path while staying at most half a segment behind the pointer.
// The last half segment is drawn when the stroke ends.
(function () {
  'use strict';
  const HP = window.HP;

  const REF_SPACING = 0.1;   // the spacing the per-dab rates are quoted at

  class Stroke {
    constructor(engine) {
      this.e = engine;
      this.active = false;
      this.d = {
        x: 0, y: 0, radius: 1, dirX: 1, dirY: 0,
        rate: 0, lift: 0, show: 0, dryness: 0, wet: 1, travel: 0, cover: 0, seed: 0, load: 1
      };
    }

    // pt: { x, y, p } in canvas pixels, pressure 0..1
    // s:  { size, strength, flow, water } from the sliders, each 0..1 except size
    // paintAt: optional (x, y, radius) => paint, asked before every dab, for
    //     a brush whose colour follows where it is. It may return null to
    //     keep the colour it has.
    begin(pt, brush, s, paint, paintAt) {
      this.brush = brush;
      this.paintAt = paintAt || null;
      this.size = s.size;
      this.flow = s.flow;
      this.active = true;
      this.travel = 0;
      this.sinceDab = 0;
      this.spacingPx = 1;
      this.hasDir = false;
      this.last = pt;
      this.lastMid = pt;
      this.count = 1;
      this.d.dirX = 1;
      this.d.dirY = 0;
      // `rand`, when set, stands in for chance, so a painting can be repeated.
      this.d.seed = (this.rand || Math.random)() * 100;

      this.e.beginStroke({
        aspect: brush.aspect,
        hardness: brush.hardness,
        vehicle: brush.vehicle,
        erase: brush.erase,
        perm: brush.perm,
        water: brush.water * s.water,
        waterHard: brush.waterHard,
        oil: brush.oil,
        pickup: brush.pickup,
        pickSens: brush.pickSens,
        refill: brush.refill,
        sample: brush.sample,
        // Loose pigment with no water or oil has to be settled by the sim.
        settles: brush.lift > 0 || (brush.vehicle === 1 && brush.oil === 0 && !brush.erase),
        bristleCount: brush.bristles[0],
        bristleTooth: brush.bristles[3],
        tipOutline: brush.tip[0],
        hairWidth: brush.tip[1],
        hairClump: brush.tip[2],
        tipRagged: brush.tip[3],
        hairLength: brush.hair[0],
        hairWander: brush.hair[1],
        tipPoint: brush.hair[2],
        grainAmount: brush.grain[0],
        grainSoft: brush.grain[2],
        grainFill: brush.grain[3],
        grainBuild: brush.grain[4] || 0
      }, paint);

      // The first dab waits until the stroke has a direction, so the hairs
      // of the tip land pointing the way the stroke goes. A tap that never
      // moves is drawn when it ends.
      this.pending = true;
    }

    add(pt) {
      if (!this.active) return;
      const last = this.last;
      const moved = Math.hypot(pt.x - last.x, pt.y - last.y);
      if (moved < 0.4) {
        last.p = Math.max(last.p, pt.p);
        return;
      }
      if (this.pending) {
        this.pending = false;
        this.d.dirX = (pt.x - last.x) / moved;
        this.d.dirY = (pt.y - last.y) / moved;
        this.hasDir = true;
        this._emit(last.x, last.y, last.p, true);
      }
      const mid = { x: (last.x + pt.x) / 2, y: (last.y + pt.y) / 2, p: (last.p + pt.p) / 2 };
      if (this.count === 1) this._line(last, mid);
      else this._curve(this.lastMid, last, mid);
      this.lastMid = mid;
      this.last = pt;
      this.count++;
    }

    end() {
      if (!this.active) return;
      if (this.pending) {
        this.pending = false;
        this._emit(this.last.x, this.last.y, this.last.p, true);
      }
      if (this.count > 1) this._line(this.lastMid, this.last);
      this.active = false;
      this.e.endStroke();
    }

    _curve(a, c, b) {
      const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y);
      const n = Math.max(2, Math.ceil(len / 2));
      let px = a.x, py = a.y, pp = a.p;
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const u = 1 - t;
        const x = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
        const y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
        const p = a.p + (b.p - a.p) * t;
        this._segment(px, py, pp, x, y, p);
        px = x;
        py = y;
        pp = p;
      }
    }

    _line(a, b) {
      this._segment(a.x, a.y, a.p, b.x, b.y, b.p);
    }

    _segment(x0, y0, p0, x1, y1, p1) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) return;
      let nx = dx / len;
      let ny = dy / len;

      // The brush turns to follow the stroke but does not spin round when the
      // direction reverses, so scrubbing back and forth keeps its bristles.
      const d = this.d;
      if (!this.hasDir) {
        d.dirX = nx;
        d.dirY = ny;
        this.hasDir = true;
      } else {
        if (nx * d.dirX + ny * d.dirY < 0) {
          nx = -nx;
          ny = -ny;
        }
        const k = Math.min(1, len / Math.max(2, this.size * 0.5));
        const mx = d.dirX + (nx - d.dirX) * k;
        const my = d.dirY + (ny - d.dirY) * k;
        const m = Math.hypot(mx, my) || 1;
        d.dirX = mx / m;
        d.dirY = my / m;
      }

      let pos = 0;
      while (this.sinceDab + (len - pos) >= this.spacingPx) {
        pos += this.spacingPx - this.sinceDab;
        this.travel += this.spacingPx;
        this.sinceDab = 0;
        const t = pos / len;
        this._emit(x0 + dx * t, y0 + dy * t, p0 + (p1 - p0) * t, false);
      }
      this.sinceDab += len - pos;
    }

    _emit(x, y, p, first) {
      const b = this.brush;
      const d = this.d;
      const light = 1 - p;
      // A hand never holds a brush perfectly evenly: the width breathes.
      const t = this.travel / this.size;
      const sway = b.wobble * (0.6 * Math.sin(t * 1.3 + d.seed) + 0.4 * Math.sin(t * 2.9 + d.seed * 2.7));
      const radius = Math.max(0.6, this.size * (1 - b.sizeP * light) * (1 + sway) / 2);
      // Rates are per dab at the reference spacing; denser dabs each do less
      // so a stroke looks the same whatever its spacing. A stationary first
      // dab gets several dabs' worth so a tap leaves a mark.
      const power = (b.spacing / REF_SPACING) * (first ? 4 : 1);
      const rate = Math.min(0.98, b.rate * this.flow * (1 - b.flowP * light));
      const load = b.depletion > 0 ? Math.exp(-this.travel / (b.depletion * this.size)) : 1;

      d.x = x;
      d.y = y;
      d.radius = radius;
      d.rate = 1 - Math.pow(1 - rate, power);
      d.lift = 1 - Math.pow(1 - b.lift, power);
      // How dry the brush is here: it has run low, or is barely pressed.
      const dry = (1 - load) * 1.1 + light * b.dryP;
      d.dryness = b.bristles[2] + dry;
      d.show = b.bristles[0] > 0 ? b.bristles[1] + (1 - b.bristles[1]) * Math.min(1, dry * 2.5) : 0;
      // A dry brush has little water left to put down, so its marks stay put.
      d.wet = b.bristles[0] > 0 ? 1 - 0.8 * Math.min(1, dry * 1.5) : 1;
      d.travel = t * 2;
      d.cover = b.grain[1] * (0.35 + 0.65 * p);
      d.load = load;
      if (this.paintAt) {
        const paint = this.paintAt(x, y, radius);
        if (paint) this.e.setPaint(paint);
      }
      this.e.dab(d);

      this.spacingPx = Math.max(0.7, b.spacing * 2 * radius);
    }
  }

  Stroke.REF_SPACING = REF_SPACING;
  HP.Stroke = Stroke;
})();
