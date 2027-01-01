/*
  Photo effects — a single-photo editor.

  Load one photo, then colour it (original, duotone or tritone with any
  colours), adjust it, and add grain and speckle texture.
  The preview is processed at screen size; Download re-runs the same steps
  on the full-size photo and saves it as a JPG or PNG. Nothing is uploaded:
  the photo stays in the browser.
*/
(function () {
  "use strict";

  var PREVIEW_MAX = 1600;   // longest side of the on-screen preview
  var DRAFT_MAX = 800;      // while a slider is being dragged: a quarter of the work, so the photo keeps up with the finger
  var EXPORT_MAX = 6000;    // longest side of a download

  // Two-colour sets for Duotone: a deep shadow and a lighter tint of the same hue.
  var DUO_PRESETS = [
    ["#1c1204", "#f2a71b"],  // ochre
    ["#070b3a", "#5b84ff"],  // ultramarine
    ["#170838", "#a98bff"],  // violet
    ["#2b0828", "#f07ad8"],  // plum
    ["#0f2405", "#a6d93a"],  // moss
    ["#2a0904", "#ff6a2b"],  // vermilion
    ["#000000", "#ffffff"]   // black and white
  ];
  // Three-colour sets for Tritone: shadow, midtone, highlight.
  var PRESETS = [
    ["#1c1204", "#c27c0e", "#f6e3b4"],  // ochre
    ["#070b3a", "#2f5cf0", "#dfe6ff"],  // ultramarine
    ["#170838", "#7a4cf0", "#ece2ff"],  // violet
    ["#2b0828", "#b4309e", "#fbe0f2"],  // plum
    ["#0f2405", "#5f9a12", "#e6f3c2"],  // moss
    ["#2a0904", "#e2441a", "#fde4d4"],  // vermilion
    ["#000000", "#808080", "#ffffff"]   // black and white
  ];

  var DEFAULTS = {
    mode: "duo",
    dark: DUO_PRESETS[0][0], mid: PRESETS[0][1], light: DUO_PRESETS[0][1],
    amount: 100,
    brightness: 0, contrast: 0, midtones: 0,
    grain: 0, grainSize: 4, speckle: 0,
    misregister: 0, vignette: 0, film: 0, leak: 0, vhs: 0,
    quality: 100,
    format: "jpg"
  };
  var SLIDERS = ["amount", "brightness", "contrast", "midtones", "misregister", "vignette", "film", "leak", "vhs",
                 "grain", "grainSize", "speckle", "quality"];

  var s = JSON.parse(JSON.stringify(DEFAULTS));
  var textureSeed = 1;   // fixed, so textures look the same every time
  var source = null;     // the loaded Image
  var fileBase = "photo";
  var previewBase = null; // source scaled to preview size
  var draftBase = null;   // smaller copy, used only while a slider is being dragged
  var sliding = false;    // a finger or the mouse is dragging a slider
  var touching = false;   // a finger is down on a slider
  var showOriginal = false;

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function hex(h) { h = h.replace("#", ""); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function canvasOf(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  // Phones (iPhone Safari above all) cap how much memory a page may use for images.
  // Past the cap a canvas quietly comes back empty, so large ones are checked by
  // drawing one pixel in the far corner and reading it back.
  function checked(c) {
    var ctx = c.getContext("2d"), x = c.width - 1, y = c.height - 1;
    if (!ctx) throw new Error("no memory for this image size");
    ctx.fillStyle = "#000"; ctx.fillRect(x, y, 1, 1);
    var ok = ctx.getImageData(x, y, 1, 1).data[3] === 255;
    ctx.clearRect(x, y, 1, 1);
    if (!ok) { freeCanvas(c); throw new Error("no memory for this image size"); }
    return c;
  }
  // hands a canvas's memory back straight away, rather than whenever the browser gets round to it
  function freeCanvas(c) { if (c) { c.width = 0; c.height = 0; } }
  function scaled(img, max) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.min(1, max / Math.max(iw, ih));
    var c = checked(canvasOf(iw * k, ih * k)), ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeNoise(seed) {
    var r = mulberry32(seed), perm = new Uint8Array(512), vals = new Float32Array(256), i;
    for (i = 0; i < 256; i++) { perm[i] = i; vals[i] = r(); }
    for (i = 255; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    for (i = 0; i < 256; i++) perm[i + 256] = perm[i];
    function v(x, y) { return vals[perm[(x & 255) + perm[y & 255]]]; }
    function sm(t) { return t * t * (3 - 2 * t); }
    function n2(x, y) {
      var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      var a = v(xi, yi), b = v(xi + 1, yi), c = v(xi, yi + 1), d = v(xi + 1, yi + 1), u = sm(xf), w = sm(yf);
      return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
    }
    return function (x, y, oct) {
      var sum = 0, amp = 0.5, f = 1, norm = 0;
      for (var o = 0; o < (oct || 4); o++) { sum += n2(x * f, y * f) * amp; norm += amp; amp *= 0.5; f *= 2; }
      return sum / norm;
    };
  }

  // ---------- keeping the page responsive ----------
  // The heavy steps hand control back to the browser every 40ms or so, so clicks,
  // taps and slider drags are still answered while a photo is being processed
  // (Chrome's guidance: no single task over 50ms).
  var deadline = 0;
  function startBudget() { deadline = performance.now() + 40; }
  function tick() {   // returns a promise to wait on once the budget is spent, otherwise null
    if (performance.now() < deadline) return null;
    var p = window.scheduler && typeof scheduler.yield === "function" ? scheduler.yield() : new Promise(function (r) { setTimeout(r, 0); });
    return p.then(startBudget);
  }
  // a copy of the settings, so a run in progress isn't changed halfway by a slider
  function snapshot() { var o = {}; for (var k in s) o[k] = s[k]; return o; }

  // ---------- processing ----------
  // Runs every step on `base` (a canvas holding the photo) and returns a new
  // canvas. Sizes are relative to the photo, so preview and download match.
  // `s` is a snapshot of the settings taken when the run started.
  // `freeBase` (downloads only) hands the base's memory back once it's copied.
  async function processImage(base, s, freeBase) {
    startBudget();
    var W = base.width, H = base.height, U = Math.max(W, H) / 2000;   // 1 unit ≈ 1px on a 2000px photo
    var out = checked(canvasOf(W, H)), ctx = out.getContext("2d");
    ctx.drawImage(base, 0, 0);
    if (freeBase) freeCanvas(base);
    var data = ctx.getImageData(0, 0, W, H), px = data.data, i, y, end, wait, row = W * 4;

    // levels from the histogram, so the colours always reach full range
    var hist = new Uint32Array(256), n = px.length / 4;
    for (y = 0; y < H; y++) {
      for (i = y * row, end = i + row; i < end; i += 4) hist[(px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722) | 0]++;
      if ((wait = tick())) await wait;
    }
    var lo = 0, hi = 255, acc = 0;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.005) { lo = i; break; } }
    acc = 0;
    for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.005) { hi = i; break; } }
    if (s.mode === "original") { lo = Math.min(lo, 8); hi = Math.max(hi, 247); }  // keep originals close to as shot

    // one tone curve, as a lookup table: levels → brightness → contrast → midtones
    var bright = s.brightness / 100 * 0.35;
    var con = s.contrast >= 0 ? 1 + s.contrast / 100 * 2 : 1 + s.contrast / 100 * 0.8;
    var gamma = Math.pow(2, -s.midtones / 100 * 1.4);
    var lut = new Float32Array(256), range = Math.max(1, hi - lo);
    for (i = 0; i < 256; i++) {
      var v = (i - lo) / range + bright;
      v = (v - 0.5) * con + 0.5;
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      lut[i] = Math.pow(v, gamma);
    }

    var t = s.mode === "original" ? 0 : s.amount / 100;
    var dk = hex(s.dark), md = hex(s.mid), lt = hex(s.light), tri = s.mode === "tri";
    var tone = s.misregister > 0 && s.mode !== "original" ? new Uint8Array(W * H) : null;   // for misregistration
    for (y = 0; y < H; y++) {
     if ((wait = tick())) await wait;
     for (i = y * row, end = i + row; i < end; i += 4) {
      var r = px[i], g = px[i + 1], b = px[i + 2];
      var l = lut[(r * 0.2126 + g * 0.7152 + b * 0.0722) | 0], cr, cg, cb;
      var or = lut[r], og = lut[g], ob = lut[b];
      if (tri) {
        if (l < 0.5) { var a = l * 2; cr = dk[0] + (md[0] - dk[0]) * a; cg = dk[1] + (md[1] - dk[1]) * a; cb = dk[2] + (md[2] - dk[2]) * a; }
        else { var c = (l - 0.5) * 2; cr = md[0] + (lt[0] - md[0]) * c; cg = md[1] + (lt[1] - md[1]) * c; cb = md[2] + (lt[2] - md[2]) * c; }
      } else {
        cr = dk[0] + (lt[0] - dk[0]) * l; cg = dk[1] + (lt[1] - dk[1]) * l; cb = dk[2] + (lt[2] - dk[2]) * l;
      }
      if (tone) tone[i >> 2] = l * 255 + 0.5;
      px[i]     = or * 255 * (1 - t) + cr * t;
      px[i + 1] = og * 255 * (1 - t) + cg * t;
      px[i + 2] = ob * 255 * (1 - t) + cb * t;
     }
    }
    // misregistration works on the same pixels before they go back, rather than reading a second copy
    if (s.misregister > 0) await misregister(px, W, H, U, s, tone);
    ctx.putImageData(data, 0, 0);
    data = px = tone = null;   // let the browser reclaim the pixel copy straight away
    if (s.film > 0) await film(ctx, W, H, U, s);
    if (s.vignette > 0) await vignette(ctx, W, H, s.mode === "original" ? "#000000" : s.dark, s);
    if (s.leak > 0) await leak(ctx, W, H, s);
    if (s.vhs > 0) await vhs(ctx, W, H, U, s);

    // speckle is printed in the shadow colour (near-black in Original mode)
    if (s.speckle > 0) await speckle(ctx, W, H, U, s.mode === "original" ? "#141414" : s.dark, s);
    if (s.grain > 0) await grain(ctx, W, H, U, s);
    return out;
  }

  // ---------- print effects ----------
  // Misregistration: the red and blue printing plates land slightly out of line
  // with the green, leaving coloured fringes that fade out softly.
  // Each plate slips its own way and is turned a hair, so the offset drifts across
  // the photo. Only the colour is softened: the fringe is the difference between a
  // blurred plate in its new place and the same plate where it belongs, laid over
  // the sharp photo, so detail stays crisp and flat areas keep their colour.
  // `p` is the photo's pixels, changed in place. `tone` is each pixel's shadow-to-
  // highlight value (0 to 255), used (and blurred) in Duotone and Tritone; Original
  // slips the real channels.
  var PLATE_A = { x: 0.78, y: 0.4, turn: 0.3 }, PLATE_B = { x: -0.82, y: -0.22, turn: -0.24 };
  var FRINGE_BLUR = 0.28;   // how far fringes fade, as a share of the slip
  // Blurs a one-channel image in place, two box passes each way (a soft, tent-shaped
  // fade). `r` can be a fraction, so preview and download match. Columns are done in
  // narrow blocks, which keeps the extra memory to a few lines.
  async function blurPlate(src, W, H, r) {
    var whole = Math.floor(r), part = r - whole, size = 2 * r + 1, wait, x, y, c, k;
    var half = src instanceof Float32Array ? 0 : 0.5;   // rounds to the nearest whole number where the image holds only those
    function pass(a, b, n, step, off) {   // one line of n values, `step` apart
      var last = n - 1, sum = 0, j;
      for (j = -whole; j <= whole; j++) sum += a[(j < 0 ? 0 : j > last ? last : j) * step + off];
      for (j = 0; j < n; j++) {
        var lo = j - whole, hi = j + whole + 1, before = a[(lo > 0 ? lo - 1 : 0) * step + off], after = a[(hi < last ? hi : last) * step + off];
        b[j * step + off] = (sum + part * (before + after)) / size;
        sum += after - a[(lo > 0 ? lo : 0) * step + off];
      }
    }
    var one = new Float32Array(W), two = new Float32Array(W);
    for (y = 0; y < H; y++) {
      if ((wait = tick())) await wait;
      for (x = 0, k = y * W; x < W; x++) one[x] = src[k + x];
      pass(one, two, W, 1, 0); pass(two, one, W, 1, 0);
      for (x = 0; x < W; x++) src[k + x] = one[x] + half;
    }
    var N = 16; one = new Float32Array(H * N); two = new Float32Array(H * N);
    for (x = 0; x < W; x += N) {
      if ((wait = tick())) await wait;
      var cols = Math.min(N, W - x);
      for (y = 0; y < H; y++) for (c = 0; c < cols; c++) one[y * N + c] = src[y * W + x + c];
      for (c = 0; c < cols; c++) { pass(one, two, H, N, c); pass(two, one, H, N, c); }
      for (y = 0; y < H; y++) for (c = 0; c < cols; c++) src[y * W + x + c] = one[y * N + c] + half;
    }
  }
  // reads a plate at its slipped position, between pixels so there's no stepping
  function plateReader(src, W, H, d, P) {
    var half = Math.max(W, H) / 2;
    return function (x, y) {
      var sx = x + d * (P.x - (y - H / 2) / half * P.turn), sy = y + d * (P.y + (x - W / 2) / half * P.turn);
      sx = sx < 0 ? 0 : sx > W - 1 ? W - 1 : sx; sy = sy < 0 ? 0 : sy > H - 1 ? H - 1 : sy;
      var x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      var a = y0 * W + x0, r = x0 < W - 1 ? 1 : 0, b = a + (y0 < H - 1 ? W : 0);
      var top = src[a] + (src[a + r] - src[a]) * fx, low = src[b] + (src[b + r] - src[b]) * fx;
      return top + (low - top) * fy;
    };
  }
  function inkStops(s) { return (s.mode === "tri" ? [s.dark, s.mid, s.light] : [s.dark, s.light]).map(hex); }
  // every tone the photo's colours can take, shadow to highlight, as 256 red, green, blue triples
  function toneRamp(s) {
    var mix = s.mode === "original" ? 0 : s.amount / 100, stops = inkStops(s), ramp = new Float32Array(256 * 3);
    for (var i = 0; i < 256; i++) {
      var at = i / 255 * (stops.length - 1), lo = Math.min(stops.length - 2, at | 0);
      for (var c = 0; c < 3; c++) ramp[i * 3 + c] = i * (1 - mix) + (stops[lo][c] + (stops[lo + 1][c] - stops[lo][c]) * (at - lo)) * mix;
    }
    return ramp;
  }
  // the way back: for each brightness, the nearest tone in the photo's own colours
  function tonesByBrightness(ramp) {
    var out = new Uint8Array(256), bright = new Float32Array(256), i, l;
    for (i = 0; i < 256; i++) bright[i] = ramp[i * 3] * 0.2126 + ramp[i * 3 + 1] * 0.7152 + ramp[i * 3 + 2] * 0.0722;
    for (i = 0; i < 256; i++) {
      var best = 1e9;
      for (l = 0; l < 256; l++) { var gap = Math.abs(bright[l] - i); if (gap < best) { best = gap; out[i] = l; } }
    }
    return out;
  }
  async function misregister(p, W, H, U, s, tone) {
    var d = s.misregister / 100 * 14 * U, n = W * H, wait, x, y, i, k;
    if (!tone) {
      var plate = new Uint8Array(n);
      for (var ch = 0; ch < 3; ch += 2) {
        for (k = 0; k < n; k++) plate[k] = p[k * 4 + ch];
        await blurPlate(plate, W, H, d * FRINGE_BLUR);
        var read = plateReader(plate, W, H, d, ch ? PLATE_B : PLATE_A);
        for (y = 0, k = 0; y < H; y++) {
          if ((wait = tick())) await wait;
          for (x = 0; x < W; x++, k++) p[k * 4 + ch] += read(x, y) - plate[k];
        }
      }
      return;
    }
    await blurPlate(tone, W, H, d * FRINGE_BLUR);
    // the photo's own red and blue from shadow to highlight, plus a light push toward
    // full strength, so fringes still show in a dark or single-hue palette
    var ramp = toneRamp(s), LIFT = 0.4, t = s.amount / 100;
    var readA = plateReader(tone, W, H, d, PLATE_A), readB = plateReader(tone, W, H, d, PLATE_B);
    var liftR = LIFT * t * Math.max(0, 255 - Math.abs(ramp[765] - ramp[0])) / 255, liftB = LIFT * t * Math.max(0, 255 - Math.abs(ramp[767] - ramp[2])) / 255;
    for (y = 0, k = 0; y < H; y++) {
      if ((wait = tick())) await wait;
      for (x = 0; x < W; x++, k++) {
        var l = tone[k], a = readA(x, y), b = readB(x, y), a0 = a | 0, b0 = b | 0, a1 = a0 < 255 ? a0 + 1 : a0, b1 = b0 < 255 ? b0 + 1 : b0;
        i = k * 4;
        p[i] += ramp[a0 * 3] + (ramp[a1 * 3] - ramp[a0 * 3]) * (a - a0) - ramp[l * 3] + (a - l) * liftR;
        p[i + 2] += ramp[b0 * 3 + 2] + (ramp[b1 * 3 + 2] - ramp[b0 * 3 + 2]) * (b - b0) - ramp[l * 3 + 2] + (b - l) * liftB;
      }
    }
  }

  // Vignette: the edges sink gradually toward the shadow colour. The fade starts
  // near the middle and eases in and out, so there's no visible ring where it
  // begins, and it follows the photo's shape halfway between a circle and an oval.
  // A speck of noise, too fine to see, stops flat colours from showing bands.
  var VIGNETTE_MAX = 0.8, VIGNETTE_FROM = 0.15, VIGNETTE_TO = 1.25;   // strongest fade, and where it starts and ends (0 is the middle, 1 the corners)
  async function vignette(ctx, W, H, colour, s) {
    var ink = hex(colour), depth = s.vignette / 100 * VIGNETTE_MAX, STEPS = 2048, fade = new Float32Array(STEPS + 1), wait, i;
    for (i = 0; i <= STEPS; i++) {
      var t = (Math.sqrt(i / STEPS) - VIGNETTE_FROM) / (VIGNETTE_TO - VIGNETTE_FROM);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      fade[i] = depth * t * t * (3 - 2 * t);
    }
    // how much each pixel's distance across and down counts; the corners come to 1
    var cx = (W - 1) / 2, cy = (H - 1) / 2, round = 1 / (W * W + H * H), kx = 2 * round + 1 / (W * W), ky = 2 * round + 1 / (H * H), BAND = 256;
    for (var top = 0; top < H; top += BAND) {   // a strip at a time, to keep memory down on phones
      var h = Math.min(BAND, H - top), d = ctx.getImageData(0, top, W, h), p = d.data;
      for (var y = 0; y < h; y++) {
        if ((wait = tick())) await wait;
        var Y = top + y, dy = (Y - cy) * (Y - cy) * ky;
        for (var x = 0; x < W; x++) {
          var at = ((x - cx) * (x - cx) * kx + dy) * STEPS, lo = at | 0, a = fade[lo] + (fade[lo < STEPS ? lo + 1 : lo] - fade[lo]) * (at - lo);
          if (a <= 0) continue;
          var n = 0.06711056 * x + 0.00583715 * Y; n = 52.9829189 * (n - Math.floor(n)); n = n - Math.floor(n) - 0.5;
          i = (y * W + x) * 4;
          p[i] += (ink[0] - p[i]) * a + n;
          p[i + 1] += (ink[1] - p[i + 1]) * a + n;
          p[i + 2] += (ink[2] - p[i + 2]) * a + n;
        }
      }
      ctx.putImageData(d, 0, top);
    }
  }

  // Film glow: the look of an old twin-lens camera (a Rolleiflex) on colour film. Three
  // things make it. Colour: greens lean olive, blues lean teal, shadows are a little
  // lifted and cool, and whites turn creamy, with richer contrast between. Light: bright
  // areas leave an orange-red glow on the darker things beside them, where light bounces
  // back through the film, plus a faint soft bloom. Lens: the corners are a little softer
  // and darker. Black and white photos get the contrast and a neutral glow. Duotone and
  // Tritone keep their own colours and glow in the highlight colour. The glow is worked
  // out on a small copy with a fixed number of cells, so the preview and the download match.
  var FILM = {
    layers: [[0.88, 0.24, -0.12], [0.05, 0.9, 0.05], [0, 0.26, 0.74]],   // how the film's colour layers mix (each adds up to 1, so greys stay grey)
    black: [0.055, 0.085, 0.095],   // the darkest and lightest the film goes, in red, green and blue
    white: [1, 0.962, 0.86],
    punch: 0.45,                 // how much contrast it adds in the middle
    rich: 0.18, wash: 0.3,       // how much richer the middle colours get, and how much the lightest ones lose
    cell: 4,                     // size of one cell, on a 2000px photo
    from: 0.62, to: 0.96,        // tones that give off light: none below, all of it above
    rim: 14, near: 34, far: 90,  // how far each glow reaches, in units
    rimAmount: 2.6, nearAmount: 0.6, farAmount: 0.22,
    own: 0.85,                   // how much of the glow is kept off the bright areas themselves, so they don't fog
    hold: 0.5,                   // how much the glow is held back when most of the photo is bright
    rimTint: [1, 0.34, 0.1],     // the rim is orange-red, the rest slightly warm (Original only)
    glowTint: [1, 0.82, 0.6],
    soft: 0.45, clear: 0.5,      // corner softness, and how far from the middle it stays sharp
    fall: 0.24,                  // how much darker the corners get
    shoulder: 0.1                // how much the brightest tones ease off (Duotone and Tritone)
  };
  async function film(ctx, W, H, U, s) {
    var k = s.film / 100, n = Math.max(8, Math.round(W / (FILM.cell * U))), m = Math.max(8, Math.round(H / (FILM.cell * U))), N = n * m, BAND = 256;
    var wait, x, y, c, i, j, top, h, d, p, small = [0, 1, 2].map(function () { return new Float32Array(N); }), count = new Float32Array(N), map = new Int32Array(W);
    for (x = 0; x < W; x++) map[x] = Math.min(n - 1, x * n / W | 0);
    for (top = 0; top < H; top += BAND) {   // a strip at a time, to keep memory down on phones
      h = Math.min(BAND, H - top); p = ctx.getImageData(0, top, W, h).data;
      for (y = 0, i = 0; y < h; y++) {
        if ((wait = tick())) await wait;
        var line = Math.min(m - 1, (top + y) * m / H | 0) * n;
        for (x = 0; x < W; x++, i += 4) { j = line + map[x]; small[0][j] += p[i]; small[1][j] += p[i + 1]; small[2][j] += p[i + 2]; count[j]++; }
      }
    }
    // how much light each cell gives off, judged against the photo's own darkest and lightest colours
    var ramp = toneRamp(s), mix = s.mode === "original" ? 0 : s.amount / 100, light = new Float32Array(N), colourful = 0, bright = 0;
    function luma(r, g, b) { return r * 0.2126 + g * 0.7152 + b * 0.0722; }
    var dark = luma(ramp[0], ramp[1], ramp[2]), span = Math.max(40, luma(ramp[765], ramp[766], ramp[767]) - dark);
    for (j = 0; j < N; j++) {
      for (c = 0; c < 3; c++) small[c][j] /= count[j] || 1;
      var r = small[0][j], g = small[1][j], b = small[2][j], v = ((luma(r, g, b) - dark) / span - FILM.from) / (FILM.to - FILM.from);
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      light[j] = v * v * (3 - 2 * v);
      bright += light[j];
      colourful += Math.max(r, g, b) - Math.min(r, g, b);
    }
    // a black and white photo keeps a neutral glow
    var tint = Math.min(1, colourful / N / 16), warm = (1 - mix) * tint, rim = light.slice(), near = light.slice(), far = light.slice(), unit = 1 / FILM.cell;
    await blurPlate(rim, n, m, FILM.rim * unit); await blurPlate(near, n, m, FILM.near * unit); await blurPlate(far, n, m, FILM.far * unit);
    for (j = 0; j < N; j++) {
      var mine = light[j] * FILM.own;
      rim[j] = Math.max(0, rim[j] - mine); near[j] = Math.max(0, near[j] - mine); far[j] = Math.max(0, far[j] - mine);
    }
    await blurPlate(rim, n, m, 0.6); await blurPlate(near, n, m, 1.5); await blurPlate(far, n, m, 3);
    for (c = 0; c < 3; c++) await blurPlate(small[c], n, m, 0.5);

    // the film's own tones, looked up by brightness for each channel
    var grade = k * (1 - mix), L = FILM.layers, curve = [0, 1, 2].map(function (c) {
      var t = new Float32Array(1025), lo = FILM.black[c] * tint + 0.05 * (1 - tint), hi = FILM.white[c] * tint + 0.975 * (1 - tint);
      for (var q = 0; q < 1025; q++) { var v = q / 1024; t[q] = 255 * (lo + (hi - lo) * (v + FILM.punch * (v * v * (3 - 2 * v) - v))); }
      return t;
    });
    function toned(t, v) { return t[v <= 0 ? 0 : v >= 255 ? 1024 : (v * 4.0157 + 0.5) | 0]; }

    // how much of each spill reaches each channel
    var kr = [], kn = [], kf = [], spill = k * (1 - FILM.hold * bright / N), to = [ramp[765], ramp[766], ramp[767]];
    for (c = 0; c < 3; c++) {
      var tr = 1 + (FILM.rimTint[c] - 1) * warm, tg = 1 + (FILM.glowTint[c] - 1) * warm;
      kr[c] = spill * FILM.rimAmount * (1 - 0.45 * mix) * tr; kn[c] = spill * FILM.nearAmount * tg; kf[c] = spill * FILM.farAmount * tg;
    }
    var cx = (W - 1) / 2, cy = (H - 1) / 2, reach = cx * cx + cy * cy, ease = FILM.shoulder * k * mix;
    for (top = 0; top < H; top += BAND) {
      h = Math.min(BAND, H - top); d = ctx.getImageData(0, top, W, h); p = d.data;
      for (y = 0, i = 0; y < h; y++) {
        if ((wait = tick())) await wait;
        var Y = top + y, gy = (Y + 0.5) * m / H - 0.5; gy = gy < 0 ? 0 : gy > m - 1.001 ? m - 1.001 : gy;
        var y0 = gy | 0, fy = gy - y0, e = y0 * n;
        for (x = 0; x < W; x++, i += 4) {
          var gx = (x + 0.5) * n / W - 0.5; gx = gx < 0 ? 0 : gx > n - 1.001 ? n - 1.001 : gx;
          var x0 = gx | 0, fx = gx - x0, q = e + x0, o = q + n;
          var a = tapeAt(rim, q, o, fx, fy), b1 = tapeAt(near, q, o, fx, fy), b2 = tapeAt(far, q, o, fx, fy);
          // the lens: softer and darker away from the middle
          var out = Math.sqrt(((x - cx) * (x - cx) + (Y - cy) * (Y - cy)) / reach), w = (out - FILM.clear) / (1 - FILM.clear);
          w = w < 0 ? 0 : w; w = w * w * (3 - 2 * w);
          var blur = FILM.soft * k * w, shade = FILM.fall * k * out * out * out;
          var grit = 0.06711056 * x + 0.00583715 * Y; grit = 52.9829189 * (grit - Math.floor(grit)); grit = grit - Math.floor(grit) - 0.5;   // stops smooth areas showing bands
          r = p[i]; g = p[i + 1]; b = p[i + 2];
          if (blur > 0) { r += (tapeAt(small[0], q, o, fx, fy) - r) * blur; g += (tapeAt(small[1], q, o, fx, fy) - g) * blur; b += (tapeAt(small[2], q, o, fx, fy) - b) * blur; }
          var l = luma(r, g, b), t = (l - dark) / span, keep = 1 - ease * (t > 0.6 ? (t - 0.6) * 2.5 : 0);
          r *= keep; g *= keep; b *= keep;
          if (grade) {
            var hue = 1 + tint * (l < 140 ? FILM.rich : FILM.rich - (FILM.rich + FILM.wash) * (l - 140) / 115);
            var R = L[0][0] * r + L[0][1] * g + L[0][2] * b, G = L[1][0] * r + L[1][1] * g + L[1][2] * b, B = L[2][0] * r + L[2][1] * g + L[2][2] * b;
            r += (toned(curve[0], l + (R - l) * hue) - r) * grade;
            g += (toned(curve[1], l + (G - l) * hue) - g) * grade;
            b += (toned(curve[2], l + (B - l) * hue) - b) * grade;
          }
          r += (to[0] - r) * (1 - Math.exp(-(a * kr[0] + b1 * kn[0] + b2 * kf[0])));
          g += (to[1] - g) * (1 - Math.exp(-(a * kr[1] + b1 * kn[1] + b2 * kf[1])));
          b += (to[2] - b) * (1 - Math.exp(-(a * kr[2] + b1 * kn[2] + b2 * kf[2])));
          p[i] = r + (ramp[0] - r) * shade + grit;
          p[i + 1] = g + (ramp[1] - g) * shade + grit;
          p[i + 2] = b + (ramp[2] - b) * shade + grit;
        }
      }
      ctx.putImageData(d, 0, top);
    }
  }

  // Light leak: stray light getting in through the back of the camera and fogging one
  // side of the film. It has a shape, as real ones do: a bright band down the side with a
  // wandering edge, a fainter sheet behind it, and a ray slanting across. The light is
  // added to the photo, so dark areas take it most and detail still shows through. Where
  // it's faint only the red layer catches it, then it turns orange, then pale yellow where
  // it's strongest. In Duotone and Tritone it moves the photo toward its own highlight
  // colour, a little paler where it's strongest. Its shape is measured in shares of the
  // photo's width and height, so the preview and the download match.
  var LEAK = {
    light: 1.25,                 // how strong the light is at 100
    wide: 0.17, lean: 0.13,      // how far in the main leak reaches, as a share of the width, and how much wider it is at the top
    wave: 0.16,                  // how much its edge wanders
    crisp: 0.024, loose: 0.055,  // how soft that edge is at the top and at the bottom
    flat: 0.3, core: 0.95,       // its strength just inside the edge, and the extra at the side of the photo
    veil: 0.13,                  // a fainter, wider sheet of light behind it
    ray: 0.3, slope: 0.5,        // a ray slanting down across the photo: its strength and angle
    take: [1.8, 0.48, 0.13],     // how readily each colour layer catches the light
    toe: [1, 1.5, 2],            // how late each one starts to
    stain: [0, 0.8, 0.8],        // how much it colours areas that are already bright, so it shows there too
    pale: 0.7                    // how far past the highlight colour it can go (Duotone and Tritone)
  };
  async function leak(ctx, W, H, s) {
    var n = 200, m = 200, N = n * m, E = new Float32Array(N), noise = makeNoise(textureSeed * 11 + 6), wait, x, y, c, i, BAND = 256;
    for (y = 0, i = 0; y < m; y++) {
      if ((wait = tick())) await wait;
      var b = y / (m - 1), body = 0.7 + 0.6 * noise(b * 3 + 9, 7, 2);
      var edge = LEAK.wide + LEAK.lean * (0.5 - b) + (noise(b * 2.4 + 20, 11, 2) - 0.5) * LEAK.wave, soft = LEAK.crisp + (LEAK.loose - LEAK.crisp) * b;
      var back = edge * 1.5 + 0.1 + (noise(b * 2 + 50, 4, 2) - 0.5) * LEAK.wave;
      for (x = 0; x < n; x++, i++) {
        var a = 1 - x / (n - 1), t = (b - 0.16) / (a + 0.14) - LEAK.slope;
        E[i] = body * (LEAK.flat + LEAK.core * Math.exp(-Math.pow(a / (edge * 0.6), 1.7))) / (1 + Math.exp((a - edge) / soft))
             + LEAK.veil / (1 + Math.exp((a - back) / 0.05))
             + LEAK.ray * Math.exp(-t * t / (t > 0 ? 0.003 : 0.05) - a / 0.34);
      }
    }
    // how much of the light each layer takes, looked up by strength
    var STEPS = 1024, TOP = 1.6, take = [0, 1, 2].map(function () { return new Float32Array(STEPS + 2); }), all = new Float32Array(STEPS + 2);
    for (i = 0; i < STEPS + 2; i++) {
      var e = i / STEPS * TOP * LEAK.light * s.leak / 100;
      for (c = 0; c < 3; c++) take[c][i] = 1 - Math.exp(-LEAK.take[c] * Math.pow(e, LEAK.toe[c]));
      all[i] = 1 - Math.exp(-0.85 * Math.pow(e, 1.2));
    }
    var mix = s.mode === "original" ? 0 : s.amount / 100, ramp = toneRamp(s), toneOf = tonesByBrightness(ramp);
    for (var top = 0; top < H; top += BAND) {   // a strip at a time, to keep memory down on phones
      var h = Math.min(BAND, H - top), img = ctx.getImageData(0, top, W, h), p = img.data;
      for (y = 0, i = 0; y < h; y++) {
        if ((wait = tick())) await wait;
        var Y = top + y, gy = Math.min(m - 1.001, (Y + 0.5) / H * (m - 1)), y0 = gy | 0, fy = gy - y0, line = y0 * n;
        for (x = 0; x < W; x++, i += 4) {
          var gx = Math.min(n - 1.001, (x + 0.5) / W * (n - 1)), x0 = gx | 0;
          var at = Math.min(STEPS, tapeAt(E, line + x0, line + x0 + n, gx - x0, fy) / TOP * STEPS), lo = at | 0, f = at - lo;
          if (at < 0.5) continue;
          var grit = 0.06711056 * x + 0.00583715 * Y; grit = 52.9829189 * (grit - Math.floor(grit)); grit = grit - Math.floor(grit) - 0.5;   // stops smooth areas showing bands
          var w = all[lo] + (all[lo + 1] - all[lo]) * f, red = take[0][lo] + (take[0][lo + 1] - take[0][lo]) * f, from = 0, to = 0, part = 0, pale = 0;
          if (mix) {
            from = toneOf[(p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722) | 0];
            part = from + (255 - from) * w; to = Math.min(254, part | 0); part -= to; pale = w * w * LEAK.pale * (to / 255) * (to / 255);
          }
          for (c = 0; c < 3; c++) {
            var v = p[i + c], lit = 0, toned = 0;
            if (mix < 1) { var k = take[c][lo] + (take[c][lo + 1] - take[c][lo]) * f; lit = (255 - v) * k - v * (red - k) * LEAK.stain[c] * (1 - k); }
            if (mix) { var T = to * 3 + c, next = ramp[T] + (ramp[T + 3] - ramp[T]) * part; toned = next - ramp[from * 3 + c] + (255 - next) * pale; }
            p[i + c] = v + lit * (1 - mix) + toned * mix + grit;
          }
        }
      }
      ctx.putImageData(img, 0, top);
    }
  }

  // VHS: plays the photo back off a tape. It is "recorded" onto a fixed grid (a set
  // number of lines, and samples along each line) whatever size the photo is, so the
  // preview and the download match. On tape, colour keeps very little detail: it
  // smears sideways and trails to the right. Brightness stays close to the photo's
  // own, so the picture still looks sharp. Everything else
  // (line wobble, noise, scan lines, dropouts) is kept faint on purpose.
  var VHS = {
    line: 3.4, sample: 2,      // size of one tape line and one sample, on a 2000px photo
    detail: 0.7,               // how much of the photo's own sharpness stays at full strength
    soft: 1.2,                 // how soft the tape's copy is, in samples
    ring: 0.4,                 // faint outline a VCR's sharpening leaves beside edges
    bleed: 20, delay: 26,      // colour smear, and how much of its drift is pulled back, in samples
    wobble: 3, jitter: 0.15,   // slow sway and line-to-line shake, in units
    noise: 0.05, blotch: 0.03, // brightness and colour noise
    scan: 0.03,                // scan lines: barely there
    lift: 0.05, top: 0.98,     // milky blacks, slightly dulled whites
    glow: 0.22,                // bright areas spill a little
    drops: 3                   // short white nicks in the tape
  };
  async function vhs(ctx, W, H, U, s) {
    var k = s.vhs / 100, lines = Math.max(8, Math.round(H / (VHS.line * U))), n = Math.max(16, Math.round(W / (VHS.sample * U)));
    var Yt = new Float32Array(lines * n), It = new Float32Array(lines * n), Qt = new Float32Array(lines * n), off = new Float32Array(lines);
    var rand = mulberry32(textureSeed * 11 + 3), sway = makeNoise(textureSeed * 5 + 2), wait, l, x, y, i, c;
    function gauss() { return rand() + rand() + rand() + rand() - 2; }   // roughly -1 to 1, mostly near 0

    // record: average the photo down onto the tape grid, reading it a strip at a
    // time to keep memory down on phones
    var BAND = 256, top = 0, strip = null, p, r, g, b;
    var cnt = new Float32Array(n), map = new Int32Array(W);
    for (x = 0; x < W; x++) map[x] = Math.min(n - 1, x * n / W | 0);
    for (l = 0; l < lines; l++) {
      if ((wait = tick())) await wait;
      var y0 = Math.floor(l * H / lines), y1 = Math.max(y0 + 1, Math.floor((l + 1) * H / lines)), o = l * n;
      cnt.fill(0);
      for (y = y0; y < y1; y++) {
       if (!strip || y >= top + strip.height) { top = y; strip = ctx.getImageData(0, top, W, Math.min(BAND, H - top)); p = strip.data; }
       for (x = 0, i = (y - top) * W * 4; x < W; x++, i += 4) {
        var m = map[x];
        r = p[i] / 255; g = p[i + 1] / 255; b = p[i + 2] / 255;
        Yt[o + m] += 0.299 * r + 0.587 * g + 0.114 * b;
        It[o + m] += 0.596 * r - 0.274 * g - 0.322 * b;
        Qt[o + m] += 0.211 * r - 0.523 * g + 0.312 * b;
        cnt[m]++;
       }
      }
      for (x = 0; x < n; x++) if (cnt[x]) { Yt[o + x] /= cnt[x]; It[o + x] /= cnt[x]; Qt[o + x] /= cnt[x]; }
        else if (x) { Yt[o + x] = Yt[o + x - 1]; It[o + x] = It[o + x - 1]; Qt[o + x] = Qt[o + x - 1]; }
    }

    // the tape itself, a line at a time
    var a = new Float32Array(n), d = new Float32Array(n), cI = new Float32Array(n), cQ = new Float32Array(n);
    var bi = new Float32Array(n), bq = new Float32Array(n), halo = new Float32Array(n), lag1 = 1 / (1 + (VHS.bleed - 1) * k), shift = Math.round(VHS.delay * k), loss = VHS.soft * k / (1 + VHS.soft * k);
    var ti0 = s.mode === "original" ? 1 : 0;
    var foot = Math.max(3, Math.round(lines * 0.014));
    for (l = 0; l < lines; l++) {
      if ((wait = tick())) await wait;
      o = l * n;
      var up = l ? o - n : o;
      // colour: two slow filters running left to right, so it lags and trails off
      var i1 = It[o], i2 = i1, q1 = Qt[o], q2 = q1;
      for (x = 0; x < n + shift; x++) {
        var xs = x < n ? x : n - 1;
        i1 += (It[o + xs] - i1) * lag1; i2 += (i1 - i2) * lag1;
        q1 += (Qt[o + xs] - q1) * lag1; q2 += (q1 - q2) * lag1;
        if (x >= shift) { cI[x - shift] = i2; cQ[x - shift] = q2; }
      }
      // brightness: lose the finest detail, let bright areas spill, then sharpen it
      // the crude way a VCR does
      var z = Yt[o];
      for (x = 0; x < n; x++) { z += (Yt[o + x] - z) * (1 - loss); a[x] = z; }
      for (x = n - 1, z = a[n - 1]; x >= 0; x--) { z += (a[x] - z) * (1 - loss); a[x] = z; }
      var hot = 0;
      for (x = 0; x < n; x++) { hot += (Math.max(0, a[x] - 0.6) - hot) * 0.05; d[x] = hot; }
      for (x = n - 1, hot = d[n - 1]; x >= 0; x--) { hot += (d[x] - hot) * 0.05; halo[x] = halo[x] * 0.9 + hot * 0.1; }
      for (x = 0; x < n; x++) a[x] += halo[x] * VHS.glow * (1 - a[x]) * 2;
      var lag = a[0], ns = 0, ni = 0, nq = 0, gain = 1 + gauss() * 0.005;
      for (x = 0; x < n; x++) { lag += (a[x] - lag) * 0.28; d[x] = a[x] + (a[x] - lag) * VHS.ring; }
      for (x = 0; x < n; x++) {
        var Y = d[x] < 0 ? d[x] * 0.5 : d[x];
        ns += (gauss() - ns) * 0.62;                                  // noise in short dashes
        ni += (gauss() - ni) * 0.045; nq += (gauss() - nq) * 0.045;   // colour noise in long, soft ones
        bi[x] = bi[x] * 0.9 + ni * 0.6; bq[x] = bq[x] * 0.9 + nq * 0.6;
        Y = (VHS.lift + Y * (VHS.top - VHS.lift)) * gain + ns * VHS.noise * (1.15 - 0.7 * Y);
        d[x] = Y;
        var deep = ti0 * (1 - Math.min(1, Math.max(0, Y)));           // shadows lean slightly blue-violet
        cI[x] = cI[x] * 1.08 + bi[x] * VHS.blotch - 0.016 * deep; cQ[x] = cQ[x] * 1.08 + bq[x] * VHS.blotch + 0.014 * deep;
      }
      // colour is shared between neighbouring lines, as a VCR does
      for (x = 0; x < n; x++) {
        Yt[o + x] = d[x];
        It[o + x] = l ? cI[x] * 0.55 + It[up + x] * 0.45 : cI[x];
        Qt[o + x] = l ? cQ[x] * 0.55 + Qt[up + x] * 0.45 : cQ[x];
      }
      off[l] = (sway(l * 0.018, 3.7, 3) - 0.5) * 2 * VHS.wobble + gauss() * VHS.jitter;
      // the last few lines, where the VCR changes heads: pulled sideways and noisy
      var f = l - (lines - foot);
      if (f >= 0) {
        off[l] -= (10 + 34 * Math.pow((f + 1) / foot, 1.6)) + gauss() * 5;
        for (x = 0, ns = 0; x < n; x++) { ns += (gauss() - ns) * 0.3; Yt[o + x] += ns * 0.3 * k; It[o + x] *= 0.5; Qt[o + x] *= 0.5; }
      }
    }
    // dropouts: a bright nick that fades off to the right
    var drops = Math.round(VHS.drops * k * lines / 400);
    for (c = 0; c < drops; c++) {
      var dl = Math.floor(rand() * (lines - foot)), dx = Math.floor(rand() * n), len = 8 + rand() * 34, pow = 0.25 + rand() * 0.35;
      for (x = 0; x < len && dx + x < n; x++) Yt[dl * n + dx + x] += pow * Math.pow(1 - x / len, 1.4) * (0.7 + rand() * 0.3);
    }

    // play back: each row sits between two tape lines
    var mixC = Math.min(1, k * 2.5), mixY = mixC * (1 - VHS.detail), scan = VHS.scan * k * Math.max(0, Math.min(1, H / lines - 1.2));
    var src = new Uint8ClampedArray(W * 4);
    for (top = 0; top < H; top += BAND) {
      var h = Math.min(BAND, H - top);
      strip = ctx.getImageData(0, top, W, h); p = strip.data;
      for (y = 0; y < h; y++) {
        if ((wait = tick())) await wait;
        var v = (top + y + 0.5) * lines / H - 0.5, l0 = Math.floor(v), t = v - l0;
        var l1 = Math.min(lines - 1, l0 + 1); l0 = Math.max(0, l0);
        t = t * t * (3 - 2 * t);
        var slip = (off[l0] + (off[l1] - off[l0]) * t) * k, o0 = l0 * n, o1 = l1 * n, row = y * W * 4;
        var dark = 1 - scan * (0.5 + 0.5 * Math.cos(2 * Math.PI * (v + 0.5)));
        src.set(p.subarray(row, row + W * 4));
        for (x = 0; x < W; x++) {
          // the tape's brightness and colour here
          var sx = x + slip * U, u = (sx + 0.5) * n / W - 0.5;
          u = u < 0 ? 0 : u > n - 1.001 ? n - 1.001 : u;
          var u0 = u | 0, w = u - u0, e = o0 + u0, f0 = o1 + u0;
          var ty = tapeAt(Yt, e, f0, w, t), ti = tapeAt(It, e, f0, w, t), tq = tapeAt(Qt, e, f0, w, t);
          // the photo itself, moved by the same amount, to keep its detail
          sx = sx < 0 ? 0 : sx > W - 1.001 ? W - 1.001 : sx;
          var q0 = (sx | 0) * 4, qw = sx - (sx | 0);
          r = (src[q0] + (src[q0 + 4] - src[q0]) * qw) / 255;
          g = (src[q0 + 1] + (src[q0 + 5] - src[q0 + 1]) * qw) / 255;
          b = (src[q0 + 2] + (src[q0 + 6] - src[q0 + 2]) * qw) / 255;
          var sy = 0.299 * r + 0.587 * g + 0.114 * b, si = 0.596 * r - 0.274 * g - 0.322 * b, sq = 0.211 * r - 0.523 * g + 0.312 * b;
          sy = (sy + (ty - sy) * mixY) * dark; si += (ti - si) * mixC; sq += (tq - sq) * mixC;
          i = row + x * 4;
          p[i] = (sy + 0.956 * si + 0.621 * sq) * 255;
          p[i + 1] = (sy - 0.272 * si - 0.647 * sq) * 255;
          p[i + 2] = (sy - 1.106 * si + 1.703 * sq) * 255;
        }
      }
      ctx.putImageData(strip, 0, top);
    }
  }
  // a value between two samples on each of two tape lines
  function tapeAt(T, e, f, w, t) {
    var a = T[e] + (T[e + 1] - T[e]) * w, b = T[f] + (T[f + 1] - T[f]) * w;
    return a + (b - a) * t;
  }

  // Speckle: fine specks gathered in drifts, like ink spatter or dust on a print. Most are
  // tiny and faint, a few are bigger and darker, and no two have quite the same outline.
  // Every speck has its own place and its own point on the slider where it appears, so
  // moving the slider adds specks without shuffling the ones already there.
  // (Larger blots were tried and removed: Craig prefers only the small ones.)
  var SPECK = {
    density: 0.12,               // places a speck could land, per 2000px-scale pixel
    fine: 0.38, big: 1.25,       // smallest and largest size, in 2000px-scale pixels
    stray: 0.035,                // how many land outside the drifts
    faint: 0.4                   // how dark the smallest are (the largest are solid)
  };
  async function speckle(ctx, W, H, U, ink, s) {
    var fbm = makeNoise(textureSeed * 3 + 1), rand = mulberry32(textureSeed * 7 + 5);
    var amt = s.speckle / 100, freq = 5 / Math.max(W, H), tries = Math.round(W * H / (U * U) * SPECK.density), TAU = Math.PI * 2, wait;
    // how likely a speck is across the photo, worked out once on a small map
    var map = 160, drifts = new Float32Array(map * map);
    for (var my = 0; my < map; my++) for (var mx = 0; mx < map; mx++) {
      var thick = fbm((mx + 0.5) / map * W * freq, (my + 0.5) / map * H * freq, 4);
      drifts[my * map + mx] = Math.pow(Math.max(0, (thick - 0.34) / 0.5), 1.8) * 0.75 + SPECK.stray;
    }
    ctx.save(); ctx.fillStyle = ink;
    for (var n = 0; n < tries; n++) {
      if ((n & 2047) === 0 && (wait = tick())) await wait;
      // always the same number of draws for each speck, so the next one never moves
      var ax = rand(), ay = rand(), x = ax * W, y = ay * H, chance = rand(), size = rand(), turn = rand() * TAU, long = rand(), dark = rand(), lump = rand();
      var show = Math.min(1, (drifts[(ay * map | 0) * map + (ax * map | 0)] * amt - chance) / 0.02);   // eases in as its turn comes
      if (show <= 0) continue;
      size = Math.pow(size, 7);
      var r = U * (SPECK.fine + (SPECK.big - SPECK.fine) * size) * (0.85 + 0.3 * long), k = 1 - 0.38 * long * long;
      ctx.globalAlpha = show * Math.min(1, (SPECK.faint + (1 - SPECK.faint) * Math.sqrt(size)) * (0.75 + 0.5 * dark));
      ctx.beginPath();
      if (r < 1.2) ctx.ellipse(x, y, r, r * k, turn, 0, TAU);   // too small for an outline to show
      else {
        // an uneven outline through six points, rounded off between them
        var px = [], py = [], j;
        for (j = 0; j < 6; j++) {
          var ang = j / 6 * TAU, out = r * 1.08 * (1 + 0.2 * Math.sin(ang * 2 + lump * TAU) + 0.13 * Math.sin(ang * 3 + lump * 40));
          var ex = Math.cos(ang) * out, ey = Math.sin(ang) * out * k;
          px.push(x + ex * Math.cos(turn) - ey * Math.sin(turn)); py.push(y + ex * Math.sin(turn) + ey * Math.cos(turn));
        }
        ctx.moveTo((px[5] + px[0]) / 2, (py[5] + py[0]) / 2);
        for (j = 0; j < 6; j++) { var q = (j + 1) % 6; ctx.quadraticCurveTo(px[j], py[j], (px[j] + px[q]) / 2, (py[j] + py[q]) / 2); }
      }
      ctx.fill();
    }
    ctx.restore();
  }

  // Film grain: fine, soft-edged and uneven, the way it looks in a good scan. Two
  // sizes of soft grain are laid together, and the grain gathers a little more in
  // some places than others. It moves the photo along its own colours (toward the
  // shadow or highlight colour, never grey), strongest in the midtones and easing
  // off in both the shadows and the highlights, as film does.
  // Seeded, so the pattern holds still while sliders move.
  var GRAIN = {
    size: 0.2,      // softness of one grain at size 1, in units of a 2000px photo
    coarse: 2.1,    // how much bigger the second size of grain is
    share: 0.45,    // how much of it there is
    gather: 0.22,   // how unevenly the grain lies
    strength: 20,   // how far it moves the midtones at 100, in levels out of 255
    ends: 0.22,     // how much of that is left in pure black and pure white
    colour: 0.25    // extra colour in the grain, in Original only
  };
  var grainCache = null;   // the last preview-size tile: only the amount changes on most drags
  // soft noise that repeats at the edges, evened out to a strength of 1
  async function softNoise(T, sigma, rand) {
    var N = T * T, a = new Float32Array(N), b = new Float32Array(N), R = Math.max(1, Math.ceil(sigma * 2.6)), K = [], i, x, y, j, wait;
    for (j = -R; j <= R; j++) K.push(Math.exp(-j * j / (2 * sigma * sigma)));
    for (i = 0; i < N; i++) a[i] = rand() + rand() + rand() - 1.5;
    for (y = 0; y < T; y++) {
      if ((wait = tick())) await wait;
      for (j = -R; j <= R; j++) {
        var w = K[j + R], row = y * T, off = (j % T + T) % T, turn = T - off;
        for (x = 0; x < turn; x++) b[row + x] += a[row + x + off] * w;
        for (; x < T; x++) b[row + x] += a[row + x + off - T] * w;
      }
    }
    a.fill(0);
    for (y = 0; y < T; y++) {
      if ((wait = tick())) await wait;
      for (j = -R; j <= R; j++) {
        var k = K[j + R], to = y * T, from = ((y + j) % T + T) % T * T;
        for (x = 0; x < T; x++) a[to + x] += b[from + x] * k;
      }
    }
    var sum = 0, sq = 0;
    for (i = 0; i < N; i++) { sum += a[i]; sq += a[i] * a[i]; }
    var mean = sum / N, dev = Math.sqrt(sq / N - mean * mean) || 1;
    for (i = 0; i < N; i++) a[i] = (a[i] - mean) / dev;
    return a;
  }
  async function grainTile(size, U) {
    var key = size + "/" + U;
    if (grainCache && grainCache.key === key) return grainCache;
    var T = Math.max(64, Math.round(700 * U)), rand = mulberry32(textureSeed * 17 + 9), one = size * GRAIN.size * U, two = one * GRAIN.coarse;
    // grain finer than a pixel averages out, so a small preview matches the full-size file
    var PX = 1 / 12, seen1 = Math.sqrt(one * one + PX), seen2 = Math.sqrt(two * two + PX);
    var fine = await softNoise(T, seen1, rand), big = await softNoise(T, seen2, rand);
    var lie = makeNoise(textureSeed * 13 + 4), N = T * T, out = new Int8Array(N), many = 1, wait;
    var m1 = one / seen1 * Math.sqrt(1 - GRAIN.share * GRAIN.share), m2 = two / seen2 * GRAIN.share, F = Math.PI * 2 / T;
    for (var y = 0, k = 0; y < T; y++) {
      if ((wait = tick())) await wait;
      var sy = Math.sin(y * F) * 5 + 9, cy = Math.cos(y * F) * 5 + 9;
      for (var x = 0; x < T; x++, k++) {
        // round a loop in both directions, so the tile joins up with itself
        if ((x & 3) === 0) many = 1 + (lie(Math.sin(x * F) * 5 + sy, Math.cos(x * F) * 5 + cy * 1.7, 2) - 0.5) * 4 * GRAIN.gather;
        var z = (fine[k] * m1 + big[k] * m2) * many * 40;
        out[k] = z > 127 ? 127 : z < -127 ? -127 : z;
      }
    }
    var tile = { key: key, T: T, v: out };
    if (U <= 0.8) grainCache = tile;
    return tile;
  }
  async function grain(ctx, W, H, U, s) {
    var tile = await grainTile(s.grainSize, U), T = tile.T, v = tile.v, wait, i;
    // the photo's own colours from shadow to highlight, and the way back from brightness to tone
    var mix = s.mode === "original" ? 0 : s.amount / 100, ramp = toneRamp(s), toneOf = tonesByBrightness(ramp), weight = new Float32Array(256);
    for (i = 0; i < 256; i++) {
      weight[i] = (GRAIN.ends + (1 - GRAIN.ends) * 4 * i / 255 * (1 - i / 255)) * s.grain / 100 * GRAIN.strength / 40;
    }
    // in full colour, each layer of film has a little grain of its own
    var tint = (1 - mix) * GRAIN.colour, BAND = 256;
    for (var top = 0; top < H; top += BAND) {   // a strip at a time, to keep memory down on phones
      var h = Math.min(BAND, H - top), d = ctx.getImageData(0, top, W, h), p = d.data;
      for (var y = 0; y < h; y++) {
        if ((wait = tick())) await wait;
        var Y = top + y, row = (Y % T) * T, slip = Math.floor(Y / T) * Math.round(T * 0.38);
        var rowR = ((Y + (T >> 1)) % T) * T, rowB = ((Y + (T >> 2)) % T) * T;
        for (var x = 0; x < W; x++) {
          i = (y * W + x) * 4;
          var X = (x + slip) % T, g = v[row + X];
          var tone = toneOf[(p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722) | 0], w = weight[tone], to = tone + g * w;
          to = to < 0 ? 0 : to > 255 ? 255 : to;
          var a = to | 0, f = to - a, A = a * 3, B = a < 255 ? A + 3 : A, O = tone * 3;
          var er = 0, eb = 0;
          if (tint) { er = v[rowR + X] * w * tint; eb = v[rowB + X] * w * tint; }
          p[i] += ramp[A] + (ramp[B] - ramp[A]) * f - ramp[O] + er;
          p[i + 1] += ramp[A + 1] + (ramp[B + 1] - ramp[A + 1]) * f - ramp[O + 1];
          p[i + 2] += ramp[A + 2] + (ramp[B + 2] - ramp[A + 2]) * f - ramp[O + 2] + eb;
        }
      }
      ctx.putImageData(d, 0, top);
    }
  }

  // ---------- preview ----------
  // One run at a time. Changes made while a run is going are picked up by one
  // more run straight after it, with the latest settings.
  var queued = false, busy = false, again = false, photoId = 0;
  function draw(img) {
    var c = $("preview");
    if (c.width !== previewBase.width || c.height !== previewBase.height) { c.width = previewBase.width; c.height = previewBase.height; fitPreview(); }
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);   // a draft is stretched to fill; full size again on release
  }
  function update() {
    if (!previewBase) return;
    if (showOriginal) { draw(previewBase); return; }   // the original needs no processing
    if (busy) { again = true; return; }
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  }
  async function run() {
    queued = false; busy = true; again = false;
    var id = photoId, base = sliding && draftBase ? draftBase : previewBase, out = null;
    try { out = await processImage(base, snapshot()); } catch (e) { out = null; }
    busy = false;
    if (out && id === photoId && !showOriginal) draw(out);
    if (again || id !== photoId) update();
  }

  var PHOTO_SHARE = 640 / 840;   // how much of the window's height a photo can take on desktop, as in Figma
  function fitPreview() {
    var c = $("preview");
    if (!previewBase) return;
    var stage = $("stage"), cs = getComputedStyle(stage);
    var aw = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    var ah = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    // desktop: the photo is centred with room around it
    if (!MOBILE.matches) ah = Math.min(ah, stage.clientHeight * PHOTO_SHARE);
    var k = Math.min(aw / c.width, ah / c.height);
    c.style.width = Math.floor(c.width * k) + "px";
    c.style.height = Math.floor(c.height * k) + "px";
  }

  // ---------- loading ----------
  function loadFile(file) {
    if (!file || !/^image\//.test(file.type)) { setStatus("That file isn't an image."); return; }
    loadImage(URL.createObjectURL(file), (file.name || "photo").replace(/\.[^.]+$/, "") || "photo");
  }

  // Shows a photo in the editor. The current settings carry over, so they
  // never land on a photo unseen.
  function loadImage(url, name) {
    var img = new Image();
    img.onload = function () {
      source = img;
      fileBase = name;
      photoId++;
      previewBase = scaled(img, PREVIEW_MAX);
      draftBase = scaled(img, DRAFT_MAX);
      $("preview").hidden = false;
      $("download").disabled = false;
      var w = img.naturalWidth, h = img.naturalHeight;
      setStatus(w + " × " + h + (matchMedia("(pointer: fine)").matches ? " · press and hold the photo to see the original" : ""), true);
      $("preview").width = 0;   // force a resize on the next update
      update();
    };
    img.onerror = function () { setStatus("This browser can't open that image. Try a JPG or PNG."); };
    img.src = url;
  }

  // ---------- download ----------
  // The full-size run hands control back to the browser as it goes, so the page
  // keeps responding while a large photo is prepared.
  // If the browser runs out of image memory (iPhones cap it), it tries again
  // smaller, and says so. Effects are sized to the photo, so a smaller file looks the same.
  var FALLBACK_SIZES = [4000, 3000, 2000];
  var exporting = false;
  function toBlob(c, type, q) { return new Promise(function (r) { c.toBlob(r, type, q); }); }
  async function download() {
    if (!source || exporting) return;
    exporting = true;
    var settings = snapshot(), name = fileBase, blob = null, w = 0, h = 0;
    var type = settings.format === "png" ? "image/png" : "image/jpeg";
    var full = Math.min(EXPORT_MAX, Math.max(source.naturalWidth, source.naturalHeight));
    var sizes = [full].concat(FALLBACK_SIZES.filter(function (n) { return n < full; }));
    setStatus("Preparing full-size image…");
    await new Promise(function (r) { setTimeout(r, 30); });   // let the message show first
    for (var k = 0; k < sizes.length && !blob; k++) {
      if (k > 0) setStatus("Not enough memory for full size. Trying a smaller size…");
      var out = null;
      try {
        out = await processImage(scaled(source, sizes[k]), settings, true);
        w = out.width; h = out.height;
        blob = await toBlob(out, type, settings.quality / 100);
      } catch (e) { blob = null; }
      freeCanvas(out);   // hand the memory back before saving or trying again
    }
    exporting = false;
    if (!blob) { setStatus("Couldn't create the file. Try a smaller photo."); return; }
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name + "-edited." + settings.format;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    setStatus("Saved " + a.download + " · " + w + " × " + h + (k > 1 ? " (smaller than full size: this browser ran out of memory)" : ""));
  }

  // ---------- controls ----------
  // `size` marks the photo-size line, which phones don't show (Figma); messages always show
  function setStatus(t, size) { $("status").textContent = t; $("status").classList.toggle("size", !!size); }

  // Sizes a field to fit the longest value it can hold, so every box of the
  // same kind is the same width (the font's digits and letters vary in width,
  // so fitting each value exactly made the boxes uneven).
  var measurer = document.createElement("canvas").getContext("2d");
  var widthCache = {};
  function fitText(el) {
    if (!/-hex$/.test(el.id)) return;   // number boxes are a fixed 48px; only hex codes are fitted
    var cs = getComputedStyle(el), font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    var hexField = /-hex$/.test(el.id), key = font + (hexField ? "hex" : "num");
    if (!widthCache[key]) {
      measurer.font = font;
      var chars = hexField ? "0123456789ABCDEF" : "0123456789", widest = 0;
      for (var i = 0; i < chars.length; i++) widest = Math.max(widest, measurer.measureText(chars[i]).width);
      var w = hexField ? measurer.measureText("#").width + widest * 6 : measurer.measureText("-").width + widest * 3;
      widthCache[key] = Math.ceil(w) + 2;
    }
    el.style.width = widthCache[key] + "px";
  }

  function syncControls() {
    SLIDERS.forEach(function (k) { $(k).value = s[k]; $(k).dispatchEvent(new Event("change")); });   // "change" tells the Foundations slider to redraw
    ["dark", "mid", "light"].forEach(function (k) { $("c-" + k).value = s[k]; $("c-" + k + "-hex").value = s[k].toUpperCase(); fitText($("c-" + k + "-hex")); });
    ["mode", "format"].forEach(function (id) {
      // the selected tab is the one Tab lands on; the arrow keys move between them
      $(id).querySelectorAll("button").forEach(function (b) { var on = b.dataset.value === s[id]; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
    });
    $("mid-row").hidden = s.mode !== "tri";
    var set = s.mode === "tri" ? PRESETS : DUO_PRESETS;
    var current = (s.mode === "tri" ? [s.dark, s.mid, s.light] : [s.dark, s.light]).join().toLowerCase();
    $("presets").querySelectorAll(".preset").forEach(function (b, i) {
      b.setAttribute("aria-label", "Use colours " + set[i].join(", "));
      b.setAttribute("aria-pressed", set[i].join().toLowerCase() === current);   // the stroke marks the preset in use
      b.firstChild.innerHTML = set[i].map(function (c) { return '<i style="background:' + c + '"></i>'; }).join("");
    });
    $("colours").dataset.off = s.mode === "original";
    var png = s.format === "png";
    $("quality").disabled = png;
  }

  function bind() {
    SLIDERS.forEach(function (k) {
      var slider = $(k);
      slider.addEventListener("input", function () {
        s[k] = +slider.value;
        if (touching) sliding = true;
        if (k !== "quality") update();
      });
      function set(v) {
        v = Math.min(+slider.max, Math.max(+slider.min, Math.round(v)));
        if (v !== +slider.value) { slider.value = v; slider.dispatchEvent(new Event("input")); }
      }
      // arrow keys nudge by 1 (the browser's own), or 10 with Shift
      slider.addEventListener("keydown", function (e) {
        var dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (!dir || !e.shiftKey) return;
        e.preventDefault(); set(s[k] + dir * 10);
      });
      // mouse: the photo redraws at draft size while the bar is held, full size on release
      slider.addEventListener("pointerdown", function (e) { if (e.pointerType === "mouse") sliding = true; });
      // touch: foundations-components.js moves the slider (sideways drags only, so a swipe down
      // can still close the menu); here, only note the finger so the photo redraws at draft size
      slider.closest(".slider").addEventListener("pointerdown", function (e) { touching = e.pointerType !== "mouse"; });
    });
    // letting go of any slider: back to the full-size preview
    ["pointerup", "pointercancel"].forEach(function (t) {
      window.addEventListener(t, function () { touching = false; if (sliding) { sliding = false; update(); } });
    });
    ["mode", "format"].forEach(function (id) {
      $(id).querySelectorAll("button").forEach(function (b) {
        b.addEventListener("click", function () { s[id] = b.dataset.value; syncControls(); if (id !== "format") update(); });
      });
      // tab bar keys: Left/Right (wrapping), Home and End pick a tab and move focus to it
      $(id).addEventListener("keydown", function (e) {
        var tabs = Array.prototype.slice.call($(id).querySelectorAll("button"));
        var i = tabs.indexOf(document.activeElement), next = -1;
        if (i < 0) return;
        if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
        else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = tabs.length - 1;
        if (next < 0) return;
        e.preventDefault();
        tabs[next].click();
        tabs[next].focus();
      });
    });
    ["dark", "mid", "light"].forEach(function (k) {
      $("c-" + k).addEventListener("input", function () { s[k] = $("c-" + k).value; $("c-" + k + "-hex").value = s[k].toUpperCase(); fitText($("c-" + k + "-hex")); update(); });
      $("c-" + k + "-hex").addEventListener("input", function () { fitText($("c-" + k + "-hex")); });
      $("c-" + k + "-hex").addEventListener("change", function () {
        var v = $("c-" + k + "-hex").value.trim();
        if (v[0] !== "#") v = "#" + v;
        if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
        if (/^#[0-9a-f]{6}$/i.test(v)) { s[k] = v.toLowerCase(); update(); }
        syncControls();
      });
    });
    // one row of preset buttons; their chips are redrawn for the current mode in syncControls
    PRESETS.forEach(function (p, i) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "preset sq";
      b.innerHTML = '<span class="chips"></span>';
      b.addEventListener("click", function () {
        if (s.mode === "tri") { s.dark = PRESETS[i][0]; s.mid = PRESETS[i][1]; s.light = PRESETS[i][2]; }
        else { s.dark = DUO_PRESETS[i][0]; s.light = DUO_PRESETS[i][1]; }
        syncControls(); update();
      });
      $("presets").appendChild(b);
    });

    var file = $("file");
    $("choose").addEventListener("click", function () { file.click(); });
    $("choose-start").addEventListener("click", function () { file.click(); });
    file.addEventListener("change", function () { loadFile(file.files[0]); file.value = ""; });
    $("export-download").addEventListener("click", download);

    var stage = $("stage");
    stage.addEventListener("dragover", function (e) { e.preventDefault(); stage.classList.add("drop"); });
    stage.addEventListener("dragleave", function () { stage.classList.remove("drop"); });
    stage.addEventListener("drop", function (e) { e.preventDefault(); stage.classList.remove("drop"); if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });
    document.addEventListener("paste", function (e) {
      var items = (e.clipboardData && e.clipboardData.files) || [];
      if (items[0]) loadFile(items[0]);
    });

    // press and hold the photo to compare with the original
    var pv = $("preview");
    // Desktop only: phones and tablets have no compare, so the photo is just a picture.
    pv.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "mouse") return;
      pv.setPointerCapture(e.pointerId); showOriginal = true; update();
    });
    function release() { if (!showOriginal) return; showOriginal = false; update(); }
    pv.addEventListener("pointerup", release);
    pv.addEventListener("pointercancel", release);

    document.addEventListener("keydown", function (e) {
      if (e.target.tagName === "INPUT" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "d") { e.preventDefault(); download(); }
    });
    window.addEventListener("resize", fitPreview);
    // the photo area changes size when the panel opens or closes
    if ("ResizeObserver" in window) new ResizeObserver(fitPreview).observe(stage);
  }

  // ---------- rail and panel ----------
  // A section icon opens the panel scrolled to that section; with the panel
  // open it scrolls there instead; clicking the selected icon closes the panel.
  // Scrolling the panel by hand moves the selection to the section in view.
  function initRail() {
    var app = document.querySelector(".app"), panel = $("panel"), body = $("panel-body");
    var buttons = Array.prototype.slice.call(document.querySelectorAll(".rail-btn[data-section]"));
    var names = buttons.map(function (b) { return b.dataset.section; });
    var current = null, jumping = false, jumpTimer = 0;
    var reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

    function select(name) {
      current = name;
      if (name) panel.dataset.section = name; else delete panel.dataset.section;   // phones show only this section
      // screen readers hear "expanded" on the icon whose section is open, "collapsed" on the others
      buttons.forEach(function (b) { b.setAttribute("aria-expanded", b.dataset.section === name); });
    }
    function topOf(name) { return $("sec-" + name).offsetTop - parseFloat(getComputedStyle(body).paddingTop); }
    // While the panel scrolls itself to a section, the selection stays on the
    // section clicked (the last ones can't reach the top of the panel).
    function jumpTo(name, smooth) {
      if (MOBILE.matches) { body.scrollTop = 0; return; }   // one section at a time: start at its top
      smooth = smooth && !reduceMotion.matches;
      jumping = true; clearTimeout(jumpTimer);
      body.scrollTo({ top: topOf(name), behavior: smooth ? "smooth" : "auto" });
      jumpTimer = setTimeout(function () { jumping = false; }, smooth ? 700 : 50);
    }
    function open(name) { showSheet(panel); app.classList.add("open"); select(name); jumpTo(name, false); }
    function close(instant) { hideSheet(panel, instant); app.classList.remove("open"); select(null); }
    // the close-panel button in the panel's header; focus goes back to the rail icon that was selected
    $("close-panel").addEventListener("click", function () {
      var was = current && document.querySelector('.rail-btn[data-section="' + current + '"]');
      close();
      if (was) was.focus();
    });

    buttons.forEach(function (b) {
      b.addEventListener("click", function () {
        var name = b.dataset.section;
        if (!isShown(panel)) open(name);
        else if (name === current) close();
        else { select(name); jumpTo(name, true); }
      });
    });

    // the person takes over scrolling: follow them again straight away
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach(function (t) {
      body.addEventListener(t, function () { jumping = false; }, { passive: true });
    });
    body.addEventListener("scroll", function () {
      if (jumping || !isShown(panel) || MOBILE.matches) return;   // phones: scrolling stays within one section
      // The marker line slides from the top of the panel to the bottom as it
      // scrolls, so every section gets selected on the way down, even the
      // last ones that can never reach the top.
      var max = Math.max(1, body.scrollHeight - body.clientHeight);
      var pad = parseFloat(getComputedStyle(body).paddingTop);
      var line = body.scrollTop + pad + (body.clientHeight - pad) * Math.min(1, body.scrollTop / max);
      var pick = names[0];
      names.forEach(function (n) { if ($("sec-" + n).offsetTop <= line + 1) pick = n; });
      if (pick !== current) select(pick);
    }, { passive: true });

    // phones: swipe the sheet down to close it
    swipeToClose(panel, body, close);

    select(null);
    // the panel starts closed on every screen size
    return { close: close };
  }

  // Dragging a bottom sheet down (from the grabber, or from the top of its
  // scrolled content) moves it with the finger; let go far enough and it closes.
  // ---------- phone sheets: slide in and out ----------
  // Rules from Emil Kowalski's gestures skill: the iOS sheet curve (Vaul's) over 500ms,
  // transitions rather than keyframes so a sheet can be turned around mid-slide, a sheet
  // leaves the way it came (down), and a quick snap back when a swipe doesn't close it.
  // Phone menus (9 November) float above the bar: they fade in over the same 500ms
  // while rising RISE px, and fade out sinking the same way.
  // Reduced motion: they fade without moving. Desktop: the Export dialog has no animation; the
  // panel's slide is in the CSS (--panel-motion), and here it only stays visible until it's done.
  var SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)", SNAP_EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
  var REDUCE = matchMedia("(prefers-reduced-motion: reduce)");
  var RISE = 8;   // space/100
  var PANEL_MS = 200;   // same as --panel-motion in index.html
  function animates() { return MOBILE.matches; }
  function rise() { return REDUCE.matches ? 0 : RISE; }
  function settle(el) { el.style.transition = ""; el.style.transform = ""; el.style.opacity = ""; }
  function offset(el) { var m = /translateY\((-?[\d.]+)px\)/.exec(el.style.transform); return m ? +m[1] : 0; }
  function slide(el, to, ms, ease, done, opacity) {
    var token = (el._slide || 0) + 1; el._slide = token;
    el.style.transition = "transform " + ms + "ms " + ease + ", opacity " + ms + "ms " + ease;
    el.style.transform = "translateY(" + to + "px)";
    el.style.opacity = opacity == null ? "" : opacity;
    var finish = function () { if (el._slide !== token) return; el._slide++; done && done(); };
    el.addEventListener("transitionend", function te(e) { if (e.target === el) { el.removeEventListener("transitionend", te); finish(); } });
    setTimeout(finish, ms + 80);   // in case transitionend never fires
  }
  // The panel shows and hides with `hidden`; the Export dialog is the browser's own
  // dialog, opened as a modal (focus stays inside it) and closed with close().
  function isDialog(el) { return el.tagName === "DIALOG"; }
  function isOut(el) { return isDialog(el) ? !el.open : el.hidden; }
  function reveal(el) { if (isDialog(el)) { if (!el.open) el.showModal(); } else el.hidden = false; }
  function conceal(el) { if (isDialog(el)) { if (el.open) el.close(); } else el.hidden = true; }
  function isShown(el) { return !isOut(el) && !el.dataset.closing; }
  function showSheet(el) {
    var wasClosing = !!el.dataset.closing;
    delete el.dataset.closing;
    reveal(el);
    if (!animates()) { el._slide = (el._slide || 0) + 1; settle(el); return; }
    if (!wasClosing) {   // start faded out, a little low; mid-close it turns around from where it is
      el.style.transition = "none"; el.style.transform = "translateY(" + rise() + "px)"; el.style.opacity = "0"; el.offsetHeight;
    }
    slide(el, 0, 500, SHEET_EASE, function () { settle(el); }, "1");
  }
  function hideSheet(el, instant) {
    if (isOut(el)) return;
    if (!instant && !MOBILE.matches && !isDialog(el) && !REDUCE.matches) {   // desktop panel: hide it once it's behind the rail
      var token = (el._slide || 0) + 1; el._slide = token;   // opening it again mid-way cancels this
      el.dataset.closing = "1";
      setTimeout(function () { if (el._slide === token) { delete el.dataset.closing; conceal(el); } }, PANEL_MS + 50);
      return;
    }
    if (instant || !animates()) { el._slide = (el._slide || 0) + 1; delete el.dataset.closing; conceal(el); settle(el); return; }
    el.dataset.closing = "1";
    // the dialog fades out as an ordinary (non-modal) one, so the page answers taps straight away
    if (isDialog(el) && el.matches(":modal")) { var t = el.style.transform, o = el.style.opacity; el.close(); el.show(); el.style.transform = t; el.style.opacity = o; }
    slide(el, offset(el) + rise(), 500, SHEET_EASE, function () { delete el.dataset.closing; conceal(el); settle(el); }, "0");   // from wherever a swipe left it
  }
  function resetSheetsOnResize() {   // crossing the phone/desktop line mid-slide: finish at once
    MOBILE.addEventListener("change", function () {
      document.querySelectorAll(".panel, .dialog-wrap").forEach(function (el) {
        el._slide = (el._slide || 0) + 1; settle(el);
        if (el.dataset.closing) { delete el.dataset.closing; conceal(el); }
      });
    });
  }

  // Swipe down to close. The sheet follows the finger exactly; on release it closes if
  // dragged 40% of its height or flicked down quickly, otherwise it snaps back.
  function swipeToClose(sheet, scroller, onClose) {
    var startY = null, startX = 0, locked = false, dy = 0, lastY = 0, lastT = 0, speed = 0;
    sheet.addEventListener("touchstart", function (e) {
      if (!MOBILE.matches || e.touches.length !== 1 || sheet.dataset.closing) return;
      startX = e.touches[0].clientX; locked = false;   // a sideways move belongs to a slider, never the menu
      var fromGrabber = e.target.classList.contains("grabber");
      startY = (fromGrabber || !scroller || scroller.scrollTop <= 0) ? e.touches[0].clientY : null;
      dy = 0; speed = 0; lastY = startY; lastT = e.timeStamp;
    }, { passive: true });
    sheet.addEventListener("touchmove", function (e) {
      if (startY === null) return;
      var y = e.touches[0].clientY;
      dy = y - startY;
      if (!locked) {   // wait for a clear direction before moving the menu
        var dx = e.touches[0].clientX - startX;
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        if (Math.abs(dx) > Math.abs(dy)) { startY = null; return; }
        locked = true;
      }
      if (e.timeStamp > lastT) { speed = (y - lastY) / (e.timeStamp - lastT); lastY = y; lastT = e.timeStamp; }
      if (dy <= 0) { sheet.style.transition = "none"; sheet.style.transform = ""; if (dy < -4) startY = null; return; }   // dragging up scrolls as usual
      if (e.cancelable) e.preventDefault();
      sheet._slide = (sheet._slide || 0) + 1;   // the finger takes over from any slide in progress
      sheet.style.transition = "none";
      sheet.style.transform = "translateY(" + dy + "px)";
    }, { passive: false });
    function end() {
      if (startY === null) return;
      startY = null;
      if (dy <= 0) { settle(sheet); return; }
      if (dy > sheet.offsetHeight * 0.4 || speed > 0.5) onClose();   // 0.5px per ms = a flick
      else if (REDUCE.matches) settle(sheet);
      else slide(sheet, 0, 200, SNAP_EASE, function () { settle(sheet); });
    }
    sheet.addEventListener("touchend", end);
    sheet.addEventListener("touchcancel", function () { startY = null; settle(sheet); });
  }

  // ---------- Export dialog ----------
  // The rail's Download button opens it (and shows as selected while it's
  // open); clicking it again, Esc, the phone's back gesture, or a click anywhere
  // outside closes it. The dialog's own Download button saves the file and closes it.
  // While it's open the rest of the page can't be reached (the browser's modal dialog),
  // so on phones a tap on a bar button behind it is passed on to that button. On desktop
  // the whole window is dimmed, so a click on a rail button only closes it.
  function initExport(rail) {
    var wrap = $("export-dialog"), railBtn = $("download");
    function isOpen() { return isShown(wrap); }
    function open() {
      if (MOBILE.matches) rail.close(true);   // on phones only one sheet shows at a time: swap without a slide out
      showSheet(wrap); railBtn.setAttribute("aria-expanded", "true");
      // focus lands on the Export heading (it has autofocus), not on a button, so no focus ring
      // shows on JPG when the dialog is opened by a tap or click; Tab moves on to the controls
      $("export-title").focus();
    }
    function close(backToRail, instant) {
      if (!isOpen()) return;
      hideSheet(wrap, instant); railBtn.setAttribute("aria-expanded", "false");
      if (backToRail) railBtn.focus();
    }
    railBtn.setAttribute("aria-expanded", "false");
    railBtn.addEventListener("click", function () { if (isOpen()) close(); else open(); });
    $("export-download").addEventListener("click", function () { close(); });
    swipeToClose(wrap, null, function () { close(); });
    // Esc and the back gesture: close with the usual fade rather than at once
    wrap.addEventListener("cancel", function (e) { e.preventDefault(); close(true); });
    // closed by the browser itself (a repeated Esc): keep the rail button in step
    wrap.addEventListener("close", function () {
      if (!wrap.dataset.closing) { settle(wrap); railBtn.setAttribute("aria-expanded", "false"); }
    });
    // a press and release outside the dialog close it; on a phone's bar button, that button then acts
    function outside(e) {
      var r = wrap.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    }
    function buttonAt(x, y) {
      var hit = null;
      document.querySelectorAll(".rail .rail-btn").forEach(function (b) {
        var r = b.getBoundingClientRect();
        if (!b.disabled && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) hit = b;
      });
      return hit;
    }
    var pressedOutside = false;
    wrap.addEventListener("pointerdown", function (e) { pressedOutside = e.target === wrap && outside(e); });
    wrap.addEventListener("click", function (e) {
      if (!pressedOutside || e.target !== wrap || !outside(e)) return;
      pressedOutside = false;
      if (!MOBILE.matches) { close(); return; }   // desktop: outside only closes it
      var btn = buttonAt(e.clientX, e.clientY);
      if (btn === railBtn) { close(); return; }   // the Download button toggles it closed
      close(false, !!btn);   // tapping another bar icon swaps sheets without a slide out
      if (btn) btn.click();
    });
  }

  // ---------- squircle corners ----------
  // Smoothed ("squircle") corners, using the same geometry as Figma's corner
  // smoothing at 100%. Each .sq element gets its outline and a 1px-inset copy
  // as clip paths; CSS uses them to draw a crisp 1px border with smooth corners.
  // `o` shifts the shape up and left, for the focus ring that sits outside the edge.
  function squirclePath(w, h, radius, o) {
    o = o || 0;
    var budget = Math.min(w, h) / 2, r = Math.min(radius, budget), sm = 1;
    if (r <= 0) return "M" + -o + " " + -o + " H" + (w - o) + " V" + (h - o) + " H" + -o + " Z";
    var rad = function (deg) { return deg * Math.PI / 180; };
    var p = (1 + sm) * r;
    var arcMeasure = 90 * (1 - sm);
    var arc = Math.sin(rad(arcMeasure / 2)) * r * Math.sqrt(2);
    var alpha = (90 - arcMeasure) / 2;
    var p3p4 = r * Math.tan(rad(alpha / 2));
    var beta = 45 * sm;
    var c = p3p4 * Math.cos(rad(beta));
    var d = c * Math.tan(rad(beta));
    var b = (p - arc - c - d) / 3, a = 2 * b;
    if (p > budget) {
      var avail = budget - d - arc - c, b2 = avail - avail / 6;
      b = Math.min(b, b2); a = avail - b; p = Math.min(p, budget);
    }
    var f = function (n) { return +n.toFixed(3); };
    var abc = a + b + c, bc = b + c, ab = a + b;
    return [
      "M", f(w - p - o), f(-o),
      "c", f(a), 0, f(ab), 0, f(abc), f(d),
      "a", f(r), f(r), 0, 0, 1, f(arc), f(arc),
      "c", f(d), f(c), f(d), f(bc), f(d), f(abc),
      "L", f(w - o), f(h - p - o),
      "c", 0, f(a), 0, f(ab), f(-d), f(abc),
      "a", f(r), f(r), 0, 0, 1, f(-arc), f(arc),
      "c", f(-c), f(d), f(-bc), f(d), f(-abc), f(d),
      "L", f(p - o), f(h - o),
      "c", f(-a), 0, f(-ab), 0, f(-abc), f(-d),
      "a", f(r), f(r), 0, 0, 1, f(-arc), f(-arc),
      "c", f(-d), f(-c), f(-d), f(-bc), f(-d), f(-abc),
      "L", f(-o), f(p - o),
      "c", 0, f(-a), 0, f(-ab), f(d), f(-abc),
      "a", f(r), f(r), 0, 0, 1, f(arc), f(-arc),
      "c", f(c), f(-d), f(bc), f(-d), f(abc), f(-d),
      "Z"
    ].join(" ");
  }

  function radiusOf(el) {
    if (el.type === "color") return 4;   // radius/xs: colour swatch
    if (el.classList.contains("dialog") || el.classList.contains("sq-sheet")) return 16;   // radius/lg
    return 8;                            // radius/sm everywhere else
  }

  var MOBILE = matchMedia("(max-width: 1023px)");

  var RING = 2;   // focus ring width, outside the edge
  function shape(el) {
    // the exact layout size (unaffected by zoom or transforms), rounded up so a
    // fractional width (tooltip text) never gets its right edge shaved
    var cs = getComputedStyle(el), r = radiusOf(el);
    var w = Math.ceil(parseFloat(cs.width) - 0.01), h = Math.ceil(parseFloat(cs.height) - 0.01);
    if (!w || !h) return;
    var hh = h;
    el.style.setProperty("--sq-outer", "path('" + squirclePath(w, hh, r) + "')");
    el.style.setProperty("--sq-inner", "path('" + squirclePath(w - 2, hh - 2, r - 1) + "')");
    var ring = squirclePath(w + RING * 2, h + RING * 2, r + RING, RING);
    el.style.setProperty("--sq-ring", "path('" + ring + "')");
    // the band alone, in ::after's own coordinates (it starts 2px up and left):
    // the ring's outline with the element's outline cut out of it
    el.style.setProperty("--sq-band", "path(evenodd, '" + squirclePath(w + RING * 2, h + RING * 2, r + RING) + " " + squirclePath(w, h, r, -RING) + "')");
  }

  function initSquircles() {
    var els = document.querySelectorAll(".sq, .sq-sheet, input[type=color]");
    var ro = "ResizeObserver" in window ? new ResizeObserver(function (entries) { entries.forEach(function (e) { shape(e.target); }); }) : null;
    els.forEach(function (el) { shape(el); if (ro) ro.observe(el); });
    MOBILE.addEventListener("change", function () { els.forEach(shape); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { els.forEach(shape); });
  }

  // ---------- rail tooltips (desktop only) ----------
  // Each rail button's name, 16px to its right. After a short hover delay; once one has
  // shown, moving to the next button shows its tooltip straight away. Keyboard focus shows
  // it at once. It stays while the pointer is on the button or the tooltip itself (so the
  // pointer can move onto it, for people using screen magnifiers) or the button has focus,
  // and hides when they leave, on a click, or on Esc.
  function initTooltips() {
    var tip = $("tooltip"), box = tip.firstElementChild, timer = 0, coolTimer = 0, leaveTimer = 0, warm = false, current = null;
    var buttons = Array.prototype.slice.call(document.querySelectorAll(".rail .rail-btn"));
    function show(btn, instant) {
      clearTimeout(timer); clearTimeout(coolTimer); clearTimeout(leaveTimer);
      if (MOBILE.matches) return;
      var r = btn.getBoundingClientRect();
      box.textContent = btn.getAttribute("aria-label");
      tip.style.left = (r.right + 16) + "px";   // space/300
      tip.style.top = (r.top + r.height / 2) + "px";
      tip.classList.toggle("instant", instant || warm);
      if (tip.hidden) { tip.classList.remove("on"); tip.hidden = false; }
      tip.classList.add("on");
      current = btn; warm = true;
    }
    function hide() {
      clearTimeout(timer); clearTimeout(leaveTimer);
      if (!current) return;
      current = null; tip.classList.remove("on"); tip.hidden = true;
      coolTimer = setTimeout(function () { warm = false; }, 300);
    }
    // leaving the button: a moment's grace to cross the 16px gap onto the tooltip
    function leave() {
      clearTimeout(timer); clearTimeout(leaveTimer);
      if (current && document.activeElement === current && current.matches(":focus-visible")) return;   // still focused by keyboard
      leaveTimer = setTimeout(hide, 150);
    }
    tip.addEventListener("mouseenter", function () { clearTimeout(leaveTimer); });
    tip.addEventListener("mouseleave", leave);
    buttons.forEach(function (btn) {
      btn.addEventListener("mouseenter", function () {
        clearTimeout(timer); clearTimeout(leaveTimer);
        if (warm || current) show(btn, true); else timer = setTimeout(function () { show(btn, false); }, 500);
      });
      btn.addEventListener("mouseleave", leave);
      btn.addEventListener("focus", function () { if (btn.matches(":focus-visible")) show(btn, true); });
      btn.addEventListener("blur", hide);
      btn.addEventListener("pointerdown", hide);
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") hide(); });
    MOBILE.addEventListener("change", hide);
  }

  document.addEventListener("DOMContentLoaded", function () {
    bind();
    initTooltips();
    initExport(initRail());
    resetSheetsOnResize();
    syncControls();
    initSquircles();
    // start empty: no photo until one is chosen, dropped or pasted (the + in the middle asks for one)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncControls);   // re-measure hex fields once the font is in
  });
})();
