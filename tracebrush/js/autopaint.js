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
//
// On top of that sit a number of ways to make the result more like a
// painting, each with its own setting and each off until it is turned on
// (see `defaults`): strokes that follow the flow of forms and texture, an
// image smoothed within its shapes, a limited palette, a toned ground, an
// order of work, and passes that finish the painting.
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

  // Box blur of one channel held as floats, radius r, done `passes` times.
  function blurF(src, W, H, r, passes) {
    if (r <= 0) return src;
    const SW = W + 1;
    const sum = new Float64Array(SW * (H + 1));
    let from = src;
    for (let pass = 0; pass < (passes || 1); pass++) {
      const out = new Float32Array(W * H);
      for (let y = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++) {
          row += from[y * W + x];
          sum[(y + 1) * SW + x + 1] = sum[y * SW + x + 1] + row;
        }
      }
      for (let y = 0; y < H; y++) {
        const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
        for (let x = 0; x < W; x++) {
          const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
          out[y * W + x] =
            (sum[y1 * SW + x1] - sum[y0 * SW + x1] - sum[y1 * SW + x0] + sum[y0 * SW + x0]) / ((y1 - y0) * (x1 - x0));
        }
      }
      from = out;
    }
    return from;
  }

  // ---- which way things run -----------------------------------------------
  //
  // For every pixel of a picture, the direction its edges and the grain of
  // its texture run in, and how sure that is. Found by adding up, over the
  // ground around the pixel, how the colour changes there (all three
  // channels, so that a red shape on green of the same brightness counts).
  // Adding these up as orientations, not as arrows, is what lets texture
  // speak: the two sides of a blade of grass pull the same way instead of
  // cancelling.
  //   around   how far around a pixel is added up, in pixels
  //   carry    0..1: how strongly a direction is carried on into flat ground
  //            that has none of its own, from ever further away
  // Gives { tx, ty } (a unit vector along the flow), `sure` (0..1) and
  // `busy` (how much is going on close by, 1 being the picture's average).
  function flowField(ref, W, H, around, carry) {
    const n = W * H;
    let xx = new Float32Array(n), xy = new Float32Array(n), yy = new Float32Array(n);
    for (let y = 0; y < H; y++) {
      const up = Math.max(0, y - 1) * W, down = Math.min(H - 1, y + 1) * W;
      for (let x = 0; x < W; x++) {
        const l = (y * W + Math.max(0, x - 1)) * 3, r = (y * W + Math.min(W - 1, x + 1)) * 3;
        const u = (up + x) * 3, d = (down + x) * 3;
        let a = 0, b = 0, c = 0;
        for (let k = 0; k < 3; k++) {
          const gx = ref[r + k] - ref[l + k], gy = ref[d + k] - ref[u + k];
          a += gx * gx;
          b += gx * gy;
          c += gy * gy;
        }
        const i = y * W + x;
        xx[i] = a;
        xy[i] = b;
        yy[i] = c;
      }
    }
    const near = Math.max(1, Math.round(around));
    xx = blurF(xx, W, H, near, 2);
    xy = blurF(xy, W, H, near, 2);
    yy = blurF(yy, W, H, near, 2);

    let mean = 0;
    const busy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      busy[i] = xx[i] + yy[i];
      mean += busy[i];
    }
    mean = mean / n || 1;
    for (let i = 0; i < n; i++) busy[i] /= mean;

    // Further and further afield, each time counting for less.
    if (carry > 0) {
      const tx = xx.slice(), txy = xy.slice(), ty = yy.slice();
      let far = near, weight = 1;
      for (let k = 0; k < 4; k++) {
        far *= 3;
        weight *= carry;
        if (far > Math.max(W, H) / 2 || weight < 0.002) break;
        const a = blurF(xx, W, H, far, 1), b = blurF(xy, W, H, far, 1), c = blurF(yy, W, H, far, 1);
        for (let i = 0; i < n; i++) {
          tx[i] += a[i] * weight;
          txy[i] += b[i] * weight;
          ty[i] += c[i] * weight;
        }
      }
      xx = tx;
      xy = txy;
      yy = ty;
    }

    // Less than this much going on is taken for noise, not direction.
    const floor = mean * 0.06 + 0.5;
    const fx = new Float32Array(n), fy = new Float32Array(n), sure = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const dif = xx[i] - yy[i], twice = 2 * xy[i];
      // The colour changes most across this angle; things run at right
      // angles to it.
      const across = 0.5 * Math.atan2(twice, dif);
      fx[i] = -Math.sin(across);
      fy[i] = Math.cos(across);
      sure[i] = Math.hypot(dif, twice) / (xx[i] + yy[i] + floor);
    }
    return { tx: fx, ty: fy, sure, busy };
  }

  // ---- seeing the picture as a painter would ------------------------------

  // The picture with its colours pushed: `saturation` and `contrast` in
  // percent more (or less), and `warm` percent of warmer lights and cooler
  // shadows (below 0, the other way round).
  function grade(src, o) {
    const sat = 1 + o.saturation / 100, con = 1 + o.contrast / 100, warm = o.warm / 100 * 34;
    const out = new Uint8Array(src.length);
    for (let i = 0; i < src.length; i += 3) {
      let r = src[i], g = src[i + 1], b = src[i + 2];
      const l = 0.3 * r + 0.59 * g + 0.11 * b;
      const t = (l - 128) / 128;
      r = l + (r - l) * sat + warm * t;
      g = l + (g - l) * sat + warm * t * 0.35;
      b = l + (b - l) * sat - warm * t;
      out[i] = Math.max(0, Math.min(255, Math.round((r - 128) * con + 128)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round((g - 128) * con + 128)));
      out[i + 2] = Math.max(0, Math.min(255, Math.round((b - 128) * con + 128)));
    }
    return out;
  }

  // The picture smoothed within its shapes but not across their borders:
  // around each pixel are four squares of side r, one to each corner, and
  // the pixel takes the colour of whichever is the most even. Where plain
  // blurring leaves a muddy band between two colours, this leaves an edge.
  function shapes(src, W, H, r) {
    if (r <= 0) return src;
    const SW = W + 1, n = SW * (H + 1);
    const sr = new Float64Array(n), sg = new Float64Array(n), sb = new Float64Array(n);
    const sl = new Float64Array(n), sq = new Float64Array(n);
    for (let y = 0; y < H; y++) {
      let ar = 0, ag = 0, ab = 0, al = 0, aq = 0;
      for (let x = 0; x < W; x++) {
        const k = (y * W + x) * 3;
        const l = 0.3 * src[k] + 0.59 * src[k + 1] + 0.11 * src[k + 2];
        ar += src[k];
        ag += src[k + 1];
        ab += src[k + 2];
        al += l;
        aq += l * l;
        const at = (y + 1) * SW + x + 1, above = y * SW + x + 1;
        sr[at] = sr[above] + ar;
        sg[at] = sg[above] + ag;
        sb[at] = sb[above] + ab;
        sl[at] = sl[above] + al;
        sq[at] = sq[above] + aq;
      }
    }
    const out = new Uint8Array(W * H * 3);
    for (let y = 0; y < H; y++) {
      const ya = Math.max(0, y - r), yb = y + 1, yc = y, yd = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const xa = Math.max(0, x - r), xb = x + 1, xc = x, xd = Math.min(W, x + r + 1);
        let R = 0, G = 0, B = 0, total = 0;
        for (let q = 0; q < 4; q++) {
          const x0 = q & 1 ? xc : xa, x1 = q & 1 ? xd : xb;
          const y0 = q & 2 ? yc : ya, y1 = q & 2 ? yd : yb;
          const i11 = y1 * SW + x1, i01 = y0 * SW + x1, i10 = y1 * SW + x0, i00 = y0 * SW + x0;
          const area = (y1 - y0) * (x1 - x0);
          const m = (sl[i11] - sl[i01] - sl[i10] + sl[i00]) / area;
          const v = Math.max(0, (sq[i11] - sq[i01] - sq[i10] + sq[i00]) / area - m * m);
          // The most even square counts for nearly everything.
          const w = 1 / Math.pow(1 + v, 4);
          R += w * (sr[i11] - sr[i01] - sr[i10] + sr[i00]) / area;
          G += w * (sg[i11] - sg[i01] - sg[i10] + sg[i00]) / area;
          B += w * (sb[i11] - sb[i01] - sb[i10] + sb[i00]) / area;
          total += w;
        }
        const k = (y * W + x) * 3;
        out[k] = R / total;
        out[k + 1] = G / total;
        out[k + 2] = B / total;
      }
    }
    return out;
  }

  // Two pictures mixed: `t` of b, the rest a.
  function mix(a, b, t) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    const out = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
    return out;
  }

  // The picture with its lights and darks gathered into `bands` masses, as
  // a painter blocks a subject in: each mass holds the same share of the
  // picture and takes the mean brightness of what fell in it. Colour keeps
  // its hue. `amount` 0..1.
  function masses(src, W, H, bands, amount) {
    const n = W * H;
    const hist = new Float64Array(256);
    for (let i = 0; i < n; i++) {
      const l = 0.3 * src[i * 3] + 0.59 * src[i * 3 + 1] + 0.11 * src[i * 3 + 2];
      hist[Math.min(255, Math.round(l))]++;
    }
    // What each brightness becomes.
    const to = new Float32Array(256);
    let seen = 0, v = 0;
    for (let b = 0; b < bands && v < 256; b++) {
      const until = b === bands - 1 ? Infinity : n * (b + 1) / bands;
      const from = v;
      let count = 0, sum = 0;
      do {
        count += hist[v];
        sum += hist[v] * v;
        seen += hist[v];
        v++;
      } while (v < 256 && seen < until);
      const meanL = count ? sum / count : from;
      for (let k = from; k < v; k++) to[k] = meanL;
    }
    const out = new Uint8Array(src.length);
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const l = 0.3 * src[k] + 0.59 * src[k + 1] + 0.11 * src[k + 2];
      const want = l + (to[Math.min(255, Math.round(l))] - l) * amount;
      const f = l > 1 ? want / l : 1;
      out[k] = Math.min(255, src[k] * f);
      out[k + 1] = Math.min(255, src[k + 1] * f);
      out[k + 2] = Math.min(255, src[k + 2] * f);
    }
    return out;
  }

  // ---- colour as the eye spaces it (Oklab) ---------------------------------

  const toLinear = c => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const fromLinear = c => {
    c = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(c * 255)));
  };
  // [lightness 0..1, green-red, blue-yellow] of a colour given 0..255.
  function toLab(r, g, b) {
    r = toLinear(r);
    g = toLinear(g);
    b = toLinear(b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    ];
  }
  function fromLab(L, a, b) {
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
    return [
      fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
    ];
  }

  // A palette of `count` colours for a picture: the colours that between
  // them stand in best for all of it. Darkest first. Each is
  // { lab, rgb }. `rand` gives the same palette for the same seed.
  function paletteOf(src, W, H, count, rand) {
    const step = Math.max(1, Math.round(Math.sqrt(W * H / 5000)));
    const pts = [];
    for (let y = step >> 1; y < H; y += step) {
      for (let x = step >> 1; x < W; x += step) {
        const k = (y * W + x) * 3;
        pts.push(toLab(src[k], src[k + 1], src[k + 2]));
      }
    }
    const dist = (p, q) => (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]) + (p[2] - q[2]) * (p[2] - q[2]);
    // Start from colours far from each other.
    const mids = [pts[Math.floor(rand() * pts.length)].slice()];
    const d = pts.map(p => dist(p, mids[0]));
    while (mids.length < count) {
      let total = 0;
      for (let i = 0; i < d.length; i++) total += d[i];
      if (total <= 0) break;
      let pick = rand() * total, at = 0;
      while (at < d.length - 1 && pick > d[at]) pick -= d[at++];
      mids.push(pts[at].slice());
      for (let i = 0; i < d.length; i++) d[i] = Math.min(d[i], dist(pts[i], pts[at]));
    }
    for (let round = 0; round < 14; round++) {
      const sum = mids.map(() => [0, 0, 0, 0]);
      for (const p of pts) {
        let best = 0, bd = Infinity;
        for (let k = 0; k < mids.length; k++) {
          const dk = dist(p, mids[k]);
          if (dk < bd) {
            bd = dk;
            best = k;
          }
        }
        const s = sum[best];
        s[0] += p[0];
        s[1] += p[1];
        s[2] += p[2];
        s[3]++;
      }
      mids.forEach((m, k) => {
        if (sum[k][3]) for (let c = 0; c < 3; c++) m[c] = sum[k][c] / sum[k][3];
      });
    }
    mids.sort((p, q) => p[0] - q[0]);
    return mids.map(lab => ({ lab, rgb: fromLab(lab[0], lab[1], lab[2]) }));
  }

  // Smooth chance over the picture: a number 0..1 that changes slowly from
  // place to place, `size` pixels being about one swell.
  function swell(x, y, size, salt) {
    const gx = x / size, gy = y / size;
    const ix = Math.floor(gx), iy = Math.floor(gy);
    const fx = gx - ix, fy = gy - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, salt), b = hash(ix + 1, iy, salt), c = hash(ix, iy + 1, salt), d = hash(ix + 1, iy + 1, salt);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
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
  //
  // Everything below is off as it stands, and the painting comes out as it
  // did before these were added.
  //   start      'clear' (the canvas is cleared first) or 'add' (the painting
  //              on the canvas is kept, and every brush, the first included,
  //              goes only where it differs from the image)
  //
  // Which way strokes run:
  //   guide      'edges' (along edges, found from brightness alone) or 'flow'
  //              (along edges and along the grain of texture, see flowField)
  //   flowScale  how far around a stroke the flow is gathered, percent of
  //              the brush size
  //   flowReach  how strongly the flow is carried on into flat ground, percent
  //   turn       degrees strokes are turned from the flow; 90 runs across it
  //   stiff      how slowly a stroke turns as it goes, percent
  //   flowLength strokes are this much longer where the flow is clear and
  //              as much shorter where it is not, percent
  //
  // How the image is studied:
  //   saturation, contrast   percent more (or less) of each
  //   warm       percent of warmer lights and cooler shadows; below 0 the
  //              other way round
  //   shapes     percent: smooths within shapes and not across their borders
  //   tones      0, or into how many masses of light and dark the image is
  //              gathered for the first brush (less so for each one after)
  //   detail     percent: keeps the smaller brushes to where the image is busy
  //   focus      percent: how much less is finished away from the focus
  //   focusX, focusY, focusSize   where the focus is and how far it
  //              reaches, percent of the picture
  //   loose      percent: strokes thin out towards the picture's border
  //
  // Colour:
  //   mean       percent: a stroke's colour is that of the image all along
  //              it, not only where it starts
  //   palette    0, or how many colours the painting is mixed from
  //   paletteHold  how closely strokes keep to those colours, percent
  //   broken     percent: how often a stroke takes the next nearest colour
  //              of the palette, so that two lie side by side unmixed
  //   hueVary    random turn of each stroke's hue, degrees
  //   satVary    random change of each stroke's saturation, percent
  //
  // How the work goes:
  //   ground     percent: strength of a toned ground laid before anything
  //   groundHue, groundTone   its hue (degrees) and brightness (percent)
  //   gaps       percent of the first brush's strokes left out
  //   firstBrush '' or a medium for the first brush alone
  //   order      'random', 'dark' (dark to light), 'light' (light to dark),
  //              'area' (one part of the picture at a time), 'colour' (one
  //              colour at a time) or 'top' (top to bottom)
  //   rounds     how many times each brush looks at the canvas again; its
  //              strokes are shared between the looks
  //   runDry     percent: how far the brush runs out of paint along a stroke
  //
  // Finishing, all in percent of how much is done:
  //   soften     wet edges away from the focus are blended
  //   scumble    a nearly dry brush is dragged lightly over the dry painting
  //   glaze      the shadows are deepened with transparent paint
  //   highlights, accents   thick touches on the lightest lights and the
  //              darkest darks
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
      wash: washDefaults(rect),
      start: 'clear',
      guide: 'edges', flowScale: 100, flowReach: 50, turn: 0, stiff: 50, flowLength: 0,
      saturation: 0, contrast: 0, warm: 0, shapes: 0, tones: 0, detail: 0,
      focus: 0, focusX: 50, focusY: 50, focusSize: 35, loose: 0,
      mean: 0, palette: 0, paletteHold: 100, broken: 0, hueVary: 0, satVary: 0,
      ground: 0, groundHue: 28, groundTone: 60, gaps: 0, firstBrush: '', order: 'random', rounds: 1, runDry: 0,
      soften: 0, scumble: 0, glaze: 0, highlights: 0, accents: 0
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
      const cover = i === 0 && o.fill && o.start !== 'add';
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

  // Which way a stroke runs at a place: (x, y) => a unit vector. ref: the
  // image smoothed for the brush; reach: how far to either side brightness
  // is compared; field: the flow of the picture, or nothing to go by edges.
  function headingFor(o, W, H, ref, reach, field) {
    const at = (x, y) => (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 3;
    const lum = (x, y) => {
      const k = at(x, y);
      return 0.3 * ref[k] + 0.59 * ref[k + 1] + 0.11 * ref[k + 2];
    };
    const base = o.angle * Math.PI / 180;
    const wander = o.wander / 100;
    const follow = o.follow / 100;
    // Strokes run along edges, not across them; on flat ground they follow
    // a gentle sweep across the picture.
    const byEdges = (x, y) => {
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
    // The same, with the direction taken from the flow of the picture.
    const ct = Math.cos(o.turn * Math.PI / 180), st = Math.sin(o.turn * Math.PI / 180);
    const byFlow = (x, y) => {
      const i = at(x, y) / 3;
      const fx = field.tx[i] * ct - field.ty[i] * st, fy = field.tx[i] * st + field.ty[i] * ct;
      const a = base + wander * Math.sin(x / W * 5.1 + 1.3) * Math.cos(y / H * 3.7);
      const w = Math.min(1, field.sure[i] * 1.5) * follow;
      const side = Math.sign(Math.cos(a) * fx + Math.sin(a) * fy || 1);
      const dx = Math.cos(a) * (1 - w) + fx * w * side;
      const dy = Math.sin(a) * (1 - w) + fy * w * side;
      const len = Math.hypot(dx, dy) || 1;
      return [dx / len, dy / len];
    };
    return field ? byFlow : byEdges;
  }

  // Where one brush's strokes go. src: the image; ref: the image smoothed
  // for this brush; canvas: the painting so far (null to paint everywhere).
  // `aid` holds what the newer settings add, each left out when not in use:
  //   plain    the image smoothed the plain way, where `ref` is not that
  //   field    which way things run (see flowField)
  //   weight   (x, y) => how much a miss there counts, 1 being as it is
  //   skip     (ix, iy, x, y) => true to leave that stroke out
  //   round    which look at the canvas this is, from 0
  //   most     most strokes this look may make, in place of the brush's own
  //   palette  the colours strokes are mixed from (see paletteOf)
  function plan(L, n, o, pic, ref, canvas, aid = {}) {
    const { W, H, scale, src } = pic;
    const cell = Math.max(1, L.size * L.gap / scale);
    const hop = Math.max(1, L.size / 3 / scale);
    const hops = Math.max(1, Math.round(L.size * L.length / 2 / scale / hop));
    const PAD = Math.min(8, L.size / 2 / scale);
    const salt = n * 7 + (o.seed - 1) * 131 + (aid.round || 0) * 977;
    const most = aid.most === undefined ? L.most : aid.most;

    // Where the painting is still off: mean difference over each cell.
    let miss = null;
    if (canvas) {
      const soft = blur(canvas, W, H, L.judge);
      const want = L.judge === L.blur ? aid.plain || ref : blur(src, W, H, L.judge);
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
    const field = aid.field;
    const heading = headingFor(o, W, H, ref, Math.max(1, L.blur), field);
    const keep = o.stiff / 100;
    const stretch = field ? o.flowLength / 100 : 0;
    const pal = aid.palette;

    const strokes = [];
    let iy = 0;
    for (let gy = cell / 2; gy < H; gy += cell, iy++) {
      let ix = 0;
      for (let gx = cell / 2; gx < W; gx += cell, ix++) {
        const x = gx + (hash(ix, iy, salt + 1) - 0.5) * cell * 0.9;
        const y = gy + (hash(ix, iy, salt + 2) - 0.5) * cell * 0.9;
        if (aid.skip && aid.skip(ix, iy, x, y)) continue;
        let off = miss ? missAt(x, y) : 0;
        if (miss && aid.weight) off *= aid.weight(x, y);
        if (off < L.miss) continue;
        const k = at(x, y);
        const rgb = [ref[k], ref[k + 1], ref[k + 2]];
        // Longer where the picture has a clear direction, shorter where not.
        const far = stretch ? Math.max(1, Math.round(hops * (1 + stretch * (Math.min(1, field.sure[k / 3] * 1.5) * 2 - 1)))) : hops;
        const half = [[], []];
        for (let side = 0; side < 2; side++) {
          let px = x, py = y;
          let [hx, hy] = heading(x, y);
          if (side === 0) {
            hx = -hx;
            hy = -hy;
          }
          for (let j = 0; j < far; j++) {
            px += hx * hop;
            py += hy * hop;
            if (px < -PAD || py < -PAD || px > W - 1 + PAD || py > H - 1 + PAD) break;
            const q = at(px, py);
            if (Math.abs(ref[q] - rgb[0]) + Math.abs(ref[q + 1] - rgb[1]) + Math.abs(ref[q + 2] - rgb[2]) > L.edge) break;
            half[side].push([px, py]);
            const h = heading(px, py);
            const turn = h[0] * hx + h[1] * hy < 0 ? -1 : 1;
            hx = hx * keep + h[0] * turn * (1 - keep);
            hy = hy * keep + h[1] * turn * (1 - keep);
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

        // The colour: the image's where the stroke starts, or all along it.
        let col = rgb;
        if (o.mean > 0) {
          const sum = [0, 0, 0];
          for (const p of pts) {
            const q = at(p[0], p[1]);
            sum[0] += ref[q];
            sum[1] += ref[q + 1];
            sum[2] += ref[q + 2];
          }
          const t = o.mean / 100;
          col = rgb.map((c, i) => c + (sum[i] / pts.length - c) * t);
        }
        let group = -1;
        if (pal || o.hueVary > 0 || o.satVary > 0) {
          let lab = toLab(col[0], col[1], col[2]);
          if (pal) {
            // The nearest colour of the palette, or now and then the next
            // nearest, the more often the closer the two are to it.
            let a = 0, b = 0, da = Infinity, db = Infinity;
            for (let i = 0; i < pal.length; i++) {
              const p = pal[i].lab;
              const d = (p[0] - lab[0]) * (p[0] - lab[0]) + (p[1] - lab[1]) * (p[1] - lab[1]) + (p[2] - lab[2]) * (p[2] - lab[2]);
              if (d < da) {
                db = da;
                b = a;
                da = d;
                a = i;
              } else if (d < db) {
                db = d;
                b = i;
              }
            }
            const ra = Math.sqrt(da), rb = Math.sqrt(db);
            const other = pal.length > 1 && hash(ix, iy, salt + 5) < o.broken / 100 * 2 * (1 - rb / (ra + rb || 1));
            group = other ? b : a;
            const to = pal[group].lab, t = o.paletteHold / 100;
            lab = lab.map((c, i) => c + (to[i] - c) * t);
          }
          if (o.hueVary > 0 || o.satVary > 0) {
            const turn = (hash(ix, iy, salt + 6) - 0.5) * 2 * o.hueVary * Math.PI / 180;
            const more = 1 + (hash(ix, iy, salt + 7) - 0.5) * 2 * o.satVary / 100;
            const ca = Math.cos(turn), sa = Math.sin(turn);
            lab = [lab[0], (lab[1] * ca - lab[2] * sa) * more, (lab[1] * sa + lab[2] * ca) * more];
          }
          col = fromLab(lab[0], lab[1], lab[2]);
        }
        const vary = 1 + (hash(ix, iy, salt + 3) - 0.5) * o.vary / 100;
        strokes.push({
          pts,
          rgb: col.map(c => Math.max(0, Math.min(255, Math.round(c * vary)))),
          key: hash(ix, iy, salt + 4),
          off,
          x, y, group
        });
      }
    }
    if (most && strokes.length > most) {
      strokes.sort((p, q) => q.off - p.off);
      strokes.length = most;
    }
    // The order they are painted in.
    const light = m => 0.3 * m.rgb[0] + 0.59 * m.rgb[1] + 0.11 * m.rgb[2];
    if (o.order === 'dark' || o.order === 'light') {
      const way = o.order === 'dark' ? 1 : -1;
      strokes.forEach(m => { m.key = way * light(m) + m.key * 24; });
    } else if (o.order === 'top') {
      strokes.forEach(m => { m.key = m.y + m.key * cell * 3; });
    } else if (o.order === 'area') {
      // Patches some strokes wide, one after another across the picture
      // and back, as a hand works its way over a canvas.
      const patch = cell * 5;
      strokes.forEach(m => {
        const row = Math.floor(m.y / patch), column = Math.floor(m.x / patch);
        const across = Math.ceil(W / patch);
        m.key = row * across + (row % 2 ? across - 1 - column : column) + m.key;
      });
    } else if (o.order === 'colour') {
      // One mix at a time, darkest first.
      strokes.forEach(m => { m.key = (m.group >= 0 ? m.group : Math.floor(light(m) / 20)) + m.key; });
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

    // Paints the image on the canvas, cleared first unless the settings
    // say to add to what is there. The whole run is one undo step, so
    // undoing brings back what was there before.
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
        if (o.method !== 'wash' && (o.saturation || o.contrast || o.warm)) pic.src = grade(pic.src, o);
        // The painting on the canvas goes, unless this is to add to it.
        if (o.start !== 'add') e.clear();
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

    // Paints strokes given in pixels of the studied picture, each
    // { pts, rgb } and, if it likes, `strength` (a share of the paint
    // strength). opt: { pressure: t => 0..1 along the stroke, thin: paint is
    // thinned to hide this share as well, tell: (done, total) => {} }.
    // Gives the number painted.
    async _lay(pic, stroke, strokes, brush, s, opt) {
      const e = this.app.engine;
      const rect = pic.rect;
      let done = 0;
      let t0 = performance.now();
      for (const m of strokes) {
        const pts = m.pts;
        const last = pts.length - 1;
        const strength = s.strength * (m.strength === undefined ? 1 : m.strength);
        const paint = HP.color.paintFor(brush, { r: m.rgb[0], g: m.rgb[1], b: m.rgb[2] }, strength);
        if (opt.thin < 1 && brush.usesColor !== false) {
          const thin = thinFor(paint, opt.thin);
          for (let i = 0; i < 4; i++) paint[i] *= thin;
        }
        for (let i = 0; i <= last; i++) {
          const pt = { x: rect.x + (pts[i][0] + 0.5) * pic.scale, y: rect.y + (pts[i][1] + 0.5) * pic.tall, p: opt.pressure(last ? i / last : 0) };
          if (i === 0) stroke.begin(pt, brush, s, paint);
          else stroke.add(pt);
        }
        stroke.end();
        done++;
        if (done % 8 === 0) e.sync();
        else continue;
        if (performance.now() - t0 > SLICE_MS) {
          opt.tell(done, strokes.length);
          this.app.invalidate();
          await tick();
          t0 = performance.now();
          if (this.stopping) break;
        }
      }
      e.sync();
      opt.tell(done, strokes.length);
      this.app.invalidate();
      await tick();
      return done;
    }

    // A toned ground: the whole picture brushed over with one thin colour,
    // in broad sweeps that show.
    _groundStrokes(pic, o, size) {
      const { W, H, scale } = pic;
      const g = size / scale;
      const a = o.angle * Math.PI / 180;
      const ca = Math.cos(a), sa = Math.sin(a);
      const far = Math.hypot(W, H) / 2 + g;
      const inset = g * 0.25;
      const tone = HP.color.hsvToRgb(o.groundHue, 45, o.groundTone);
      const strokes = [];
      let row = 0;
      for (let v = -far; v < far; v += g * 0.55, row++) {
        let pts = [];
        const close = () => {
          if (pts.length > 1) {
            const k = 1 + (hash(row, strokes.length, o.seed + 40) - 0.5) * 0.1;
            strokes.push({ pts, rgb: [tone.r, tone.g, tone.b].map(c => Math.max(0, Math.min(255, Math.round(c * k)))) });
          }
          pts = [];
        };
        // Alternate rows run the other way, as a hand would.
        for (let j = 0, u = -far; u < far; u += g / 2, j++) {
          const uu = row % 2 ? -u : u;
          const vv = v + Math.sin(uu / g * 0.9 + row) * g * 0.08;
          const x = W / 2 + uu * ca - vv * sa, y = H / 2 + uu * sa + vv * ca;
          if (x < inset || y < inset || x > W - 1 - inset || y > H - 1 - inset) close();
          else pts.push([x, y]);
        }
        close();
      }
      return strokes;
    }

    // Blending strokes over the edges a brush has just left wet, slanting
    // across them, so that some edges are lost. Away from the focus when
    // there is one; anywhere when there is not.
    _softenStrokes(pic, o, L, n, field, focusAt) {
      const { W, H, scale } = pic;
      const cell = Math.max(2, L.size / scale * 1.5);
      const half = L.size / scale * 0.8;
      const amount = o.soften / 100;
      const salt = 5000 + n * 13 + (o.seed - 1) * 131;
      const slant = 50 * Math.PI / 180;
      const cs = Math.cos(slant), sn = Math.sin(slant);
      const strokes = [];
      let iy = 0;
      for (let gy = cell / 2; gy < H; gy += cell, iy++) {
        let ix = 0;
        for (let gx = cell / 2; gx < W; gx += cell, ix++) {
          const x = gx + (hash(ix, iy, salt + 1) - 0.5) * cell * 0.9;
          const y = gy + (hash(ix, iy, salt + 2) - 0.5) * cell * 0.9;
          const i = Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)));
          if (field.busy[i] < 1.2) continue;
          const away = o.focus > 0 ? (1 - focusAt(x, y)) * 1.6 : 0.5;
          if (hash(ix, iy, salt + 3) >= amount * away) continue;
          const side = hash(ix, iy, salt + 4) < 0.5 ? -1 : 1;
          const dx = field.tx[i] * cs - field.ty[i] * sn * side, dy = field.tx[i] * sn * side + field.ty[i] * cs;
          const pts = [];
          for (let k = -2; k <= 2; k++) pts.push([x + dx * half * k / 2, y + dy * half * k / 2]);
          strokes.push({ pts, rgb: [0, 0, 0], key: hash(ix, iy, salt + 5) });
        }
      }
      strokes.sort((p, q) => p.key - q.key);
      if (strokes.length > 1500) strokes.length = 1500;
      return strokes;
    }

    // Short strokes of one size on a scattered grid, for the passes that
    // finish a painting. want: (x, y, ix, iy) => null to leave the place
    // out, or { rgb, strength } for a stroke there. Strokes run `length`
    // brush widths along `heading`.
    _scatter(pic, o, size, gap, length, salt, heading, want) {
      const { W, H, scale } = pic;
      const cell = Math.max(2, size / scale * gap);
      const hop = Math.max(1, size / 3 / scale);
      const hops = Math.max(1, Math.round(size * length / 2 / scale / hop));
      const strokes = [];
      let iy = 0;
      for (let gy = cell / 2; gy < H; gy += cell, iy++) {
        let ix = 0;
        for (let gx = cell / 2; gx < W; gx += cell, ix++) {
          const x = gx + (hash(ix, iy, salt + 1) - 0.5) * cell * 0.9;
          const y = gy + (hash(ix, iy, salt + 2) - 0.5) * cell * 0.9;
          const made = want(x, y, ix, iy);
          if (!made) continue;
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
              if (px < 0 || py < 0 || px > W - 1 || py > H - 1) break;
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
          if (pts.length < 2) continue;
          strokes.push(Object.assign({ pts, key: hash(ix, iy, salt + 4) }, made));
        }
      }
      strokes.sort((p, q) => p.key - q.key);
      return strokes;
    }

    // Thick touches on the lightest lights and the darkest darks: the
    // places that stand out most from what is around them, the strongest
    // first, each a short stroke of the small brush.
    _touchStrokes(pic, o, size) {
      const { W, H, scale, src } = pic;
      const fine = blur(src, W, H, 1);
      const wide = blur(src, W, H, Math.max(4, Math.round(size / scale * 3)));
      const n = W * H;
      const lum = new Float32Array(n), out = new Float32Array(n);
      const hist = new Float64Array(256);
      for (let i = 0; i < n; i++) {
        const k = i * 3;
        lum[i] = 0.3 * fine[k] + 0.59 * fine[k + 1] + 0.11 * fine[k + 2];
        out[i] = lum[i] - (0.3 * wide[k] + 0.59 * wide[k + 1] + 0.11 * wide[k + 2]);
        hist[Math.round(lum[i])]++;
      }
      // The brightness that this share of the picture is darker than.
      const level = share => {
        let seen = 0;
        for (let v = 0; v < 256; v++) {
          seen += hist[v];
          if (seen >= n * share) return v;
        }
        return 255;
      };
      const lightFrom = level(0.7), darkTo = level(0.3);
      const field = o.guide === 'flow' ? flowField(fine, W, H, Math.max(2, size / scale), 0.3) : null;
      const heading = headingFor(o, W, H, fine, 2, field);
      const cell = Math.max(3, Math.round(size / scale * 1.5));
      const hop = Math.max(1, size / 3 / scale);
      const hops = Math.max(2, Math.round(size * 1.5 / scale / hop));
      const NEED = 12;
      const found = [[], []];
      for (let cy = 0; cy < H; cy += cell) {
        for (let cx = 0; cx < W; cx += cell) {
          let hi = -1, lo = -1;
          for (let y = cy; y < Math.min(H, cy + cell); y++) {
            for (let x = cx; x < Math.min(W, cx + cell); x++) {
              const i = y * W + x;
              if (hi < 0 || out[i] > out[hi]) hi = i;
              if (lo < 0 || out[i] < out[lo]) lo = i;
            }
          }
          if (out[hi] > NEED && lum[hi] >= lightFrom) found[0].push(hi);
          if (out[lo] < -NEED && lum[lo] <= darkTo) found[1].push(lo);
        }
      }
      const strokes = [];
      // Darks first, so that the lights go on last and stay clean.
      [[1, o.accents, -1], [0, o.highlights, 1]].forEach(([which, amount, sign]) => {
        const list = found[which];
        list.sort((p, q) => sign * (out[q] - out[p]));
        const count = Math.min(list.length, Math.round(amount / 100 * 600));
        for (let c = 0; c < count; c++) {
          const i = list[c];
          const x = i % W, y = (i - x) / W;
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
              if (px < 0 || py < 0 || px > W - 1 || py > H - 1) break;
              // The touch ends where the light (or the dark) does.
              if (sign * out[Math.round(py) * W + Math.round(px)] < sign * out[i] * 0.4) break;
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
          // A little lighter (or darker) than the image, as an accent is.
          const lab = toLab(fine[i * 3], fine[i * 3 + 1], fine[i * 3 + 2]);
          strokes.push({ pts, rgb: fromLab(Math.max(0, Math.min(1, lab[0] + sign * 0.035)), lab[1], lab[2]) });
        }
      });
      return strokes;
    }

    // Large brush to small: see the top of this file.
    async _coarse(pic, o, report) {
      const app = this.app;
      const e = app.engine;
      const rect = pic.rect;
      const { W, H } = pic;
      const preset = this._brush(o.brush);
      const opening = o.firstBrush ? this._brush(o.firstBrush) : preset;
      const counts = [];
      const layers = layersFor(o, pic.scale);
      const stroke = new HP.Stroke(e);
      // The first brush presses evenly; the rest land and lift lightly.
      const hi = o.pressure / 100;
      const even = hi * 0.9 / 0.95;
      const lo = hi * 0.6 / 0.95;

      // What is done besides the brushes: a ground before them, and the
      // finishing passes after.
      const adding = o.start === 'add';
      const ground = o.ground > 0 && !adding;
      const touches = o.highlights > 0 || o.accents > 0;
      const after = o.scumble > 0 || o.glaze > 0 || touches;
      const steps = (ground ? 1 : 0) + layers.length + (o.scumble > 0 ? 1 : 0) + (o.glaze > 0 ? 1 : 0) + (touches ? 1 : 0);
      let step = 0;
      const tell = label => (done, total) => report({ pass: step, passes: steps, done, total, label });
      const flowing = () => {
        let seed = (2000 + step + (o.seed - 1) * 7919) >>> 0;
        stroke.rand = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
      };
      const dry = async () => {
        if (this.stopping) return;
        if (o.spread > 0) await this._spread(o.spread);
        e.dryAll();
      };

      // How much a miss counts at a place: less away from the focus, less
      // towards a loose border, less where the image has little going on.
      const fx = o.focusX / 100 * W, fy = o.focusY / 100 * H;
      const fr = Math.max(1, o.focusSize / 100 * Math.max(W, H)), fs = o.focus / 100;
      const focusAt = (x, y) => {
        if (!fs) return 1;
        const d = Math.hypot(x - fx, y - fy) / fr;
        return d <= 1 ? 1 : 1 / (1 + fs * 3 * (d - 1));
      };
      const rim = Math.min(W, H) * 0.2, loose = o.loose / 100;
      const inward = (x, y) => Math.max(0, Math.min(1, Math.min(x, y, W - 1 - x, H - 1 - y) / rim));
      const weighing = fs > 0 || loose > 0 || o.detail > 0;
      const weightWith = field => (x, y) => {
        let w = focusAt(x, y);
        if (loose) w *= 1 - loose * (1 - inward(x, y));
        if (o.detail > 0) {
          const i = Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)));
          w *= 1 + (0.25 + Math.min(1.25, field.busy[i]) * 0.8 - 1) * o.detail / 100;
        }
        return w;
      };
      const skipFor = (n, cell) => {
        const gaps = n === 0 ? o.gaps / 100 : 0;
        if (!gaps && !loose) return undefined;
        const salt = 9000 + n * 17 + (o.seed - 1) * 131;
        return (ix, iy, x, y) => {
          let chance = gaps ? gaps * (0.4 + 1.2 * swell(x, y, cell * 4, salt)) : 0;
          if (loose) {
            const out = 1 - inward(x, y);
            chance = Math.max(chance, loose * out * out * (0.5 + swell(x, y, Math.min(W, H) / 6, salt + 1)));
          }
          return hash(ix, iy, salt + 2) < chance;
        };
      };
      let seed0 = (77 + (o.seed - 1) * 7919) >>> 0;
      const palette = o.palette >= 2 ? paletteOf(blur(pic.src, W, H, 2), W, H, o.palette, () => {
        seed0 = (seed0 * 1664525 + 1013904223) >>> 0;
        return seed0 / 4294967296;
      }) : undefined;

      if (ground && !this.stopping) {
        flowing();
        const size = Math.min(400, Math.max(40, layers[0].size * 2.5));
        const s = { size, strength: o.strength / 100, flow: o.flow / 100, water: o.water / 100 };
        const done = await this._lay(pic, stroke, this._groundStrokes(pic, o, size), opening, s,
          { pressure: () => hi * 0.85, thin: o.ground / 100, tell: tell('Ground') });
        counts.push(done);
        if (o.dry) await dry();
        step++;
      }

      for (let n = 0; n < layers.length && !this.stopping; n++, step++) {
        const L = layers[n];
        const medium = n === 0 ? opening : preset;
        const brush = Object.assign({}, medium, { spacing: L.spacing });
        // A brush made to run dry holds paint for about half a stroke.
        if (o.runDry > 0) {
          const holds = L.length * 0.5 / (o.runDry / 100);
          brush.depletion = medium.depletion > 0 ? Math.min(medium.depletion, holds) : holds;
        }
        // The bristles of each stroke are set by a fixed run of numbers,
        // so the same settings paint the same picture.
        let seed = (1000 + n + (o.seed - 1) * 7919) >>> 0;
        stroke.rand = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        const plain = blur(pic.src, W, H, L.blur);
        let ref = plain;
        if (o.shapes > 0 && L.blur > 0) ref = mix(ref, shapes(pic.src, W, H, Math.round(L.blur * 1.5)), o.shapes / 100);
        if (o.tones >= 2) {
          const t = layers.length > 1 ? n / (layers.length - 1) : 0;
          if (t < 0.95) ref = masses(ref, W, H, o.tones, (1 - t) * (1 - t));
        }
        const field = o.guide === 'flow' || o.detail > 0 || o.soften > 0
          ? flowField(ref, W, H, Math.max(1, L.size / pic.scale / 2 * o.flowScale / 100), o.flowReach / 100) : null;
        const looks = L.miss >= 0 ? Math.max(1, Math.round(o.rounds)) : 1;
        const aid = {
          plain,
          field: o.guide === 'flow' ? field : undefined,
          weight: weighing ? weightWith(field) : undefined,
          skip: skipFor(n, Math.max(1, L.size * L.gap / pic.scale)),
          most: looks > 1 && L.most ? Math.ceil(L.most / looks) : undefined,
          palette
        };
        // A brush that is to be more transparent does it in one of two ways.
        // On bare paper, or on paint that has been dried, it lays thinner
        // paint: a glaze. On paint that is still wet, and with a dry stick,
        // the brush trades paint with the surface, so thin paint would wipe
        // away what is there and leave the paper bare; there the paint keeps
        // its body and less of it is worked in.
        const glaze = (n === 0 && !adding) || (preset.vehicle > 0 && o.dry);
        const flow = glaze ? o.flow / 100 : flowFor(brush, o.flow / 100, L.opacity);
        const s = { size: L.size, strength: o.strength / 100, flow, water: o.water / 100 };
        const every = L.size > 50 ? 4 : 16;
        let painted = 0;
        for (let look = 0; look < looks && !this.stopping; look++) {
          aid.round = look;
          const strokes = plan(L, n, o, pic, ref, L.miss >= 0 ? this._seen(pic) : null, aid);
          const label = `Brush ${n + 1} of ${layers.length}` + (looks > 1 ? `, look ${look + 1} of ${looks}` : '');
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
              report({ pass: step, passes: steps, done, total: strokes.length, label });
              app.invalidate();
              await tick();
              t0 = performance.now();
              if (this.stopping) break;
            }
          }
          painted += done;
          e.sync();
          report({ pass: step, passes: steps, done, total: strokes.length, label });
        }
        // Some of the edges this brush left are lost again while wet.
        if (o.soften > 0 && !this.stopping) {
          const blender = HP.brushes.find(b => b.id === 'blender');
          const soft = this._softenStrokes(pic, o, L, n, field, focusAt);
          const bs = { size: L.size * 1.1, strength: 1, flow: o.flow / 100, water: 0 };
          await this._lay(pic, stroke, soft, blender, bs,
            { pressure: () => 0.6, thin: 1, tell: tell(`Brush ${n + 1} of ${layers.length}: softening edges`) });
        }
        counts.push(painted);
        const dries = n < layers.length - 1 || after ? o.dry : o.dryEnd;
        if (dries && !this.stopping) {
          if (o.spread > 0) await this._spread(o.spread);
          e.dryAll();
        }
        e.sync();
        app.invalidate();
        await tick();
      }

      // A nearly dry brush dragged lightly over the dry painting, a touch
      // lighter or darker than what is there, catching only here and there.
      if (o.scumble > 0 && !this.stopping) {
        e.dryAll();
        flowing();
        const L = layers[Math.min(1, layers.length - 1)];
        const ref = blur(pic.src, W, H, L.blur);
        const field = o.guide === 'flow' ? flowField(ref, W, H, Math.max(1, L.size / pic.scale / 2 * o.flowScale / 100), o.flowReach / 100) : null;
        const heading = headingFor(o, W, H, ref, Math.max(1, L.blur), field);
        const salt = 6000 + (o.seed - 1) * 131;
        const strokes = this._scatter(pic, o, L.size, 1.2, 3, salt, heading, (x, y, ix, iy) => {
          if (hash(ix, iy, salt + 3) >= o.scumble / 100 * 0.7) return null;
          const k = (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 3;
          const lab = toLab(ref[k], ref[k + 1], ref[k + 2]);
          return { rgb: fromLab(Math.max(0, Math.min(1, lab[0] + 0.03 + (hash(ix, iy, salt + 5) - 0.5) * 0.1)), lab[1], lab[2]) };
        });
        const s = { size: L.size, strength: o.strength / 100, flow: o.flow / 100 * 0.7, water: o.water / 100 };
        const brush = Object.assign({}, preset, { spacing: L.spacing, depletion: 2.5 });
        counts.push(await this._lay(pic, stroke, strokes, brush, s, { pressure: () => 0.3, thin: 1, tell: tell('Scumbling') }));
        step++;
      }

      // The shadows deepened with transparent paint over the dry painting.
      if (o.glaze > 0 && !this.stopping) {
        e.dryAll();
        flowing();
        const L = layers[0];
        const ref = blur(pic.src, W, H, Math.max(2, L.blur));
        const hist = new Float64Array(256);
        const lumAt = k => 0.3 * ref[k] + 0.59 * ref[k + 1] + 0.11 * ref[k + 2];
        for (let i = 0; i < W * H; i++) hist[Math.round(lumAt(i * 3))]++;
        let seen = 0, shade = 0;
        while (shade < 255 && seen + hist[shade] < W * H * 0.3) seen += hist[shade++];
        const heading = headingFor(o, W, H, ref, Math.max(1, L.blur), null);
        const salt = 7000 + (o.seed - 1) * 131;
        const strokes = this._scatter(pic, o, L.size, 0.6, 2.5, salt, heading, (x, y) => {
          const k = (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 3;
          const l = lumAt(k);
          if (l >= shade) return null;
          const lab = toLab(ref[k], ref[k + 1], ref[k + 2]);
          return {
            rgb: fromLab(lab[0] * 0.85, lab[1] * 1.3, lab[2] * 1.3),
            strength: o.glaze / 100 * (0.1 + 0.4 * (shade - l) / Math.max(1, shade))
          };
        });
        const s = { size: L.size, strength: 1, flow: o.flow / 100, water: 0 };
        const brush = HP.brushes.find(b => b.id === 'glaze');
        counts.push(await this._lay(pic, stroke, strokes, brush, s, { pressure: () => 0.7, thin: 1, tell: tell('Glazing the shadows') }));
        if (!this.stopping) e.dryAll();
        step++;
      }

      if (touches && !this.stopping) {
        flowing();
        const size = Math.max(3, Math.min(40, layers[layers.length - 1].size * 1.6));
        const s = { size, strength: 1, flow: 1, water: o.water / 100 };
        const brush = Object.assign({}, preset, { spacing: 0.1 });
        counts.push(await this._lay(pic, stroke, this._touchStrokes(pic, o, size), brush, s,
          { pressure: t => 0.7 + 0.3 * Math.sin(Math.PI * t), thin: 1, tell: tell('Lights and darks') }));
        step++;
      }
      if (after && o.dryEnd) await dry();
      e.sync();
      app.invalidate();
      await tick();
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
  // were painted with, and are kept exactly as they were; 'standard' paints
  // as it always has, too.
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
      id: 'forms',
      name: 'Oil: follows the forms',
      about: 'Oil whose strokes run along the forms and the grain of texture, such as fur, grass and water, and keep clean colors at edges.',
      make: rect => Object.assign(defaults(rect), { guide: 'flow', flowLength: 40, shapes: 60, mean: 50 })
    },
    {
      id: 'study',
      name: 'Oil: loose study',
      about: 'Oil on a toned ground, worked dark to light and finished only around the middle of the picture; the rest is left broad, with loose borders and thick highlights.',
      make: rect => Object.assign(defaults(rect), {
        guide: 'flow', flowLength: 40, shapes: 60, mean: 50, hueVary: 5,
        ground: 60, gaps: 15, loose: 60, focus: 60, order: 'dark', runDry: 40, highlights: 40, dryEnd: true
      })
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
  // The ways the image is studied, for trying them out by themselves.
  Autopaint.study = { blur, flowField, shapes, masses, grade, paletteOf };
  HP.Autopaint = Autopaint;
})();
