// TraceBrush - fragment shaders.
//
// The canvas is three float textures that every shader agrees on:
//
//   dry  (rgb = K absorption, a = S scattering)   pigment fixed to the paper
//   wet  (rgb = K absorption, a = S scattering)   pigment that can still move
//   aux  (r = water, g = oil, b = lock, a = simulation bookkeeping)
//
// K and S are Kubelka-Munk quantities already multiplied by layer thickness,
// so mixing two paints is plain addition and "more paint" is a bigger number.
// Transparent media (watercolour, ink) are nearly all K; opaque media (oil,
// gouache, pastel) carry a large S. Water makes wet pigment flow and dry by
// itself; oil keeps it workable until the canvas is dried by hand. Lock marks
// dried paint that water can no longer lift (ink, dried oil).
(function () {
  'use strict';
  const HP = (window.HP = window.HP || {});

  const OUT3 = `
layout(location = 0) out vec4 oDry;
layout(location = 1) out vec4 oWet;
layout(location = 2) out vec4 oAux;
`;

  // Copy a block of the three layers, optionally shifted (used for the
  // pre-dab copy and for saving / restoring undo tiles).
  const copy = `
uniform sampler2D uDry, uWet, uAux;
uniform ivec2 uOff;
${OUT3}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) + uOff;
  p = clamp(p, ivec2(0), textureSize(uDry, 0) - 1);
  oDry = texelFetch(uDry, p, 0);
  oWet = texelFetch(uWet, p, 0);
  oAux = texelFetch(uAux, p, 0);
}`;

  // Stacks the three layers of a saved undo tile on top of each other in
  // one plain texture, so a batch of tiles can be read back in one go.
  const pack = `
uniform sampler2D uDry, uWet, uAux;
uniform int uBase, uTile;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int j = p.y - uBase;
  int k = j / uTile;
  ivec2 q = ivec2(p.x, j - k * uTile);
  o = k == 0 ? texelFetch(uDry, q, 0) : k == 1 ? texelFetch(uWet, q, 0) : texelFetch(uAux, q, 0);
}`;

  // One brush dab. Reads the pre-dab copy, writes the live layers.
  const dab = `
uniform sampler2D uDry, uWet, uAux, uPaper, uBrush, uBrushFluid;
uniform vec2 uCenter, uDir;
uniform float uRadius, uAspect, uHard, uSeed;
uniform float uRate, uVehicle, uLift, uErase, uPerm;
uniform vec3 uFluid;    // water target, water tip hardness, oil target
uniform vec4 uBristle;  // hairs across, how much they show, dryness, paper influence
uniform vec4 uTip;      // outline (2 round .. 6 square), hair width, clumping, ragged rim
uniform vec4 uHair;     // contact length along the stroke, wander, travel, pointedness
uniform vec4 uGrain;    // amount, cover, softness, minimum fill
uniform float uBuild;   // how much pigment already lodged helps more to hold
${OUT3}

float hash1(float n) { return fract(sin(n * 127.1 + 1.7) * 43758.5453); }
float noise1(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash1(i), hash1(i + 1.0), f);
}

// Four random numbers for one hair.
vec4 hash4(ivec2 c) {
  uvec2 u = uvec2(c + 32768);
  uint n = (u.x * 1597334677u) ^ (u.y * 3812015801u) ^ floatBitsToUint(uSeed);
  n = (n ^ (n >> 15)) * 2246822519u;
  n = (n ^ (n >> 13)) * 3266489917u;
  n ^= n >> 16;
  uvec4 k = n * uvec4(1u, 2654435761u, 2246822519u, 3266489917u);
  k ^= k >> 15;
  return vec4(k >> 8) * (1.0 / 16777216.0);
}

// Distance from the middle of the tip, 1 at its rim.
float outline(vec2 q) {
  if (uTip.x < 2.01) return length(q);
  vec2 a = pow(abs(q), vec2(uTip.x));
  return pow(a.x + a.y, 1.0 / uTip.x);
}

// The tip is a bundle of separate hairs, each fixed at its own place on the
// brush. A hair touches the paper along a short line in the direction of
// travel, so successive dabs join its marks into one track. Where the tip is
// deep along the stroke many tracks overlap into solid paint; towards the
// sides there are fewer, and single hairs show.
//
// Every hair has its own length and load. The ones with least drop out
// first as the brush runs dry or is pressed lightly, hairs that lie together
// drop out together, and all of them drift a little as the stroke goes on.
//
// Returns how firmly this pixel is touched, and which hair touched it.
float hairs(vec2 q, float paperHeight, out vec2 at) {
  float n = uBristle.x * 0.5;
  vec2 scale = vec2(n * uAspect / uHair.x, n);   // brush -> hair cells
  vec2 h = q * scale;
  ivec2 base = ivec2(floor(h));
  float best = 0.0;
  at = q;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 cell = base + ivec2(i, j);
      vec4 r = hash4(cell);
      vec2 pos = vec2(cell) + 0.5 + (r.xy - 0.5) * vec2(0.8, 0.7);
      pos.y += sin(uHair.z * (1.0 + 2.0 * r.z) + r.w * 6.2832) * 0.3 * uHair.y;
      vec2 root = pos / scale;
      float rd = outline(root);
      // The rim is uneven: towards it the hairs thin out to a few strays.
      float there = step(r.z, pow(clamp((1.0 - rd) / max(uTip.w, 0.001), 0.0, 1.0), 2.5));
      // Hairs side by side hold together, in bundles large and small.
      float clump = 0.6 * noise1(root.y * 2.3 + uSeed) + 0.4 * noise1(root.y * n * 0.45 + uSeed * 1.7);
      clump = clamp((clump - 0.5) * 1.9 + 0.5, 0.0, 1.0);
      float v = mix(r.w, clump, uTip.z)
        + 0.15 * sin(uHair.z * (0.7 + r.x) + r.y * 40.0)
        + uHair.w * (0.5 - rd);
      float touch = smoothstep(uBristle.z - 0.12, uBristle.z + 0.12, mix(v, paperHeight, uBristle.w));
      vec2 dl = h - pos;
      float dist = length(vec2(dl.x * 1.4, dl.y / uTip.y));
      float w = (1.0 - smoothstep(0.7, 1.0, dist)) * there * touch * (0.6 + 0.4 * r.x);
      if (w > best) {
        best = w;
        at = root;
      }
    }
  }
  return best;
}

void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 D = texelFetch(uDry, ip, 0);
  vec4 W = texelFetch(uWet, ip, 0);
  vec4 A = texelFetch(uAux, ip, 0);

  // Brush-local coordinates: x runs along the stroke, y across it.
  vec2 rel = gl_FragCoord.xy - uCenter;
  vec2 q = vec2(dot(rel, uDir) / uAspect, dot(rel, vec2(-uDir.y, uDir.x))) / uRadius;
  float d = outline(q);

  if (d < 1.0) {
    A.a = max(A.a, 0.0);   // touched: no longer idle for the simulation
    vec2 paper = texelFetch(uPaper, ip, 0).rg;   // height, fine tooth
    float c = 1.0 - smoothstep(uHard, 1.0, d);

    // A full brush floods the gaps between its hairs; the drier it is, the
    // more the separate hairs show. Hairs finer than a pixel merge.
    float hair = 1.0;
    float rate = uRate;
    vec2 at = q;
    if (uBristle.y > 0.0) {
      float show = uBristle.y * smoothstep(0.45, 1.1, uRadius / (uBristle.x * 0.5));
      vec2 root;
      // The paint between the hairs stops where the hairs thin out.
      float body = clamp((1.0 - d) / max(uTip.w * 0.6, 0.001), 0.0, 1.0);
      hair = mix(body, hairs(q, paper.r, root), show);
      at = mix(q, root, show);
      c *= hair;
      // A stray hair at the rim passes a spot only once or twice, and leaves
      // its paint there in one go rather than as a faint film.
      rate = min(0.98, uRate * (1.0 + 2.5 * show * smoothstep(1.0 - uTip.w, 1.0, d)));
    }

    // Each hair carries the paint from its own place on the brush.
    vec2 buv = at * 0.5 + 0.5;
    vec4 B = texture(uBrush, buv);

    // Stick media only catch on the raised tooth of the paper: firm pressure
    // reaches further down into it, and towards the edge of the stick only
    // the highest points are touched. Coverage is therefore a pattern of
    // covered and bare paper, not a thinner film.
    //
    // The pits the stick does not reach still take a little dust each time
    // it passes, and pigment already lodged in a pit holds more. So one pass
    // leaves the grain of the paper, and going over a place again and again
    // fills it in the end - slowly at first, then faster.
    if (uGrain.x > 0.0) {
      float th = 1.0 - uGrain.y * c;
      float g = smoothstep(th - uGrain.z, th + uGrain.z, paper.g);
      float held = clamp((D.a + W.a) / max(B.a, 1e-4), 0.0, 1.0);
      c = mix(c, max(g, c * (uGrain.w + uBuild * held)), uGrain.x);
    }

    if (uErase > 0.0) {
      float k = 1.0 - c * uRate;
      D *= k;
      W *= k;
      A.b *= k;
    } else {
      // A wet or working brush loosens dry paint that is not locked.
      vec4 lifted = D * (uLift * c * (1.0 - clamp(A.b, 0.0, 1.0)));
      D -= lifted;
      W += lifted;

      // Paint with its own vehicle always lands wet. A dry stick lands dry
      // unless the surface is already wet, in which case it dissolves.
      float wetHere = clamp((A.r + A.g) * 3.0, 0.0, 1.0);
      float toWet = max(uVehicle, wetHere);
      float a = c * rate;
      W = mix(W, B, a * toWet);
      D = mix(D, B, a * (1.0 - toWet));

      if (uFluid.x > 0.0) {
        A.r = max(A.r, uFluid.x * hair * (1.0 - smoothstep(uFluid.y, 1.0, d)));
      }
      // Oil comes from the brush's own paint, or with oil paint it picked up.
      A.g = max(A.g, max(uFluid.z * c, texture(uBrushFluid, buv).g * a));
      A.b = max(A.b, uPerm * c);
    }
  }

  oDry = D;
  oWet = W;
  oAux = A;
}`;

  // The paint held on the brush, as a small texture laid over the footprint.
  // It picks up wet paint it travels through and is topped up from the
  // reservoir, which is what makes colours smear and streak.
  const brush = `
uniform sampler2D uBrush, uBrushFluid, uWet, uAux;
uniform vec2 uCenter, uDir, uDocSize;
uniform float uRadius, uAspect, uRes, uPickup, uPickSens, uRefill, uOil;
uniform vec4 uPaint;
layout(location = 0) out vec4 oPaint;
layout(location = 1) out vec4 oFluid;
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 B = texelFetch(uBrush, ip, 0);
  vec4 F = texelFetch(uBrushFluid, ip, 0);
  vec2 q = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec2 p = uCenter + (uDir * (q.x * uAspect) + vec2(-uDir.y, uDir.x) * q.y) * uRadius;
  vec2 uv = p / uDocSize;
  float inside = step(length(q), 1.0)
    * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec4 C = texture(uWet, uv);
  float amount = C.a + dot(C.rgb, vec3(1.0 / 3.0));
  float take = uPickup * inside * clamp(amount * uPickSens, 0.0, 1.0);
  B = mix(mix(B, C, take), uPaint, uRefill);
  // Oil travels with the paint it is in.
  F.g = mix(mix(F.g, texture(uAux, uv).g, take), uOil, uRefill);
  oPaint = max(B, 0.0);
  oFluid = F;
}`;

  // Kubelka-Munk reflectance of a paint layer lying on a ground of
  // reflectance Rg.
  const KM = `
vec3 km(vec4 layer, vec3 Rg) {
  // The floor only avoids dividing by zero. It has to be far below the
  // reflectance of black paint, or every layer would lighten black a little.
  float S = max(layer.a, 1e-7);
  vec3 K = max(layer.rgb, 0.0);
  vec3 a = 1.0 + K / S;
  vec3 b = sqrt(max(a * a - 1.0, 1e-9));
  vec3 x = b * S;
  vec3 e = exp(-2.0 * x);
  vec3 big = b * (1.0 + e) / max(1.0 - e, 1e-6);
  vec3 small = (1.0 + x * x / 3.0) / S;
  vec3 bc = mix(big, small, step(x, vec3(0.01)));   // b * coth(b * S)
  return (1.0 - Rg * (a - bc)) / (a - Rg + bc);
}
`;

  // Adds paint that has just dried to the dry layer under it. The dry layer
  // is a single mix. Mixing is right when thin paint dries on paper or on
  // other thin paint, but over thick opaque paint it is not: a dark glaze
  // filters all the light the paint below sends back, and a light coat hides
  // it, both far more than stirring the same pigment in would. There the dry
  // layer is given the absorption that makes it look, on paper, exactly like
  // the new paint lying over the old. That is also how the coat looked while
  // wet, so nothing changes colour as it dries.
  //   D      the dry layer as it was
  //   under  the same after an opaque coat has hidden its share of it
  //   lo/hi  range, as factors of the plain mix, to look for the answer in
  const SETTLE = steps => `
uniform vec3 uPaperColor;
${KM}
vec4 settle(vec4 D, vec4 under, vec4 moved, float lo, float hi) {
  vec4 mixed = under + moved;
  // Thick: it scatters a lot, or (black paint) absorbs nearly everything.
  float w = max(smoothstep(0.3, 2.0, D.a), smoothstep(2.0, 6.0, min(D.r, min(D.g, D.b))));
  if (w < 0.001 || dot(moved, vec4(1.0)) < 1e-7) return mixed;
  vec3 want = km(moved, km(D, uPaperColor));
  vec3 a = mixed.rgb * lo + 1e-6 * mixed.a;
  vec3 b = mixed.rgb * hi + 0.01 * mixed.a;
  for (int i = 0; i < ${steps}; i++) {
    vec3 mid = sqrt(a * b);
    vec3 dark = step(km(vec4(mid, mixed.a), uPaperColor), want);
    b = mix(b, mid, dark);
    a = mix(mid, a, dark);
  }
  return vec4(mix(mixed.rgb, sqrt(a * b), w), mixed.a);
}
`;

  // One time step of everything that moves by itself: water spreading and
  // evaporating, pigment drifting with it, and wet pigment settling to dry.
  const sim = `
uniform sampler2D uDry, uWet, uAux, uPaper;
uniform float uEvap, uEdge, uKd, uKa, uKw, uSpill, uDepBase, uDepDry, uGran, uHide, uTick, uClock;
${OUT3}
${SETTLE(10)}

// Even a little oil binds the paint: it neither flows nor dries by itself.
float oiled(vec4 a) {
  return clamp(a.g * 4.0, 0.0, 1.0);
}

float mobility(vec4 a) {
  return smoothstep(0.03, 0.35, a.r) * (1.0 - oiled(a));
}

vec4 hash4(vec2 p) {
  vec4 p4 = fract(p.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

// How readily water creeps between a wet cell and a dry one: patchy, a few
// pixels across. Both cells of a pair get the same answer, so no water is
// made or lost.
float creep(ivec2 a, ivec2 b) {
  vec2 s = vec2((a + b) / 6);
  return 0.25 + 1.5 * fract(sin(dot(s, vec2(12.9898, 78.233))) * 43758.5453);
}

// The layers are half-floats, and each step moves amounts smaller than one
// half-float increment. Left to the GPU these would be rounded the same way
// every step (some drivers truncate), slowly losing pigment. Rounding to the
// half-float grid here, up or down at random in proportion, keeps the totals
// right on average whatever the driver does.
vec4 store(vec4 v, vec4 r) {
  v = max(v, 0.0);
  vec4 inc = exp2(floor(log2(max(v, vec4(6.2e-5)))) - 10.0);
  return floor(v / inc + r) * inc;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 hi = textureSize(uWet, 0) - 1;
  const ivec2 OFF[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));

  vec4 W = texelFetch(uWet, p, 0);
  vec4 A = texelFetch(uAux, p, 0);
  ivec2 np[4];
  vec4 An[4];
  float wettest = 0.0;
  for (int k = 0; k < 4; k++) {
    np[k] = clamp(p + OFF[k], ivec2(0), hi);
    An[k] = texelFetch(uAux, np[k], 0);
    wettest = max(wettest, An[k].r);
  }

  // Most of an active tile is dry paper or resting oil paint, where nothing
  // can happen this step. Writing pixels is by far the expensive part, so
  // those are left alone entirely. That is only safe once both copies of the
  // layers hold the same values, which takes two steps: on the first idle
  // step the pixel is stamped with the step number (negative, in A.a, which
  // is otherwise only used while paint settles), on the next the stamp is
  // copied across, and from then on the pixel is skipped.
  float oil = oiled(A);
  bool empty = dot(W, vec4(1.0)) <= 1e-6;
  if (A.r <= 0.0 && wettest <= 0.5 && (empty || oil >= 1.0)) {
    float stamp = A.a < -0.5 ? A.a : -(uClock + 1.0);
    if (mod(uClock + 1.0 + stamp + 1024.0, 1024.0) >= 2.0) discard;
    oDry = texelFetch(uDry, p, 0);
    oWet = W;
    oAux = vec4(A.rgb, stamp);
    return;
  }

  vec4 D = texelFetch(uDry, p, 0);
  float paper = texelFetch(uPaper, p, 0).r;
  float wi = A.r;
  float mi = mobility(A);
  vec4 dW = vec4(0.0);
  float dw = 0.0;
  float around = 0.0;
  for (int k = 0; k < 4; k++) {
    float wj = An[k].r;
    float mj = mobility(An[k]);
    around += mj;
    // Pigment only crosses between two cells that are both wet, which is
    // what keeps a stroke on dry paper crisp and lets wet-in-wet feather.
    float mij = min(mi, mj);
    if (mij > 0.0) {
      vec4 Wn = texelFetch(uWet, np[k], 0);
      dW += uKd * mij * (Wn - W);
      // Water runs from wetter to drier cells and carries pigment with it.
      // It stops where the paper is dry, so pigment collects at the rim.
      float f = clamp(uKa * (wi - wj) * mij, -0.2, 0.2);
      dW += f > 0.0 ? -f * W : -f * Wn;
      dw += uKw * mij * (wj - wi);
    }
    // A really wet cell creeps a little onto dry paper, unevenly.
    float c = uSpill * creep(p, np[k]);
    dw += c * (max(wj - 0.5, 0.0) * (1.0 - clamp(wi * 4.0, 0.0, 1.0))
             - max(wi - 0.5, 0.0) * (1.0 - clamp(wj * 4.0, 0.0, 1.0)));
  }

  // Water evaporates faster at the rim of a wet area. The water that flows
  // out to replace it is what carries pigment there and leaves the dark
  // outline of a dried wash.
  float rim = mi * (1.0 - 0.25 * around);
  W = max(W + dW, 0.0);
  float w = max(wi + dw - uEvap * (1.0 + uEdge * rim), 0.0);

  // Settling: slow while there is water, complete once it has gone. Oil
  // holds pigment in the wet layer. Valleys in the paper collect more.
  float dryness = 1.0 - smoothstep(0.0, 0.25, w);
  float rate = (uDepBase + uDepDry * dryness) * (1.0 - oil);
  rate = clamp(rate * (1.0 + uGran * (1.0 - 2.0 * paper)), 0.0, 1.0);
  vec4 moved = W * rate;
  W -= moved;

  // Opaque paint that dries on top hides what was there before. The part of
  // the dry layer that came from this same coat (tracked in A.a as the
  // amount settled so far) must not be hidden by the rest of the coat.
  float settled = max(A.a, 0.0);
  vec4 own = moved.a > 1e-6 ? min(moved * (settled / moved.a), D) : vec4(0.0);
  // Each step moves only a little, so the answer is close to the plain mix.
  D = settle(D, (D - own) * exp(-uHide * moved.a) + own, moved, 0.5, 2.0);
  settled = W.a > 1e-4 ? settled + moved.a : 0.0;

  vec2 seed = gl_FragCoord.xy + uTick * vec2(17.13, 31.71);
  vec4 fluid = store(vec4(w, settled, 0.0, 0.0), hash4(seed + 47.3));
  oDry = store(D, hash4(seed));
  oWet = store(W, hash4(seed + 91.7));
  oAux = vec4(fluid.r, A.g, A.b, fluid.g);
}`;

  // Dry everything now.
  const dry = `
uniform sampler2D uDry, uWet, uAux;
uniform float uHide;
${OUT3}
${SETTLE(22)}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 D = texelFetch(uDry, p, 0);
  vec4 W = texelFetch(uWet, p, 0);
  vec4 A = texelFetch(uAux, p, 0);
  vec4 own = W.a > 1e-6 ? min(W * (max(A.a, 0.0) / W.a), D) : vec4(0.0);
  oDry = settle(D, (D - own) * exp(-uHide * W.a) + own, W, 1e-4, 1e4);
  oWet = vec4(0.0);
  oAux = vec4(0.0, 0.0, max(A.b, step(0.02, A.g)), 0.0);
}`;

  // Paper height field, generated once.
  const paper = `
uniform float uSeed;
out vec4 o;
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 p = gl_FragCoord.xy + uSeed;
  // Height: what the light and settling pigment see.
  float h = 0.26 * vnoise(p / 2.9)
          + 0.34 * vnoise(p / 6.1 + 17.0)
          + 0.25 * vnoise(p / 13.0 + 41.0)
          + 0.15 * vnoise(p / 31.0 + 7.0);
  // Tooth: the finer grain a dry stick catches on.
  float t = 0.42 * vnoise(p / 1.6 + 3.0)
          + 0.34 * vnoise(p / 3.7 + 29.0)
          + 0.24 * vnoise(p / 9.0 + 53.0);
  o = vec4(smoothstep(0.22, 0.78, h), smoothstep(0.26, 0.74, t), 0.0, 1.0);
}`;

  // Turn the layers into a picture: Kubelka-Munk reflectance of the dry
  // layer over paper, then the wet layer over that, lit from the upper left
  // so paper tooth and paint body show.
  const display = `
uniform sampler2D uDry, uWet, uAux, uPaper, uRef;
uniform vec2 uDocSize, uScreen, uPan;
uniform float uZoom, uFlip, uRelief, uBody;
uniform vec3 uPaperColor, uBackdrop;
uniform vec2 uRefShow;   // reference image: how strongly it shows behind the paint, and in front
out vec4 o;

${KM}
float relief(float paper, float s) {
  return paper * uRelief + (1.0 - exp(-0.3 * s)) * uBody;
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Linear-light colour of the painting at a canvas position.
vec3 shade(vec2 doc) {
  vec2 px = 1.0 / uDocSize;
  vec2 uv = clamp(doc, vec2(0.5), uDocSize - 0.5) * px;

  vec4 D = texture(uDry, uv);
  vec4 W = texture(uWet, uv);
  vec4 A = texture(uAux, uv);
  float water = clamp(A.r, 0.0, 1.0);
  float oil = clamp(A.g, 0.0, 1.0);

  float h0 = relief(texture(uPaper, uv).r, D.a + W.a);
  vec2 ux = uv + vec2(px.x, 0.0);
  vec2 uy = uv + vec2(0.0, px.y);
  float hx = relief(texture(uPaper, ux).r, texture(uDry, ux).a + texture(uWet, ux).a);
  float hy = relief(texture(uPaper, uy).r, texture(uDry, uy).a + texture(uWet, uy).a);
  vec3 n = normalize(vec3(h0 - hx, h0 - hy, 1.0));
  vec3 L = normalize(vec3(-0.45, -0.6, 0.66));

  vec3 Rg = uPaperColor * (1.0 - 0.06 * water);
  // The reference image is not part of the painting. Behind, it stands in
  // for the paper so the paint lies over it; in front, it covers the paint.
  // Its colour is stored already multiplied by its alpha.
  vec4 ref = uRefShow.x + uRefShow.y > 0.0 ? texture(uRef, uv) : vec4(0.0);
  Rg = Rg * (1.0 - ref.a * uRefShow.x) + ref.rgb * uRefShow.x;
  vec3 R = km(W, km(D, Rg));

  R *= mix(1.0, dot(n, L) / L.z, 0.7);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  R += pow(max(dot(n, H), 0.0), 48.0) * (oil * 0.35 + water * 0.10);
  R = max(R, 0.0);
  return R * (1.0 - ref.a * uRefShow.y) + ref.rgb * uRefShow.y;
}

void main() {
  vec2 s = gl_FragCoord.xy;
  if (uFlip > 0.5) s.y = uScreen.y - s.y;
  vec2 doc = (s - uPan) / uZoom;
  if (doc.x < 0.0 || doc.y < 0.0 || doc.x >= uDocSize.x || doc.y >= uDocSize.y) {
    o = vec4(uBackdrop, 1.0);
    return;
  }

  vec3 R;
  if (uZoom < 0.999) {
    // Zoomed out, one screen pixel covers several canvas pixels. Average
    // the finished colour over that area; a single sample would turn
    // grainy media such as pencil and pastel into harsh noise.
    vec2 q = vec2(0.25) / uZoom;
    R = 0.25 * (shade(doc + vec2(-q.x, -q.y)) + shade(doc + vec2(q.x, -q.y))
              + shade(doc + vec2(-q.x, q.y)) + shade(doc + vec2(q.x, q.y)));
  } else {
    R = shade(doc);
  }

  vec3 c = toSrgb(R) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  o = vec4(c, 1.0);
}`;

  HP.shaders = { copy, pack, dab, brush, sim, dry, paper, display };
})();
