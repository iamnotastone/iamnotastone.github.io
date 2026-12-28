// TraceBrush - the paint engine.
//
// Owns the canvas textures, applies brush dabs, runs the wet simulation,
// draws the result and keeps tile-based undo. It knows nothing about the
// page or about pointer input; see stroke.js and app.js for those.
(function () {
  'use strict';
  const HP = window.HP;
  const { createProgram, createTexture, createFramebuffer } = HP.glu;

  const TILE = 128;          // undo tile edge, in canvas pixels
  const BRUSH_RES = 64;      // resolution of the paint-on-brush texture
  const SIM_TILE = 32;       // the simulation only runs on tiles that are wet
  const SIM_HZ = 60;         // simulation steps per second of real time
  const MAX_STEPS = 2;       // per frame, so a slow frame cannot snowball
  const DRY_SECONDS = 14;    // time for a fully wet area to dry
  const SETTLE_STEPS = 120;  // steps for loose pigment to settle once dry

  // Undo history. The newest saved tiles stay on the GPU so that undoing is
  // instant; older ones are moved into ordinary memory when the app is
  // idle, where there is room for far more of them.
  const GPU_TILES = 320;         // saved tiles kept on the GPU (about 125 MB)
  const GPU_TILES_MAX = 640;     // past this they are moved out immediately
  const SPARE_TILES_MAX = 192;   // ready-made empty tiles (up to 75 MB)
  const BATCH = 8;               // tiles read back from the GPU at a time
  const TILE_VALUES = TILE * TILE * 4;      // numbers in one layer of a tile
  const LAYER_BYTES = TILE_VALUES * 2;      // stored as 16-bit floats
  const TILE_BYTES = LAYER_BYTES * 3;
  const DEFAULT_UNDO_BYTES = 512 * 1024 * 1024;
  const PAPER_COLOR = [0.955, 0.945, 0.905];   // linear light
  const ZERO_LAYER = new Uint16Array(TILE_VALUES);

  // Bit pattern of the 16-bit float equal to each 32-bit float. Only used
  // where the GPU cannot hand back 16-bit floats directly; every value comes
  // from a 16-bit texture, so nothing is rounded.
  function halfBits(src, dst) {
    const bits = new Uint32Array(src.buffer, src.byteOffset, src.length);
    for (let i = 0; i < bits.length; i++) {
      const x = bits[i];
      const sign = (x >>> 16) & 0x8000;
      const exp = (x >>> 23) & 0xff;
      const man = x & 0x7fffff;
      const e = exp - 112;
      if (exp === 0) dst[i] = sign;
      else if (exp === 255) dst[i] = sign | 0x7c00 | (man ? 0x200 : 0);
      else if (e >= 31) dst[i] = sign | 0x7c00;
      else if (e > 0) dst[i] = sign | (e << 10) | (man >>> 13);
      else if (e >= -10) dst[i] = sign | ((man | 0x800000) >>> (14 - e));
      else dst[i] = sign;
    }
  }
  if (TILE % SIM_TILE) throw new Error('TILE must be a multiple of SIM_TILE');

  const SIM = {
    evap: 1 / (DRY_SECONDS * SIM_HZ),
    edge: 20,       // extra evaporation at the rim of a wet area
    kd: 0.10,       // pigment diffusion between wet cells
    ka: 0.30,       // pigment carried by water moving to drier cells
    kw: 0.20,       // water levelling between wet cells
    spill: 0.10,    // very wet cells creeping onto dry paper
    depBase: 0.0006,
    depDry: 0.15,
    gran: 0.6,      // extra settling in the valleys of the paper
    hide: 1.0       // how strongly opaque paint covers what it dries onto
  };

  function unionRect(a, b) {
    if (!a) return b ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } : null;
    if (!b) return a;
    return {
      x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
      x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1)
    };
  }

  class Engine {
    // opts.undoBytes: main memory the undo history may use.
    constructor(canvas, docW, docH, opts = {}) {
      const gl = canvas.getContext('webgl2', {
        alpha: false, antialias: false, depth: false, stencil: false,
        preserveDrawingBuffer: false, powerPreference: 'high-performance'
      });
      if (!gl) throw new Error('This browser does not provide WebGL2.');
      if (!gl.getExtension('EXT_color_buffer_float')) {
        throw new Error('This graphics driver cannot render to float textures (EXT_color_buffer_float).');
      }
      this.gl = gl;
      this.canvas = canvas;
      this.w = docW;
      this.h = docH;
      this.view = { zoom: 1, panX: 0, panY: 0 };
      this.dirty = true;
      this.stats = { dabs: 0, simSteps: 0, frames: 0 };

      const S = HP.shaders;
      const layers = { uDry: 0, uWet: 1, uAux: 2 };
      this.pCopy = createProgram(gl, 'copy', S.copy, layers);
      this.pPack = createProgram(gl, 'pack', S.pack, layers);
      this.pDab = createProgram(gl, 'dab', S.dab, { uDry: 0, uWet: 1, uAux: 2, uPaper: 3, uBrush: 4, uBrushFluid: 5 });
      this.pBrush = createProgram(gl, 'brush', S.brush, { uWet: 1, uAux: 2, uBrush: 4, uBrushFluid: 5 });
      this.pSim = createProgram(gl, 'sim', S.sim, { uDry: 0, uWet: 1, uAux: 2, uPaper: 3 });
      this.pDry = createProgram(gl, 'dry', S.dry, layers);
      this.pPaper = createProgram(gl, 'paper', S.paper, {});
      this.pDisplay = createProgram(gl, 'display', S.display, { uDry: 0, uWet: 1, uAux: 2, uPaper: 3, uRef: 6 });

      this.front = this._createLayers(docW, docH);
      this.back = this._createLayers(docW, docH);

      this.paper = createTexture(gl, docW, docH, gl.RG16F, gl.LINEAR);
      this.paperFbo = createFramebuffer(gl, [this.paper]);
      this._generatePaper(Math.random() * 1000);

      this.brushA = this._createBrushTex();
      this.brushB = this._createBrushTex();

      // Simulation bookkeeping, all on the CPU so nothing is ever read back.
      // Drying takes a known number of steps, so each tile just records the
      // step at which it will be finished.
      this.simCols = Math.ceil(docW / SIM_TILE);
      this.simRows = Math.ceil(docH / SIM_TILE);
      this.wetUntil = new Int32Array(this.simCols * this.simRows);
      this.simClock = 0;
      this.simEnd = 0;
      this.simAcc = 0;
      this.simRate = 1;     // lowered by the app when frames run long

      // Where the back copy no longer matches the front layers: tiles the
      // last simulation step wrote, and the area touched by dabs since.
      this.staleTile = new Uint8Array(this.simCols * this.simRows);
      this.staleDab = null;

      this.b = null;        // brush in use for the current stroke
      this.paint = [0, 0, 0, 0];
      this.primeBrush = false;
      this.follow = false;  // the brush colour is being changed during the stroke

      // A reference image to paint from. It is shown with the painting but
      // is never part of it: strokes, undo and the saved picture ignore it.
      this.ref = null;
      this.refNone = createTexture(gl, 1, 1, gl.SRGB8_ALPHA8, gl.LINEAR);
      this.refShow = 0.5;   // how strongly it shows, 0..1
      this.refFront = false;

      this.stage = null;    // see _packTiles
      this.undo = new Undo(this, opts.undoBytes || DEFAULT_UNDO_BYTES);

      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.DITHER);
    }

    get simActive() { return this.simClock < this.simEnd; }

    // ---- resources ----------------------------------------------------

    _createLayers(w, h) {
      const gl = this.gl;
      const dry = createTexture(gl, w, h, gl.RGBA16F, gl.LINEAR);
      const wet = createTexture(gl, w, h, gl.RGBA16F, gl.LINEAR);
      const aux = createTexture(gl, w, h, gl.RGBA16F, gl.LINEAR);
      return { dry, wet, aux, fbo: createFramebuffer(gl, [dry, wet, aux]) };
    }

    _createBrushTex() {
      const gl = this.gl;
      const tex = createTexture(gl, BRUSH_RES, BRUSH_RES, gl.RGBA16F, gl.LINEAR);
      const fluid = createTexture(gl, BRUSH_RES, BRUSH_RES, gl.RGBA16F, gl.LINEAR);
      return { tex, fluid, fbo: createFramebuffer(gl, [tex, fluid]) };
    }

    _generatePaper(seed) {
      const gl = this.gl;
      this._pass(this.pPaper, this.paperFbo, this.w, this.h, null);
      gl.uniform1f(this.pPaper.u.uSeed, seed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.paper);
    }

    // ---- low level ----------------------------------------------------

    _rect(x0, y0, x1, y1) {
      x0 = Math.max(0, Math.floor(x0));
      y0 = Math.max(0, Math.floor(y0));
      x1 = Math.min(this.w, Math.ceil(x1));
      y1 = Math.min(this.h, Math.ceil(y1));
      return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
    }

    _pass(program, fbo, w, h, r) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      if (r) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      } else {
        gl.disable(gl.SCISSOR_TEST);
      }
      gl.useProgram(program.prog);
    }

    _bindLayers(set) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, set.dry);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, set.wet);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, set.aux);
    }

    _copyFrontToBack(r) {
      const gl = this.gl;
      this._pass(this.pCopy, this.back.fbo, this.w, this.h, r);
      this._bindLayers(this.front);
      gl.uniform2i(this.pCopy.u.uOff, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    _swap() {
      const t = this.front;
      this.front = this.back;
      this.back = t;
    }

    // ---- strokes ------------------------------------------------------

    // brush: resolved numbers for this stroke (see Stroke.begin).
    // paint: [Kr, Kg, Kb, S] of the colour loaded on the brush.
    beginStroke(brush, paint) {
      const gl = this.gl;
      this.b = brush;
      this.paint = paint;
      this.follow = false;
      this.undo.begin();
      // A blending brush starts empty and soaks up whatever it first touches.
      const start = brush.sample ? [0, 0, 0, 0] : paint;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.brushA.fbo);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearBufferfv(gl.COLOR, 0, start);
      gl.clearBufferfv(gl.COLOR, 1, [0, brush.sample ? 0 : brush.oil, 0, 0]);
      this.primeBrush = !!brush.sample;
    }

    endStroke() {
      this.undo.commit();
      this.b = null;
    }

    // Changes the colour the brush is being fed, part-way through a stroke.
    // The brush takes it on at its own refill rate, as if it kept dipping
    // into a new mix.
    setPaint(paint) {
      this.paint = paint;
      this.follow = true;
    }

    // d: { x, y, radius, dirX, dirY, rate, lift, show, dryness, wet, travel, cover, seed, load }
    dab(d) {
      const gl = this.gl;
      const b = this.b;
      if (!b) return;
      const pad = d.radius + 1.5;
      const r = this._rect(d.x - pad, d.y - pad, d.x + pad, d.y + pad);
      if (!r) return;

      const wet = b.water > 0;
      const margin = wet ? 40 : 4;
      this.undo.touch(r.x0 - margin, r.y0 - margin, r.x1 + margin, r.y1 + margin);

      if (this.primeBrush) {
        this._updateBrush(d, this.front, 1, 1e6, 0);
        this.primeBrush = false;
      }

      // 1. Snapshot what is under the dab, so the dab can read it.
      this._copyFrontToBack(r);

      // 2. Apply the dab.
      const u = this.pDab.u;
      this._pass(this.pDab, this.front.fbo, this.w, this.h, r);
      this._bindLayers(this.back);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.brushA.tex);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.brushA.fluid);
      gl.uniform2f(u.uCenter, d.x, d.y);
      gl.uniform2f(u.uDir, d.dirX, d.dirY);
      gl.uniform1f(u.uRadius, d.radius);
      gl.uniform1f(u.uAspect, b.aspect);
      gl.uniform1f(u.uHard, Math.max(0, Math.min(b.hardness, 1 - 1.2 / d.radius)));
      gl.uniform1f(u.uSeed, d.seed);
      gl.uniform1f(u.uRate, d.rate);
      gl.uniform1f(u.uVehicle, b.vehicle);
      gl.uniform1f(u.uLift, d.lift);
      gl.uniform1f(u.uErase, b.erase);
      gl.uniform1f(u.uPerm, b.perm);
      gl.uniform3f(u.uFluid, b.water * d.wet, b.waterHard, b.oil);
      gl.uniform4f(u.uBristle, b.bristleCount, d.show, d.dryness, b.bristleTooth);
      gl.uniform4f(u.uTip, b.tipOutline, b.hairWidth, b.hairClump, b.tipRagged);
      gl.uniform4f(u.uHair, b.hairLength, b.hairWander, d.travel, b.tipPoint);
      gl.uniform4f(u.uGrain, b.grainAmount, d.cover, b.grainSoft, b.grainFill);
      gl.uniform1f(u.uBuild, b.grainBuild);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 3. Let the brush pick up what it just passed over.
      if (b.pickup > 0 || b.refill < 1 || this.follow) {
        // A brush that is being fed new colours keeps taking them even when
        // its first load has run low.
        this._updateBrush(d, this.back, b.pickup, b.pickSens, b.refill * (this.follow ? 1 : d.load));
      }

      this.staleDab = unionRect(this.staleDab, r);
      if (wet) {
        this._wake(r, 16, Math.ceil(b.water / SIM.evap) + SETTLE_STEPS);
      } else if (b.settles) {
        this._wake(r, 4, SETTLE_STEPS);
      }
      // Wet paint this dab now touches will go on changing because of it.
      this.undo.spread(r.x0 - margin, r.y0 - margin, r.x1 + margin, r.y1 + margin);
      this.stats.dabs++;
      this.dirty = true;
    }

    _updateBrush(d, layers, pickup, pickSens, refill) {
      const gl = this.gl;
      const u = this.pBrush.u;
      this._pass(this.pBrush, this.brushB.fbo, BRUSH_RES, BRUSH_RES, null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, layers.wet);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, layers.aux);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.brushA.tex);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.brushA.fluid);
      gl.uniform2f(u.uCenter, d.x, d.y);
      gl.uniform2f(u.uDir, d.dirX, d.dirY);
      gl.uniform2f(u.uDocSize, this.w, this.h);
      gl.uniform1f(u.uRadius, d.radius);
      gl.uniform1f(u.uAspect, this.b.aspect);
      gl.uniform1f(u.uRes, BRUSH_RES);
      gl.uniform1f(u.uPickup, pickup);
      gl.uniform1f(u.uPickSens, pickSens);
      gl.uniform1f(u.uRefill, refill);
      gl.uniform1f(u.uOil, this.b.sample ? 0 : this.b.oil);
      gl.uniform4fv(u.uPaint, this.paint);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const t = this.brushA;
      this.brushA = this.brushB;
      this.brushB = t;
    }

    // ---- simulation ---------------------------------------------------

    // Keep the tiles around r simulating for at least this many more steps.
    _wake(r, margin, steps) {
      const until = this.simClock + steps;
      const tx0 = Math.max(0, Math.floor((r.x0 - margin) / SIM_TILE));
      const ty0 = Math.max(0, Math.floor((r.y0 - margin) / SIM_TILE));
      const tx1 = Math.min(this.simCols - 1, Math.floor((r.x1 + margin - 1) / SIM_TILE));
      const ty1 = Math.min(this.simRows - 1, Math.floor((r.y1 + margin - 1) / SIM_TILE));
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const i = ty * this.simCols + tx;
          if (this.wetUntil[i] < until) this.wetUntil[i] = until;
        }
      }
      if (until > this.simEnd) this.simEnd = until;
    }

    // Rectangles covering the tiles that pass a test, merged along each row.
    _tileRuns(test) {
      const out = [];
      const cols = this.simCols;
      for (let ty = 0; ty < this.simRows; ty++) {
        let start = -1;
        for (let tx = 0; tx <= cols; tx++) {
          const on = tx < cols && test(ty * cols + tx);
          if (on && start < 0) {
            start = tx;
          } else if (!on && start >= 0) {
            out.push(this._rect(start * SIM_TILE, ty * SIM_TILE, tx * SIM_TILE, (ty + 1) * SIM_TILE));
            start = -1;
          }
        }
      }
      return out;
    }

    _tilesActive(r) {
      const tx1 = Math.floor((r.x1 - 1) / SIM_TILE);
      const ty1 = Math.floor((r.y1 - 1) / SIM_TILE);
      for (let ty = Math.floor(r.y0 / SIM_TILE); ty <= ty1; ty++) {
        for (let tx = Math.floor(r.x0 / SIM_TILE); tx <= tx1; tx++) {
          if (this.wetUntil[ty * this.simCols + tx] <= this.simClock) return false;
        }
      }
      return true;
    }

    // Advance by real elapsed milliseconds.
    step(dtMs) {
      if (!this.simActive) {
        this.simAcc = 0;
        return;
      }
      this.simAcc += Math.min(dtMs, 100) * SIM_HZ / 1000 * this.simRate;
      let n = Math.min(MAX_STEPS, Math.floor(this.simAcc));
      this.simAcc = Math.min(this.simAcc - n, 1);
      while (n-- > 0 && this.simActive) this._simPass();
    }

    _simPass() {
      const gl = this.gl;
      const clock = this.simClock;
      const wetUntil = this.wetUntil;
      const stale = this.staleTile;

      // The pass writes the back layers on the active tiles and then swaps,
      // so everywhere else the back must already equal the front.
      const expired = this._tileRuns(i => stale[i] === 1 && wetUntil[i] <= clock);
      for (const r of expired) this._copyFrontToBack(r);
      if (this.staleDab && !this._tilesActive(this.staleDab)) this._copyFrontToBack(this.staleDab);
      this.staleDab = null;

      const active = this._tileRuns(i => wetUntil[i] > clock);
      const u = this.pSim.u;
      this._pass(this.pSim, this.back.fbo, this.w, this.h, active[0]);
      this._bindLayers(this.front);
      gl.uniform1f(u.uEvap, SIM.evap);
      gl.uniform1f(u.uEdge, SIM.edge);
      gl.uniform1f(u.uKd, SIM.kd);
      gl.uniform1f(u.uKa, SIM.ka);
      gl.uniform1f(u.uKw, SIM.kw);
      gl.uniform1f(u.uSpill, SIM.spill);
      gl.uniform1f(u.uDepBase, SIM.depBase);
      gl.uniform1f(u.uDepDry, SIM.depDry);
      gl.uniform1f(u.uGran, SIM.gran);
      gl.uniform1f(u.uHide, SIM.hide);
      gl.uniform3fv(u.uPaperColor, PAPER_COLOR);
      gl.uniform1f(u.uTick, clock % 4096);
      gl.uniform1f(u.uClock, clock % 1024);
      for (const r of active) {
        gl.scissor(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      this._swap();
      for (let i = 0; i < stale.length; i++) stale[i] = wetUntil[i] > clock ? 1 : 0;

      this.simClock++;
      this.stats.simSteps++;
      this.dirty = true;
    }

    // ---- whole-canvas actions -----------------------------------------

    _stopSim() {
      this.wetUntil.fill(0);
      this.simEnd = this.simClock;
      this.simAcc = 0;
    }

    // Starts the paint clock again from nought. What the simulation does at
    // each step depends on the clock, so a painting that starts here comes
    // out the same every time. Only while nothing is wet.
    resetClock() {
      if (this.simActive) return;
      this.wetUntil.fill(0);
      this.simClock = 0;
      this.simEnd = 0;
      this.simAcc = 0;
    }

    dryAll() {
      const gl = this.gl;
      this.undo.begin();
      this.undo.touch(0, 0, this.w, this.h);
      this._pass(this.pDry, this.back.fbo, this.w, this.h, null);
      this._bindLayers(this.front);
      gl.uniform1f(this.pDry.u.uHide, SIM.hide);
      gl.uniform3fv(this.pDry.u.uPaperColor, PAPER_COLOR);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this._swap();
      this.staleTile.fill(1);
      this.staleDab = null;
      this._stopSim();
      this.undo.commit();
      this.dirty = true;
    }

    clear() {
      const gl = this.gl;
      this.undo.begin();
      this.undo.touch(0, 0, this.w, this.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.front.fbo);
      gl.disable(gl.SCISSOR_TEST);
      for (let i = 0; i < 3; i++) gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, 0]);
      this.staleTile.fill(1);
      this.staleDab = null;
      this._stopSim();
      this.undo.commit();
      this.dirty = true;
    }

    // ---- undo tiles ---------------------------------------------------

    // Calls fn(simTileIndex, k) for each simulation tile inside undo tile
    // (tx, ty); k counts them 0..SIM_PER_TILE-1.
    _simTilesOf(tx, ty, fn) {
      const n = TILE / SIM_TILE;
      for (let j = 0; j < n; j++) {
        const sy = ty * n + j;
        if (sy >= this.simRows) break;
        for (let i = 0; i < n; i++) {
          const sx = tx * n + i;
          if (sx < this.simCols) fn(sy * this.simCols + sx, j * n + i);
        }
      }
    }

    // A saved tile is the paint plus how much longer each part of it had
    // left to dry, so that restoring it resumes drying exactly where it was.
    _saveTile(tx, ty) {
      const gl = this.gl;
      const tile = this.undo.allocTile();
      this._pass(this.pCopy, tile.fbo, TILE, TILE, null);
      this._bindLayers(this.front);
      gl.uniform2i(this.pCopy.u.uOff, tx * TILE, ty * TILE);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      tile.timers.fill(0);
      this._simTilesOf(tx, ty, (i, k) => {
        tile.timers[k] = Math.max(0, this.wetUntil[i] - this.simClock);
      });
      return tile;
    }

    _restoreTile(tx, ty, tile) {
      const gl = this.gl;
      const r = this._rect(tx * TILE, ty * TILE, (tx + 1) * TILE, (ty + 1) * TILE);
      if (!r) return null;
      this._pass(this.pCopy, this.front.fbo, this.w, this.h, r);
      this._bindLayers(tile);
      gl.uniform2i(this.pCopy.u.uOff, -tx * TILE, -ty * TILE);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this._restoreTimers(tx, ty, tile);
      return r;
    }

    _restoreTimers(tx, ty, tile) {
      this._simTilesOf(tx, ty, (i, k) => {
        this.wetUntil[i] = this.simClock + tile.timers[k];
      });
    }

    // ---- undo tiles kept in main memory ---------------------------------

    // Draws up to BATCH saved tiles into one staging texture, one above the
    // other and each as its three layers in turn, ready to be read back.
    _packTiles(tiles) {
      const gl = this.gl;
      const h = TILE * 3 * BATCH;
      if (!this.stage) {
        const tex = createTexture(gl, TILE, h, gl.RGBA16F, gl.NEAREST);
        const fbo = createFramebuffer(gl, [tex]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        // Most drivers return 16-bit floats as they are; if not, 32-bit
        // floats are read and converted.
        const half = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.HALF_FLOAT &&
          gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RGBA;
        this.stage = { tex, fbo, half };
      }
      const u = this.pPack.u;
      tiles.forEach((tile, n) => {
        const y0 = n * 3 * TILE;
        this._pass(this.pPack, this.stage.fbo, TILE, h, { x0: 0, y0, x1: TILE, y1: y0 + 3 * TILE });
        this._bindLayers(tile);
        gl.uniform1i(u.uBase, y0);
        gl.uniform1i(u.uTile, TILE);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
    }

    // Starts reading the first n packed tiles without waiting for the GPU.
    _readStart(n) {
      const gl = this.gl;
      const half = this.stage.half;
      const pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, n * 3 * TILE_VALUES * (half ? 2 : 4), gl.STREAM_READ);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stage.fbo);
      gl.readPixels(0, 0, TILE, n * 3 * TILE, gl.RGBA, half ? gl.HALF_FLOAT : gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      return { pbo, sync, n };
    }

    // The data of a read begun with _readStart: null while the GPU is still
    // busy with it, false if it failed, otherwise 16-bit float bit patterns.
    _readPoll(job) {
      const gl = this.gl;
      const status = gl.clientWaitSync(job.sync, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) return null;
      let out = false;
      if (status !== gl.WAIT_FAILED && !gl.isContextLost()) {
        const count = job.n * 3 * TILE_VALUES;
        out = new Uint16Array(count);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.pbo);
        if (this.stage.half) {
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
        } else {
          const f = new Float32Array(count);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, f);
          halfBits(f, out);
        }
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      }
      gl.deleteBuffer(job.pbo);
      gl.deleteSync(job.sync);
      return out;
    }

    // The same, but waiting for the GPU.
    _readNow(n) {
      const gl = this.gl;
      const count = n * 3 * TILE_VALUES;
      const out = new Uint16Array(count);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stage.fbo);
      if (this.stage.half) {
        gl.readPixels(0, 0, TILE, n * 3 * TILE, gl.RGBA, gl.HALF_FLOAT, out);
      } else {
        const f = new Float32Array(count);
        gl.readPixels(0, 0, TILE, n * 3 * TILE, gl.RGBA, gl.FLOAT, f);
        halfBits(f, out);
      }
      return out;
    }

    // Tile n of a batch that was read back, as it is kept in main memory.
    // A layer with nothing in it takes no space.
    _unpackTile(buf, n, timers) {
      const layers = [];
      let bytes = 0;
      for (let k = 0; k < 3; k++) {
        const off = (n * 3 + k) * TILE_VALUES;
        const part = buf.subarray(off, off + TILE_VALUES);
        let used = false;
        for (let i = 0; i < TILE_VALUES; i++) {
          if (part[i] !== 0) { used = true; break; }
        }
        layers.push(used ? part.slice() : null);
        if (used) bytes += LAYER_BYTES;
      }
      return { cpu: true, layers, bytes, timers: new Int32Array(timers) };
    }

    // Puts a tile kept in main memory straight back onto the canvas.
    _uploadTile(tx, ty, tile) {
      const gl = this.gl;
      const r = this._rect(tx * TILE, ty * TILE, (tx + 1) * TILE, (ty + 1) * TILE);
      if (!r) return null;
      const set = this.front;
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, TILE);
      gl.activeTexture(gl.TEXTURE7);
      [set.dry, set.wet, set.aux].forEach((tex, k) => {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0,
          gl.RGBA, gl.HALF_FLOAT, tile.layers[k] || ZERO_LAYER);
      });
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      this._restoreTimers(tx, ty, tile);
      return r;
    }

    // After timers were set directly: find when the last tile finishes.
    _retime() {
      let end = this.simClock;
      for (let i = 0; i < this.wetUntil.length; i++) {
        if (this.wetUntil[i] > end) end = this.wetUntil[i];
      }
      this.simEnd = end;
      this.simAcc = 0;
    }

    // ---- output -------------------------------------------------------

    resizeView(w, h) {
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
        this.dirty = true;
      }
    }

    // pixels: RGBA bytes at canvas size, top row first, alpha 0 where the
    // image does not reach. Pass null to take the reference away.
    setReference(pixels) {
      const gl = this.gl;
      if (this.ref) gl.deleteTexture(this.ref);
      this.ref = null;
      if (pixels) {
        this.ref = createTexture(gl, this.w, this.h, gl.SRGB8_ALPHA8, gl.LINEAR);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE,
          new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
      }
      this.dirty = true;
    }

    _drawDisplay(fbo, w, h, zoom, panX, panY, flip, withRef) {
      const gl = this.gl;
      const u = this.pDisplay.u;
      this._pass(this.pDisplay, fbo, w, h, null);
      this._bindLayers(this.front);
      const show = withRef && this.ref ? this.refShow : 0;
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, this.ref || this.refNone);
      gl.uniform2f(u.uRefShow, this.refFront ? 0 : show, this.refFront ? show : 0);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.paper);
      gl.uniform2f(u.uDocSize, this.w, this.h);
      gl.uniform2f(u.uScreen, w, h);
      gl.uniform2f(u.uPan, panX, panY);
      gl.uniform1f(u.uZoom, zoom);
      gl.uniform1f(u.uFlip, flip);
      gl.uniform1f(u.uRelief, 0.10);
      gl.uniform1f(u.uBody, 1.6);
      gl.uniform3fv(u.uPaperColor, PAPER_COLOR);
      gl.uniform3f(u.uBackdrop, 0.045, 0.05, 0.075);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    render() {
      const v = this.view;
      this._drawDisplay(null, this.canvas.width, this.canvas.height, v.zoom, v.panX, v.panY, 1, true);
      this.dirty = false;
      this.stats.frames++;
    }

    // Waits for the GPU to finish what it has been given. A long scripted
    // job calls this now and then so that work cannot pile up unseen.
    sync() {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.front.fbo);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, this._one || (this._one = new Float32Array(4)));
    }

    // True when there is no paint anywhere on the canvas, dry or wet.
    isBlank() {
      const gl = this.gl;
      const BAND = 256;
      const px = new Float32Array(this.w * BAND * 4);
      let blank = true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.front.fbo);
      for (let layer = 0; layer < 2 && blank; layer++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + layer);
        for (let y = 0; y < this.h && blank; y += BAND) {
          const rows = Math.min(BAND, this.h - y);
          gl.readPixels(0, y, this.w, rows, gl.RGBA, gl.FLOAT, px);
          const n = this.w * rows * 4;
          for (let i = 0; i < n; i++) {
            if (px[i] > 1e-4) {
              blank = false;
              break;
            }
          }
        }
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      return blank;
    }

    // The finished picture at canvas resolution, wet paint included. The
    // reference image is left out.
    exportImageData() {
      const gl = this.gl;
      const tex = createTexture(gl, this.w, this.h, gl.RGBA8, gl.NEAREST);
      const fbo = createFramebuffer(gl, [tex]);
      this._drawDisplay(fbo, this.w, this.h, 1, 0, 0, 0, false);
      const px = new Uint8ClampedArray(this.w * this.h * 4);
      gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      return new ImageData(px, this.w, this.h);
    }
  }

  // Undo keeps, per step, the tiles that step changed as they were before
  // it. Undoing swaps those tiles with the live canvas, so the same step
  // object then serves as the redo.
  //
  // A saved tile is either on the GPU ({ dry, wet, aux, fbo, timers }) or
  // in main memory ({ cpu: true, layers, bytes, timers }). See idle().
  class Undo {
    constructor(engine, ramBudget) {
      this.e = engine;
      this.ramBudget = ramBudget;
      this.gpuTiles = GPU_TILES;
      this.gpuTilesMax = GPU_TILES_MAX;
      this.ramBytes = 0;    // main memory in use
      this.moving = 0;      // GPU tiles being read back right now
      this.jobs = [];
      this.cols = Math.ceil(engine.w / TILE);
      this.rows = Math.ceil(engine.h / TILE);
      this.done = [];
      this.undone = [];
      this.cur = null;
      this.pool = [];
      this.live = 0;
      // For spread(): simulation tiles already followed during this step.
      this.seen = new Uint8Array(engine.simCols * engine.simRows);
      this.stack = [];
      this.held = false;    // see hold()
    }

    get canUndo() { return this.done.length > 0; }
    get canRedo() { return this.undone.length > 0; }

    _createTile() {
      const tile = this.e._createLayers(TILE, TILE);
      tile.timers = new Int32Array((TILE / SIM_TILE) * (TILE / SIM_TILE));
      return tile;
    }

    allocTile() {
      this.live++;
      const tile = this.pool.pop() || this._createTile();
      // A new life for this tile: a read still in flight from its previous
      // one must not be mistaken for it.
      tile.gen = (tile.gen || 0) + 1;
      tile.busy = false;
      return tile;
    }

    // Making a tile and drawing into it for the first time is slow enough to
    // feel, and a stroke on a wet canvas can need one for every tile at
    // once. So spare tiles are made ahead of time, a few per call, when the
    // app has nothing else to do. Returns true while more are still wanted.
    warm(count) {
      const e = this.e;
      const gl = e.gl;
      const want = this.spare;
      while (count-- > 0 && this.pool.length < want) {
        const tile = this._createTile();
        // Drawing into it once makes the driver really allocate it.
        e._pass(e.pCopy, tile.fbo, TILE, TILE, null);
        e._bindLayers(e.front);
        gl.uniform2i(e.pCopy.u.uOff, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.pool.push(tile);
      }
      return this.pool.length < want;
    }

    // How many spare tiles are worth keeping. Making a tile on the spot is
    // slow, and both a stroke on a wet canvas and undoing a step held in
    // main memory can need one for every tile of the canvas at once; this
    // covers two of those in a row.
    get spare() { return Math.min(2 * this.cols * this.rows, SPARE_TILES_MAX); }

    // Hand a tile back. Beyond the spares kept for reuse it is freed, so
    // memory does not stay at its high-water mark.
    _recycle(tile) {
      this.live--;
      if (this.pool.length < this.spare) {
        this.pool.push(tile);
        return;
      }
      const gl = this.e.gl;
      gl.deleteFramebuffer(tile.fbo);
      gl.deleteTexture(tile.dry);
      gl.deleteTexture(tile.wet);
      gl.deleteTexture(tile.aux);
    }

    _release(step) {
      step.tiles.forEach(tile => {
        if (tile.cpu) this.ramBytes -= tile.bytes;
        else this._recycle(tile);
      });
      step.tiles.clear();
    }

    // ---- moving old steps into main memory ------------------------------

    // Up to max saved GPU tiles, taking first the steps that are furthest
    // from being undone or redone next.
    _oldest(max) {
      const out = [];
      const stacks = [this.done, this.undone];
      const at = [0, 0];
      while (out.length < max) {
        let pick = -1;
        let far = -1;
        for (let k = 0; k < 2; k++) {
          const d = stacks[k].length - 1 - at[k];
          if (d > far) {
            far = d;
            pick = k;
          }
        }
        if (pick < 0) break;
        const step = stacks[pick][at[pick]++];
        for (const [key, tile] of step.tiles) {
          if (tile.cpu || tile.busy) continue;
          out.push({ step, key, tile, gen: tile.gen });
          if (out.length >= max) break;
        }
      }
      return out;
    }

    // Begins moving one batch of tiles out of the GPU if it holds more than
    // it should. With wait set the move is finished before returning.
    _moveOut(wait) {
      const e = this.e;
      const excess = this.live - this.moving - this.gpuTiles;
      if (excess <= 0) return false;
      const picks = this._oldest(Math.min(BATCH, excess));
      if (!picks.length) return false;
      // No room in main memory: they stay where they are until a new step
      // lets older ones go. (A tile needs at least one layer's worth.)
      if (this.ramBytes + picks.length * LAYER_BYTES > this.ramBudget) return false;
      e._packTiles(picks.map(p => p.tile));
      if (wait) {
        this._moved(picks, e._readNow(picks.length));
      } else {
        const job = e._readStart(picks.length);
        job.picks = picks;
        picks.forEach(p => { p.tile.busy = true; });
        this.moving += picks.length;
        this.jobs.push(job);
      }
      return true;
    }

    _moved(picks, buf) {
      picks.forEach((p, n) => {
        // Undone, redone or dropped while the read was on its way.
        if (p.step.tiles.get(p.key) !== p.tile || p.tile.gen !== p.gen) return;
        let kept;
        try {
          kept = this.e._unpackTile(buf, n, p.tile.timers);
        } catch (err) {
          // Main memory is full. Stop asking for more than there is; the
          // tile stays on the GPU and the oldest steps will be let go.
          this.ramBudget = Math.min(this.ramBudget, this.ramBytes);
          p.tile.busy = false;
          return;
        }
        p.step.tiles.set(p.key, kept);
        this.ramBytes += kept.bytes;
        this._recycle(p.tile);
      });
    }

    // Background upkeep, called by the app when nothing else is going on.
    // Returns true while there is more to do.
    idle() {
      const e = this.e;
      this.jobs = this.jobs.filter(job => {
        const buf = e._readPoll(job);
        if (buf === null) return true;
        this.moving -= job.n;
        if (buf) {
          this._moved(job.picks, buf);
        } else {
          job.picks.forEach(p => { if (p.tile.gen === p.gen) p.tile.busy = false; });
        }
        return false;
      });
      let started = false;
      for (let n = 0; n < 3 && this.jobs.length < 6; n++) {
        if (!this._moveOut(false)) break;
        started = true;
      }
      const warming = this.warm(4);
      return started || warming || this.jobs.length > 0;
    }

    // Keeps memory within bounds. Only a new step may push the oldest ones
    // out; undoing and redoing never cost any history.
    _trim(grew) {
      const most = this.gpuTiles * TILE_BYTES + this.ramBudget;
      while (grew && this.done.length > 1 && this.live * TILE_BYTES + this.ramBytes > most) {
        this._release(this.done.shift());
      }
      // Normally tiles leave the GPU a few at a time when idle. If history
      // is growing faster than that, catch up now rather than run the GPU
      // out of memory.
      while (this.live - this.moving > this.gpuTilesMax && this._moveOut(true)) { /* again */ }
    }

    begin() {
      if (this.held) return;
      if (this.cur) this.commit();
      this.cur = { tiles: new Map(), changed: false };
      this.seen.fill(0);
    }

    // Makes everything from here to release() one step, however many
    // strokes, clears and dryings happen in between. The whole canvas is
    // saved at the start, so nothing more needs saving along the way.
    hold() {
      this.begin();
      this.touch(0, 0, this.e.w, this.e.h);
      this.held = true;
    }

    release() {
      this.held = false;
      this.commit();
    }

    // Wet paint keeps changing by itself, and paint flows between any two
    // neighbouring tiles that are both wet. So a step also owns every wet
    // tile connected to the area it touched: undoing then takes that whole
    // patch of wet paint back to the same moment. Rewinding only the tiles
    // under the stroke would leave them wetter than their neighbours, which
    // shows up as square patches once everything has dried. Wet paint
    // elsewhere on the canvas is not connected and is left alone.
    spread(x0, y0, x1, y1) {
      const cur = this.cur;
      const e = this.e;
      if (!cur || this.held || !e.simActive) return;
      const cols = e.simCols;
      const rows = e.simRows;
      const wet = e.wetUntil;
      const clock = e.simClock;
      const seen = this.seen;
      const stack = this.stack;
      const n = TILE / SIM_TILE;

      const sx0 = Math.max(0, Math.floor(x0 / SIM_TILE));
      const sy0 = Math.max(0, Math.floor(y0 / SIM_TILE));
      const sx1 = Math.min(cols - 1, Math.floor((x1 - 1) / SIM_TILE));
      const sy1 = Math.min(rows - 1, Math.floor((y1 - 1) / SIM_TILE));
      for (let sy = sy0; sy <= sy1; sy++) {
        for (let sx = sx0; sx <= sx1; sx++) {
          const i = sy * cols + sx;
          if (!seen[i] && wet[i] > clock) {
            seen[i] = 1;
            stack.push(i);
          }
        }
      }

      while (stack.length) {
        const i = stack.pop();
        const sx = i % cols;
        const sy = (i - sx) / cols;
        const tx = Math.floor(sx / n);
        const ty = Math.floor(sy / n);
        const key = ty * this.cols + tx;
        if (!cur.tiles.has(key)) cur.tiles.set(key, e._saveTile(tx, ty));
        for (let dy = -1; dy <= 1; dy++) {
          const ny = sy + dy;
          if (ny < 0 || ny >= rows) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = sx + dx;
            if (nx < 0 || nx >= cols) continue;
            const j = ny * cols + nx;
            if (!seen[j] && wet[j] > clock) {
              seen[j] = 1;
              stack.push(j);
            }
          }
        }
      }
    }

    touch(x0, y0, x1, y1) {
      const cur = this.cur;
      if (!cur || this.held) return;
      cur.changed = true;
      const tx0 = Math.max(0, Math.floor(x0 / TILE));
      const ty0 = Math.max(0, Math.floor(y0 / TILE));
      const tx1 = Math.min(this.cols - 1, Math.floor((x1 - 1) / TILE));
      const ty1 = Math.min(this.rows - 1, Math.floor((y1 - 1) / TILE));
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const key = ty * this.cols + tx;
          if (!cur.tiles.has(key)) cur.tiles.set(key, this.e._saveTile(tx, ty));
        }
      }
    }

    commit() {
      if (this.held) return;
      const cur = this.cur;
      this.cur = null;
      if (!cur) return;
      // A stroke that never reached the canvas is not a step to undo.
      if (!cur.changed) {
        this._release(cur);
        return;
      }
      this.done.push(cur);
      this.undone.forEach(s => this._release(s));
      this.undone.length = 0;
      this._trim(true);
    }

    _swap(step) {
      const e = this.e;
      let bounds = null;
      step.tiles.forEach((saved, key) => {
        const tx = key % this.cols;
        const ty = Math.floor(key / this.cols);
        const now = e._saveTile(tx, ty);
        if (saved.cpu) {
          bounds = unionRect(bounds, e._uploadTile(tx, ty, saved));
          this.ramBytes -= saved.bytes;
        } else {
          bounds = unionRect(bounds, e._restoreTile(tx, ty, saved));
          this._recycle(saved);
        }
        step.tiles.set(key, now);
      });
      if (bounds) {
        // The simulation skips pixels it believes are identical in both
        // copies of the layers, so bring the back copy in line right away.
        e._copyFrontToBack(bounds);
        // Each restored tile brought its own drying timers back with it.
        e._retime();
        e.dirty = true;
      }
      this._trim(false);
    }

    undo() {
      if (this.held) return false;
      if (this.cur) this.commit();
      const step = this.done.pop();
      if (!step) return false;
      this._swap(step);
      this.undone.push(step);
      return true;
    }

    redo() {
      if (this.held) return false;
      if (this.cur) this.commit();
      const step = this.undone.pop();
      if (!step) return false;
      this._swap(step);
      this.done.push(step);
      return true;
    }
  }

  HP.Engine = Engine;
})();
