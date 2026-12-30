// TraceBrush - page wiring: pointer input, view, controls.
(function () {
  'use strict';
  const HP = window.HP;
  const $ = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const SIZE_MAX = 400;
  const sizeFromSlider = v => Math.pow(SIZE_MAX, v / 100);
  const sliderFromSize = s => (Math.log(s) / Math.log(SIZE_MAX)) * 100;

  // The autopaint sliders: key in the settings, label, lowest, highest,
  // step, how the value is shown, and what it does. The first seven are
  // always in view; the rest sit under "More settings".
  const px = v => v + ' px';
  const pct = v => v + '%';
  const AUTO_MAIN = 7;
  // The sliders that set all brush sizes together. They are out of use
  // while each brush size is set separately.
  const AUTO_SHARED = ['largest', 'smallest', 'length', 'gap', 'tolerance', 'limit', 'edge', 'smoothing', 'spacing', 'fade'];
  // The settings of one brush size: key, label, lowest, highest, step, and
  // what it does.
  const LAYER_FIELDS = [
    ['size', 'Size (px)', 1, 400, 0.5, 'Width of this brush on the canvas'],
    ['length', 'Length', 0.5, 10, 0.5, 'Longest stroke, in brush widths'],
    ['gap', 'Gap (%)', 20, 200, 5, 'Distance between strokes, as a share of the brush size'],
    ['tolerance', 'Tolerance', 0, 300, 1, 'This brush goes in where the painting differs from the image by more than this'],
    ['limit', 'Most strokes', 0, 50000, 100, 'Most strokes this brush may make. 0 is no limit'],
    ['edge', 'Edge stop', 10, 400, 5, 'A stroke ends where the image differs this much from its color'],
    ['smoothing', 'Smoothing (%)', 0, 300, 5, 'How far the image is smoothed for this brush'],
    ['spacing', 'Spacing (%)', 4, 50, 1, 'Distance between dabs. Higher is faster and rougher'],
    ['opacity', 'Opacity (%)', 1, 100, 1, 'How opaque this brush paints. 100 is what the paint strength gives; lower lets what is underneath show through']
  ];
  const tidy = v => String(Math.round(v * 100) / 100);
  // The line-and-wash settings, in groups: title, the setting that names
  // the group's medium (if it has one), and its sliders as above. A slider
  // marked 'rad' shows degrees for a setting kept in radians.
  const px1 = v => Math.round(v * 10) / 10 + ' px';
  const degrees = v => Math.round(v * 180 / Math.PI) + '\u00b0';
  const widths = v => v + ' widths';
  const WASH_SIZES = ['shape1', 'shape2', 'shape3', 'black1', 'black2', 'black3', 'lineMin', 'lineMax', 'lineReach'];
  const WASH_GROUPS = [
    ['Reading the drawing', null, [
      ['colorMin', 'Color threshold', 5, 150, 5, v => v, 'A pixel more colorful than this is part of a colored shape; the rest is black, grey or paper'],
      ['darkMax', 'Darkness threshold', 20, 230, 5, v => v, 'A colorless pixel darker than this is a line or a black area; lighter ones are left as paper'],
      ['areaMin', 'Black area size', 1, 20, 1, v => v + ' px', 'Black that reaches this far all round (in pixels of the image) is filled as an area; thinner black is drawn as a line']
    ]],
    ['Colored shapes', 'shapeBrush', [
      ['shape1', 'Large brush', 4, 300, 1, px1, 'The first brush, for the middle of large shapes'],
      ['shape2', 'Medium brush', 2, 200, 1, px1, 'The second brush, for what the first could not reach'],
      ['shape3', 'Small brush', 1, 100, 1, px1, 'The last brush, for edges and small shapes'],
      ['shapeLength', 'Stroke length', 0.5, 8, 0.1, widths, 'Longest stroke, in brush widths'],
      ['shapeGap', 'Stroke gap', 20, 120, 1, pct, 'Distance between strokes, as a share of the brush size'],
      ['shapeAngle', 'Stroke angle', -90, 90, 1, degrees, 'Which way the strokes run', 'rad'],
      ['shapeWater', 'Water', 0, 100, 1, pct, 'As for painting by hand'],
      ['shapePressure', 'Pressure', 20, 100, 5, pct, 'How firmly the brush is pressed'],
      ['spread', 'Spread time', 0, 15, 0.5, v => v + ' s', 'How long the washes are left to flow before they are dried']
    ]],
    ['Black areas', 'blackBrush', [
      ['black1', 'Large brush', 4, 400, 1, px1, 'The first brush, for the middle of large areas'],
      ['black2', 'Medium brush', 2, 200, 1, px1, 'The second brush, for what the first could not reach'],
      ['black3', 'Small brush', 1, 100, 1, px1, 'The last brush, for edges and small areas'],
      ['blackLength', 'Stroke length', 0.5, 8, 0.1, widths, 'Longest stroke, in brush widths'],
      ['blackGap', 'Stroke gap', 20, 120, 1, pct, 'Distance between strokes, as a share of the brush size'],
      ['blackAngle', 'Stroke angle', -90, 90, 1, degrees, 'Which way the strokes run', 'rad'],
      ['blackWater', 'Water', 0, 100, 1, pct, 'As for painting by hand'],
      ['blackPressure', 'Pressure', 20, 100, 5, pct, 'How firmly the brush is pressed']
    ]],
    ['Lines', 'lineBrush', [
      ['lineWidth', 'Line width', 50, 300, 1, pct, 'Width of the brush, as a share of the width of the lines in the image'],
      ['lineMin', 'Thinnest line', 1, 60, 1, px1, 'The brush is never narrower than this'],
      ['lineMax', 'Thickest line', 2, 120, 1, px1, 'The brush is never wider than this'],
      ['lineReach', 'Longest stroke', 50, 2000, 5, px1, 'How far the brush follows a line before it is lifted and loaded again'],
      ['lineWater', 'Water', 0, 100, 1, pct, 'As for painting by hand'],
      ['linePressure', 'Pressure', 20, 100, 5, pct, 'How firmly the brush is pressed along the line']
    ]],
    ['All three', null, [
      ['inside', 'Keep inside shapes', 0, 200, 5, pct, 'How far the larger brushes keep from the edge of a shape. Lower lets them run up to it'],
      ['strength', 'Paint strength', 2, 100, 1, pct, 'As for painting by hand'],
      ['flow', 'Flow', 2, 100, 1, pct, 'As for painting by hand']
    ]]
  ];
  const AUTO_SLIDERS = [
    ['passes', 'Brush sizes', 1, 5, 1, v => v, 'How many brush sizes are used, largest first'],
    ['largest', 'Largest brush', 8, 300, 1, px, 'Size of the first brush'],
    ['smallest', 'Smallest brush', 2, 60, 1, px, 'Size of the last brush'],
    ['length', 'Stroke length', 1, 8, 0.5, v => v + ' widths', 'Longest stroke, in brush widths'],
    ['gap', 'Stroke gap', 30, 120, 5, pct, 'Distance between strokes, as a share of the brush size'],
    ['tolerance', 'Tolerance', 5, 80, 1, v => v, 'How far the painting may differ from the image before a smaller brush goes in. Lower is closer to the image and takes longer'],
    ['limit', 'Strokes per size', 250, 20000, 250, v => v.toLocaleString(), 'Most strokes each brush after the first may make'],
    ['edge', 'Edge stop', 20, 200, 5, v => v, 'A stroke ends where the image differs this much from its color. Lower keeps strokes inside shapes'],
    ['smoothing', 'Smoothing', 0, 200, 10, pct, 'How far the image is smoothed for each brush'],
    ['strength', 'Paint strength', 2, 100, 1, pct, 'As for painting by hand'],
    ['fade', 'Opacity fade', -95, 95, 5, v => (v ? `${v > 0 ? 'last' : 'first'} \u2212${Math.abs(v)}%` : 'none'),
      'Makes the paint more transparent from one brush size to the next. To the right, each later brush is more transparent, the last one by this much. To the left, the first brush is the most transparent and each later one more opaque'],
    ['flow', 'Flow', 2, 100, 1, pct, 'As for painting by hand'],
    ['water', 'Water', 5, 100, 1, pct, 'As for painting by hand'],
    ['pressure', 'Pressure', 20, 100, 5, pct, 'How firmly the brush is pressed'],
    ['spacing', 'Dab spacing', 4, 30, 1, pct, 'Distance between dabs. Higher is faster and rougher'],
    ['spread', 'Spread time', 0, 10, 0.5, v => v + ' s', 'How long wet paint is left to flow each time before it is dried'],
    ['seed', 'Variation', 1, 99, 1, v => v, 'A different number arranges the strokes differently']
  ];
  // More settings of the same method, in fold-outs: title, then its
  // controls. A slider is as above. A choice is key, label, a list of
  // [value, text] and what it does; 'media' in place of the list stands for
  // "the same medium" and then every medium.
  const deg = v => Math.round(v) + '\u00b0';
  const orOff = (show, from) => v => (v >= (from || 1) ? show(v) : 'off');
  const signed = v => (v > 0 ? '+' : '') + v + '%';
  const AUTO_GROUPS = [
    ['Stroke direction', [
      ['guide', 'Strokes follow', [['edges', 'Edges'], ['flow', 'Edges and texture']],
        'Edges: strokes run along edges, found from brightness alone. Edges and texture: strokes also run along the grain of texture such as hair, grass and water, and along edges between colors of the same brightness'],
      ['follow', 'Follow strength', 0, 100, 5, pct, 'How strongly strokes turn to run along what they follow'],
      ['flowScale', 'Flow scale', 25, 400, 25, pct, 'How far around a stroke its direction is gathered, as a share of the brush size. Higher follows the large forms; lower follows fine texture'],
      ['flowReach', 'Carry into flat areas', 0, 100, 5, pct, 'How strongly a direction is carried on into flat areas that have none of their own, so strokes there wrap around the forms nearby'],
      ['turn', 'Turn from the flow', -90, 90, 5, deg, 'Turns every stroke by this much. At 90\u00b0 strokes run across the forms, not along them'],
      ['flowLength', 'Longer along clear flow', 0, 100, 5, pct, 'Strokes are this much longer where the direction is clear, and as much shorter where it is not'],
      ['stiff', 'Stroke stiffness', 0, 95, 5, pct, 'How slowly a stroke turns as it goes. Higher gives straighter strokes'],
      ['angle', 'Stroke angle', -90, 90, 5, deg, 'Which way strokes run where the image is flat'],
      ['wander', 'Angle wander', 0, 100, 5, pct, 'How much that direction drifts across the picture']
    ]],
    ['Studying the image', [
      ['shapes', 'Keep shapes crisp', 0, 100, 5, pct, 'Smooths the image within its shapes and not across their borders, so strokes near an edge take a clean color, not a muddy mix of both sides'],
      ['tones', 'Value masses', 0, 8, 1, orOff(v => v, 2), 'Gathers the lights and darks into this many masses for the first brush, as a painter blocks a subject in. Later brushes bring the detail back'],
      ['saturation', 'Saturation', -100, 100, 5, signed, 'Makes the colors of the image stronger or weaker before it is painted'],
      ['contrast', 'Contrast', -50, 100, 5, signed, 'Makes the image more or less contrasty before it is painted'],
      ['warm', 'Warm lights, cool shadows', -100, 100, 5, signed, 'Pushes the lights warmer and the shadows cooler. To the left, the other way round'],
      ['detail', 'Detail only where needed', 0, 100, 5, pct, 'Keeps the smaller brushes to where the image is busy, and out of smooth areas'],
      ['focus', 'Focus', 0, 100, 5, pct, 'Finishes the picture less away from the focus, so detail gathers there'],
      ['focusX', 'Focus across', 0, 100, 1, pct, 'Where the focus is, from the left of the picture'],
      ['focusY', 'Focus down', 0, 100, 1, pct, 'Where the focus is, from the top of the picture'],
      ['focusSize', 'Focus size', 5, 100, 5, pct, 'How far the focus reaches before the painting loosens'],
      ['loose', 'Loose border', 0, 100, 5, pct, 'Strokes thin out towards the border of the picture, leaving the ground showing']
    ]],
    ['Color', [
      ['mean', 'Color from whole stroke', 0, 100, 5, pct, 'A stroke takes the color of the image all along its length, not only where it starts'],
      ['palette', 'Limited palette', 0, 32, 1, orOff(v => v + ' colors', 2), 'Mixes the whole painting from this many colors, chosen from the image'],
      ['paletteHold', 'Keep to the palette', 0, 100, 5, pct, 'How closely each stroke keeps to those colors'],
      ['broken', 'Broken color', 0, 100, 5, pct, 'How often a stroke takes the next nearest color of the palette, so that two lie side by side and mix in the eye'],
      ['vary', 'Brightness variation', 0, 30, 1, pct, 'Random change of the brightness of each stroke'],
      ['hueVary', 'Hue variation', 0, 40, 1, deg, 'Random turn of the hue of each stroke'],
      ['satVary', 'Saturation variation', 0, 50, 1, pct, 'Random change of the saturation of each stroke']
    ]],
    ['How the work goes', [
      ['ground', 'Toned ground', 0, 100, 5, orOff(pct), 'Brushes the whole picture over with one thin color before anything else. Only when the canvas is cleared first'],
      ['groundHue', 'Ground hue', 0, 360, 2, deg, 'The color of the ground'],
      ['groundTone', 'Ground brightness', 10, 95, 5, pct, 'How light the ground is'],
      ['gaps', 'Gaps in the first brush', 0, 60, 5, pct, 'Leaves out this share of the first brush\u2019s strokes, so the ground shows through'],
      ['firstBrush', 'First brush medium', 'media', 'A different medium for the first brush alone, such as a thin wash under oil'],
      ['order', 'Stroke order', [['random', 'Scattered'], ['dark', 'Dark to light'], ['light', 'Light to dark'], ['area', 'One area at a time'], ['colour', 'One color at a time'], ['top', 'Top to bottom']],
        'The order each brush lays its strokes in. In wet paint, strokes laid one after another blend into each other'],
      ['rounds', 'Looks per brush', 1, 6, 1, v => v, 'How many times each brush stops to look at the canvas again. Its strokes are shared between the looks, so later ones go where earlier ones missed'],
      ['runDry', 'Brush runs dry', 0, 100, 5, pct, 'How far the brush runs out of paint along each stroke, leaving a dry, broken end']
    ]],
    ['Finishing', [
      ['soften', 'Soften edges', 0, 100, 5, pct, 'Blends some of the edges each brush leaves while they are wet. With a focus, only away from it'],
      ['scumble', 'Scumble', 0, 100, 5, pct, 'Drags a nearly dry brush lightly over the dry painting, leaving broken color'],
      ['glaze', 'Glaze the shadows', 0, 100, 5, pct, 'Deepens the shadows with transparent paint. The painting is dried first'],
      ['highlights', 'Thick highlights', 0, 100, 5, pct, 'Thick touches of paint on the lightest lights, laid last'],
      ['accents', 'Dark accents', 0, 100, 5, pct, 'Touches of paint on the darkest darks']
    ]]
  ];
  const isChoice = c => typeof c[2] !== 'number';
  const GROUP_SLIDERS = [].concat(...AUTO_GROUPS.map(g => g[1].filter(c => !isChoice(c))));
  const GROUP_CHOICES = [].concat(...AUTO_GROUPS.map(g => g[1].filter(isChoice)));
  const ALL_SLIDERS = AUTO_SLIDERS.concat(GROUP_SLIDERS);
  // The values each choice may take.
  const choicesOf = c => (c[2] === 'media'
    ? [['', 'Same as the rest']].concat(HP.brushes.filter(b => b.usesColor !== false).map(b => [b.id, b.name]))
    : c[2]);
  // What a setting shows in place of its value while it has no effect as
  // things stand, or nothing if it has one.
  const autoIdle = (key, o) => {
    if (o.guide !== 'flow' && ['flowScale', 'flowReach', 'turn', 'flowLength'].includes(key)) return 'not in use';
    if (!(o.focus > 0) && ['focusX', 'focusY', 'focusSize'].includes(key)) return 'no focus';
    if (o.palette < 2 && (key === 'paletteHold' || key === 'broken')) return 'no palette';
    if (key === 'ground' && o.start === 'add') return 'not in use';
    if ((!(o.ground > 0) || o.start === 'add') && (key === 'groundHue' || key === 'groundTone')) return 'no ground';
    return '';
  };

  // ---- autopaint presets: keeping and sharing ---------------------------

  // The user's own presets are kept in the browser under this name, as a
  // list of { name, data }, data being what packAuto gives. The app used to
  // be called HyperPaint; presets saved under that name are still read.
  const PRESET_STORE = 'tracebrush.autopaint.presets';
  const PRESET_STORE_OLD = 'hyperpaint.autopaint.presets';
  const PRESET_MOST = 60;
  const PRESET_NAME_MAX = 40;
  const PRESET_TEXT_MAX = 20000;
  // Brush sizes taken from a preset are kept within these, whatever it says.
  const PRESET_SIZE = [0.25, 2000];
  const cleanName = s => String(s).replace(/\s+/g, ' ').trim().slice(0, PRESET_NAME_MAX);

  // The range of each setting, by key.
  const AUTO_RANGE = {};
  ALL_SLIDERS.forEach(([key, , min, max]) => { AUTO_RANGE[key] = [min, max]; });
  const WASH_RANGE = {};
  WASH_GROUPS.forEach(([, , sliders]) => sliders.forEach(([key, , min, max, , , , unit]) => {
    WASH_RANGE[key] = unit === 'rad' ? [min * Math.PI / 180, max * Math.PI / 180] : [min, max];
  }));

  // Autopaint settings as plain data, to keep or to share: only what the
  // method in use reads. Sizes are in canvas pixels for a picture `width`
  // wide; unpackAuto fits them to the picture they are used on. With
  // `digits`, numbers are rounded to so many decimals, to keep text short.
  function packAuto(o, width, digits) {
    const num = v => (digits === undefined ? v : Math.round(v * Math.pow(10, digits)) / Math.pow(10, digits));
    const flat = src => {
      const out = {};
      Object.keys(src).forEach(key => {
        const v = src[key];
        if (typeof v === 'number') out[key] = num(v);
        else if (typeof v === 'boolean' || typeof v === 'string') out[key] = v;
      });
      return out;
    };
    let set;
    if (o.method === 'wash') {
      set = { method: 'wash', seed: o.seed, wash: flat(o.wash) };
    } else {
      set = flat(o);
      if (o.layers) set.layers = o.layers.map(flat);
    }
    // Whether the canvas is cleared is chosen for each painting, not kept.
    delete set.start;
    return { width: num(width), set };
  }

  // Autopaint settings from data that was kept or shared, for a picture
  // lying at rect. Whatever is missing, of the wrong kind or out of range
  // is left as the standard settings have it, so text from anywhere is safe
  // to load.
  function unpackAuto(data, rect) {
    const o = HP.Autopaint.defaults(rect);
    const set = data && data.set && typeof data.set === 'object' ? data.set : {};
    const from = data && typeof data.width === 'number' && isFinite(data.width) && data.width > 0 ? data.width : 0;
    const k = rect && from ? rect.w / from : 1;
    const paints = HP.brushes.filter(b => b.usesColor !== false).map(b => b.id);
    const num = (v, range, was) => (typeof v === 'number' && isFinite(v) ? clamp(v, range[0], range[1]) : was);
    const size = (v, was) => (typeof v === 'number' && isFinite(v) ? clamp(v * k, PRESET_SIZE[0], PRESET_SIZE[1]) : was);

    Object.keys(o).forEach(key => {
      const v = set[key];
      const was = o[key];
      if (key === 'wash' || key === 'layers' || key === 'start') return;
      const choice = GROUP_CHOICES.find(c => c[0] === key);
      if (choice) {
        if (choicesOf(choice).some(([value]) => value === v)) o[key] = v;
      } else if (key === 'brush') {
        if (paints.includes(v)) o.brush = v;
      } else if (key === 'method') {
        if (v === 'coarse' || v === 'wash') o.method = v;
      } else if (typeof was === 'boolean') {
        if (typeof v === 'boolean') o[key] = v;
      } else if (key === 'largest' || key === 'smallest') {
        if (typeof v === 'number' && isFinite(v)) o[key] = clamp(Math.round(v * k), AUTO_RANGE[key][0], AUTO_RANGE[key][1]);
      } else if (AUTO_RANGE[key]) {
        o[key] = num(v, AUTO_RANGE[key], was);
      }
    });

    if (Array.isArray(set.layers) && set.layers.length) {
      const given = HP.Autopaint.derive(o);
      o.layers = set.layers.slice(0, AUTO_RANGE.passes[1]).map((r, i) => {
        const was = given[Math.min(i, given.length - 1)];
        const row = {};
        LAYER_FIELDS.forEach(([key, , min, max]) => {
          const v = r && typeof r === 'object' ? r[key] : undefined;
          row[key] = key === 'size' ? size(v, was.size) : num(v, [min, max], was[key]);
        });
        return row;
      });
      o.passes = o.layers.length;
    }

    const wash = set.wash && typeof set.wash === 'object' ? set.wash : {};
    Object.keys(o.wash).forEach(key => {
      const v = wash[key];
      const was = o.wash[key];
      if (typeof was === 'string') {
        if (paints.includes(v)) o.wash[key] = v;
      } else if (typeof was === 'boolean') {
        if (typeof v === 'boolean') o.wash[key] = v;
      } else if (WASH_SIZES.includes(key)) {
        o.wash[key] = size(v, was);
      } else if (WASH_RANGE[key]) {
        o.wash[key] = num(v, WASH_RANGE[key], was);
      }
    });
    return o;
  }

  function readOwnPresets() {
    try {
      const list = JSON.parse(localStorage.getItem(PRESET_STORE) || localStorage.getItem(PRESET_STORE_OLD) || '[]');
      const out = [];
      (Array.isArray(list) ? list : []).forEach(p => {
        const name = p && typeof p.name === 'string' ? cleanName(p.name) : '';
        if (name && p.data && typeof p.data === 'object' && !out.some(q => q.name === name)) out.push({ name, data: p.data });
      });
      return out.slice(0, PRESET_MOST);
    } catch (err) {
      return [];
    }
  }

  // False when the browser would not keep them (storage full or switched off).
  function writeOwnPresets(list) {
    try {
      localStorage.setItem(PRESET_STORE, JSON.stringify(list));
      return true;
    } catch (err) {
      return false;
    }
  }

  class App {
    constructor() {
      this.stage = $('stage');
      this.canvas = $('view');
      this.cursor = $('cursor');
      this.dpr = Math.max(1, window.devicePixelRatio || 1);

      // The painting gets a fixed size when the page opens. After that the
      // window can be resized freely; only the view changes.
      const docW = clamp(Math.round(this.stage.clientWidth * this.dpr), 640, 2560);
      const docH = clamp(Math.round(this.stage.clientHeight * this.dpr), 480, 1600);
      // Undo history may use a share of main memory that depends on how
      // much the device has (browsers report at most 8 GB, or nothing).
      const MB = 1024 * 1024;
      const undoBytes = clamp((navigator.deviceMemory || 4) * 160, 256, 1280) * MB;
      this.engine = new HP.Engine(this.canvas, docW, docH, { undoBytes });
      this.stroke = new HP.Stroke(this.engine);

      this.brush = HP.brushes[0];
      this.settings = {};
      HP.brushes.forEach(b => {
        this.settings[b.id] = { size: b.size, strength: b.strength, flow: b.flow, water: 1 };
      });
      this.hsv = { h: 215, s: 80, v: 70 };
      this.rgb = HP.color.hsvToRgb(215, 80, 70);
      this.recent = [];

      // Trace mode: a reference image shown with the painting, which the
      // brush can take its colours from. `levels` holds the image at canvas
      // size and at successive halvings, for reading its colour over an area
      // the size of the brush. Sampling only applies while there is an image.
      this.trace = { levels: null, opacity: 0.5, front: false, peek: false, sampling: 'auto' };
      this.strokeRgb = null;   // colour taken from the image for the stroke under way

      // Autopaint: paints the trace image by itself. `width` is the image
      // width the brush sizes were last chosen for.
      this.autopaint = new HP.Autopaint(this);
      this.auto = { opts: HP.Autopaint.defaults(null), width: 0, preset: 'standard', own: readOwnPresets() };

      this.pointerId = null;
      this.autoFit = true;
      this.pan = null;
      this.spaceDown = false;
      this.simPressure = 0.6;
      this.lastSample = null;
      this.raf = 0;
      this.lastFrame = 0;
      this.slowFrames = 0;
      this.fastFrames = 0;
      this.fastNeeded = 180;
      this.warming = false;
      this.refresh = 1000 / 60;   // ms between frames of this display

      this.buildBrushList();
      this.bindControls();
      this.bindPointer();
      this.bindKeys();
      this.bindTrace();
      this.bindAutopaint();
      this.bindTabs();

      new ResizeObserver(() => this.resize()).observe(this.stage);
      this.resize();
      this.fitView();
      this.selectBrush(this.brush.id);
      this.updateColor();
      this.applyTrace();

      // The painting lives only on the GPU. If the browser takes the
      // graphics context away (driver reset, GPU switch) it is gone, so say
      // so plainly instead of leaving a canvas that silently ignores strokes.
      this.canvas.addEventListener('webglcontextlost', e => {
        e.preventDefault();
        const box = $('fatal');
        box.hidden = false;
        box.textContent = 'The graphics context was lost and the painting could not be kept. Reload the page to start again.';
      });

      this.warmUndo();
      this.measureRefresh();
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) this.measureRefresh();
      });
    }

    // ---- frame loop: runs only while something is changing --------------

    invalidate() {
      if (!this.raf) this.raf = requestAnimationFrame(t => this.frame(t));
    }

    frame(t) {
      this.raf = 0;
      const raw = this.lastFrame ? t - this.lastFrame : 0;
      if (raw) this.pace(raw);
      this.tick(raw ? Math.min(100, raw) : 16);
      if (this.engine.simActive) {
        this.lastFrame = t;
        this.invalidate();
      } else {
        this.lastFrame = 0;
      }
    }

    // Runs the undo history's background upkeep while nothing else is going
    // on: making spare tiles so that starting a stroke never has to wait for
    // them, and moving old steps out of GPU memory.
    warmUndo() {
      if (this.warming) return;
      this.warming = true;
      const idle = window.requestIdleCallback
        ? fn => window.requestIdleCallback(fn, { timeout: 200 })
        : fn => setTimeout(fn, 30);
      const go = () => {
        this.warming = false;
        const busy = this.busy;
        if (busy || this.engine.undo.idle()) {
          this.warming = true;
          if (busy) setTimeout(() => idle(go), 120); else idle(go);
        }
      };
      // The first round soon, so that a run of quick undos stays fast.
      setTimeout(go, 0);
    }

    // Times a short burst of empty frames to learn the display's refresh
    // interval. Skipped quietly if the page is throttled at the time.
    measureRefresh() {
      const gaps = [];
      let last = 0;
      const sample = t => {
        if (last) gaps.push(t - last);
        last = t;
        if (gaps.length < 12) return requestAnimationFrame(sample);
        gaps.sort((a, b) => a - b);
        const mid = gaps[gaps.length >> 1];
        if (mid >= 4 && mid <= 45) this.refresh = mid;
      };
      requestAnimationFrame(sample);
    }

    // Painting stays responsive before drying stays on schedule: when
    // frames run long the simulation is slowed, and sped up again once
    // there is headroom.
    pace(dt) {
      const e = this.engine;
      // Judge frames against the display's own rhythm, so a 30 Hz screen is
      // not taken for a slow GPU. Very long gaps mean the page was in the
      // background or stalled, which says nothing about the simulation.
      if (dt > 250 || document.hidden) return;
      if (dt > Math.max(24, this.refresh * 1.45)) {
        this.fastFrames = 0;
        if (++this.slowFrames > 8) {
          e.simRate = Math.max(0.125, e.simRate / 2);
          this.slowFrames = 0;
          // Wait longer before trying full speed again, so a GPU that
          // cannot keep up does not stutter every few seconds.
          this.fastNeeded = Math.min(3600, this.fastNeeded * 2);
        }
      } else {
        this.slowFrames = Math.max(0, this.slowFrames - 1);
        if (dt < Math.max(19, this.refresh * 1.15) && e.simRate < 1 && ++this.fastFrames > this.fastNeeded) {
          e.simRate = Math.min(1, e.simRate * 2);
          this.fastFrames = 0;
        }
      }
    }

    tick(dt) {
      // While autopaint runs it moves the wet paint itself, so that what it
      // paints does not depend on the clock.
      if (!this.autopaint.running) this.engine.step(dt);
      if (this.engine.dirty) this.engine.render();
      this.updateHud();
    }

    // ---- view -----------------------------------------------------------

    resize() {
      this.dpr = Math.max(1, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(this.stage.clientWidth * this.dpr));
      const h = Math.max(1, Math.round(this.stage.clientHeight * this.dpr));
      this.engine.resizeView(w, h);
      this.engine.dirty = true;
      // Keep the painting centred until the user moves the view themselves.
      if (this.autoFit) this.fitView();
      this.updateCursorSize();
      this.invalidate();
    }

    fitView() {
      const e = this.engine;
      this.autoFit = true;
      const zoom = Math.min(this.canvas.width / e.w, this.canvas.height / e.h, 1);
      e.view.zoom = zoom;
      e.view.panX = Math.round((this.canvas.width - e.w * zoom) / 2);
      e.view.panY = Math.round((this.canvas.height - e.h * zoom) / 2);
      e.dirty = true;
      this.invalidate();
    }

    zoomAt(devX, devY, factor) {
      const v = this.engine.view;
      const zoom = clamp(v.zoom * factor, 0.1, 16);
      const k = zoom / v.zoom;
      v.panX = devX - (devX - v.panX) * k;
      v.panY = devY - (devY - v.panY) * k;
      v.zoom = zoom;
      this.autoFit = false;
      this.engine.dirty = true;
      this.updateCursorSize();
      this.invalidate();
    }

    // ---- pointer input --------------------------------------------------

    devicePoint(e) {
      const r = this.canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * this.dpr, y: (e.clientY - r.top) * this.dpr };
    }

    // A sample in canvas pixels. A pen reports real pressure; for a mouse or
    // finger it is estimated from speed, so quick strokes come out lighter.
    sample(e, first) {
      const dev = this.devicePoint(e);
      const v = this.engine.view;
      let p;
      if (e.pointerType === 'pen' && e.pressure > 0) {
        p = e.pressure;
      } else {
        const prev = this.lastSample;
        if (first || !prev) {
          this.simPressure = 0.6;
        } else {
          const dt = Math.max(1, e.timeStamp - prev.t);
          const speed = Math.hypot(e.clientX - prev.cx, e.clientY - prev.cy) / dt;
          const target = clamp(1.05 - speed * 0.22, 0.4, 1);
          this.simPressure += (target - this.simPressure) * 0.2;
        }
        p = this.simPressure;
      }
      this.lastSample = { t: e.timeStamp, cx: e.clientX, cy: e.clientY };
      return { x: (dev.x - v.panX) / v.zoom, y: (dev.y - v.panY) / v.zoom, p };
    }

    bindPointer() {
      const c = this.canvas;

      c.addEventListener('pointerdown', e => {
        if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
          e.preventDefault();
          c.setPointerCapture(e.pointerId);
          const v = this.engine.view;
          this.pan = { id: e.pointerId, x: e.clientX, y: e.clientY, panX: v.panX, panY: v.panY };
          return;
        }
        if (e.button !== 0 || this.busy) return;
        e.preventDefault();
        c.setPointerCapture(e.pointerId);
        this.pointerId = e.pointerId;
        const brush = this.brush;
        const s = this.settings[brush.id];
        const start = this.sample(e, true);
        // With a trace image, the stroke takes its colour from the image
        // where it starts; off the image it keeps the picked colour.
        let rgb = this.rgb;
        let paintAt = null;
        this.strokeRgb = null;
        const sampling = this.sampling;
        if (sampling !== 'manual' && brush.usesColor) {
          const found = this.traceColor(start.x, start.y, s.size / 2);
          if (found) rgb = this.strokeRgb = found;
          if (sampling === 'continuous') {
            let last = rgb;
            paintAt = (x, y, radius) => {
              const c = this.traceColor(x, y, radius);
              if (!c || (c.r === last.r && c.g === last.g && c.b === last.b)) return null;
              last = this.strokeRgb = c;
              return HP.color.paintFor(brush, c, s.strength);
            };
          }
          this.setPreview(rgb);
        }
        this.stroke.begin(start, brush, s, HP.color.paintFor(brush, rgb, s.strength), paintAt);
        this.invalidate();
      });

      c.addEventListener('pointermove', e => {
        this.moveCursor(e);
        if (this.pan && e.pointerId === this.pan.id) {
          const v = this.engine.view;
          v.panX = this.pan.panX + (e.clientX - this.pan.x) * this.dpr;
          v.panY = this.pan.panY + (e.clientY - this.pan.y) * this.dpr;
          this.autoFit = false;
          this.engine.dirty = true;
          this.invalidate();
          return;
        }
        if (!this.stroke.active || e.pointerId !== this.pointerId) return;
        const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        if (events.length > 1) {
          for (const ev of events) this.stroke.add(this.sample(ev, false));
        } else {
          this.stroke.add(this.sample(e, false));
        }
        if (this.strokeRgb) this.setPreview(this.strokeRgb);
        this.invalidate();
      });

      const finish = e => {
        if (this.pan && e.pointerId === this.pan.id) {
          this.pan = null;
          return;
        }
        if (!this.stroke.active || e.pointerId !== this.pointerId) return;
        this.stroke.end();
        this.pointerId = null;
        // Recent colours are the ones that were picked, not sampled ones.
        if (this.brush.usesColor && !this.strokeRgb) this.addRecent(this.rgb);
        this.strokeRgb = null;
        this.updateButtons();
        this.invalidate();
        this.warmUndo();
      };
      c.addEventListener('pointerup', finish);
      c.addEventListener('pointercancel', finish);
      // If the pointer is taken away without an "up" (another window grabs
      // it, a pen leaves range), still end the stroke; otherwise it would
      // stay open and block every stroke after it.
      c.addEventListener('lostpointercapture', finish);

      c.addEventListener('pointerleave', () => { this.cursor.style.display = 'none'; });
      c.addEventListener('contextmenu', e => e.preventDefault());

      c.addEventListener('wheel', e => {
        e.preventDefault();
        const dev = this.devicePoint(e);
        this.zoomAt(dev.x, dev.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
      }, { passive: false });
    }

    moveCursor(e) {
      const r = this.stage.getBoundingClientRect();
      const s = this.cursor.style;
      s.display = 'block';
      s.left = (e.clientX - r.left) + 'px';
      s.top = (e.clientY - r.top) + 'px';
    }

    updateCursorSize() {
      const d = Math.max(3, this.settings[this.brush.id].size * this.engine.view.zoom / this.dpr);
      this.cursor.style.width = d + 'px';
      this.cursor.style.height = d + 'px';
    }

    // ---- keyboard -------------------------------------------------------

    bindKeys() {
      document.addEventListener('keydown', e => {
        if (e.target instanceof HTMLSelectElement) return;
        if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
        if (e.target instanceof HTMLTextAreaElement) return;
        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();
        if (mod && key === 'z') {
          e.preventDefault();
          if (e.shiftKey) this.redo(); else this.undo();
        } else if (mod && key === 'y') {
          e.preventDefault();
          this.redo();
        } else if (mod) {
          return;
        } else if (e.code === 'Space') {
          e.preventDefault();
          this.spaceDown = true;
          this.stage.classList.add('panning');
        } else if (key === '[' || key === ']') {
          const s = this.settings[this.brush.id];
          s.size = clamp(s.size * (key === ']' ? 1.15 : 1 / 1.15), 1, SIZE_MAX);
          this.syncSliders();
        } else if (key === '0') {
          this.fitView();
        } else if (key === 't') {
          this.peekTrace(true);
        } else if (key === 'e') {
          this.selectBrush('eraser');
        } else if (key >= '1' && key <= '9') {
          const b = HP.brushes[parseInt(key, 10) - 1];
          if (b) this.selectBrush(b.id);
        }
      });
      const releaseSpace = () => {
        this.spaceDown = false;
        this.stage.classList.remove('panning');
      };
      document.addEventListener('keyup', e => {
        if (e.code === 'Space') {
          e.preventDefault();
          releaseSpace();
        } else if (e.key.toLowerCase() === 't') {
          this.peekTrace(false);
        }
      });
      window.addEventListener('blur', () => {
        releaseSpace();
        this.peekTrace(false);
      });
      // A clicked button keeps keyboard focus, and Space would press it
      // again (Space is the pan key here), so let go of it straight away.
      document.addEventListener('click', e => {
        const b = e.target instanceof Element && e.target.closest('button');
        if (b) b.blur();
      });
    }

    // ---- controls -------------------------------------------------------

    buildBrushList() {
      const host = $('brush-list');
      let group = null;
      let grid = null;
      HP.brushes.forEach((b, i) => {
        if (b.group !== group) {
          group = b.group;
          const label = document.createElement('div');
          label.className = 'group-label';
          label.textContent = group;
          host.appendChild(label);
          grid = document.createElement('div');
          grid.className = 'brush-grid';
          host.appendChild(grid);
        }
        const btn = document.createElement('button');
        btn.className = 'brush-btn';
        btn.dataset.brush = b.id;
        btn.textContent = b.name;
        if (i < 9) btn.title = b.name + ' (press ' + (i + 1) + ')';
        btn.addEventListener('click', () => this.selectBrush(b.id));
        grid.appendChild(btn);
      });
    }

    bindControls() {
      const bind = (id, apply) => {
        $(id).addEventListener('input', () => {
          apply(parseFloat($(id).value), this.settings[this.brush.id]);
          this.syncSliders();
        });
      };
      bind('size-slider', (v, s) => { s.size = sizeFromSlider(v); });
      bind('strength-slider', (v, s) => { s.strength = v / 100; });
      bind('flow-slider', (v, s) => { s.flow = v / 100; });
      bind('water-slider', (v, s) => { s.water = v / 100; });

      ['hue', 'sat', 'val'].forEach(k => {
        $(k + '-slider').addEventListener('input', () => {
          this.hsv = {
            h: parseInt($('hue-slider').value, 10),
            s: parseInt($('sat-slider').value, 10),
            v: parseInt($('val-slider').value, 10)
          };
          this.updateColor();
        });
      });

      $('undo-btn').addEventListener('click', () => this.undo());
      $('redo-btn').addEventListener('click', () => this.redo());
      $('dry-btn').addEventListener('click', () => {
        if (this.busy) return;
        this.engine.dryAll();
        this.updateButtons();
        this.invalidate();
        this.warmUndo();
      });
      $('fit-btn').addEventListener('click', () => this.fitView());
      $('save-btn').addEventListener('click', () => this.save());
      $('clear-btn').addEventListener('click', () => {
        if (this.busy) return;
        this.engine.clear();
        this.updateButtons();
        this.invalidate();
        this.warmUndo();
      });
    }

    selectBrush(id) {
      const b = HP.brushes.find(x => x.id === id);
      if (!b || this.stroke.active) return;
      this.brush = b;
      document.querySelectorAll('.brush-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.brush === id);
      });
      $('water-row').hidden = !(b.water > 0);
      $('strength-row').hidden = b.usesColor === false;
      this.syncSliders();
      this.updateHud();
    }

    syncSliders() {
      const s = this.settings[this.brush.id];
      $('size-slider').value = sliderFromSize(s.size);
      $('size-value').textContent = s.size < 10 ? s.size.toFixed(1) : Math.round(s.size);
      $('strength-slider').value = s.strength * 100;
      $('strength-value').textContent = Math.round(s.strength * 100) + '%';
      $('flow-slider').value = s.flow * 100;
      $('flow-value').textContent = Math.round(s.flow * 100) + '%';
      $('water-slider').value = s.water * 100;
      $('water-value').textContent = Math.round(s.water * 100) + '%';
      this.updateCursorSize();
    }

    updateColor() {
      const { h, s, v } = this.hsv;
      this.rgb = HP.color.hsvToRgb(h, s, v);
      $('hue-slider').value = h;
      $('sat-slider').value = s;
      $('val-slider').value = v;
      $('hue-value').textContent = h;
      $('sat-value').textContent = s + '%';
      $('val-value').textContent = v + '%';
      this.setPreview(this.rgb);
      const full = HP.color.hsvToRgb(h, 100, v);
      const grey = HP.color.hsvToRgb(h, 0, v);
      const bright = HP.color.hsvToRgb(h, s, 100);
      $('sat-slider').style.background =
        `linear-gradient(to right, rgb(${grey.r},${grey.g},${grey.b}), rgb(${full.r},${full.g},${full.b}))`;
      $('val-slider').style.background =
        `linear-gradient(to right, #000, rgb(${bright.r},${bright.g},${bright.b}))`;
    }

    // The swatch shows the colour the brush has: the picked one, or the one
    // last taken from the trace image.
    setPreview(rgb) {
      const css = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
      if (css === this.previewCss) return;
      this.previewCss = css;
      $('color-preview').style.backgroundColor = css;
    }

    addRecent(rgb) {
      const key = `${rgb.r},${rgb.g},${rgb.b}`;
      this.recent = [key].concat(this.recent.filter(k => k !== key)).slice(0, 12);
      const host = $('recent-colors');
      host.textContent = '';
      this.recent.forEach(k => {
        const [r, g, b] = k.split(',').map(Number);
        const sw = document.createElement('button');
        sw.className = 'swatch';
        sw.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;
        sw.title = `rgb(${r}, ${g}, ${b})`;
        sw.addEventListener('click', () => {
          this.hsv = HP.color.rgbToHsv(r, g, b);
          this.updateColor();
        });
        host.appendChild(sw);
      });
    }

    updateButtons() {
      $('undo-btn').disabled = !this.engine.undo.canUndo;
      $('redo-btn').disabled = !this.engine.undo.canRedo;
    }

    updateHud() {
      const zoom = Math.round(this.engine.view.zoom * 100) + '%';
      $('hud').textContent = this.engine.simActive ? `${zoom}  ·  paint is drying` : zoom;
    }

    // ---- trace ----------------------------------------------------------

    // How the brush gets its colour: 'manual' (the picked colour), 'auto'
    // (from the image where each stroke starts) or 'continuous' (from the
    // image under the brush all along the stroke).
    get sampling() {
      return this.trace.levels ? this.trace.sampling : 'manual';
    }

    bindTrace() {
      const t = this.trace;
      $('trace-import-btn').addEventListener('click', () => $('trace-file').click());
      $('trace-file').addEventListener('change', e => {
        this.importImage(e.target.files[0]);
        e.target.value = '';
      });
      $('trace-remove-btn').addEventListener('click', () => this.clearTraceImage());
      $('trace-opacity-slider').addEventListener('input', e => {
        t.opacity = parseFloat(e.target.value) / 100;
        this.applyTrace();
      });
      $('trace-front-btn').addEventListener('click', () => {
        t.front = !t.front;
        this.applyTrace();
      });
      document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          t.sampling = btn.dataset.sampling;
          if (t.sampling === 'manual') this.setPreview(this.rgb);
          this.applyTrace();
        });
      });
      // An image file can also be dropped on the canvas.
      this.stage.addEventListener('dragover', e => e.preventDefault());
      this.stage.addEventListener('drop', e => {
        e.preventDefault();
        this.importImage(e.dataTransfer.files[0]);
      });
    }

    async importImage(file) {
      if (!file) return;
      let bitmap;
      try {
        bitmap = await createImageBitmap(file);
      } catch (err) {
        window.alert('That file could not be opened as an image.');
        return;
      }
      this.setTraceImage(bitmap);
      bitmap.close();
    }

    // source: anything a 2D canvas can draw. The whole image is shown as
    // large as fits the canvas, centred; it is flattened onto white.
    setTraceImage(source) {
      if (this.busy) return;
      const e = this.engine;
      const sw = source.naturalWidth || source.width;
      const sh = source.naturalHeight || source.height;
      if (!sw || !sh) return;
      const k = Math.min(e.w / sw, e.h / sh);
      const w = Math.max(1, Math.round(sw * k));
      const h = Math.max(1, Math.round(sh * k));
      const x = Math.round((e.w - w) / 2);
      const y = Math.round((e.h - h) / 2);

      let c = document.createElement('canvas');
      c.width = e.w;
      c.height = e.h;
      let g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.fillStyle = '#fff';
      g.fillRect(x, y, w, h);
      g.drawImage(source, x, y, w, h);
      const levels = [g.getImageData(0, 0, c.width, c.height)];
      e.setReference(levels[0].data);

      // Autopaint studies the picture alone, at its own size where that is
      // not too large, so that no detail is lost to the size of the canvas.
      const pw = Math.min(sw, HP.Autopaint.STUDY_WIDTH);
      const ph = Math.max(1, Math.round(sh * pw / sw));
      const pc = document.createElement('canvas');
      pc.width = pw;
      pc.height = ph;
      const pg = pc.getContext('2d', { willReadFrequently: true });
      pg.imageSmoothingQuality = 'high';
      pg.fillStyle = '#fff';
      pg.fillRect(0, 0, pw, ph);
      pg.drawImage(source, 0, 0, pw, ph);
      this.trace.picture = pg.getImageData(0, 0, pw, ph);

      while (levels.length < 9 && Math.min(c.width, c.height) > 2) {
        const half = document.createElement('canvas');
        half.width = Math.max(1, c.width >> 1);
        half.height = Math.max(1, c.height >> 1);
        g = half.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingQuality = 'high';
        g.drawImage(c, 0, 0, half.width, half.height);
        levels.push(g.getImageData(0, 0, half.width, half.height));
        c = half;
      }
      this.trace.levels = levels;
      this.trace.rect = { x, y, w, h };
      // Autopaint's brush sizes start out suited to the size of the image.
      if (this.auto.width !== w) {
        const o = this.auto.opts;
        const was = this.auto.width;
        this.auto.width = w;
        if (this.auto.preset !== 'custom') {
          this.setAutoPreset(this.auto.preset);
        } else {
          const d = HP.Autopaint.defaults(this.trace.rect);
          o.largest = d.largest;
          o.smallest = d.smallest;
          if (o.layers && was) o.layers.forEach(r => { r.size *= w / was; });
          if (was) WASH_SIZES.forEach(key => { o.wash[key] *= w / was; });
          this.applyAutopaint();
        }
      }
      this.applyTrace();
    }

    clearTraceImage() {
      if (this.busy) return;
      this.engine.setReference(null);
      this.trace.levels = null;
      this.trace.picture = null;
      this.trace.rect = null;
      this.setPreview(this.rgb);
      this.applyTrace();
    }

    // The image's colour around a canvas position, averaged over roughly the
    // middle of a brush of this radius. Null where the image does not reach.
    traceColor(x, y, radius) {
      const levels = this.trace.levels;
      if (!levels) return null;
      const n = Math.round(Math.log2(Math.max(1, radius * 0.5)));
      const lv = levels[Math.min(levels.length - 1, n)];
      const fx = x * lv.width / this.engine.w - 0.5;
      const fy = y * lv.height / this.engine.h - 0.5;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const px = lv.data;
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < 2; j++) {
        const yy = y0 + j;
        if (yy < 0 || yy >= lv.height) continue;
        for (let i = 0; i < 2; i++) {
          const xx = x0 + i;
          if (xx < 0 || xx >= lv.width) continue;
          const at = (yy * lv.width + xx) * 4;
          const wt = (i ? tx : 1 - tx) * (j ? ty : 1 - ty) * px[at + 3] / 255;
          r += px[at] * wt;
          g += px[at + 1] * wt;
          b += px[at + 2] * wt;
          a += wt;
        }
      }
      if (a < 0.5) return null;
      return { r: Math.round(r / a), g: Math.round(g / a), b: Math.round(b / a) };
    }

    // Holding T shows the image in front for as long as the key is down.
    peekTrace(on) {
      if (this.trace.peek === on) return;
      this.trace.peek = on;
      this.applyTrace();
    }

    applyTrace() {
      const t = this.trace;
      const e = this.engine;
      const has = !!t.levels;
      e.refShow = t.opacity;
      e.refFront = t.front || t.peek;
      e.dirty = true;
      $('trace-options').hidden = !has;
      $('autopaint-section').hidden = !has;
      $('autopaint-empty').hidden = has;
      $('trace-remove-btn').disabled = !has;
      $('trace-opacity-slider').value = t.opacity * 100;
      $('trace-opacity-value').textContent = Math.round(t.opacity * 100) + '%';
      $('trace-front-btn').classList.toggle('active', t.front);
      $('trace-front-btn').textContent = t.front ? 'Image is in front' : 'Show image in front';
      document.querySelectorAll('#trace-sampling .mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.sampling === t.sampling);
      });
      this.invalidate();
    }

    // ---- the two halves of the tool bar ----------------------------------

    // Manual shows what painting by hand needs; Auto shows autopaint. The
    // trace image and the canvas buttons belong to both.
    bindTabs() {
      const bar = document.querySelector('.sidebar');
      const show = tab => {
        bar.dataset.tab = tab;
        document.querySelectorAll('#tabs .tab-btn').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.tab === tab);
          btn.setAttribute('aria-selected', btn.dataset.tab === tab);
        });
      };
      document.querySelectorAll('#tabs .tab-btn').forEach(btn => {
        btn.addEventListener('click', () => show(btn.dataset.tab));
      });
      show('manual');
    }

    // ---- autopaint ------------------------------------------------------

    // Painting by hand, undo and the rest wait while either is going on.
    get busy() {
      return this.stroke.active || this.autopaint.running;
    }

    bindAutopaint() {
      const o = this.auto.opts;
      const select = $('ap-brush');
      HP.brushes.filter(b => b.usesColor !== false).forEach(b => {
        const opt = document.createElement('option');
        opt.value = b.id;
        opt.textContent = b.name;
        select.appendChild(opt);
      });
      select.addEventListener('change', () => {
        o.brush = select.value;
        this.auto.preset = 'custom';
        this.applyAutopaint();
      });

      const presets = $('ap-preset');
      this.listAutoPresets();
      presets.addEventListener('change', () => {
        this.autoNote('');
        this.setAutoPreset(presets.value);
      });
      this.bindAutoPresetTools();
      $('ap-method').addEventListener('change', e => {
        o.method = e.target.value;
        this.auto.preset = 'custom';
        this.applyAutopaint();
      });

      // Line and wash: a fold-out for each part, with its medium and sliders.
      const colours = HP.brushes.filter(b => b.usesColor !== false);
      WASH_GROUPS.forEach(([title, medium, sliders]) => {
        const group = document.createElement('details');
        group.innerHTML = `<summary>${title}</summary>`;
        if (medium) {
          const row = document.createElement('div');
          row.className = 'slider-group';
          row.innerHTML = `<div class="slider-label"><label for="ap-w-${medium}">Medium</label></div>` +
            `<select id="ap-w-${medium}" autocomplete="off">` +
            colours.map(b => `<option value="${b.id}">${b.name}</option>`).join('') + '</select>';
          group.appendChild(row);
        }
        sliders.forEach(([key, label, min, max, step, , hint]) => {
          const row = document.createElement('div');
          row.className = 'slider-group';
          row.id = `ap-w-${key}-row`;
          row.title = hint;
          row.innerHTML =
            `<div class="slider-label"><label for="ap-w-${key}">${label}</label>` +
            `<span class="slider-value" id="ap-w-${key}-value"></span></div>` +
            `<input type="range" id="ap-w-${key}" min="${min}" max="${max}" step="${step}" autocomplete="off">`;
          group.appendChild(row);
        });
        $('ap-wash-groups').appendChild(group);
        if (medium) {
          $('ap-w-' + medium).addEventListener('change', e => {
            o.wash[medium] = e.target.value;
            this.auto.preset = 'custom';
            this.applyAutopaint();
          });
        }
        sliders.forEach(([key, , , , , , , unit]) => {
          $('ap-w-' + key).addEventListener('input', e => {
            const v = parseFloat(e.target.value);
            o.wash[key] = unit === 'rad' ? v * Math.PI / 180 : v;
            this.auto.preset = 'custom';
            this.applyAutopaint();
          });
        });
      });
      $('ap-w-dryEnd').addEventListener('change', e => {
        o.wash.dryEnd = e.target.checked;
        this.auto.preset = 'custom';
        this.applyAutopaint();
      });

      // The fold-outs of further settings, each with its sliders and choices.
      const homes = {};
      AUTO_GROUPS.forEach(([title, controls]) => {
        const group = document.createElement('details');
        group.innerHTML = `<summary>${title}</summary>`;
        $('ap-groups').appendChild(group);
        controls.forEach(c => {
          homes[c[0]] = group;
          if (!isChoice(c)) return;
          const [key, label, , hint] = c;
          const row = document.createElement('div');
          row.className = 'slider-group';
          row.id = 'ap-' + key + '-row';
          row.title = hint;
          row.innerHTML = `<div class="slider-label"><label for="ap-${key}">${label}</label></div>` +
            `<select id="ap-${key}" autocomplete="off">` +
            choicesOf(c).map(([value, text]) => `<option value="${value}">${text}</option>`).join('') + '</select>';
          group.appendChild(row);
          $('ap-' + key).addEventListener('change', e => {
            o[key] = e.target.value;
            this.auto.preset = 'custom';
            this.applyAutopaint();
          });
        });
      });

      ALL_SLIDERS.forEach(([key, label, min, max, step, show, title], i) => {
        const row = document.createElement('div');
        row.className = 'slider-group';
        row.id = 'ap-' + key + '-row';
        row.title = title;
        row.innerHTML =
          `<div class="slider-label"><label for="ap-${key}">${label}</label>` +
          `<span class="slider-value" id="ap-${key}-value"></span></div>` +
          `<input type="range" id="ap-${key}" min="${min}" max="${max}" step="${step}" autocomplete="off">`;
        // Within a fold-out, controls keep the order they are listed in.
        const home = homes[key];
        if (home) {
          const list = AUTO_GROUPS.find(g => g[1].some(c => c[0] === key))[1];
          const next = list.slice(list.findIndex(c => c[0] === key) + 1).map(c => $('ap-' + c[0] + '-row')).find(Boolean);
          home.insertBefore(row, next || null);
        } else {
          $(i < AUTO_MAIN ? 'ap-main' : 'ap-extra').appendChild(row);
        }
        $('ap-' + key).addEventListener('input', e => {
          o[key] = parseFloat(e.target.value);
          // With each brush size set separately, this slider adds a brush
          // half the size of the last, or takes the last away.
          if (key === 'passes' && o.layers) {
            const rows = o.layers;
            rows.length = Math.min(rows.length, o.passes);
            while (rows.length < o.passes) {
              const last = rows[rows.length - 1];
              rows.push(Object.assign({}, last, { size: Math.max(1, last.size / 2) }));
            }
          }
          this.auto.preset = 'custom';
          this.applyAutopaint();
        });
      });
      ['fill', 'dry', 'dryEnd'].forEach(key => {
        $('ap-' + key).addEventListener('change', e => {
          o[key] = e.target.checked;
          this.auto.preset = 'custom';
          this.applyAutopaint();
        });
      });
      // Setting each brush size separately starts from what the sliders give.
      $('ap-separate').addEventListener('change', e => {
        o.layers = e.target.checked ? HP.Autopaint.derive(o) : null;
        this.auto.preset = 'custom';
        this.applyAutopaint();
      });

      // Whether the canvas is cleared first is chosen for each painting,
      // and is no part of a preset.
      document.querySelectorAll('#ap-start .mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          o.start = btn.dataset.start;
          this.applyAutopaint();
        });
      });
      $('ap-run-btn').addEventListener('click', () => {
        if (this.autopaint.running) this.autopaint.stop();
        else this.startAutopaint();
      });
      $('ap-shuffle-btn').addEventListener('click', () => {
        o.seed = o.seed % 99 + 1;
        this.auto.preset = 'custom';
        this.applyAutopaint();
      });
      // Back to the settings each method starts with.
      $('ap-reset-btn').addEventListener('click', () => this.setAutoPreset(o.method === 'wash' ? 'week2' : 'standard'));
      this.applyAutopaint();
    }

    // ---- autopaint presets ----------------------------------------------

    // A preset by its value in the list: the id of one that comes with the
    // app, or 'own:' and the name of one of the user's.
    autoPreset(id) {
      const built = HP.Autopaint.presets.find(p => p.id === id);
      if (built) return built;
      const own = this.auto.own.find(p => 'own:' + p.name === id);
      return own ? { id, name: own.name, own: true, make: rect => unpackAuto(own.data, rect) } : null;
    }

    // Fills the list of presets: ready-made, the user's own, and "custom".
    listAutoPresets() {
      const select = $('ap-preset');
      select.textContent = '';
      const group = (label, items) => {
        if (!items.length) return;
        const g = document.createElement('optgroup');
        g.label = label;
        items.forEach(([value, text]) => g.appendChild(new Option(text, value)));
        select.appendChild(g);
      };
      group('Ready-made', HP.Autopaint.presets.map(p => [p.id, p.name]));
      group('Yours', this.auto.own.map(p => ['own:' + p.name, p.name]));
      select.appendChild(new Option('Custom (not saved)', 'custom'));
      select.value = this.auto.preset;
    }

    // A line under the preset buttons saying what just happened.
    autoNote(text, bad) {
      const msg = $('ap-preset-msg');
      msg.textContent = text;
      msg.hidden = !text;
      msg.classList.toggle('bad', !!bad);
    }

    // Keeps the settings as they are now under a name, in place of any
    // preset of the user's that has that name. Returns what went wrong, or
    // null.
    saveAutoPreset(raw) {
      const name = cleanName(raw);
      const rect = this.trace.rect;
      const own = this.auto.own;
      if (!name) return 'Give the preset a name.';
      if (!rect) return 'Import an image first.';
      const i = own.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
      if (i < 0 && own.length >= PRESET_MOST) return `There is room for ${PRESET_MOST} presets. Remove one first.`;
      const entry = { name, data: packAuto(this.auto.opts, rect.w) };
      if (i >= 0) own[i] = entry;
      else own.push(entry);
      const kept = writeOwnPresets(own);
      this.auto.preset = 'own:' + name;
      this.listAutoPresets();
      this.applyAutopaint();
      this.autoNote(kept
        ? `${i >= 0 ? 'Replaced' : 'Saved'} \u201c${name}\u201d.`
        : `\u201c${name}\u201d is here until the page is closed: this browser would not keep it. Export it to keep a copy.`, !kept);
      return null;
    }

    // Removes the chosen preset if it is one of the user's. Its settings
    // stay in the controls, so it can be saved again.
    removeAutoPreset() {
      const own = this.auto.own;
      const i = own.findIndex(p => 'own:' + p.name === this.auto.preset);
      if (i < 0) return;
      const name = own[i].name;
      own.splice(i, 1);
      writeOwnPresets(own);
      this.auto.preset = 'custom';
      this.listAutoPresets();
      this.applyAutopaint();
      this.autoNote(`Removed \u201c${name}\u201d. Its settings are still in the controls.`);
    }

    // The settings as they are now, as one line of text to share.
    autoPresetText() {
      const chosen = this.autoPreset(this.auto.preset);
      const rect = this.trace.rect;
      return JSON.stringify(Object.assign(
        { autopaint: 1, name: chosen ? chosen.name : 'Shared settings' },
        packAuto(this.auto.opts, rect ? rect.w : HP.Autopaint.STUDY_WIDTH, 4)
      ));
    }

    // Adds a preset from text made by autoPresetText, and puts it in place.
    // Other text around it does no harm. Returns what went wrong, or null.
    importAutoPreset(text) {
      text = String(text);
      const a = text.indexOf('{');
      const b = text.lastIndexOf('}');
      let got = null;
      if (text.length <= PRESET_TEXT_MAX && a >= 0 && b > a) {
        try {
          got = JSON.parse(text.slice(a, b + 1));
        } catch (err) {
          got = null;
        }
      }
      if (!got || got.autopaint !== 1 || !got.set || typeof got.set !== 'object') {
        return 'That is not the text of an autopaint preset.';
      }
      const rect = this.trace.rect;
      const own = this.auto.own;
      if (!rect) return 'Import an image first.';
      if (own.length >= PRESET_MOST) return `There is room for ${PRESET_MOST} presets. Remove one first.`;
      const taken = n => own.some(p => p.name.toLowerCase() === n.toLowerCase());
      let name = cleanName(typeof got.name === 'string' ? got.name : '') || 'Shared settings';
      if (taken(name)) {
        const stem = name.slice(0, PRESET_NAME_MAX - 4);
        let n = 2;
        while (taken(stem + ' ' + n)) n++;
        name = stem + ' ' + n;
      }
      // Kept as this app understands it, not as it came.
      own.push({ name, data: packAuto(unpackAuto(got, rect), rect.w) });
      const kept = writeOwnPresets(own);
      this.listAutoPresets();
      this.setAutoPreset('own:' + name);
      this.autoNote(kept
        ? `Added \u201c${name}\u201d.`
        : `\u201c${name}\u201d is here until the page is closed: this browser would not keep it.`, !kept);
      return null;
    }

    // The buttons under the list of presets, and the box each one opens.
    bindAutoPresetTools() {
      const boxes = ['ap-save-box', 'ap-export-box', 'ap-import-box'];
      // Opens one box, or with the box already open (or none named), shuts them.
      const open = id => {
        const shut = !id || !$(id).hidden;
        boxes.forEach(b => { $(b).hidden = shut || b !== id; });
        this.autoNote('');
        return !shut;
      };
      const naming = $('ap-save-name');
      const label = () => {
        const name = cleanName(naming.value).toLowerCase();
        $('ap-save-yes').textContent = this.auto.own.some(p => p.name.toLowerCase() === name) ? 'Replace' : 'Save';
      };
      const save = () => {
        const wrong = this.saveAutoPreset(naming.value);
        if (wrong) this.autoNote(wrong, true);
        else boxes.forEach(b => { $(b).hidden = true; });
      };
      $('ap-save-btn').addEventListener('click', () => {
        const chosen = this.autoPreset(this.auto.preset);
        naming.value = chosen && chosen.own ? chosen.name : '';
        label();
        if (open('ap-save-box')) naming.focus();
      });
      naming.addEventListener('input', label);
      naming.addEventListener('keydown', e => {
        if (e.key === 'Enter') save();
        else if (e.key === 'Escape') open(null);
      });
      $('ap-save-yes').addEventListener('click', save);
      $('ap-save-no').addEventListener('click', () => open(null));

      $('ap-remove-btn').addEventListener('click', () => {
        open(null);
        this.removeAutoPreset();
      });

      const out = $('ap-export-text');
      $('ap-export-btn').addEventListener('click', () => {
        out.value = this.autoPresetText();
        if (open('ap-export-box')) out.select();
      });
      $('ap-copy-btn').addEventListener('click', () => {
        const done = ok => this.autoNote(ok ? 'Copied.' : 'Could not copy. Select the text and copy it by hand.', !ok);
        const byHand = () => {
          out.select();
          let ok = false;
          try {
            ok = document.execCommand('copy');
          } catch (err) {
            ok = false;
          }
          done(ok);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(out.value).then(() => done(true), byHand);
        } else {
          byHand();
        }
      });
      $('ap-export-close').addEventListener('click', () => open(null));

      const pasted = $('ap-import-text');
      $('ap-import-btn').addEventListener('click', () => {
        pasted.value = '';
        if (open('ap-import-box')) pasted.focus();
      });
      $('ap-import-yes').addEventListener('click', () => {
        const wrong = this.importAutoPreset(pasted.value);
        if (wrong) this.autoNote(wrong, true);
        else boxes.forEach(b => { $(b).hidden = true; });
      });
      $('ap-import-no').addEventListener('click', () => open(null));
    }

    // Puts a ready-made set of autopaint settings in place.
    setAutoPreset(id) {
      const preset = this.autoPreset(id);
      if (preset) {
        const start = this.auto.opts.start;
        Object.assign(this.auto.opts, preset.make(this.trace.rect || null), { start });
        this.auto.preset = id;
      }
      this.applyAutopaint();
    }

    // The table of brush sizes: what the sliders give, or, when each is set
    // separately, boxes to set them in.
    showAutoLayers() {
      const o = this.auto.opts;
      const rows = o.layers || HP.Autopaint.derive(o);
      const box = $('ap-layers');
      if (box.children.length !== rows.length) {
        box.textContent = '';
        rows.forEach((_, i) => {
          const card = document.createElement('div');
          card.className = 'ap-layer';
          card.innerHTML = `<div class="ap-layer-title">Brush ${i + 1}</div><div class="ap-layer-grid">` +
            LAYER_FIELDS.map(([key, label, min, max, step, title]) =>
              `<div class="ap-field" title="${title}"><label for="ap-l${i}-${key}">${label}</label>` +
              `<input type="number" id="ap-l${i}-${key}" min="${min}" max="${max}" step="${step}" autocomplete="off"></div>`
            ).join('') + '</div>';
          box.appendChild(card);
          LAYER_FIELDS.forEach(([key, , min, max]) => {
            $(`ap-l${i}-${key}`).addEventListener('change', e => {
              const v = parseFloat(e.target.value);
              if (o.layers && o.layers[i] && isFinite(v)) {
                o.layers[i][key] = clamp(v, min, max);
                this.auto.preset = 'custom';
              }
              this.applyAutopaint();
            });
          });
        });
      }
      rows.forEach((r, i) => {
        LAYER_FIELDS.forEach(([key]) => {
          const input = $(`ap-l${i}-${key}`);
          input.value = tidy(r[key]);
          // The first brush has no use for these two when it covers everything.
          const unused = i === 0 && o.fill && (key === 'tolerance' || key === 'limit');
          input.disabled = !o.layers || unused;
        });
      });
    }

    // Shows the autopaint settings in the controls.
    applyAutopaint() {
      const o = this.auto.opts;
      $('ap-brush').value = o.brush;
      $('ap-preset').value = this.auto.preset;
      const chosen = this.autoPreset(this.auto.preset);
      const medium = HP.brushes.find(b => b.id === o.brush);
      const mine = o.method === 'wash' ? 'line and wash' : `${medium ? medium.name.toLowerCase() : o.brush} in ${o.passes} brush size${o.passes === 1 ? '' : 's'}`;
      $('ap-preset-note').textContent = !chosen ? 'Settings changed by hand. Save them as a preset to keep them.'
        : chosen.own ? `One of yours: ${mine}.` : chosen.about;
      $('ap-remove-btn').disabled = !(chosen && chosen.own);
      ALL_SLIDERS.forEach(([key, , , , , show]) => {
        const idle = !!o.layers && AUTO_SHARED.includes(key) ? 'set per brush' : autoIdle(key, o);
        $('ap-' + key).value = o[key];
        $('ap-' + key).disabled = !!idle;
        $('ap-' + key + '-row').classList.toggle('off', !!idle);
        $('ap-' + key + '-value').textContent = idle || show(o[key]);
      });
      GROUP_CHOICES.forEach(([key]) => { $('ap-' + key).value = o[key]; });
      document.querySelectorAll('#ap-start .mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.start === o.start);
      });
      $('ap-fill').disabled = o.start === 'add';
      $('ap-fill').parentNode.classList.toggle('off', o.start === 'add');
      const brush = HP.brushes.find(b => b.id === o.brush);
      $('ap-water-row').hidden = !(brush && brush.water > 0);
      $('ap-fill').checked = o.fill;
      $('ap-dry').checked = o.dry;
      $('ap-dryEnd').checked = o.dryEnd;
      $('ap-separate').checked = !!o.layers;
      this.showAutoLayers();

      $('ap-method').value = o.method;
      $('ap-coarse').hidden = o.method !== 'coarse';
      $('ap-wash').hidden = o.method !== 'wash';
      const w = o.wash;
      WASH_GROUPS.forEach(([, medium, sliders]) => {
        const paints = medium && HP.brushes.find(b => b.id === w[medium]);
        if (medium) $('ap-w-' + medium).value = w[medium];
        sliders.forEach(([key, , , , , show, , unit]) => {
          $('ap-w-' + key).value = unit === 'rad' ? Math.round(w[key] * 180 / Math.PI) : w[key];
          $('ap-w-' + key + '-value').textContent = show(w[key]);
          if (key.endsWith('Water')) $(`ap-w-${key}-row`).hidden = !(paints && paints.water > 0);
        });
      });
      $('ap-w-dryEnd').checked = w.dryEnd;
    }

    // Paints the image. Whether the canvas is cleared first or added to is
    // the user's choice beside the button; either way one undo brings back
    // what was there.
    async startAutopaint() {
      const t = this.trace;
      if (this.busy || !t.levels) return;
      const btn = $('ap-run-btn');
      btn.textContent = 'Stop';
      btn.classList.add('running');
      $('ap-progress').hidden = false;
      $('ap-bar-fill').style.width = '0';
      $('ap-status').textContent = 'Studying the image';
      let message;
      try {
        const res = await this.autopaint.run(t.picture, t.rect, Object.assign({}, this.auto.opts), p => {
          const part = p.total ? p.done / p.total : 0;
          $('ap-bar-fill').style.width = ((p.pass + part) / p.passes * 100).toFixed(1) + '%';
          const what = p.label || `Brush ${p.pass + 1} of ${p.passes}`;
          if (p.total) $('ap-status').textContent = `${what}: ${p.done.toLocaleString()} of ${p.total.toLocaleString()} strokes`;
          else if (p.label) $('ap-status').textContent = what;
        });
        const total = res.strokes.reduce((a, b) => a + b, 0);
        message = `${res.stopped ? 'Stopped after' : 'Done:'} ${total.toLocaleString()} strokes in ${Math.round(res.seconds)} s`;
        if (!res.stopped) $('ap-bar-fill').style.width = '100%';
      } catch (err) {
        console.error(err);
        message = 'Autopaint could not finish: ' + err.message;
      }
      $('ap-status').textContent = message;
      btn.textContent = 'Autopaint';
      btn.classList.remove('running');
      this.updateButtons();
      this.invalidate();
      this.warmUndo();
    }

    // ---- actions --------------------------------------------------------

    undo() {
      if (this.busy) return;
      this.engine.undo.undo();
      this.updateButtons();
      this.invalidate();
      this.warmUndo();
    }

    redo() {
      if (this.busy) return;
      this.engine.undo.redo();
      this.updateButtons();
      this.invalidate();
      this.warmUndo();
    }

    save() {
      const img = this.engine.exportImageData();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d').putImageData(img, 0, 0);
      c.toBlob(blob => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'tracebrush.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }, 'image/png');
    }
  }

  try {
    window.hp = new App();
    window.hp.updateButtons();
  } catch (err) {
    const box = $('fatal');
    box.hidden = false;
    box.textContent = 'TraceBrush could not start: ' + err.message;
    console.error(err);
  }
})();
