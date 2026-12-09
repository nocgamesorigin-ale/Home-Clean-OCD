#!/usr/bin/env python3
"""How much of each big picture is covered (alpha > 16): docs/reskin/opaque.json {source file: 0..1}.
A full-frame picture with no transparency is a backdrop (wall + floor), never the object itself;
tools/reskin_sheet.py reads this file. Needs Pillow (the UnityPy venv has it):

    <venv>/bin/python -I tools/reskin_opaque.py
"""
import json, os, glob
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = {}
files = glob.glob(os.path.join(ROOT, 'public/data/sprites/*.webp')) + glob.glob(os.path.join(ROOT, 'public/ocd/assets/sp/*.webp'))
for f in files:
    try:
        im = Image.open(f)
        w, h = im.size
        if w * h < 500 * 500:
            continue
        a = im.convert('RGBA').getchannel('A').resize((64, 64))
        out[os.path.relpath(f, ROOT)] = round(sum(1 for p in a.getdata() if p > 16) / 4096, 3)
    except Exception as e:
        print('skip', f, e)
os.makedirs(os.path.join(ROOT, 'docs/reskin'), exist_ok=True)
json.dump(out, open(os.path.join(ROOT, 'docs/reskin/opaque.json'), 'w'), indent=0, sort_keys=True)
print(len(out), 'pictures,', sum(1 for v in out.values() if v >= 0.99), 'fully covered')
