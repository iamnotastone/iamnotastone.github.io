// TraceBrush - autopaint: paints the trace image by itself, in one of two
// ways. The first, for photographs and footage:
//
// Works from the largest brush to the smallest. The first brush covers the
// picture; each one after it looks at what is on the canvas so far and puts
// strokes only where that still differs from the image. Strokes run along
// the edges in the image, take their colour from where they start, and end
// where the image stops being that colour.
//
// Painting time goes with the number of dabs: strokes x length / dab spacing.
(function () {
  'use strict';
  const HP = window.HP;

  // The picture is studied at its own size, but at no more than this width.
  const STUDY_WIDTH = 960;
  const SLICE_MS = 14;       // how long to paint before giving the page a turn

  // Gives the page a turn. Not a timer: those are slowed to a crawl when
  // the page is not on screen, and a long painting should keep going then.
  const chan = new MessageChannel();
  let wake = null;
  chan.port1.onmessage = () => {
    const w = wake;
    wake = null;
    if (w) w();
  };
  const tick = () => new Promise(r => {
    wake = r;
    chan.port2.postMessage(0);
  });

  // A fixed random number for a place, so that the same settings always
  // give the same strokes.
  function hash(a, b, c) {
    let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // Box blur of a picture held as three bytes per pixel, radius r, done
  // twice so it has no hard corners.
  function blur(src, W, H, r) {
    if (r <= 0) return src;
    const SW = W + 1;
    const sum = new Int32Array(SW * (H + 1));
    let from = src;
    for (let pass = 0; pass < 2; pass++) {
      const out = new Uint8Array(W * H * 3);
      for (let c = 0; c < 3; c++) {
        for (let y = 0; y < H; y++) {
          let row = 0;
          for (let x = 0; x < W; x++) {
            row += from[(y * W + x) * 3 + c];
            sum[(y + 1) * SW + x + 1] = sum[y * SW + x + 1] + row;
          }
        }
        for (let y = 0; y < H; y++) {
          const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
          for (let x = 0; x < W; x++) {
            const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
            out[(y * W + x) * 3 + c] =
              (sum[y1 * SW + x1] - sum[y0 * SW + x1] - sum[y1 * SW + x0] + sum[y0 * SW + x0]) / ((y1 - y0) * (x1 - x0));
          }
        }
      }
      from = out;
    }
    return from;
  }

  // Settings, in the units the sliders show.
  //   brush      which medium paints
  //   passes     how many brush sizes, from `largest` down to `smallest`
  //              (diameters in canvas pixels)
  //   length     longest stroke, in brush diameters
  //   gap        distance between strokes, as a percentage of the brush size
  //   tolerance  how far the painting may differ from the image (0..765,
  //              summed over red, green and blue) before a smaller brush
  //              goes in; each smaller brush tolerates more
  //   limit      most strokes any brush after the first may make; the places
  //              furthest off come first
  //   edge       a stroke ends where the image differs this much from its colour
  //   follow     how strongly strokes turn to run along edges, percent
  //   angle      which way strokes run on flat ground, degrees
  //   wander     how much that direction drifts across the picture, percent
  //   smoothing  how far the image is smoothed for each brush, percent
  //   vary       random change of each stroke's colour, percent
  //   strength, flow, water, pressure   as for painting by hand, percent
  //   fade       makes the paint more transparent from one brush to the
  //              next, percent: above 0 the last brush is that much less
  //              opaque than the first; below 0 it is the first that is less
  //              opaque than the last
  //   spacing    distance between dabs, percent of the brush size
  //   seed       a different number gives a different arrangement of strokes
  //   fill       the first brush covers the whole picture
  //   dry        dry the paint before each smaller brush
  //   dryEnd     dry the paint when the last brush is done
  //   spread     seconds wet paint is left to flow each time before it is dried
  //   method     'coarse' (large brush to small, all of the above) or 'wash'
  //              (line and wash, further down, which uses only seed and wash)
  //   wash       the settings of the line-and-wash method
  //   layers     null, or the brushes set one by one (largest first), in
  //              place of what passes, largest, smallest, length, gap,
  //              tolerance, limit, edge, smoothing, spacing and fade would
  //              give. Each is { size, length, gap, tolerance, limit, edge,
  //              smoothing, spacing, opacity } in the units above; limit 0
  //              is no limit, and opacity (percent) is how opaque the brush
  //              paints, 100 being what the paint strength gives.
  function defaults(rect) {
    const w = rect ? rect.w : STUDY_WIDTH;
    return {
      brush: 'oil',
      passes: 4,
      largest: Math.max(8, Math.min(300, Math.round(w * 70 / 960))),
      smallest: Math.max(2, Math.min(60, Math.round(w * 4 / 960))),
      length: 3,
      gap: 50,
      tolerance: 20,
      limit: 3000,
      edge: 65,
      follow: 100,
      angle: -20,
      wander: 60,
      smoothing: 100,
      vary: 6,
      strength: 100,
      fade: 0,
      flow: 100,
      water: 45,
      pressure: 95,
      spacing: 16,
      seed: 1,
      fill: true,
      dry: true,
      dryEnd: false,
      spread: 0,
      layers: null,
      method: 'coarse',
      wash: washDefaults(rect)
    };
  }

  // The brushes the sliders give, largest first, as they would be set one
  // by one.
  function derive(o) {
    const big = Math.max(1, o.largest);
    const small = Math.min(big, Math.max(1, o.smallest));
    const out = [];
    const fade = (o.fade || 0) / 100;
    for (let i = 0; i < o.passes; i++) {
      // How far along from the first brush (0) to the last (1).
      const t = o.passes > 1 ? i / (o.passes - 1) : 0;
      out.push({
        size: big * Math.pow(small / big, t),
        length: o.length,
        gap: o.gap,
        // Each smaller brush tolerates more, and stops sooner at an edge.
        tolerance: i === 0 ? o.tolerance : o.tolerance * Math.pow(1.75, i - 1),
        limit: o.limit,
        edge: o.edge * (i === 0 ? 1.4 : i === 1 ? 1.1 : 0.92),
        smoothing: o.smoothing,
        spacing: o.spacing,
        opacity: 100 * (1 - (o.passes > 1 ? (fade > 0 ? fade * t : -fade * (1 - t)) : 0))
      });
    }
    return out;
  }

  // Reflectance of a paint layer (absorption K, scattering S) on a ground
  // of reflectance Rg: the same Kubelka-Munk sum the display uses.
  function reflect(K, S, Rg) {
    S = Math.max(S, 1e-7);
    K = Math.max(K, 0);
    const a = 1 + K / S;
    const b = Math.sqrt(Math.max(a * a - 1, 1e-9));
    const x = b * S;
    let bc;
    if (x <= 0.01) {
      bc = (1 + x * x / 3) / S;
    } else {
      const e = Math.exp(-2 * x);
      bc = b * (1 + e) / Math.max(1 - e, 1e-6);
    }
    return (1 - Rg * (a - bc)) / (a - Rg + bc);
  }

  // How well paint (three absorptions and a scattering), laid `amount`
  // thick, hides what is under it: 0 not at all, 1 completely. Measured as
  // how much of the difference between white and black ground it removes.
  function hiding(paint, amount) {
    let show = 0;
    for (let i = 0; i < 3; i++) {
      show += reflect(paint[i] * amount, paint[3] * amount, 1) - reflect(paint[i] * amount, paint[3] * amount, 0);
    }
    return 1 - show / 3;
  }

  // How much to thin a paint so that it hides `share` as well as it does
  // unthinned. Halving the paint does not halve how well it hides - thick
  // oil hides almost as well at half strength - so this is found by trial.
  function thinFor(paint, share) {
    if (share >= 1) return 1;
    const want = hiding(paint, 1) * share;
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (hiding(paint, mid) < want) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // The brushes for a set of settings, largest first, as the painter uses
  // them. `scale` is canvas pixels per pixel of the studied image.
  // How much of the paint at a spot one pass of the brush replaces with its
  // own: the dabs lie `aspect / spacing` deep, each working at the brush's
  // rate (see Stroke._emit, which makes this the same at any spacing).
  function worked(brush, flow) {
    return 1 - Math.pow(1 - Math.min(0.98, brush.rate * flow), (brush.aspect || 1) / HP.Stroke.REF_SPACING);
  }

  // The flow at which a pass of the brush works in only `share` of what it
  // would at `flow`.
  function flowFor(brush, flow, share) {
    if (share >= 1) return flow;
    const rate = 1 - Math.pow(1 - share * worked(brush, flow), HP.Stroke.REF_SPACING / (brush.aspect || 1));
    return rate / brush.rate;
  }

  function layersFor(o, scale) {
    const rows = o.layers && o.layers.length ? o.layers : derive(o);
    return rows.map((r, i) => {
      const px = r.size / scale;
      const cover = i === 0 && o.fill;
      return {
        size: r.size,
        length: r.length,
        gap: r.gap / 100,
        spacing: r.spacing / 100,
        opacity: (r.opacity === undefined ? 100 : r.opacity) / 100,
        blur: Math.round(px * 0.15 * r.smoothing / 100),
        // The comparison is smoothed too, so that fine texture (grass,
        // water) does not call for the small brushes everywhere.
        judge: Math.max(1, Math.min(3, Math.round(px / 5))),
        miss: cover ? -1 : r.tolerance,
        most: cover ? 0 : r.limit,
        edge: r.edge
      };
    });
  }

  // Where one brush's strokes go. src: the image; ref: the image smoothed
  // for this brush; canvas: the painting so far (null to paint everywhere).
  function plan(L, n, o, pic, ref, canvas) {
    const { W, H, scale, src } = pic;
    const cell = Math.max(1, L.size * L.gap / scale);
    const hop = Math.max(1, L.size / 3 / scale);
    const hops = Math.max(1, Math.round(L.size * L.length / 2 / scale / hop));
    const PAD = Math.min(8, L.size / 2 / scale);
    const salt = n * 7 + (o.seed - 1) * 131;

    // Where the painting is still off: mean difference over each cell.
    let miss = null;
    if (canvas) {
      const soft = blur(canvas, W, H, L.judge);
      const want = L.judge === L.blur ? ref : blur(src, W, H, L.judge);
      const SW = W + 1;
      miss = new Int32Array(SW * (H + 1));
      for (let y = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++) {
          const k = (y * W + x) * 3;
          row += Math.abs(soft[k] - want[k]) + Math.abs(soft[k + 1] - want[k + 1]) + Math.abs(soft[k + 2] - want[k + 2]);
          miss[(y + 1) * SW + x + 1] = miss[y * SW + x + 1] + row;
        }
      }
    }
    const missAt = (x, y) => {
      const SW = W + 1, r = Math.max(1, Math.round(cell / 2));
      const x0 = Math.max(0, Math.round(x) - r), x1 = Math.min(W, Math.round(x) + r + 1);
      const y0 = Math.max(0, Math.round(y) - r), y1 = Math.min(H, Math.round(y) + r + 1);
      if (x1 <= x0 || y1 <= y0) return 0;
      return (miss[y1 * SW + x1] - miss[y0 * SW + x1] - miss[y1 * SW + x0] + miss[y0 * SW + x0]) / ((y1 - y0) * (x1 - x0));
    };

    const at = (x, y) => (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 3;
    const lum = (x, y) => {
      const k = at(x, y);
      return 0.3 * ref[k] + 0.59 * ref[k + 1] + 0.11 * ref[k + 2];
    };
    const reach = Math.max(1, L.blur);
    const base = o.angle * Math.PI / 180;
    const wander = o.wander / 100;
    const follow = o.follow / 100;
    // Strokes run along edges, not across them; on flat ground they follow
    // a gentle sweep across the picture.
    const heading = (x, y) => {
      const gx = lum(x + reach, y) - lum(x - reach, y), gy = lum(x, y + reach) - lum(x, y - reach);
      const m = Math.hypot(gx, gy);
      const a = base + wander * Math.sin(x / W * 5.1 + 1.3) * Math.cos(y / H * 3.7);
      const w = Math.min(1, m / 10) * follow;
      const side = Math.sign(Math.cos(a) * -gy + Math.sin(a) * gx || 1);
      const dx = Math.cos(a) * (1 - w) + (-gy / (m || 1)) * w * side;
      const dy = Math.sin(a) * (1 - w) + (gx / (m || 1)) * w * side;
      const len = Math.hypot(dx, dy) || 1;
      return [dx / len, dy / len];
    };

    const strokes = [];
    let iy = 0;
    for (let gy = cell / 2; gy < H; gy += cell, iy++) {
      let ix = 0;
      for (let gx = cell / 2; gx < W; gx += cell, ix++) {
        const x = gx + (hash(ix, iy, salt + 1) - 0.5) * cell * 0.9;
        const y = gy + (hash(ix, iy, salt + 2) - 0.5) * cell * 0.9;
        const off = miss ? missAt(x, y) : 0;
        if (off < L.miss) continue;
        const k = at(x, y);
        const rgb = [ref[k], ref[k + 1], ref[k + 2]];
        const half = [[], []];
        for (let side = 0; side < 2; side++) {
          let px = x, py = y;
          let [hx, hy] = heading(x, y);
          if (side === 0) {
            hx = -hx;
            hy = -hy;
          }
          for (let j = 0; j < hops; j++) {
            px += hx * hop;
            py += hy * hop;
            if (px < -PAD || py < -PAD || px > W - 1 + PAD || py > H - 1 + PAD) break;
            const q = at(px, py);
            if (Math.abs(ref[q] - rgb[0]) + Math.abs(ref[q + 1] - rgb[1]) + Math.abs(ref[q + 2] - rgb[2]) > L.edge) break;
            half[side].push([px, py]);
            const h = heading(px, py);
            const turn = h[0] * hx + h[1] * hy < 0 ? -1 : 1;
            hx = hx * 0.5 + h[0] * turn * 0.5;
            hy = hy * 0.5 + h[1] * turn * 0.5;
            const len = Math.hypot(hx, hy) || 1;
            hx /= len;
            hy /= len;
          }
        }
        const pts = half[0].reverse().concat([[x, y]], half[1]);
        if (pts.length < 2) {
          const [hx, hy] = heading(x, y);
          pts.push([x + hx * 0.6, y + hy * 0.6]);
        }
        const vary = 1 + (hash(ix, iy, salt + 3) - 0.5) * o.vary / 100;
        strokes.push({
          pts,
          rgb: rgb.map(c => Math.max(0, Math.min(255, Math.round(c * vary)))),
          key: hash(ix, iy, salt + 4),
          off
        });
      }
    }
    if (L.most && strokes.length > L.most) {
      strokes.sort((p, q) => q.off - p.off);
      strokes.length = L.most;
    }
    strokes.sort((p, q) => p.key - q.key);
    return strokes;
  }

  // ---- line and wash ----------------------------------------------------
  //
  // For a line drawing: the coloured shapes are filled with washes, large
  // brush first; black areas are filled with opaque paint; and each black
  // line is followed from end to end with an ink brush. Paper is left bare.

  // Settings of the line-and-wash method. Sizes are in canvas pixels and
  // start out suited to the size of the picture; angles are in radians.
  //   colorMin   a pixel more colourful than this (0..255) is part of a
  //              coloured shape
  //   darkMax    a colourless pixel darker than this (0..255) is black
  //   areaMin    black reaching this far all round (picture pixels) is an
  //              area to fill; thinner black is a line
  //   shape*, black*   the three brushes of each, their stroke length (in
  //              brush widths), gap (percent of the brush), angle, water,
  //              pressure, and which medium paints
  //   spread     seconds the washes are left to flow before they are dried
  //   lineWidth  ink brush width, as a percentage of the drawn lines' width,
  //              kept between lineMin and lineMax
  //   lineReach  how far the brush follows a line before it is reloaded
  //   inside     how far the larger brushes keep from the edge of a shape,
  //              percent
  function washDefaults(rect) {
    const k = (rect ? rect.w : 1200) / 1200;
    return {
      colorMin: 45, darkMax: 140, areaMin: 4,
      shapeBrush: 'watercolor', shape1: 46 * k, shape2: 22 * k, shape3: 10 * k,
      shapeLength: 2.2, shapeGap: 50, shapeAngle: -0.5, shapeWater: 45, shapePressure: 85, spread: 5,
      blackBrush: 'gouache', black1: 110 * k, black2: 44 * k, black3: 14 * k,
      blackLength: 2.6, blackGap: 42, blackAngle: 0.12, blackWater: 0, blackPressure: 90,
      lineBrush: 'inkbrush', lineWidth: 112, lineMin: 5 * k, lineMax: 18 * k, lineReach: 405 * k,
      lineWater: 0, linePressure: 95,
      inside: 100, strength: 100, flow: 100, dryEnd: true
    };
  }
  // How much of each brush must lie inside a shape, largest brush first.
  const SHAPE_FIT = [0.8, 0.7, 0.15];
  const BLACK_FIT = [0.85, 0.75, 0.25];

  // For every pixel, how many pixels of the mask lie within r of it (a
  // square), and how many pixels that square holds inside the picture.
  function around(mask, W, H, r) {
    const SW = W + 1;
    const sum = new Int32Array(SW * (H + 1));
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        row += mask[y * W + x];
        sum[(y + 1) * SW + x + 1] = sum[y * SW + x + 1] + row;
      }
    }
    const count = new Int32Array(W * H);
    const room = new Int32Array(W * H);
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
        count[y * W + x] = sum[y1 * SW + x1] - sum[y0 * SW + x1] - sum[y1 * SW + x0] + sum[y0 * SW + x0];
        room[y * W + x] = (y1 - y0) * (x1 - x0);
      }
    }
    return { count, room };
  }

  // Sorts the pixels of the picture into black lines, black areas and
  // colour. Everything else is left as bare paper.
  function read(pic, w) {
    const { W, H, d } = pic;
    const n = W * H;
    const dark = new Uint8Array(n), colour = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      if (sat < w.colorMin) dark[i] = lum < w.darkMax ? 1 : 0;   // greys are the soft edge of a line
      else colour[i] = 1;
    }
    // A black area is black for several pixels all round; a line is not.
    const R = Math.max(1, Math.round(w.areaMin));
    const a = around(dark, W, H, R);
    const core = new Uint8Array(n);
    for (let i = 0; i < n; i++) core[i] = a.count[i] === a.room[i] ? 1 : 0;
    const c = around(core, W, H, R + 2);
    const area = new Uint8Array(n), line = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!dark[i]) continue;
      if (c.count[i] > 0) area[i] = 1;
      else line[i] = 1;
    }
    return { colour, area, line };
  }

  // Fills a mask with strokes of one brush size, side by side, wherever
  // that brush fits and a larger one did not. `done` marks where a larger
  // one did. o: { size, fit, gap, length (canvas pixels), angle, color }.
  function hatch(pic, mask, done, o, rand) {
    const { W, H, scale, d } = pic;
    const radius = o.size / 2 / scale;
    const reach = Math.max(0, Math.round(radius * o.fit));
    const fit = around(mask, W, H, reach);
    // Rows of strokes: close together across the stroke, and along it far
    // enough apart that each covers fresh ground.
    const across = Math.max(1, o.size * o.gap / scale);
    const along = Math.max(across, o.length * 0.4 / scale);
    const ca = Math.cos(o.angle), sa = Math.sin(o.angle);
    const far = Math.hypot(W, H) / 2;
    const hops = Math.max(1, Math.round(o.length / 2 / scale / 2));
    const strokes = [];
    // A shape that runs off the picture is painted a little past its edge.
    const PAD = 6;
    const at = (x, y) => {
      if (x < -PAD || y < -PAD || x > W - 1 + PAD || y > H - 1 + PAD) return -1;
      return Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)));
    };
    const ok = (x, y) => {
      const i = at(x, y);
      return i >= 0 && fit.count[i] === fit.room[i];
    };
    for (let gv = -far; gv < far; gv += across) {
      for (let gu = -far + (rand() * along); gu < far; gu += along) {
        const u = gu + (rand() - 0.5) * along * 0.6;
        const v = gv + (rand() - 0.5) * across * 0.6;
        const x = W / 2 + u * ca - v * sa;
        const y = H / 2 + u * sa + v * ca;
        const angle = o.angle + (rand() - 0.5) * 0.3;
        if (!ok(x, y) || done[at(x, y)]) continue;
        const dx = Math.cos(angle) * 2, dy = Math.sin(angle) * 2;
        const half = [[], []];
        for (let side = 0; side < 2; side++) {
          const sgn = side ? 1 : -1;
          for (let k = 1; k <= hops; k++) {
            const px = x + sgn * dx * k, py = y + sgn * dy * k;
            if (!ok(px, py)) break;
            half[side].push([px, py]);
          }
        }
        const pts = half[0].reverse().concat([[x, y]], half[1]);
        const i = at(x, y) * 4;
        strokes.push({ pts, rgb: o.color || [d[i], d[i + 1], d[i + 2]], key: y + rand() * across * 2 });
      }
    }
    strokes.sort((p, q) => p.key - q.key);
    // Smaller brushes take over a little inside the edge of this one's
    // ground, so the two overlap.
    const deep = around(mask, W, H, Math.round(reach * 1.25) + 1);
    for (let i = 0; i < W * H; i++) if (deep.count[i] === deep.room[i]) done[i] = 1;
    return strokes;
  }

  const STEP = 2;          // picture pixels between points along a line
  const REACH = 3;         // how far to either side a drawn line counts as done
  const LAP = 4;           // points by which one stroke of a long line overlaps the next

  // Finds the paths the brush takes along the lines of a mask: each line
  // followed from end to end, in strokes of at most maxSteps points.
  // Gives the paths and the lines' mean width in picture pixels.
  function trace(line, W, H, maxSteps) {
    const n = W * H;
    const used = new Uint8Array(n);
    const own = new Int32Array(n);       // which step of the current path passed here
    const paths = [];
    let inked = 0, travelled = 0;

    // Middle of the line pixels close to a point.
    const centre = (x, y, r) => {
      const cx = Math.round(x), cy = Math.round(y);
      let sx = 0, sy = 0, c = 0;
      for (let yy = Math.max(0, cy - r); yy <= Math.min(H - 1, cy + r); yy++) {
        for (let xx = Math.max(0, cx - r); xx <= Math.min(W - 1, cx + r); xx++) {
          if (line[yy * W + xx]) {
            sx += xx;
            sy += yy;
            c++;
          }
        }
      }
      return c ? [sx / c, sy / c, c] : null;
    };
    // Which way the line runs there: the long axis of the pixels around.
    const heading = (x, y) => {
      const cx = Math.round(x), cy = Math.round(y), r = 4;
      let sx = 0, sy = 0, c = 0;
      const xs = [], ys = [];
      for (let yy = Math.max(0, cy - r); yy <= Math.min(H - 1, cy + r); yy++) {
        for (let xx = Math.max(0, cx - r); xx <= Math.min(W - 1, cx + r); xx++) {
          if (line[yy * W + xx]) {
            xs.push(xx);
            ys.push(yy);
            sx += xx;
            sy += yy;
            c++;
          }
        }
      }
      if (c < 3) return null;
      sx /= c;
      sy /= c;
      let xx2 = 0, yy2 = 0, xy = 0;
      for (let k = 0; k < c; k++) {
        const ax = xs[k] - sx, ay = ys[k] - sy;
        xx2 += ax * ax;
        yy2 += ay * ay;
        xy += ax * ay;
      }
      const a = 0.5 * Math.atan2(2 * xy, xx2 - yy2);
      return [Math.cos(a), Math.sin(a)];
    };
    const stamp = (x, y, t, into) => {
      const cx = Math.round(x), cy = Math.round(y);
      for (let yy = Math.max(0, cy - REACH); yy <= Math.min(H - 1, cy + REACH); yy++) {
        for (let xx = Math.max(0, cx - REACH); xx <= Math.min(W - 1, cx + REACH); xx++) {
          const i = yy * W + xx;
          if (into === used) used[i] = 1;
          else if (t === 0) own[i] = 0;
          else if (!own[i]) own[i] = t;
        }
      }
    };

    // Follows the line from a point, one way. Stops where the line ends,
    // meets one already drawn, or comes back round to its own start - or,
    // on a long line, where the brush would need more ink (`cut`).
    const walk = (x, y, hx, hy, sign) => {
      const pts = [];
      let cut = true;
      for (let k = 1; k <= maxSteps; k++) {
        cut = false;
        const h = heading(x, y);
        if (!h) break;
        if (h[0] * hx + h[1] * hy < 0) {
          h[0] = -h[0];
          h[1] = -h[1];
        }
        hx = h[0];
        hy = h[1];
        const c = centre(x + hx * STEP, y + hy * STEP, 2);
        if (!c) break;
        if ((c[0] - x) * hx + (c[1] - y) * hy < STEP * 0.3) break;
        const i = Math.round(c[1]) * W + Math.round(c[0]);
        const t = sign * k + 100000;
        const met = used[i] || (own[i] && Math.abs(own[i] - t) > 6);
        x = c[0];
        y = c[1];
        pts.push([x, y]);
        if (met) break;
        stamp(x, y, t, own);
        cut = true;
      }
      return { pts, cut };
    };

    for (let i = 0; i < n; i++) {
      if (!line[i] || used[i]) continue;
      const x0 = i % W, y0 = (i - x0) / W;
      const c = centre(x0, y0, 2);
      const h = heading(c[0], c[1]);
      let path = [[c[0], c[1]]];
      let from = 0, to = 1;
      if (h) {
        stamp(c[0], c[1], 100000, own);
        const fwd = walk(c[0], c[1], h[0], h[1], 1);
        const back = walk(c[0], c[1], -h[0], -h[1], -1);
        path = back.pts.reverse().concat(path, fwd.pts);
        // Where the brush ran out, the next stroke starts a little back,
        // so the two overlap and the line has no gap.
        from = back.cut ? LAP : 0;
        to = path.length - (fwd.cut ? LAP : 0);
      }
      path.forEach((p, k) => {
        stamp(p[0], p[1], 0, own);
        if (k >= from && k < to) stamp(p[0], p[1], 1, used);
      });
      used[i] = 1;
      // A stray pixel or two is noise, not a mark.
      if (path.length < 2 && c[2] < 4) continue;
      paths.push(path);
      travelled += Math.max(1, (path.length - 1) * STEP);
    }
    for (let i = 0; i < n; i++) inked += line[i];
    return { paths, width: travelled ? inked / travelled : 3 };
  }

  class Autopaint {
    // app: the page's App, for its engine and its frame loop.
    constructor(app) {
      this.app = app;
      this.running = false;
      this.stopping = false;
    }

    stop() {
      if (this.running) this.stopping = true;
    }

    // The picture as the painter studies it: three bytes per pixel, at its
    // own size but no wider than STUDY_WIDTH. picture: ImageData of the
    // picture alone; rect: where it lies on the canvas.
    _study(picture, rect) {
      let W = picture.width, H = picture.height;
      let d = picture.data;
      if (W > STUDY_WIDTH) {
        const whole = document.createElement('canvas');
        whole.width = W;
        whole.height = H;
        whole.getContext('2d').putImageData(picture, 0, 0);
        H = Math.max(1, Math.round(H * STUDY_WIDTH / W));
        W = STUDY_WIDTH;
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingQuality = 'high';
        g.drawImage(whole, 0, 0, W, H);
        d = g.getImageData(0, 0, W, H).data;
      }
      const src = new Uint8Array(W * H * 3);
      for (let i = 0, k = 0; i < W * H * 4; i += 4, k += 3) {
        src[k] = d[i];
        src[k + 1] = d[i + 1];
        src[k + 2] = d[i + 2];
      }
      // `scale` is canvas pixels per pixel of the studied picture; `tall` is
      // the same measured downwards, which rounding can make a shade different.
      // `d` is the picture as it came, four bytes per pixel.
      return { W, H, src, d, scale: rect.w / W, tall: rect.h / H, rect };
    }

    // The painting so far, at the size of the studied picture. Rows are
    // found with `scale`, not `tall`, as they were when the videos were
    // painted; the two differ by under a pixel over the whole picture.
    _seen(pic) {
      const img = this.app.engine.exportImageData();
      const { W, H, scale, tall, rect } = pic;
      const out = new Uint8Array(W * H * 3);
      for (let y = 0; y < H; y++) {
        const cy = Math.min(img.height - 1, Math.round(rect.y + (y + 0.5) * scale));
        for (let x = 0; x < W; x++) {
          const cx = Math.min(img.width - 1, Math.round(rect.x + (x + 0.5) * scale));
          const k = (cy * img.width + cx) * 4, o = (y * W + x) * 3;
          out[o] = img.data[k];
          out[o + 1] = img.data[k + 1];
          out[o + 2] = img.data[k + 2];
        }
      }
      return out;
    }

    // Clears the canvas and paints the image on it. The whole run is one
    // undo step, so undoing brings back what was there before.
    //   report({ pass, passes, done, total, label })   called as it goes
    // Resolves to { strokes: [per brush], seconds, stopped }.
    async run(picture, rect, options, report = () => {}) {
      if (this.running) return null;
      const app = this.app;
      const e = app.engine;
      const o = Object.assign(defaults(rect), options);
      o.wash = Object.assign(washDefaults(rect), options && options.wash);
      const started = performance.now();
      const result = { strokes: [], seconds: 0, stopped: false };

      this.running = true;
      this.stopping = false;
      e.undo.hold();
      try {
        const pic = this._study(picture, rect);
        e.clear();
        // Wet paint moves only when the painter says so (see _spread), not
        // with the time of day, and its clock starts from nought, so the
        // same settings paint the same picture.
        e.resetClock();
        report({ pass: 0, passes: 1, done: 0, total: 0 });
        await tick();
        result.strokes = o.method === 'wash' ? await this._wash(pic, o, report) : await this._coarse(pic, o, report);
      } finally {
        e.undo.release();
        result.stopped = this.stopping;
        result.seconds = (performance.now() - started) / 1000;
        this.running = false;
        this.stopping = false;
        app.invalidate();
      }
      return result;
    }

    // A brush by name, which must be one that paints in colour.
    _brush(id) {
      const b = HP.brushes.find(b => b.id === id && b.usesColor !== false);
      if (!b) throw new Error('Autopaint has no brush called "' + id + '"');
      return b;
    }

    // Lets the wet paint flow for so many seconds of paint time.
    async _spread(seconds) {
      const e = this.app.engine;
      const rate = e.simRate;
      const n = Math.round(seconds * 30);
      for (let i = 0; i < n && !this.stopping; i++) {
        e.simRate = 1;
        e.step(1000 / 30);
        e.simRate = rate;
        if (i % 20 === 19) {
          e.sync();
          this.app.invalidate();
          await tick();
        }
      }
    }

    // Large brush to small: see the top of this file.
    async _coarse(pic, o, report) {
      const app = this.app;
      const e = app.engine;
      const rect = pic.rect;
      const preset = this._brush(o.brush);
      const counts = [];
      const layers = layersFor(o, pic.scale);
      const stroke = new HP.Stroke(e);
      // The first brush presses evenly; the rest land and lift lightly.
      const hi = o.pressure / 100;
      const even = hi * 0.9 / 0.95;
      const lo = hi * 0.6 / 0.95;

      for (let n = 0; n < layers.length && !this.stopping; n++) {
        const L = layers[n];
        const brush = Object.assign({}, preset, { spacing: L.spacing });
        // The bristles of each stroke are set by a fixed run of numbers,
        // so the same settings paint the same picture.
        let seed = (1000 + n + (o.seed - 1) * 7919) >>> 0;
        stroke.rand = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        const ref = blur(pic.src, pic.W, pic.H, L.blur);
        const strokes = plan(L, n, o, pic, ref, L.miss >= 0 ? this._seen(pic) : null);
        // A brush that is to be more transparent does it in one of two ways.
        // On bare paper, or on paint that has been dried, it lays thinner
        // paint: a glaze. On paint that is still wet, and with a dry stick,
        // the brush trades paint with the surface, so thin paint would wipe
        // away what is there and leave the paper bare; there the paint keeps
        // its body and less of it is worked in.
        const glaze = n === 0 || (preset.vehicle > 0 && o.dry);
        const flow = glaze ? o.flow / 100 : flowFor(brush, o.flow / 100, L.opacity);
        const s = { size: L.size, strength: o.strength / 100, flow, water: o.water / 100 };
        const every = L.size > 50 ? 4 : 16;
        let done = 0;
        let t0 = performance.now();
        for (const m of strokes) {
          const pts = m.pts;
          const last = pts.length - 1;
          const paint = HP.color.paintFor(brush, { r: m.rgb[0], g: m.rgb[1], b: m.rgb[2] }, s.strength);
          if (glaze && L.opacity < 1) {
            const thin = thinFor(paint, L.opacity);
            for (let i = 0; i < 4; i++) paint[i] *= thin;
          }
          for (let i = 0; i <= last; i++) {
            const p = n === 0 ? even : lo + (hi - lo) * Math.sin(Math.PI * i / last);
            const pt = { x: rect.x + (pts[i][0] + 0.5) * pic.scale, y: rect.y + (pts[i][1] + 0.5) * pic.tall, p };
            if (i === 0) stroke.begin(pt, brush, s, paint);
            else stroke.add(pt);
          }
          stroke.end();
          done++;
          // Waiting for the graphics card now and then keeps its queue
          // short, and makes the clock below tell the truth.
          if (done % every === 0) e.sync();
          else continue;
          if (performance.now() - t0 > SLICE_MS) {
            report({ pass: n, passes: layers.length, done, total: strokes.length });
            app.invalidate();
            await tick();
            t0 = performance.now();
            if (this.stopping) break;
          }
        }
        counts.push(done);
        const dries = n < layers.length - 1 ? o.dry : o.dryEnd;
        if (dries && !this.stopping) {
          if (o.spread > 0) await this._spread(o.spread);
          e.dryAll();
        }
        e.sync();
        report({ pass: n, passes: layers.length, done, total: strokes.length });
        app.invalidate();
        await tick();
      }
      return counts;
    }

    // Line and wash: coloured shapes, then black areas, then lines.
    async _wash(pic, o, report) {
      const app = this.app;
      const e = app.engine;
      const rect = pic.rect;
      const w = o.wash;
      const { W, H, scale } = pic;
      const n = W * H;
      const PASSES = 7;
      const counts = [];
      const stroke = new HP.Stroke(e);
      // One run of numbers places the strokes and sets their bristles.
      let seed = (4711 + (o.seed - 1) * 7919) >>> 0;
      const rand = stroke.rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const m = read(pic, w);
      const strength = w.strength / 100, flow = w.flow / 100;
      const place = p => [rect.x + (p[0] + 0.5) / W * rect.w, rect.y + (p[1] + 0.5) / H * rect.h];

      // Paints strokes given in picture pixels. pressure: number or t => number.
      const paint = async (strokes, brush, s, pressure, pass, label) => {
        const pr = t => (typeof pressure === 'function' ? pressure(t) : pressure);
        let done = 0;
        let t0 = performance.now();
        for (const k of strokes) {
          const last = k.pts.length - 1;
          const colour = HP.color.paintFor(brush, { r: Math.round(k.rgb[0]), g: Math.round(k.rgb[1]), b: Math.round(k.rgb[2]) }, s.strength);
          const press = k.pressure || pr;
          for (let i = 0; i <= last; i++) {
            const c = place(k.pts[i]);
            const pt = { x: c[0], y: c[1], p: press(i ? i / last : 0) };
            if (i === 0) stroke.begin(pt, brush, s, colour);
            else stroke.add(pt);
          }
          stroke.end();
          done++;
          if (done % 8 === 0) e.sync();
          else continue;
          if (performance.now() - t0 > SLICE_MS) {
            report({ pass, passes: PASSES, done, total: strokes.length, label });
            app.invalidate();
            await tick();
            t0 = performance.now();
            if (this.stopping) break;
          }
        }
        counts.push(done);
        e.sync();
        report({ pass, passes: PASSES, done, total: strokes.length, label });
        app.invalidate();
        await tick();
      };

      // The shapes of one kind, with three brushes, the largest first.
      const fill = async (mask, kind, fits, color, first, label) => {
        const brush = this._brush(w[kind + 'Brush']);
        const done = new Uint8Array(n);
        for (let i = 0; i < 3; i++) {
          const size = w[kind + (i + 1)];
          if (this.stopping) {
            counts.push(0);
            continue;
          }
          const strokes = hatch(pic, mask, done, {
            size,
            fit: fits[i] * w.inside / 100,
            gap: w[kind + 'Gap'] / 100,
            length: size * w[kind + 'Length'],
            angle: w[kind + 'Angle'],
            color
          }, rand);
          const s = { size, strength, flow, water: w[kind + 'Water'] / 100 };
          await paint(strokes, brush, s, w[kind + 'Pressure'] / 100, first + i, `${label}, brush ${i + 1}`);
        }
      };

      // Coloured shapes as washes, left to spread, pool at their edges and dry.
      let any = 0;
      for (let i = 0; i < n; i++) any += m.colour[i];
      if (any > 6) {
        await fill(m.colour, 'shape', SHAPE_FIT, null, 0, 'Colored shapes');
        if (!this.stopping) {
          await this._spread(w.spread);
          e.dryAll();
        }
      } else {
        counts.push(0, 0, 0);
      }

      // Black areas in opaque paint.
      any = 0;
      for (let i = 0; i < n; i++) any += m.area[i];
      if (any > 20 && !this.stopping) {
        await fill(m.area, 'black', BLACK_FIT, [0, 0, 0], 3, 'Black areas');
        if (!this.stopping) e.dryAll();
      } else {
        counts.push(0, 0, 0);
      }

      // Lines in ink, each followed from end to end: full weight along the
      // line, lighter where the brush lands and lifts.
      if (!this.stopping) {
        const t = trace(m.line, W, H, Math.max(1, Math.round(w.lineReach / scale / STEP)));
        const size = Math.min(w.lineMax, Math.max(w.lineMin, t.width * scale * (w.lineWidth / 100)));
        const s = { size, strength, flow, water: w.lineWater / 100 };
        const firm = w.linePressure / 100 / 0.95;
        const strokes = t.paths.map(path => {
          const len = Math.max(1, (path.length - 1) * STEP * scale);
          return {
            pts: path.length > 1 ? path : [path[0], [path[0][0] + 0.4, path[0][1]]],
            rgb: [0, 0, 0],
            pressure: q => firm * (0.5 + 0.45 * Math.min(1, Math.min(q, 1 - q) * len / 12))
          };
        });
        await paint(strokes, this._brush(w.lineBrush), s, 0, 6, 'Lines');
        if (w.dryEnd && !this.stopping) {
          e.dryAll();
          e.sync();
        }
      }
      return counts;
    }
  }

  // Ready-made settings. make(rect) gives the settings for a picture lying
  // at rect on the canvas; `about` tells the user what the preset is for.
  // The ids 'trailer', 'week2' and 'welcome' are the settings three videos
  // were painted with, and are kept exactly as they were.
  // `brushes` takes the brushes one by one: size (for a picture 960 pixels
  // wide; it scales with the picture), length, gap, tolerance, limit, edge,
  // smoothing, spacing.
  const brushes = rows => rect => {
    const k = (rect ? rect.w : STUDY_WIDTH) / 960;
    const o = Object.assign(defaults(rect), {
      angle: -0.35 * 180 / Math.PI,
      dryEnd: true,
      layers: rows.map(r => ({
        size: r[0] * k, length: r[1], gap: r[2], tolerance: r[3], limit: r[4], edge: r[5], smoothing: r[6], spacing: r[7],
        opacity: 100
      }))
    });
    o.passes = rows.length;
    o.largest = Math.round(o.layers[0].size);
    o.smallest = Math.round(o.layers[rows.length - 1].size);
    return o;
  };
  Autopaint.presets = [
    {
      id: 'standard',
      name: 'Oil: balanced',
      about: 'Oil in four brush sizes, up to 3,000 strokes each. A good start for photographs.',
      make: defaults
    },
    {
      id: 'trailer',
      name: 'Oil: loose and quick',
      about: 'Broad, loose oil with few small strokes. The quickest; fine detail is left out.',
      make: brushes([
        [70, 3, 50, 20, 0, 90, 103, 16],
        [26, 3, 50, 20, 1400, 70, 92, 16],
        [10, 2.5, 50, 36, 2400, 60, 80, 20],
        [4, 3, 60, 60, 2000, 60, 0, 20]
      ])
    },
    {
      id: 'welcome',
      name: 'Oil: fine detail',
      about: 'Oil with many small strokes, up to 9,000 of the smallest brush. The slowest; keeps the most detail.',
      make: brushes([
        [70, 3, 50, 16, 0, 90, 103, 12],
        [26, 3.5, 50, 16, 3000, 70, 92, 10],
        [10, 3.5, 50, 26, 7000, 60, 80, 12],
        [4, 4, 60, 42, 9000, 60, 0, 14]
      ])
    },
    {
      id: 'week2',
      name: 'Line drawing: ink and wash',
      about: 'For line art and cartoons: watercolor washes in the colored shapes, opaque paint in the black areas, ink along the lines. Paper is left bare.',
      make: rect => Object.assign(defaults(rect), { method: 'wash' })
    }
  ];
  Autopaint.defaults = defaults;
  Autopaint.STUDY_WIDTH = STUDY_WIDTH;
  Autopaint.derive = derive;
  Autopaint.washDefaults = washDefaults;
  HP.Autopaint = Autopaint;
})();
