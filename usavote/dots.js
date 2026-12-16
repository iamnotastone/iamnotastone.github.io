// One dot per voter, for the dot view (voters.js).
// dots-worker.js places the dots; this module turns them into one THREE.Points drawn by a small shader.
//
// We only know how many people voted in each county, not where they live, so each county's voters are placed by precinct
// and census block (loadPrecincts, precinctUnits), and kept off land where the 2020 Census counted no one (loadLand).
// Each dot also knows its place in a raised column (uniforms.uP: 0 = flat map, 1 = raised). No page raises them today:
// the dots stay flat, and only the county map (app.js) has 3D columns.
import * as THREE from 'three';
import { STATE } from './state.js';

// Democratic blue and Republican red are matched in lightness (relative luminance about 0.25 each, OKLab L about 0.65), so
// neither party's dots look brighter or denser than the other's on the dark map.
export const DOT_C = { dem: '#6c7dff', rep: '#ff3b3b', other: '#9aa6b8' };

// A county's area as a flat list of triangles (x0,y0,x1,y1,x2,y2 ...), in map units, from its THREE.Shapes.
export function countyTris(shapes) {
  const tris = [];
  for (const s of shapes) {
    const { shape, holes } = s.extractPoints(1);
    const faces = THREE.ShapeUtils.triangulateShape(shape, holes); // drops repeated end points in place
    const pts = [...shape, ...holes.flat()];
    for (const [a, b, d] of faces) tris.push(pts[a].x, pts[a].y, pts[b].x, pts[b].y, pts[d].x, pts[d].y);
  }
  return new Float32Array(tris);
}

// Where each county's voters live and how each neighborhood votes, from data/precincts.json.gz (scripts/build_precincts.py):
// every 2024 voting district (VTD) with its 2024 U.S. Senate votes and the census blocks inside it, each with its adults
// and a circle the size of its land area. Returns Map(fips -> { vtds: [{ d, r, o, name (its code or codes), adults, pts: Float32Array (x, y,
// radius in map units, adults per block) }], D, R, O (county totals, 2024), adults }), and hot: each county's most
// crowded spot, [lon, lat, adults per square mile within half a mile].
// The file is stored gzipped to keep the site small; it's unzipped here unless the server already did (as when it's sent
// with Content-Encoding: gzip).
export async function fetchJsonGz(url) {
  const buf = await getBytes(url);
  const zipped = buf[0] === 0x1f && buf[1] === 0x8b;
  const text = zipped ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(buf);
  return JSON.parse(text);
}
// The dots' two files, asked for before Dots is pressed (warmDots, as the reader reaches for the button), so pressing it doesn't
// start the wait. Each is handed over once, to the first load that asks for it.
const early = new Map();
export function warmDots(url = 'data/precincts.json.gz', landUrl = 'data/landmask.bin.gz') {
  for (const u of [url, landUrl]) {
    if (!u || early.has(u)) continue;
    const p = fetch(u).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
    p.catch(() => {}); // (a failed early download is just asked for again)
    early.set(u, p);
  }
}
async function getBytes(url) {
  const p = early.get(url);
  if (p) { early.delete(url); try { return new Uint8Array(await p); } catch {} }
  const res = await fetch(url); if (!res.ok) throw new Error(res.status);
  return new Uint8Array(await res.arrayBuffer());
}
export async function loadPrecincts(P, url = 'data/precincts.json.gz', landUrl = 'data/landmask.bin.gz') {
  const land = landUrl ? loadLand(P, landUrl) : null; // downloading alongside the precincts (it never fails: null if it doesn't load)
  const data = await fetchJsonGz(url);
  // map units per meter, from 0.1 degree of latitude (about 11.1 km) in the middle of the state
  const [lon, lat] = STATE.radiusScaleAt ?? [-99.5, 31];
  const upm = P([lon, lat]).distanceTo(P([lon, lat + 0.1])) / 11113;
  const out = new Map();
  for (const [fips, vtds] of Object.entries(data.counties)) {
    let D = 0, R = 0, O = 0;
    const list = vtds.map(([d, r, o, flat, name, n]) => { // n: every race's votes, where the file has them (races)
      D += d; R += r; O += o;
      const pts = new Float32Array(flat.length);
      let x = 0, y = 0, adults = 0;
      for (let i = 0; i < flat.length; i += 4) {
        x += flat[i]; y += flat[i + 1];
        const p = P([x / 1e4, y / 1e4]);
        pts[i] = p.x; pts[i + 1] = p.y; pts[i + 2] = flat[i + 2] * 10 * upm; pts[i + 3] = flat[i + 3];
        adults += flat[i + 3];
      }
      return { d, r, o, n, adults, pts, name };
    });
    out.set(fips, { vtds: list, D, R, O, adults: list.reduce((s, v) => s + v.adults, 0) });
  }
  return { byFips: out, hot: data.hot, meta: data.meta, races: data.races ?? null, land: await land };
}

// One election's own precincts, for a state with precinct lines and counted votes by year (Texas, 2008 to 2024: state.js
// precinctYears, scripts/build_tx_precinct_years.py): the same shape as loadPrecincts's, from the year's file and the one
// shared file of census blocks, which each year's precincts point into. Each precinct also has n: [dem, rep, other] for each
// race in races, as counted; its d, r, o are the first race's (the year's base, for any race not in the file).
let yearBlocks = null; // (the blocks, read once: Map(fips -> Float32Array of x, y, radius, adults per block))
const yearSets = new Map(); // (each year's, read once, for the bar view and the dots alike)
export function loadPrecinctYear(P, years, year) {
  if (!yearSets.has(year)) yearSets.set(year, readPrecinctYear(P, years, year).catch(e => { yearSets.delete(year); throw e; }));
  return yearSets.get(year);
}
async function readPrecinctYear(P, years, year) {
  yearBlocks ??= fetchJsonGz(years.blocks).then(data => {
    const [lon, lat] = STATE.radiusScaleAt ?? [-99.5, 31];
    const upm = P([lon, lat]).distanceTo(P([lon, lat + 0.1])) / 11113;
    const out = new Map();
    for (const [fips, flat] of Object.entries(data.counties)) {
      const pts = new Float32Array(flat.length);
      let x = 0, y = 0;
      for (let i = 0; i < flat.length; i += 4) {
        x += flat[i]; y += flat[i + 1];
        const p = P([x / 1e4, y / 1e4]);
        pts[i] = p.x; pts[i + 1] = p.y; pts[i + 2] = flat[i + 2] * 10 * upm; pts[i + 3] = flat[i + 3];
      }
      out.set(fips, pts);
    }
    return { byFips: out, hot: data.hot, upm };
  }).catch(e => { yearBlocks = null; throw e; });
  const [blocks, data] = await Promise.all([yearBlocks, fetchJsonGz(years.file(year))]);
  const out = new Map();
  for (const [fips, list] of Object.entries(data.counties)) {
    const all = blocks.byFips.get(fips) || new Float32Array(0);
    let D = 0, R = 0, O = 0;
    const vtds = list.map(([name, runs, n, circle]) => {
      const [d, r, o] = n;
      D += d; R += r; O += o;
      let pts;
      if (circle) { // no block's center inside: one circle the size of the precinct, at its center
        const p = P([circle[0] / 1e4, circle[1] / 1e4]);
        pts = new Float32Array([p.x, p.y, circle[2] * 10 * blocks.upm, 1]);
      } else {
        let len = 0;
        for (let i = 1; i < runs.length; i += 2) len += runs[i];
        pts = new Float32Array(len * 4);
        let at = 0, j = 0;
        for (let i = 0; i < runs.length; i += 2) {
          at += runs[i];
          pts.set(all.subarray(at * 4, (at + runs[i + 1]) * 4), j); j += runs[i + 1] * 4; at += runs[i + 1];
        }
      }
      let adults = 0;
      for (let i = 3; i < pts.length; i += 4) adults += pts[i];
      return { d, r, o, n, adults, pts, name };
    });
    out.set(fips, { vtds, D, R, O, adults: vtds.reduce((s, v) => s + v.adults, 0) });
  }
  return { byFips: out, hot: blocks.hot, meta: data.meta, races: data.races, land: null };
}

// Where the 2020 Census counted anyone, from data/landmask.bin.gz (scripts/build_landmask.py), so that dots stay off lakes,
// bays, airports and the like: { bits (one per cell, row by row), w, h, sx, ox, sy, oy }, where a map point (x, y) is in
// grid cell (ox + x * sx, oy + y * sy). Dots are placed without it (null) if it doesn't load.
async function loadLand(P, url) {
  try {
    const gz = await getBytes(url);
    const zipped = gz[0] === 0x1f && gz[1] === 0x8b;
    const b = zipped ? new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : gz;
    const n = new DataView(b.buffer, b.byteOffset).getUint32(0, true);
    const { w, h, a, b: e } = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n)));
    const bits = new Uint8Array(Math.ceil(w * h / 8));
    let p = 4 + n, cell = 0;
    for (let y = 0; y < h; y++) { // each row: run lengths in cells, empty first, then lived on, taking turns
      const end = (y + 1) * w;
      for (let on = false; cell < end; on = !on) {
        let run = 0, shift = 0, c;
        do { c = b[p++]; run += (c & 127) * 2 ** shift; shift += 7; } while (c > 127);
        if (on) for (let i = cell; i < cell + run; i++) bits[i >> 3] |= 1 << (i & 7);
        cell += run;
      }
    }
    const pa = P([a[0], a[1]]), pe = P([e[0], e[1]]);
    const sx = (e[2] - a[2]) / (pe.x - pa.x), sy = (e[3] - a[3]) / (pe.y - pa.y);
    return { bits, w, h, sx, ox: a[2] - pa.x * sx, sy, oy: a[3] - pa.y * sy };
  } catch (err) { console.error('The land grid did not load; dots may land on empty land', err); return null; }
}

// The places for one county's dots (dots-worker.js `units`): each census block with the votes it is expected to hold.
// Each party's county total (dem, rep, other: the race being shown) is shared among the VTDs in proportion to that party's
// 2024 Senate votes there, then among each VTD's blocks by adults. A party with no 2024 votes in the county is shared by
// all 2024 votes instead.
// With counted (a race's place in a year's races, loadPrecinctYear), each precinct's own counted votes are used instead.
export function precinctUnits(county, votes, counted = -1) {
  const { vtds } = county, n = vtds.reduce((s, v) => s + v.pts.length / 4, 0);
  const units = new Float32Array(n * 6);
  const est = counted >= 0 ? countedVotes(county, votes, counted) : precinctVotes(county, votes);
  let j = 0;
  vtds.forEach((v, k) => {
    const { d, r, o } = est[k];
    for (let i = 0; i < v.pts.length; i += 4) {
      const s = v.adults > 0 ? v.pts[i + 3] / v.adults : 0;
      units.set([v.pts[i], v.pts[i + 1], v.pts[i + 2], d * s, r * s, o * s], j); j += 6;
    }
  });
  return units;
}

// Each precinct's counted votes in race k of its year's file: { d, r, o }. Precincts with none in that race (a district with
// one candidate, which the Council leaves out) share whatever the county's result has beyond the counted votes, by the year's
// base race there, so those voters still have somewhere to go.
export function countedVotes(county, votes, k) {
  const got = county.vtds.map(v => ({ d: v.n[3 * k], r: v.n[3 * k + 1], o: v.n[3 * k + 2] }));
  const empty = county.vtds.filter((v, i) => !(got[i].d + got[i].r + got[i].o));
  if (!empty.length || !votes) return got;
  const sum = p => got.reduce((s, g) => s + g[p], 0);
  const left = { dem: Math.max(0, votes.dem - sum('d')), rep: Math.max(0, votes.rep - sum('r')), other: Math.max(0, votes.other - sum('o')) };
  const base = { vtds: empty, D: 0, R: 0, O: 0 };
  for (const v of empty) { base.D += v.d; base.R += v.r; base.O += v.o; }
  if (!(base.D + base.R + base.O) || !(left.dem + left.rep + left.other)) return got;
  const fill = precinctVotes(base, left);
  let j = 0;
  return got.map(g => g.d + g.r + g.o ? g : fill[j++]);
}

// Each precinct's expected votes in a race known only by county: { d, r, o }, adding up to the county's result.
export function precinctVotes({ vtds, D, R, O }, { dem, rep, other }) {
  const T = D + R + O;
  // this VTD's share of a party's county votes: its share of that party's 2024 votes (or of all 2024 votes)
  const share = (v, own, countyOwn) => countyOwn > 0 ? own / countyOwn : (v.d + v.r + v.o) / T;
  return vtds.map(v => ({ d: dem * share(v, v.d, D), r: rep * share(v, v.r, R), o: other * share(v, v.o, O) }));
}

// The dot shader writes its color straight to the screen, with no conversion from three.js's linear working colors back to sRGB,
// so it takes the hex's own sRGB values. (new THREE.Color(h).r etc. are linear: they drew the blue as #2634ff and the red as #ff0b0b,
// the red about twice as bright, and neither matched the legend.)
const glslColor = h => { const c = new THREE.Color(h).getRGB({}, THREE.SRGBColorSpace); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };

// uniforms (all sizes in device pixels):
//   uP       rise progress, same timing as the main map's columns (0 = flat)
//   uReveal  share of dots shown (0..1), in a fixed random order, to let the dots appear gradually
//   uMinSize smallest dot size; uFocus, uFocusSize: index of one county (in the order given to place()) whose dots get
//            a different smallest size, -1 for none; uWorld: dot diameter in map units, so dots grow as the camera comes close
//   uViewH   drawing buffer height, to turn uWorld into pixels
export function createDots({ depthTest = true } = {}) {
  const uniforms = {
    uP: { value: 0 }, uReveal: { value: 1 }, uMinSize: { value: 1 }, uWorld: { value: 0.012 }, uViewH: { value: 800 },
    uCounties: { value: null }, uFocus: { value: -1 }, uFocusSize: { value: 1 },
  };
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, depthTest, depthWrite: depthTest,
    vertexShader: `precision highp float; precision highp int; precision highp sampler2D;
      uniform mat4 modelViewMatrix, projectionMatrix;
      uniform float uP, uReveal, uMinSize, uWorld, uViewH, uFocus, uFocusSize;
      uniform sampler2D uCounties; // per county: center x, center y, map units per step, rise delay
      in ivec4 position;           // from dots-worker.js: x, y steps from the county center, height * 64, party * 256 + county
      out vec3 vColor; out float vSize;
      float ease(float t) { return t < .5 ? 4. * t * t * t : 1. - pow(-2. * t + 2., 3.) / 2.; }
      void main() {
        uint h = uint(gl_VertexID) * 2654435761u; h ^= h >> 16; h *= 2246822519u; h ^= h >> 13;
        if (float(h & 16777215u) / 16777216. >= uReveal) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.; return; }
        float party = float(position.w >> 8);
        int cix = position.w & 255;
        float ci = float(cix);
        vec4 C = texelFetch(uCounties, ivec2(cix, 0), 0);
        vec3 q = vec3(position.xyz);
        float k = ease(clamp((uP - 0.3 - C.w) / 0.45, 0., 1.));
        vec4 mv = modelViewMatrix * vec4(C.x + q.x * C.z, C.y + q.y * C.z, 0.2 + q.z / 64. * k, 1.);
        gl_Position = projectionMatrix * mv;
        vSize = max(abs(ci - uFocus) < .5 ? uFocusSize : uMinSize, uWorld * projectionMatrix[1][1] * uViewH * 0.5 / max(-mv.z, 1e-3));
        gl_PointSize = vSize;
        vColor = party < .5 ? ${glslColor(DOT_C.dem)} : party < 1.5 ? ${glslColor(DOT_C.rep)} : ${glslColor(DOT_C.other)};
      }`,
    fragmentShader: `precision highp float;
      in vec3 vColor; in float vSize; out vec4 outColor;
      void main() {
        vec2 d = gl_PointCoord - .5;
        if (vSize > 2.5 && dot(d, d) > .25) discard; // round dots once they are big enough to see a shape
        outColor = vec4(vColor, 1.);
      }`,
  });
  // The dots are all in one buffer, sorted into layers and each layer into tiles row by row. Each stretch of them to draw gets its own
  // THREE.Points, sharing that buffer: the tiles on screen in one row sit next to each other in it, so there's at most one stretch a
  // row in each layer drawn.
  const group = new THREE.Group(), stretches = [];
  // a fixed sphere: otherwise three.js would read all the dots to work one out, and the buffer is gone once it's on the graphics card
  const WHOLE_MAP = new THREE.Sphere(new THREE.Vector3(), 1e5);
  let attr = null, tiles = null;
  const stretch = i => {
    if (!stretches[i]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', attr); g.boundingSphere = WHOLE_MAP;
      const s = new THREE.Points(g, material);
      s.frustumCulled = false; s.visible = false;
      stretches[i] = s; group.add(s);
    }
    return stretches[i];
  };
  function clear() {
    for (const s of stretches) { s.geometry.dispose(); group.remove(s); } // (disposing them also frees the shared buffer)
    stretches.length = 0; attr = tiles = null;
  }
  // (import.meta.resolve goes through the page's import map, so the worker gets the same version stamp as the scripts: scripts/stamp.mjs)
  const worker = new Worker(import.meta.resolve('./dots-worker.js'));
  let job = 0, done = null;
  worker.onmessage = ({ data: { buf, table, counts, job: j, tiles: t } }) => {
    if (j !== job) return; // a newer request came in while this one was being placed
    clear();
    // read as integers (ivec4): Direct3D, behind WebGL on Windows, can't turn 16-bit integers into floats itself, and
    // converting ten million dots on the CPU every frame is far too slow
    attr = new THREE.Int16BufferAttribute(buf, 4);
    attr.gpuType = THREE.IntType;
    attr.onUpload(function () { this.array = null; }); // the graphics card has them now; no need for a second copy here
    tiles = t;
    uniforms.uCounties.value?.dispose();
    const tex = new THREE.DataTexture(table, table.length / 4, 1, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    uniforms.uCounties.value = tex;
    done({ n: counts[0] + counts[1] + counts[2], counts });
  };
  // Before drawing: choose the tiles this camera can see, assuming the dots lie flat on the ground (map group rotated -90 degrees
  // about x, so map y is world -z). Looks a little past the screen's edges, since a dot's middle can be off screen and part of it on.
  // Then choose how many layers: a level is used only if its cells are at most half a pixel across at the nearest ground on screen, so
  // close up every dot is drawn. So is every dot while some are enlarged or still appearing, since then more of them can be seen.
  const corner = new THREE.Vector3(), forward = new THREE.Vector3(), MARGIN = 1.1;
  function showVisible(camera) {
    if (!tiles) return;
    const { n, x0: gx, y0: gy, size, sides, starts } = tiles;
    camera.updateMatrixWorld();
    forward.setFromMatrixColumn(camera.matrixWorld, 2).negate();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, all = false, nearest = Infinity;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      corner.set(sx * MARGIN, sy * MARGIN, 0.5).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld);
      const o = camera.position, dy = corner.y - o.y;
      if (dy >= 0) { all = true; break; } // this ray never reaches the ground
      const k = -o.y / dy, x = o.x + (corner.x - o.x) * k, y = -(o.z + (corner.z - o.z) * k);
      nearest = Math.min(nearest, (corner.x - o.x) * k * forward.x + (corner.y - o.y) * k * forward.y + (corner.z - o.z) * k * forward.z);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const tile = v => Math.floor(v / size);
    const c0 = all ? 0 : Math.max(0, tile(x0 - gx)), c1 = all ? n - 1 : Math.min(n - 1, tile(x1 - gx));
    const r0 = all ? 0 : Math.max(0, tile(y0 - gy)), r1 = all ? n - 1 : Math.min(n - 1, tile(y1 - gy));
    let layers = sides.length + 1; // all of them
    if (!all && uniforms.uFocus.value < 0 && uniforms.uReveal.value >= 1) {
      const pixel = nearest * 2 / (camera.projectionMatrix.elements[5] * uniforms.uViewH.value); // map units across one pixel there
      const fits = sides.findIndex(s => size / s <= pixel / 2);
      if (fits >= 0) layers = fits + 1;
    }
    let used = 0, first = 0, end = -1;
    const flush = () => {
      if (end > first) { const s = stretch(used++); s.geometry.setDrawRange(first, end - first); s.visible = true; }
    };
    const w = n * n + 1;
    if (c0 <= c1) for (let l = 0; l < layers; l++) for (let r = r0; r <= r1; r++) {
      const a = starts[l * w + r * n + c0], b = starts[l * w + r * n + c1 + 1];
      if (a === b) continue;
      if (a === end) { end = b; continue; } // right after the last stretch, as when all of each row is on screen
      flush(); first = a; end = b;
    }
    flush();
    for (let i = used; i < stretches.length; i++) stretches[i].visible = false;
  }
  // land: from loadPrecincts, once, before place(): where dots placed by `units` may land
  const setLand = land => { if (land) worker.postMessage({ land }, [land.bits.buffer]); };
  // counties: [{ tris, w (optional triangle weights) or units (places, from precinctUnits), dem, rep, other, target (raised
  // height, map units), delay (rise delay, 0..0.25) }]
  function place(counties, { per = 1, seed = 1 } = {}) {
    return new Promise(resolve => {
      done = resolve;
      worker.postMessage({ per, seed, job: ++job,
        counties: counties.map(({ tris, w, units, dem, rep, other, target = 0, delay = 0 }) => ({ tris, w, units, dem, rep, other, target, delay })) });
    });
  }
  return { group, uniforms, place, setLand, showVisible, clear };
}
