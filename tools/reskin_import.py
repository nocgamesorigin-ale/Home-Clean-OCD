#!/usr/bin/env python3
"""Put the reskin art made by the team into the game.

    <venv with Pillow>/bin/python -I tools/reskin_import.py --map docs/reskin/reskin_map_v1.json \
        <person folder> [<person folder> ...]

A person folder holds `public/reskin/...`, `public/rooms/...` and a `tasks.json` (anywhere inside).
For every job marked done whose file is in the map, the picture is checked, its magenta background is
removed, it is cut back to the original aspect (the prompts leave even margins), scaled to the original
size and saved as WebP in public/data/reskin/ (sprites/<key>.webp, ocd/<file>, spine/<page>.webp); the
originals stay untouched and the game prefers the reskin while it is listed in
public/data/reskin/manifest.json (?reskin=0 shows the originals). Room pictures are copied into
public/rooms/<Room>/ (the old ones are kept in public/rooms/_old/<Room>/) — then run
`node tools/rooms-import.mjs <Room>`. A report is written to docs/reskin/import_report.json.
"""
import argparse, glob, json, os, shutil, time
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'data', 'reskin')


def coverage(im):
    a = im.getchannel('A').resize((64, 64))
    return sum(1 for p in a.getdata() if p > 16) / 4096


def key_magenta(im):
    """Flat #FF00FF background (asked for when the tool cannot make transparency) -> alpha."""
    small = im.convert('RGB').resize((48, 48))
    mag = lambda p: p[0] > 190 and p[2] > 190 and p[1] < 110
    # a picture that fills most of the frame leaves only a thin magenta border: look at the edge too
    rgb, (W, H) = im.convert('RGB'), im.size
    ring = [rgb.getpixel((x, y)) for k in range(64) for x, y in (
        (k * (W - 1) // 63, 2), (k * (W - 1) // 63, H - 3), (2, k * (H - 1) // 63), (W - 3, k * (H - 1) // 63))]
    if sum(1 for p in small.getdata() if mag(p)) < 48 * 48 * 0.05 and sum(1 for p in ring if mag(p)) < len(ring) * 0.5:
        return im, False
    r, g, b, a = im.split()
    rp, gp, bp, ap = r.load(), g.load(), b.load(), a.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            R, G, B = rp[x, y], gp[x, y], bp[x, y]
            m = min(R, B) - G  # how magenta
            if m > 120:
                ap[x, y] = 0
            elif m > 60:
                ap[x, y] = min(ap[x, y], int(255 * (120 - m) / 60))
                # pull the pink fringe back toward neutral
                gp[x, y] = min(255, G + (m - 60) // 2)
    return Image.merge('RGBA', (r, g, b, a)), True


def fit(im, w, h):
    """Cut the picture back to the original aspect (even margins), then scale it to w x h."""
    W, H = im.size
    want = w / h
    if abs(W / H - want) > 0.01:
        if W / H > want:
            nw = round(H * want)
            im = im.crop(((W - nw) // 2, 0, (W - nw) // 2 + nw, H))
        else:
            nh = round(W / want)
            im = im.crop((0, (H - nh) // 2, W, (H - nh) // 2 + nh))
    return im.resize((w, h), Image.LANCZOS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--map', default='docs/reskin/reskin_map.json')
    ap.add_argument('folders', nargs='+')
    ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    files = {f['file']: f for f in json.load(open(os.path.join(ROOT, a.map)))['files']}
    man_path = os.path.join(OUT, 'manifest.json')
    man = json.load(open(man_path)) if os.path.exists(man_path) else {'sprites': [], 'ocd': [], 'spine': []}
    sets = {k: set(man.get(k, [])) for k in ('sprites', 'ocd', 'spine')}
    report = {'imported': [], 'skipped': [], 'rooms': []}
    stamp = time.strftime('%Y%m%d')
    for folder in a.folders:
        tasks = glob.glob(os.path.join(folder, '**', 'tasks.json'), recursive=True)
        status = {}
        for t in tasks:
            for j in json.load(open(t)).get('jobs', []):
                status[j['output']] = (j.get('status'), j.get('note', ''))
        pub = next((d for d in glob.glob(os.path.join(folder, '**', 'public'), recursive=True) if os.path.isdir(d)), None)
        if not pub:
            print('no public/ in', folder)
            continue
        base = os.path.dirname(pub)
        # room pictures: copied as they are (rooms-import prepares them)
        for f in sorted(glob.glob(os.path.join(pub, 'rooms', '*', '*.png'))):
            rel = os.path.relpath(f, base)
            room = rel.split('/')[2]
            st = status.get(rel, ('done', ''))[0]
            if st != 'done':
                report['skipped'].append({'file': rel, 'why': f'status {st}'})
                continue
            dst = os.path.join(ROOT, rel)
            if not a.dry:
                if os.path.exists(dst):
                    old = os.path.join(ROOT, 'public', 'rooms', '_old', f'{room}_{stamp}', os.path.basename(dst))
                    if not os.path.exists(old):
                        os.makedirs(os.path.dirname(old), exist_ok=True)
                        shutil.copyfile(dst, old)
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(f, dst)
            report['rooms'].append(rel)
        # in-level pictures and tools
        for f in sorted(glob.glob(os.path.join(pub, 'reskin', '**', '*.png'), recursive=True)):
            rel = os.path.relpath(f, base)
            m = files.get(rel)
            st, note = status.get(rel, (None, ''))
            if not m:
                report['skipped'].append({'file': rel, 'why': 'not in the map'})
                continue
            if st != 'done':
                report['skipped'].append({'file': rel, 'why': f'status {st}: {note}'[:200]})
                continue
            if not m.get('replaces'):
                report['skipped'].append({'file': rel, 'why': 'design sheet only (master of a dirty picture)'})
                continue
            im = Image.open(f).convert('RGBA')
            im, keyed = key_magenta(im)
            src = os.path.join(ROOT, m['src'])
            orig = Image.open(src).convert('RGBA') if os.path.exists(src) else None
            oc = coverage(orig) if orig else 0.5
            nc = coverage(im)
            # a backdrop must stay a backdrop, a cut-out must stay a cut-out
            if oc >= 0.99 and nc < 0.9:
                report['skipped'].append({'file': rel, 'why': f'the original fills the frame (backdrop) but the new picture is a cut-out ({nc:.2f})'})
                continue
            if oc < 0.85 and nc >= 0.985:
                report['skipped'].append({'file': rel, 'why': f'no transparent background (covers {nc:.2f}, original {oc:.2f})'})
                continue
            w, h = m['w'], m['h']
            out = fit(im, w, h)
            src_kind = m.get('source')
            if m['role'] == 'spine':
                kind, name = 'spine', m['replaces'] + '.webp'
            elif src_kind == 'ocd':
                kind, name = 'ocd', os.path.basename(m['src'])
            else:
                kind, name = 'sprites', m['replaces'] + '.webp'
            dst = os.path.join(OUT, kind, name)
            if not a.dry:
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                out.save(dst, 'WEBP', quality=88, method=4)
            sets[kind].add(name[:-5] if kind != 'ocd' else name)
            report['imported'].append({'file': rel, 'to': os.path.relpath(dst, ROOT), 'keyed': keyed, 'size': [w, h], 'from': list(im.size)})
    json.dump(report, open(os.path.join(ROOT, 'docs', 'reskin', 'import_report' + ('_dry' if a.dry else '') + '.json'), 'w'), ensure_ascii=False, indent=1)
    if not a.dry:
        os.makedirs(OUT, exist_ok=True)
        json.dump({k: sorted(v) for k, v in sets.items()}, open(man_path, 'w'), indent=0)
        json.dump(report, open(os.path.join(ROOT, 'docs', 'reskin', 'import_report.json'), 'w'), ensure_ascii=False, indent=1)
    by = {}
    for s in report['skipped']:
        k = s['why'].split(':')[0][:60]
        by[k] = by.get(k, 0) + 1
    print('imported', len(report['imported']), 'rooms', len(report['rooms']), 'skipped', len(report['skipped']), by)


if __name__ == '__main__':
    main()
