#!/usr/bin/env node
// Room art import: public/rooms/<Room>/ (ChatGPT pictures, full size) -> public/data/rooms/<Room>/
// (what the game loads) and the room entries of public/data/playlist.json.
//
//   node tools/rooms-import.mjs            every room folder
//   node tools/rooms-import.mjs Kitchen    one room
//
// bg_clean.png / bg_dirty.png  -> bg_*.jpg (macOS sips; copied as PNG when sips is missing)
// obj_<ID>_<name>_clean.png / _dirty.png  -> cropped to the object, at most 720 px, PNG.
//   * Full-frame object (same size as the background, object in its place, the rest transparent,
//     as the "keep only this object" prompt makes): its place and width in the room are measured
//     from the picture itself and written to playlist.json.
//   * Other object pictures (a lone object on its own canvas), or art marked "manual": true:
//     cropped and compressed, the position already in playlist.json is kept.
//   * Skins the player picks at the end of the level: obj_<ID>_<name>_skin2.png, _skin3.png
//     (same outline as _clean), written to art.skins.
//   * Every object: a white fringe on its outline is peeled off; "clip": [[x0,y0,x1,y1], …] in its
//     art keeps only those rectangles of the source picture (a sink without its counter slab).
// No dependencies: PNG decode / encode with node:zlib.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'public/rooms');
const OUT = join(ROOT, 'public/data/rooms');
const PLAYLIST = join(ROOT, 'public/data/playlist.json');
const MAX = 720;
const ALPHA_MIN = 16;

// ---- PNG ----------------------------------------------------------------------------------------
function readPng(file) {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file}: not a PNG`);
  let p = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, plte = null, trns = null;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p);
    const kind = b.toString('latin1', p + 4, p + 8);
    const data = b.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') [w, h, depth, type, interlace] = [data.readUInt32BE(0), data.readUInt32BE(4), data[8], data[9], data[12]];
    else if (kind === 'PLTE') plte = data;
    else if (kind === 'tRNS') trns = data;
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    p += 12 + len;
  }
  if (depth !== 8 || interlace) throw new Error(`${file}: only 8-bit non-interlaced PNG (got depth ${depth}, interlace ${interlace})`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!ch) throw new Error(`${file}: colour type ${type}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[y * stride + x - ch] : 0;
      const up = y ? px[(y - 1) * stride + x] : 0;
      const c = x >= ch && y ? px[(y - 1) * stride + x - ch] : 0;
      let v = row[x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) {
        const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * ch, d = i * 4;
    if (type === 6) px.copy(rgba, d, s, s + 4);
    else if (type === 2) { px.copy(rgba, d, s, s + 3); rgba[d + 3] = 255; }
    else if (type === 0) { rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s]; rgba[d + 3] = 255; }
    else if (type === 4) { rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s]; rgba[d + 3] = px[s + 1]; }
    else { const k = px[s]; rgba[d] = plte[k * 3]; rgba[d + 1] = plte[k * 3 + 1]; rgba[d + 2] = plte[k * 3 + 2]; rgba[d + 3] = trns && k < trns.length ? trns[k] : 255; }
  }
  return { w, h, rgba, alpha: type === 4 || type === 6 || !!trns };
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(kind, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(kind, 'latin1'), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, c]);
}
function writePng(file, { w, h, rgba }) {
  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 1; // Sub filter
    for (let x = 0; x < stride; x++) raw[y * (stride + 1) + 1 + x] = (rgba[y * stride + x] - (x >= 4 ? rgba[y * stride + x - 4] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

// ---- image ops ----------------------------------------------------------------------------------
/** A picture saved without transparency, usually with a fake grey/white checkerboard painted where
 * the background should be (ChatGPT edits do this): the light, colourless pixels joined to the
 * picture's edges become transparent. Returns how much was removed. */
function keyOutBackground(img) {
  const { w, h, rgba } = img;
  const bgLike = (i) => {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    return Math.min(r, g, b) >= 200 && Math.max(r, g, b) - Math.min(r, g, b) <= 22;
  };
  const gone = new Uint8Array(w * h);
  const stack = [];
  const push = (p) => { if (!gone[p] && bgLike(p * 4)) { gone[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop(), x = p % w, y = (p - x) / w;
    if (x) push(p - 1); if (x < w - 1) push(p + 1); if (y) push(p - w); if (y < h - 1) push(p + w);
  }
  // one more ring: the pale anti-aliased halo around the object
  const halo = [];
  for (let p = 0; p < w * h; p++) {
    if (gone[p]) continue;
    const x = p % w, y = (p - x) / w, i = p * 4;
    const near = (x && gone[p - 1]) || (x < w - 1 && gone[p + 1]) || (y && gone[p - w]) || (y < h - 1 && gone[p + w]);
    if (near && Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) >= 185 && Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) <= 30) halo.push(p);
  }
  for (const p of halo) gone[p] = 1;
  let n = 0;
  for (let p = 0; p < w * h; p++) if (gone[p]) { rgba[p * 4 + 3] = 0; n++; }
  img.alpha = true;
  return n / (w * h);
}

/** A dirty picture saved without transparency, whose clean twin has it: the clean outline, grown by
 * `grow` px, is the dirty picture's mask (safer than keying out light pixels on white objects: a
 * toilet, a washing machine). Returns how far apart the two outlines are (px), to warn on a mismatch. */
function maskFromTwin(img, twin, grow = 3) {
  const { w, h } = img;
  const on = new Uint8Array(w * h);
  for (let y = 0; y < Math.min(h, twin.h); y++) for (let x = 0; x < Math.min(w, twin.w); x++) if (twin.rgba[(y * twin.w + x) * 4 + 3] > ALPHA_MIN) on[y * w + x] = 1;
  for (let r = 0; r < grow; r++) {
    const add = [];
    for (let p = 0; p < w * h; p++) {
      if (on[p]) continue;
      const x = p % w, y = (p - x) / w;
      if ((x && on[p - 1]) || (x < w - 1 && on[p + 1]) || (y && on[p - w]) || (y < h - 1 && on[p + w])) add.push(p);
    }
    for (const p of add) on[p] = 1;
  }
  // how well the dirty picture's own (keyed) outline matches: compare bounding boxes
  const probe = { w, h, rgba: Buffer.from(img.rgba) };
  keyOutBackground(probe);
  const a = bbox(probe), b = bbox(twin);
  for (let p = 0; p < w * h; p++) if (!on[p]) img.rgba[p * 4 + 3] = 0;
  img.alpha = true;
  return a && b ? Math.max(Math.abs(a.x0 - b.x0), Math.abs(a.y0 - b.y0), Math.abs(a.x1 - b.x1), Math.abs(a.y1 - b.y1)) : 0;
}

/** White fringe left by ChatGPT's cut-outs: rings of near-white, colourless pixels on the object's
 * outline are peeled off (strict thresholds, so cream or chrome surfaces stay). */
function defringe(img, rings = 8) {
  const { w, h, rgba } = img;
  let n = 0;
  for (let r = 0; r < rings; r++) {
    const peel = [];
    for (let p = 0; p < w * h; p++) {
      const i = p * 4;
      if (rgba[i + 3] <= ALPHA_MIN) continue;
      const lo = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]), hi = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
      if (lo < 225 || hi - lo > 14) continue;
      const x = p % w, y = (p - x) / w, t = (q) => rgba[q * 4 + 3] <= ALPHA_MIN;
      if ((x && t(p - 1)) || (x < w - 1 && t(p + 1)) || (y && t(p - w)) || (y < h - 1 && t(p + w))) peel.push(p);
    }
    if (!peel.length) break;
    for (const p of peel) rgba[p * 4 + 3] = 0;
    n += peel.length;
  }
  return n;
}

/** art.clip: keep only these rectangles [x0, y0, x1, y1] (pixels of the source canvas), e.g. a sink
 * without the counter slab it was cut out with; the rest becomes transparent. */
function clip(img, rects, feather = 12) {
  const { w, h, rgba } = img;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // soft edge: full inside, fading to nothing over `feather` px at a rectangle's border
    let k = 0;
    for (const [x0, y0, x1, y1] of rects) {
      const d = Math.min(x - x0, x1 - x, y - y0, y1 - y);
      if (d >= 0) k = Math.max(k, Math.min(1, (d + 1) / feather));
    }
    const i = (y * w + x) * 4 + 3;
    rgba[i] = Math.round(rgba[i] * k);
  }
}

function bbox(img) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.rgba[(y * img.w + x) * 4 + 3] > ALPHA_MIN) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}
function crop(img, b) {
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) img.rgba.copy(rgba, y * w * 4, ((b.y0 + y) * img.w + b.x0) * 4, ((b.y0 + y) * img.w + b.x1 + 1) * 4);
  return { w, h, rgba };
}
/** Area-average downscale (premultiplied, so no dark fringes on the edges). */
function shrink(img, max) {
  const s = Math.min(1, max / Math.max(img.w, img.h));
  if (s >= 1) return img;
  const w = Math.max(1, Math.round(img.w * s)), h = Math.max(1, Math.round(img.h * s));
  const acc = new Float64Array(w * h * 5);
  for (let y = 0; y < img.h; y++) {
    const ty = Math.min(h - 1, Math.floor((y * h) / img.h));
    for (let x = 0; x < img.w; x++) {
      const tx = Math.min(w - 1, Math.floor((x * w) / img.w)), i = (y * img.w + x) * 4, a = img.rgba[i + 3] / 255, o = (ty * w + tx) * 5;
      acc[o] += img.rgba[i] * a; acc[o + 1] += img.rgba[i + 1] * a; acc[o + 2] += img.rgba[i + 2] * a; acc[o + 3] += a; acc[o + 4]++;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 5, a = acc[o + 3];
    if (a > 0) { rgba[i * 4] = acc[o] / a; rgba[i * 4 + 1] = acc[o + 1] / a; rgba[i * 4 + 2] = acc[o + 2] / a; }
    rgba[i * 4 + 3] = Math.round((a / acc[o + 4]) * 255);
  }
  return { w, h, rgba };
}

// ---- import -------------------------------------------------------------------------------------
const pl = JSON.parse(readFileSync(PLAYLIST, 'utf8'));
const only = process.argv[2];
const log = [];
const r4 = (v) => Math.round(v * 10000) / 10000;

for (const room of pl.rooms) {
  const dir = join(SRC, room.code);
  if ((only && room.code !== only) || !existsSync(dir)) continue;
  const out = join(OUT, room.code);
  mkdirSync(out, { recursive: true });
  const files = readdirSync(dir);
  // background
  let W = room.bg?.w ?? 1024, H = room.bg?.h ?? 1536;
  const bgs = {};
  for (const v of ['clean', 'dirty']) {
    if (!files.includes(`bg_${v}.png`)) continue;
    const src = join(dir, `bg_${v}.png`);
    const head = readFileSync(src).subarray(16, 24);
    [W, H] = [head.readUInt32BE(0), head.readUInt32BE(4)];
    try {
      execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', src, '--out', join(out, `bg_${v}.jpg`)], { stdio: 'ignore' });
      bgs[v] = `r:${room.code}/bg_${v}.jpg`;
    } catch {
      copyFileSync(src, join(out, `bg_${v}.png`));
      bgs[v] = `r:${room.code}/bg_${v}.png`;
    }
  }
  if (bgs.clean && bgs.dirty) room.bg = { ...room.bg, w: W, h: H, dirty: bgs.dirty, clean: bgs.clean };
  else if (bgs.clean || bgs.dirty) log.push(`${room.code}: only one background (bg_clean + bg_dirty needed), background not changed`);

  // objects
  for (const it of room.items) {
    // (art made before the sheet renumbered the object keeps its file names: artId)
    const id = String(it.artId ?? it.id).padStart(2, '0');
    const pick = (v) => files.find((f) => f.startsWith(`obj_${id}_`) && f.endsWith(`_${v}.png`));
    const fc = pick('clean'), fd = pick('dirty');
    if (!fc) { if (fd) log.push(`${room.code} #${it.id} ${it.name}: dirty picture without the clean one, skipped`); continue; }
    const imgs = { clean: readPng(join(dir, fc)), dirty: fd ? readPng(join(dir, fd)) : null };
    for (const [v, img] of Object.entries(imgs)) {
      if (!img || img.alpha) continue;
      const twin = v === 'dirty' ? imgs.clean : null;
      if (twin?.alpha && Math.abs(twin.w - img.w) <= 4 && Math.abs(twin.h - img.h) <= 4) {
        const off = maskFromTwin(img, twin);
        log.push(`${room.code} #${it.id} ${it.name}: dirty picture had no transparency — cut with the clean picture's outline${off > 12 ? ` (WARNING: the two outlines differ by ~${off}px, check it)` : ` (outlines match within ${off}px)`}`);
        continue;
      }
      const share = keyOutBackground(img);
      log.push(`${room.code} #${it.id} ${it.name}: ${v} picture had no transparency — its light background (checkerboard) was removed (${Math.round(share * 100)}% of the picture)`);
    }
    // other clean looks the player can pick (obj_<ID>_<name>_skin2.png, _skin3.png …), same outline as the clean one
    const skins = [2, 3, 4, 5].map((n) => ({ n, f: pick(`skin${n}`) })).filter((k) => k.f).map((k) => ({ ...k, img: readPng(join(dir, k.f)) }));
    for (const k of skins) {
      if (k.img.alpha) continue;
      if (imgs.clean.alpha && Math.abs(imgs.clean.w - k.img.w) <= 4 && Math.abs(imgs.clean.h - k.img.h) <= 4) maskFromTwin(k.img, imgs.clean);
      else keyOutBackground(k.img);
      log.push(`${room.code} #${it.id} ${it.name}: skin ${k.n} had no transparency — cut out`);
    }
    for (const img of [...Object.values(imgs), ...skins.map((k) => k.img)]) {
      if (!img) continue;
      if (it.art?.clip) clip(img, it.art.clip);
      defringe(img);
    }
    const boxes = [...Object.values(imgs), ...skins.map((k) => k.img)].filter(Boolean).map(bbox).filter(Boolean);
    if (!boxes.length) { log.push(`${room.code} #${it.id} ${it.name}: picture is empty, skipped`); continue; }
    const b = { x0: Math.min(...boxes.map((q) => q.x0)), y0: Math.min(...boxes.map((q) => q.y0)), x1: Math.max(...boxes.map((q) => q.x1)), y1: Math.max(...boxes.map((q) => q.y1)) };
    // a pixel or two off (1024 × 1535) is still the room's canvas
    const sameCanvas = Object.values(imgs).filter(Boolean).every((img) => Math.abs(img.w - W) <= 4 && Math.abs(img.h - H) <= 4);
    const fill = ((b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1)) / (W * H);
    const full = sameCanvas && fill < 0.5 && !it.art?.manual;
    const base = fc.replace(/_clean\.png$/, '');
    const art = { ...(it.art ?? {}) };
    delete art.cleanUnder;
    for (const [v, img] of Object.entries(imgs)) {
      if (!img) { delete art.dirty; continue; }
      writePng(join(out, `${base}_${v}.png`), shrink(crop(img, b), MAX));
      art[v] = `r:${room.code}/${base}_${v}.png`;
    }
    if (skins.length) {
      // picture skins replace the stand-in colour skins; names already given in playlist.json are kept
      const old = (art.skins ?? []).filter((k) => k.pic);
      art.skins = skins.map((k, i) => {
        writePng(join(out, `${base}_skin${k.n}.png`), shrink(crop(k.img, b), MAX));
        return { name: old[i]?.name ?? `Kiểu ${k.n}`, pic: `r:${room.code}/${base}_skin${k.n}.png` };
      });
      log.push(`${room.code} #${it.id} ${it.name}: ${skins.length + 1} skins`);
    }
    if (full) {
      Object.assign(art, { x: r4((b.x0 + b.x1 + 1) / 2 / W), y: r4((b.y0 + b.y1 + 1) / 2 / H), w: r4((b.x1 - b.x0 + 1) / W) });
      log.push(`${room.code} #${it.id} ${it.name}: placed from the picture (x ${Math.round(art.x * 100)}%, y ${Math.round(art.y * 100)}%, w ${Math.round(art.w * 100)}%)`);
    } else {
      if (art.x == null) Object.assign(art, { x: 0.5, y: 0.6, w: 0.3 });
      log.push(`${room.code} #${it.id} ${it.name}: ${it.art?.manual ? 'manual' : 'not a full-frame cut-out'}, position kept (x ${Math.round(art.x * 100)}%, y ${Math.round(art.y * 100)}%)`);
    }
    it.art = art;
  }
}
writeFileSync(PLAYLIST, JSON.stringify(pl, null, 2) + '\n');
console.log(log.join('\n') || 'nothing to import');
