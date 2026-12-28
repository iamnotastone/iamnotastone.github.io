// TraceBrush - brush presets and colour-to-paint conversion.
//
// A brush is only a set of numbers; all of them run through the same dab
// shader. To add a medium, add an entry here.
//
//   size        default diameter in canvas pixels
//   spacing     distance between dabs, as a fraction of the diameter
//   hardness    0 = soft tip, 1 = hard edge
//   aspect      footprint length along the stroke (1 = round, <1 = flat)
//   sizeP/flowP how much light pressure shrinks the tip / thins the paint
//
//   vehicle     1 = paint that arrives wet, 0 = a dry stick
//   kind        'transparent' (stains, glazes) or 'opaque' (covers)
//   body        scattering: how thick and covering the paint is
//   conc        pigment concentration for transparent paint
//
//   rate        how fast the surface takes the brush colour, per dab
//   pickup      how readily the brush takes wet paint from the canvas
//   pickSens    how little wet paint is enough to be picked up
//   refill      how fast the brush returns to its own colour
//   sample      start empty and soak up what is under the first dab
//
//   water       water laid down (flows, dries by itself)
//   waterHard   hardness of the water footprint
//   oil         oil laid down (stays workable until dried)
//   perm        1 = cannot be re-wetted once dry
//   lift        how much unlocked dry paint the brush loosens
//
//   bristles    [hairs across the tip, how much single hairs show on a full
//                brush, base dryness, how much dry hairs skip paper valleys]
//   tip         [outline: 2 = round .. 6 = square-ended, hair thickness,
//                how much neighbouring hairs act as one clump, ragged rim]
//   hair        [length of each hair's contact along the stroke, in hair
//                widths; how far hairs drift sideways; how pointed the tip
//                is, i.e. how much sooner the outer hairs lift off]
//   wobble      how much the stroke width breathes along its length
//   dryP        extra bristle dryness at light pressure
//   depletion   brush diameters of travel before the load runs low (0 = never)
//   grain       [amount, how deep firm pressure reaches into the paper tooth,
//                softness of that cut-off, dust: how much lands in the pits
//                the stick does not reach, build: how much more a pit takes
//                once pigment has lodged in it] for stick media. Dust and
//                build are what let repeated passes fill the paper.
//   erase       1 = removes paint
(function () {
  'use strict';
  const HP = (window.HP = window.HP || {});

  const BASE = {
    size: 30, spacing: 0.08, hardness: 0.7, aspect: 1, sizeP: 0.5, flowP: 0.3,
    vehicle: 1, kind: 'opaque', body: 4, conc: 1,
    rate: 0.5, pickup: 0, pickSens: 1, refill: 1, sample: false,
    water: 0, waterHard: 0.4, oil: 0, perm: 0, lift: 0,
    bristles: [0, 0, 0, 0], tip: [2, 0.6, 0.5, 0.2], hair: [3, 0.5, 0.3], wobble: 0,
    dryP: 0, depletion: 0,
    grain: [0, 0, 0.1, 0], erase: 0,
    strength: 1, flow: 1
  };

  const LIST = [
    {
      id: 'watercolor', name: 'Watercolor', group: 'Wet',
      size: 38, spacing: 0.06, hardness: 0.5, sizeP: 0.7, flowP: 0.3,
      kind: 'transparent', body: 0.03, conc: 1,
      rate: 0.45, pickup: 0.25, pickSens: 2, refill: 0.5,
      water: 1, waterHard: 0.35, lift: 0.02,
      // Round sable: soft hairs that cling together and come to a point.
      bristles: [14, 0.3, -0.2, 0.35], tip: [2, 0.8, 0.8, 0.3], hair: [3, 0.5, 0.5],
      wobble: 0.05, dryP: 0.75, depletion: 90
    },
    {
      id: 'wash', name: 'Wash', group: 'Wet',
      size: 120, spacing: 0.05, hardness: 0.15, sizeP: 0.3, flowP: 0.2,
      kind: 'transparent', body: 0.03, conc: 0.6,
      rate: 0.2, pickup: 0.2, pickSens: 2, refill: 0.5,
      water: 1, waterHard: 0.2, lift: 0.01
    },
    {
      id: 'gouache', name: 'Gouache', group: 'Wet',
      size: 32, spacing: 0.06, hardness: 0.8, aspect: 0.55, sizeP: 0.45, flowP: 0.2,
      kind: 'opaque', body: 5,
      rate: 0.5, pickup: 0.35, pickSens: 1.2, refill: 0.25,
      water: 0.55, waterHard: 0.6, lift: 0.04,
      // Flat synthetic: even, springy hairs with a fairly square end.
      bristles: [14, 0.6, -0.12, 0.25], tip: [3.5, 0.6, 0.75, 0.3], hair: [2.5, 0.5, 0.15],
      wobble: 0.04, dryP: 0.5, depletion: 55
    },
    {
      id: 'inkbrush', name: 'Ink brush', group: 'Wet',
      size: 20, spacing: 0.05, hardness: 0.85, sizeP: 0.95, flowP: 0.1,
      kind: 'transparent', body: 0.06, conc: 1.5,
      rate: 0.8, water: 0.4, waterHard: 0.75, perm: 1,
      // Pointed brush: holds a lot, then splits into streaks as it empties.
      bristles: [14, 0.6, -0.25, 0.4], tip: [2, 0.6, 0.8, 0.35], hair: [3, 0.6, 0.6],
      wobble: 0.06, dryP: 0.75, depletion: 60
    },
    {
      id: 'pen', name: 'Ink pen', group: 'Wet',
      size: 4, spacing: 0.1, hardness: 0.9, sizeP: 0.4, flowP: 0.1,
      kind: 'transparent', body: 0.06, conc: 1.6,
      rate: 0.9, water: 0.15, waterHard: 0.8, perm: 1
    },
    {
      id: 'oil', name: 'Oil', group: 'Oil',
      size: 36, spacing: 0.05, hardness: 0.85, aspect: 0.4, sizeP: 0.35, flowP: 0.2,
      kind: 'opaque', body: 7,
      rate: 0.5, pickup: 0.55, pickSens: 1.5, refill: 0.1,
      oil: 1,
      // Flat hog bristle: stiff, coarse hairs that each leave their own mark.
      bristles: [14, 0.85, -0.15, 0.3], tip: [5, 0.55, 0.75, 0.4], hair: [2.2, 0.7, 0.1],
      wobble: 0.05, dryP: 0.4, depletion: 50
    },
    {
      id: 'glaze', name: 'Oil glaze', group: 'Oil',
      size: 50, spacing: 0.06, hardness: 0.45, sizeP: 0.3, flowP: 0.4,
      kind: 'transparent', body: 0.08, conc: 0.8,
      rate: 0.35, pickup: 0.3, pickSens: 1.5, refill: 0.3,
      oil: 1,
      // Soft round brush for thin, even films.
      bristles: [18, 0.3, -0.2, 0.15], tip: [2, 0.8, 0.5, 0.2], hair: [3, 0.4, 0.3],
      wobble: 0.04, dryP: 0.3
    },
    {
      id: 'pastel', name: 'Pastel', group: 'Dry',
      size: 30, spacing: 0.08, hardness: 0.7, sizeP: 0.2, flowP: 0,
      vehicle: 0, kind: 'opaque', body: 3.5,
      rate: 0.5, grain: [1, 1.0, 0.10, 0.012, 0.15]
    },
    {
      id: 'chalk', name: 'Chalk', group: 'Dry',
      size: 24, spacing: 0.08, hardness: 0.8, sizeP: 0.15, flowP: 0,
      vehicle: 0, kind: 'opaque', body: 2.5,
      rate: 0.5, grain: [1, 0.62, 0.05, 0.008, 0.12]
    },
    {
      id: 'charcoal', name: 'Charcoal', group: 'Dry',
      size: 22, spacing: 0.08, hardness: 0.35, sizeP: 0.3, flowP: 0.15,
      vehicle: 0, kind: 'opaque', body: 3,
      rate: 0.45, grain: [1, 0.75, 0.12, 0.012, 0.18]
    },
    {
      id: 'pencil', name: 'Pencil', group: 'Dry',
      size: 3.5, spacing: 0.12, hardness: 0.5, sizeP: 0.3, flowP: 0.5,
      vehicle: 0, kind: 'opaque', body: 1.2,
      rate: 0.4, grain: [1, 0.95, 0.22, 0.05, 0.08]
    },
    {
      id: 'blender', name: 'Blender', group: 'Tools',
      size: 40, spacing: 0.06, hardness: 0.4, sizeP: 0.3, flowP: 0.4,
      rate: 0.5, pickup: 0.8, pickSens: 4, refill: 0.05, sample: true,
      lift: 0.06, usesColor: false,
      bristles: [18, 0.45, -0.2, 0.2], tip: [2, 0.7, 0.5, 0.25], hair: [3, 0.5, 0.3]
    },
    {
      id: 'water', name: 'Water', group: 'Tools',
      size: 50, spacing: 0.06, hardness: 0.35, sizeP: 0.4, flowP: 0.3,
      kind: 'transparent', body: 0, conc: 0,
      rate: 0.12, pickup: 0.5, pickSens: 2, refill: 0.05, sample: true,
      water: 1, waterHard: 0.3, lift: 0.03, usesColor: false
    },
    {
      id: 'eraser', name: 'Eraser', group: 'Tools',
      size: 30, spacing: 0.08, hardness: 0.8, sizeP: 0.3, flowP: 0.3,
      rate: 0.7, erase: 1, usesColor: false
    }
  ];

  HP.brushes = LIST.map(b => Object.assign({ usesColor: true }, BASE, b));

  // ---- colour ---------------------------------------------------------

  function srgbToLinear(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  const DARKEST = 0.0015;        // least light any paint reflects (near black)
  const DARKEST_WASH = 0.004;    // the same for one coat of transparent paint
  const SOLID = 0.03;            // opaque paint is full-bodied down to here
  const absorb = r => ((1 - r) * (1 - r)) / (2 * r);   // K / S of an opaque paint

  // Kubelka-Munk coefficients [Kr, Kg, Kb, S] that reproduce an sRGB colour.
  // Transparent paint reaches the colour as a single full-strength layer on
  // white paper; opaque paint reaches it at full thickness over anything.
  //
  // Opaque paint darker than SOLID does not get there by absorbing more:
  // that would make black overpower every colour it is mixed with. Like real
  // blacks it scatters less instead, so it is as dark as asked by itself and
  // no stronger in a mix than a dark grey.
  function paintFor(brush, rgb, strength) {
    const out = [0, 0, 0, 0];
    if (brush.usesColor === false) return out;
    const lin = [rgb.r, rgb.g, rgb.b].map(srgbToLinear);
    if (brush.kind === 'transparent') {
      for (let i = 0; i < 3; i++) {
        const r = Math.min(0.97, Math.max(DARKEST_WASH, lin[i]));
        out[i] = -0.5 * Math.log(r) * brush.conc * strength;
      }
      out[3] = brush.body * strength;
    } else {
      const ks = lin.map(c => absorb(Math.min(0.97, Math.max(DARKEST, c))));
      const most = absorb(SOLID);
      const thin = Math.min(1, most / Math.min(ks[0], ks[1], ks[2]));
      const S = brush.body * strength * thin;
      // In the darkest paints the weaker channels may absorb a little more
      // than usual, which keeps some of their hue.
      const cap = most * (2 - thin) * brush.body * strength;
      for (let i = 0; i < 3; i++) out[i] = Math.min(ks[i] * S, cap);
      out[3] = S;
    }
    return out;
  }

  function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360 / 60;
    s /= 100;
    v /= 100;
    const i = Math.floor(h);
    const f = h - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
    return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
  }

  function rgbToHsv(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d > 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { h: Math.round(h), s: Math.round(max === 0 ? 0 : (d / max) * 100), v: Math.round(max * 100) };
  }

  HP.color = { paintFor, hsvToRgb, rgbToHsv };
})();
