#!/usr/bin/env python3
"""Reskin plan for ChatGPT: docs/Reskin_ChatGPT.xlsx + docs/reskin/reskin_map.json + reference images.

For every object of the playlist (public/data/playlist.json) it lists the pictures its level draws
(Home Clean levels L_*, the Cleaning-OCD copy in public/ocd, Clean Perfect OCD levels C_*), sorts
them into object body / dirt and trash / parts / level backdrop / cleaning tools, gives each a fixed
file name (also used later in Unity) and a ChatGPT prompt, and copies the original picture next to
it as the reference to attach (docs/reskin_refs/...). The map file says which original sprite each
new file replaces, so the art can be dropped in automatically.

    python3 tools/reskin_sheet.py
"""
import collections, json, os, re, shutil, struct, unicodedata
import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, 'public', 'data')
OCD = os.path.join(ROOT, 'public', 'ocd', 'assets')
OUT_XLSX = os.path.join(ROOT, 'docs', 'Reskin_ChatGPT.xlsx')
OUT_MAP = os.path.join(ROOT, 'docs', 'reskin', 'reskin_map.json')
REFS = os.path.join(ROOT, 'docs', 'reskin_refs')
DROP = os.path.join(ROOT, 'public', 'reskin')
MIN_AREA = 150 * 150  # smaller bits (crumbs, sparks) keep the original picture

meta = json.load(open(os.path.join(D, 'sprites', 'meta.json')))
ocd_sp = json.load(open(os.path.join(OCD, 'sprites.json')))
playlist = json.load(open(os.path.join(D, 'playlist.json')))


def slug(s):
    s = s.replace('đ', 'd').replace('Đ', 'D')
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '_', s.lower()).strip('_')


def webp_size(fp):
    b = open(fp, 'rb').read(40)
    if b[12:16] == b'VP8X':
        return 1 + int.from_bytes(b[24:27], 'little'), 1 + int.from_bytes(b[27:30], 'little')
    if b[12:16] == b'VP8L':
        v = int.from_bytes(b[21:25], 'little')
        return (v & 0x3FFF) + 1, ((v >> 14) & 0x3FFF) + 1
    if b[12:16] == b'VP8 ':
        w, h = struct.unpack('<HH', b[26:30])
        return w & 0x3FFF, h & 0x3FFF
    return 0, 0


# ---- the objects: new design direction (EN, for the prompts), dirt, view ---------------------------
# design: how the NEW object differs from the original (shape details, main colour, accent, decoration)
OBJ = {
    1: ('rectangular living-room rug', 'a rug with softly rounded corners in teal and coral with a bold geometric Art-Deco pattern, cream tassels on the two short sides', 'caked mud and footprints, dark coffee and wine spills, thick grey dust, crumbs, pet hair, frayed and burnt edges, faded grey colours'),
    2: ('three-seat sofa', 'a curved Chesterfield-style sofa in mustard-yellow velvet with deep tufted buttons, rolled arms, round walnut legs and two patterned cushions', 'blackened faded fabric, rips with stuffing bursting out, mould spots, food and drink stains, thick dust, cobwebs'),
    3: ('coffee table', 'a round two-tier coffee table: light ash-wood top, mint-green painted base and brass trim on the edge', 'deep scratches, sticky drink rings, mould, dried food, thick dust, cobwebs, rubbish on top'),
    4: ('window', 'an arched-top window with a sage-green frame, small diamond-pattern glazing bars, a brass latch and a flower box under it', 'grimy cracked glass, thick cobwebs, peeling and blistered paint, bird droppings, black mould in the corners, dead flies'),
    5: ('TV set', 'a retro TV with strongly rounded corners, cream-and-orange cabinet, chrome knobs and tapered legs', 'cracked dusty screen, sticky fingerprints, greasy stains, thick dust, cockroaches, a broken door on the cabinet'),
    6: ('fireplace', 'a fireplace with a grey river-stone surround, a dark walnut mantel with carved corbels and a black iron grate', 'thick soot, piles of ash, cracked crumbling stones, cobwebs, moss and old rubbish'),
    7: ('kitchen sink', 'a wide single farmhouse sink in matte white ceramic with a brass gooseneck tap and a wooden draining board', 'limescale crust, thick grease, rotting food scraps, rust spots, murky brown water, mould on the seals'),
    8: ('base kitchen cabinet', 'shaker-style cabinet doors painted navy blue with brass cup handles and a light oak worktop edge', 'thick grease, black mould, water-swollen peeling wood, sticky stains, insects, cobwebs'),
    9: ('refrigerator', 'a retro rounded refrigerator in pastel mint with a long chrome handle and a cream trim line', 'mould patches, rotten food, rust, sticky grime, cobwebs, peeling stickers'),
    10: ('gas stove', 'a four-burner range cooker in glossy burgundy enamel with brass knobs and black cast-iron grates', 'burnt black grease, charred food, rust, soot, spilled sauces, cockroaches'),
    11: ('range hood', 'a chimney range hood in warm copper with riveted bands and a dark-wood trim', 'thick dripping grease, dust clumps, soot, cobwebs, dead insects'),
    12: ('microwave oven', 'a microwave with rounded corners in powder blue, a rounded window frame and a white dial panel', 'splattered sauce, rust, grease, mould inside, dust'),
    13: ('bathtub', 'a clawfoot bathtub, deep teal outside and white inside, gold lion feet and a gold tap', 'limescale rings, black mould, rust stains, murky water, hair clumps'),
    14: ('toilet', 'a toilet with a softly square bowl, black seat and lid, a slim cistern with a chrome push button', 'brown stains, thick limescale, mould, grime, insects'),
    15: ('urinal', 'a wall-hung oval urinal in pale-grey glaze with a brushed-steel flush valve', 'yellow-brown stains, limescale crust, grime, mould'),
    16: ('ventilation fan', 'a round wall fan grille in mint green with five curved blades and a chrome hub', 'dust clumps hanging from the blades, grease, cobwebs, rust'),
    17: ('bathroom basin with mirror', 'an oval vessel basin on a small wooden vanity with a round brass-framed mirror', 'limescale, toothpaste and soap scum, mould, rust, cracked foggy mirror'),
    18: ('washing machine', 'a front-loading washing machine in pastel lavender with a chrome door ring and a digital dial', 'rust, mould around the door seal, lint, soap scum, cobwebs, cockroaches'),
    19: ('bicycle', 'a city cruiser bicycle with a cream frame, a brown leather saddle, a wicker front basket and whitewall tyres', 'rust everywhere, caked mud, flat tyres, cobwebs, tangled weeds'),
    20: ('vintage car', 'a rounded 1960s compact coupe in cherry red with a white roof, round headlights and chrome bumpers', 'heavy rust, thick moss, dead leaves, bird droppings, mud, cracked glass, a flat tyre'),
    21: ('lawn mower', 'a push lawn mower in bright orange with a black grass bag, chunky grey wheels and a curved handle', 'caked wet grass, mud, rust, oil stains, dust'),
    22: ('tool pegboard rack', 'a pegboard tool rack painted mint with a wooden frame and colourful hooks', 'rust, thick dust, cobwebs, climbing vines, grease'),
    23: ('rolling tool cabinet', 'a rolling tool cabinet in royal blue with yellow drawer stripes and silver bar handles', 'rust, grease, peeling paint, old stickers, dust'),
    24: ('bed', 'an upholstered bed with a scalloped headboard in dusty pink velvet and white bedding', 'stained mattress, torn fabric, bed bugs, dust, mould'),
    25: ('bedroom carpet', 'a round shaggy rug in lavender with a white floral border', 'mud, stains, spilled drinks, hair, dust, burns'),
    26: ('wardrobe', 'a two-door wardrobe in sage green with arched door panels, gold knobs and turned feet', 'mould, cobwebs, peeling paint, climbing vines, dust'),
    27: ('teddy bear', 'a plush bear with longer bunny-like ears in caramel brown and a white polka-dot bow', 'matted wet fur, mud, food stains, torn seams with stuffing showing, dust'),
    28: ('split air conditioner', 'an indoor AC unit with a curved front panel in pearl white and a teal accent stripe', 'thick dust, black mould, grease, cobwebs, insects'),
    29: ('garden lawn and path', 'a garden path of round stepping stones bordered with small flower beds', 'overgrown weeds, rubbish, mud, dead leaves, broken stones'),
    30: ('swimming pool', 'a kidney-shaped pool with blue mosaic tiles and a wooden deck edge', 'thick green algae water, floating leaves and rubbish, cracked tiles, slime'),
    31: ('beehive', 'a wooden bee house painted sunny yellow with a red gabled roof', 'mud, cracks, old wax, dead bees, cobwebs'),
    32: ('garden fountain', 'a three-tier garden fountain in terracotta with blue mosaic bowls', 'green algae, moss, dead leaves, murky water, bird droppings'),
    33: ("horse's hoof", 'a hoof with a golden decorative horseshoe and shiny brass nails', 'caked mud and manure, overgrown cracked hoof wall, stones stuck in it, dirt'),
}

# ---- tools ---------------------------------------------------------------------------------------------
TOOL_KINDS = [  # (slug, match, name VI, new design EN)
    ('foam_shower', r'foam.?shower|soap.?shower|foam_?3|tool 3 foam|lacxaphong|soap|omo|foam.?cannon|power_foam|xa_phong|binh_bot', 'Bình xịt bọt', 'a foam cannon with a translucent pink bottle, a white trigger body and a wide flat nozzle'),
    ('shower', r'shower|water|hose|nozzle|vòi|wash ?gun|washgun|phun_nuoc|sung_phun|ong_nuoc', 'Vòi xịt nước', 'a pressure-washer wand in teal with a yellow trigger, a long chrome lance and a fan nozzle'),
    ('paint', r'paint', 'Súng phun sơn', 'a paint spray gun in silver with a green paint cup and a red trigger'),
    ('insect_spray', r'insect|killer|mouse.?killer|pesticide|bug|xit_kien|xit_gian|diet_giun', 'Bình xịt côn trùng', 'a bug-spray can in green with leaf graphics and a red cap'),
    ('foam_mix', r'mix|sponge', 'Bọt biển / chà bọt', 'a two-layer sponge, aqua soft side with a dark-blue scouring side'),
    ('brush', r'brush|bàn chải', 'Bàn chải', 'a scrub brush with a rounded lime-green body and stiff orange bristles'),
    ('cloth', r'cloth|towel|khan|khăn', 'Khăn lau', 'a microfibre cloth in purple with a stitched yellow border'),
    ('grinder', r'grinder|grinter|disc', 'Máy mài', 'an angle grinder in red with a black grip and a silver disc guard'),
    ('scraper', r'scraper|scrape|mud.?remover', 'Dao cạo', 'a putty scraper with a wooden handle and a blue blade guard'),
    ('vacuum', r'vac+u+m|suction|hut_bui|pump_machine', 'Máy hút', 'a handheld vacuum in white with lilac accents and a clear dust cup'),
    ('duster', r'duster|feather|broom', 'Chổi phủi bụi', 'a feather duster with rainbow feathers and a wooden handle'),
    ('wiper', r'wiper|squeegee', 'Cây gạt kính', 'a squeegee with a yellow handle and a black rubber blade'),
    ('screwdriver', r'screw', 'Tua vít', 'a screwdriver with a transparent orange handle and a chrome shaft'),
    ('scissors', r'scissor|keo', 'Kéo', 'garden scissors with turquoise handles'),
    ('saw', r'saw|chainsaw', 'Cưa', 'a saw with a red grip and a bright steel blade'),
    ('hammer', r'hammer|smash', 'Búa', 'a hammer with a two-tone wooden handle and a black head'),
    ('pliers', r'plier', 'Kìm', 'pliers with red-and-black rubber grips'),
    ('polisher', r'polish', 'Máy đánh bóng', 'an orbital polisher in yellow with a white foam pad'),
    ('blower', r'blow|tool 2\b|step 3|may_thoi', 'Máy thổi', 'a leaf blower in yellow and black with a long nozzle'),
    ('dustbin', r'dustbin|trash|bin\b|rác|thung_rac', 'Thùng rác', 'a round pedal bin in mint green with a black bag'),
    ('jack', r'hydraulic|jack', 'Kích thủy lực', 'a hydraulic floor jack in bright blue with a black handle'),
    ('match', r'match', 'Que diêm', 'a long match with a green head and a red matchbox'),
    ('hand', r'hand', 'Bàn tay', 'a cartoon glove hand in white with a light-blue cuff'),
]
TOOL_NAME = re.compile(r'(^|[^a-z])tool(?!rack)|brush|sponge|spray|shower|cloth|towel|vac+um|scraper|grinder|screwdriver|scissor|duster|wiper|squeegee|dustbin|tweezer|polisher|blower|nozzle|plier|killer', re.I)


def tool_kind(text):
    for k in TOOL_KINDS:
        if re.search(k[1], text, re.I):
            return k
    return None


def tool_kind_of(s):
    label = str(s['tool'] or '')
    k = tool_kind(label) or tool_kind(s['name'])
    if k:
        return k
    # a tool of its own (chisel, crowbar, rake…): named after the tool
    name = label if label and not GENERIC.search(label.split(' ')[0]) else s['name']
    sl = slug(re.sub(r'^Mask', '', name.split(' ')[0])) or 'tool'
    return (sl[:24], '', name, f'a redesigned {name.replace("_", " ").lower()} with a new shape, colour scheme, accent and decoration')


PARTLIKE = re.compile(r'sach|clean|new|door|screen|button|key_hole|^bar_|manh_ghep|^mi_00|^lv\d+_|grass_tile|tray_[a-d]$', re.I)
UI_CHROME = re.compile(r'button|frame|square|border|faster|popup|^bg|highlight|select|tick|arrow|lock|ads', re.I)
GENERIC = re.compile(r'^(visual|toolvisual|body|sprite|sprite \(\d+\)|object|posout|old|main|phase_\d+|tool ?\d*|art|machine|\d+)$', re.I)
SPINE_OBJECT = re.compile(r'cockroach|bee_|botfly|snail|insect|spider_web|bike|swimming_pool|fan_completed|full_clean_water|dirty_water|dirty_algae|climbing_vine|clump_of_grass|^wood_skel|flower_vase|gum_residue|tear_skel|cobweb|mosquito|fly_', re.I)

# ---- inventory -----------------------------------------------------------------------------------------


def node_level(lv):
    N = json.load(open(os.path.join(D, 'levels', lv + '.json')))['nodes']
    kids = collections.defaultdict(list)
    for i, n in enumerate(N):
        if n['parent'] >= 0:
            kids[n['parent']].append(i)
    # tools: Clean Perfect OCD = the steps' tools (not the parts carried on a tray / in the hand);
    # Home Clean = what sits under Tools/ or Drag/, and the icons of the tool chooser
    tool_root = {}
    if lv.startswith('C_'):
        ctrl = next((c for n in N for c in n['comps'] if c and c.get('t') == 'SpriteCleaningLevelController'), {})
        roots = {r['go'] for st in (ctrl.get('steps') or []) if st for r in (st.get('tools') or []) if r and r.get('go') is not None}
        for i in roots:
            if re.search(r'hand', N[i]['name'], re.I):
                continue
            st = [i]
            while st:
                j = st.pop()
                if j != i and any(c and c.get('t') == 'DragToTargetItem' for c in N[j]['comps']):
                    continue
                tool_root.setdefault(j, N[i]['name'])
                st += kids[j]
    else:
        for i, n in enumerate(N):
            segs = []
            j = i
            while j >= 0:
                segs.append(N[j]['name'])
                j = N[j]['parent']
            segs.reverse()
            for k, sg in enumerate(segs[:-1]):
                if sg in ('Tools', 'Tool') and k + 1 < len(segs):
                    tool_root[i] = segs[k + 1]
                    break
                # (Drag/ also holds the object's own draggable parts: only what is named like a tool)
                if sg == 'Drag' and k + 1 < len(segs) and TOOL_NAME.search('/'.join(segs[k + 1:])):
                    tool_root[i] = segs[k + 1]
                    break
                if sg == 'ChooseOptionTool':
                    tool_root[i] = 'icon'
                    break

    def path(i):
        p = []
        while i >= 0:
            p.append(N[i]['name'])
            i = N[i]['parent']
        return '/'.join(reversed(p))
    out, spines = {}, set()
    for i, n in enumerate(N):
        for c in n['comps']:
            if not c:
                continue
            if c.get('t') == 'SkeletonAnimation':
                sk = (c.get('skeletonDataAsset') or {}).get('skeleton')
                if sk:
                    spines.add(sk)
            if c.get('t') not in ('SpriteRenderer', 'Image'):
                continue
            key = c.get('sprite') if c.get('t') == 'SpriteRenderer' else (c.get('m_Sprite') or {}).get('sprite')
            if not isinstance(key, str) or key not in meta:
                continue
            m = meta[key]
            e = out.setdefault(key, {'key': key, 'name': re.sub(r'__[0-9a-f]{8}$', '', key), 'src': 'public/data/sprites/' + key + '.webp',
                                     'w': m['iw'], 'h': m['ih'], 'pivot': m['pivot'], 'gos': [], 'tool': None, 'ui': c.get('t') == 'Image', 'order': c.get('order', 0)})
            e['gos'].append(path(i))
            if i in tool_root:
                if tool_root[i] == 'icon':
                    # (the chooser's frame, buttons and highlight are UI, not tools)
                    if not UI_CHROME.search(e['name']):
                        e['tool'] = e['name']
                else:
                    e['tool'] = tool_root[i]
    return list(out.values()), sorted(spines)


def ocd_level(lv):
    L = json.load(open(os.path.join(OCD, 'levels', f'{lv}.json')))
    gos, comps = L['gos'], L['comps']
    tool_go = {}
    for c in comps.values():
        if c['k'] == 'MB' and c.get('s') == 'ToolVisual':
            st = [c['go']]
            while st:
                j = st.pop()
                tool_go.setdefault(j, gos[c['go']]['n'])
                st += gos[j].get('c', [])

    def path(g):
        p = []
        while g:
            p.append(str(gos[g]['n']))
            g = gos[g]['p']
        return '/'.join(reversed(p))
    out = {}
    for c in comps.values():
        if c['k'] != 'SR':
            continue
        sp = ocd_sp.get(c.get('sp'))
        if not sp:
            continue
        key = sp['f'][:-5]
        e = out.setdefault(key, {'key': key, 'name': str(sp.get('n') or key), 'src': 'public/ocd/assets/sp/' + sp['f'], 'w': sp['w'], 'h': sp['h'],
                                 'pivot': [sp['px'], sp['py']], 'gos': [], 'tool': None, 'ui': False, 'order': c.get('o', 0)})
        e['gos'].append(path(c['go']))
        segs = path(c['go']).split('/')
        if c['go'] in tool_go:
            e['tool'] = str(tool_go[c['go']])
        elif 'ToolBox' in segs:
            # (Steps/<step name>/ToolBox/...: the step names the tool, MaskWashGun, MaskOmo…)
            k = segs.index('ToolBox')
            e['tool'] = segs[k - 1] + ' ' + e['name']
    return list(out.values()), []


def spine_pages(sk):
    fp = os.path.join(D, 'spine', sk + '.atlas')
    if not os.path.exists(fp):
        return []
    pages = [l.strip() for l in open(fp, encoding='utf8', errors='ignore') if re.search(r'\.(png|webp)\s*$', l.strip())]
    res = []
    for p in pages:
        # (the page line is the exported file itself, or the original page name)
        f = os.path.join(D, 'spine', p)
        if not os.path.exists(f):
            f = os.path.join(D, 'spine', f'{sk}__{os.path.splitext(p)[0]}.webp')
        if os.path.exists(f):
            res.append(f)
    return res


OPAQUE = json.load(open(os.path.join(ROOT, 'docs', 'reskin', 'opaque.json'))) if os.path.exists(os.path.join(ROOT, 'docs', 'reskin', 'opaque.json')) else {}
# object id -> the key (prefix) of its clean picture, where the automatic choice took a backdrop or a small part
MASTER_BASE = {2: 'ghe_08__', 13: 'bon_tam_sach__8df8a9', 21: 'body_service_clean', 24: 'giuong_15__', 25: 'Layer_17__', 26: 'wardrobe_clean_close'}
DIRT = re.compile(r'nuoc_ban|vet_ban|_bui|^bui|^rac|_rac|reu|^bun|mang_nhen|dirt|dust|mud|stain|moss|rust|grease|foam|bubble|soap|water|wet|web|cobweb|spider|leaf|leaves|lá|grass|trash|garbage|rubbish|sticker|glue|tape|algae|mold|mould|slime|^ash|_ash\b|soot|^hair\b|_hair\b|crumb|splash|bẩn|insect|cockroach|roach|bee\b|fly|snail|newspaper|newspaper|ice_', re.I)
BG = re.compile(r'(^|[-_ ])bg|background|garage_empty|^floor|^wall|^sky|^ground', re.I)
CLEANISH = re.compile(r'clean|new|final|done|after|complete|sach|fixed|repair', re.I)


def state_of(name):
    n = name.lower()
    if re.search(r'foam|bubble|soap', n):
        return 'foam'
    if re.search(r'wet|water', n):
        return 'wet'
    if CLEANISH.search(n) and not re.search(r'dirty|old|broken', n):
        return 'clean'
    if re.search(r'dirty|dirt|old|broken|rust|moss|mud|dust|stain|crack|torn|tear|damag|grime|mold|mould|algae|burn|bẩn', n):
        return 'dirty'
    return '?'


# ---- prompts ------------------------------------------------------------------------------------------
STYLE = ('Art style: semi-realistic casual mobile cleaning / home-makeover game art (like the attached original), soft global illumination, '
         'light from the upper left, gentle ambient occlusion, crisp clean edges with no black outline, rich natural colours, high detail, painterly 3D-render finish. '
         'No text, no logo, no watermark, no people, no UI.')


VIEW_LOCK = ('VIEW LOCK (most important — the picture is dropped into the game exactly where the original was, so any change of angle makes it look wrong '
             'and breaks the feel): keep EXACTLY the viewing angle of IMAGE 1 — same camera height and tilt (front view, three-quarter view or top-down, as in IMAGE 1), '
             'same rotation and facing direction of the object, same perspective and vanishing direction, same foreshortening and depth, the SAME visible sides '
             '(never show a side that is hidden in IMAGE 1, never hide one that is visible), the same open / closed state of doors and lids, the same ground-contact '
             'line, the same light direction (soft key light from the upper left) and the shadow on the same side. Overlaid on IMAGE 1 at 50% opacity, the outer '
             'outline, the main edges, openings and every part the player touches must line up within about 3% of the canvas. Do not straighten, rotate, tilt, '
             'mirror, zoom, re-centre or re-frame it, and do not switch to a flatter or more dramatic angle. The new design changes the surface style and small '
             'shape details only — never the angle, the pose or the placement. ')


def size_rules(w, h, px, py):
    ar = w / h if h else 1
    near = '1024×1024' if 0.8 <= ar <= 1.25 else ('1024×1536 (portrait)' if ar < 1 else '1536×1024 (landscape)')
    target = 1 if 0.8 <= ar <= 1.25 else (2 / 3 if ar < 1 else 1.5)
    fit = ''
    if abs(ar - target) > 0.08:
        narrow = ar < target
        fit = (f'The original is {"narrower" if narrow else "wider"} than this size: do NOT stretch or squash the drawing to fill it — keep its true proportions, '
               f'draw the original {ar:.2f} frame in the centre and leave the extra space empty (transparent / magenta) evenly on '
               f'{"the left and right" if narrow else "the top and bottom"}; Claude cuts it back to the original frame. ')
    return (VIEW_LOCK + f'SIZE: generate at {near.split(" ")[0]} ({near.split(" ")[1].strip("()") if " " in near else "square"}) — the supported size closest to the original '
            f'{w}×{h} px (aspect {ar:.2f}); if your tool cannot use that size, use the LARGEST size it offers with the same orientation, never smaller than 1024 px on the '
            f'long side. A slightly different pixel size is fine (Claude rescales it to {w}×{h}); what matters is the aspect ratio and the SAME composition as IMAGE 1 '
            '(same relative position, size and margins of the drawing on the canvas). '
            + fit +
            f'The anchor point of the sprite is at {round(px * 100)}% from the left and {round((1 - py) * 100)}% from the top of the canvas: the part of the drawing that sits on that point in the '
            f'original must sit on the same point in yours. '
            'BACKGROUND: transparent (PNG with alpha) everywhere outside the drawing. If transparency is not possible, use a perfectly FLAT solid magenta (#FF00FF) '
            'background instead — one even colour, no gradient, texture, vignette or shadow — and do not use that magenta anywhere inside the drawing (Claude removes it). '
            'No floor, no wall, no ground shadow, no frame, nothing cut off at the edges.')


def tail(fname):
    return (f'\n\nOutput file name: {fname}\nWhen the image is ready, also give it to me as a downloadable PNG file named exactly "{fname}" '
            '(save it with Python under that name and give me the download link), keeping the full resolution and the transparency.')


REDESIGN = ('Make it clearly DIFFERENT from the original: change the shape details (edges, corners, bevels, proportions of sub-parts by up to ~10%, the style of handles / '
            'legs / panels / knobs — always seen from the same angle), use a different main colour palette (none of the original colours), a different accent colour and different decoration '
            '(patterns, trims, stripes, ornaments). Keep the same kind of object, the same viewing angle and perspective, the same overall footprint (outer bounding '
            'box within ±5%) and keep every part the player touches (doors, lids, knobs, screws, removable parts, openings) in the same place so the gameplay areas still fit.')


def p_master(o, r):
    return (f'I attach IMAGE 1 = {r["ref_name"]}: an original sprite of the {o["en"]} from my cleaning game (Vietnamese: {o["vi"]}). '
            f'Create a NEW design of this object, drawn in the same way: {o["design"]}. {REDESIGN} '
            f'STATE: perfectly clean, brand-new and shiny — this image is the MASTER design every other picture of this object will follow. '
            f'VIEW: exactly the same camera angle, perspective and orientation as IMAGE 1 (do not rotate it, do not show another side). '
            f'{size_rules(r["w"], r["h"], *r["pivot"])} {STYLE}' + tail(r['file']))


def dirty_text(o, extra=''):
    return (f'make it EXTREMELY dirty — far dirtier than IMAGE 1: {o["dirt"]}{extra}. The dirt must cover 80–90% of the visible surfaces in thick, layered, '
            'high-contrast grime (dark brown, black, greenish and rust tones), with drips, streaks, splatters, crusts and cracks, so cleaning it feels very satisfying. '
            'Keep it readable and game-friendly (no blood, no gore).')


def p_body(o, r, master):
    st = r['state']
    if st == 'clean':
        want = 'it shows the object CLEAN: make it perfectly clean, new and shiny.'
    elif st == 'foam':
        want = 'it shows the object covered with cleaning foam: cover the same areas with thick white soap foam and bubbles (the dirt underneath may still show slightly).'
    elif st == 'wet':
        want = 'it shows the object WET after rinsing: clean surface with water drops, running water streaks and a glossy wet shine.'
    elif st == 'dirty':
        want = 'it shows the object DIRTY: ' + dirty_text(o)
    else:
        want = ('copy the STATE of IMAGE 1 exactly (clean, half-cleaned, foamy, wet, broken or dirty — as you see it). If IMAGE 1 shows any dirt, rust, moss, stains, '
                'damage or rubbish: ' + dirty_text(o) + ' If IMAGE 1 is clean, keep it perfectly clean and shiny.')
    return (f'I attach IMAGE 1 = {r["ref_name"]} (the original picture: composition, size and state to copy) and IMAGE 2 = {master} (my NEW design of the {o["en"]}). '
            f'Redraw IMAGE 1 using the NEW design of IMAGE 2 — same shape, colours, materials and decorations as IMAGE 2 — but with exactly the composition of IMAGE 1: '
            f'same position on the canvas, same size, same angle and perspective, same parts open / closed / removed as in IMAGE 1. STATE: {want} '
            f'{size_rules(r["w"], r["h"], *r["pivot"])} {STYLE}' + tail(r['file']))


def p_dirt(o, r, master):
    kind = r['name']
    return (f'I attach IMAGE 1 = {r["ref_name"]}: an original DIRT / TRASH layer ("{kind}") that the game draws on top of the {o["en"]} (the player cleans it away), '
            f'and IMAGE 2 = {master} (the new design of the {o["en"]}, for colours and context only). Draw a NEW version of this layer: the same kind of dirt or trash, '
            'covering EXACTLY the same region with the same outline, size and position on the canvas (it must still line up with the object), transparent everywhere else. '
            'Make it look different from IMAGE 1 (new blotch shapes, new textures, new rubbish items or insects of the same kind) and MUCH dirtier: thicker, more layered, '
            f'darker, wetter-looking and more disgusting-but-game-friendly — {o["dirt"]}. If it is foam, make rich white foam with bubbles; if it is water, murky dirty water; '
            f'if it is an insect or rubbish item, a redesigned insect / item of the same size and pose. {size_rules(r["w"], r["h"], *r["pivot"])} {STYLE}' + tail(r['file']))


def p_part(o, r, master):
    st = r['state']
    state = ('clean and new' if st == 'clean' else 'EXTREMELY dirty, old and damaged: ' + o['dirt'] if st == 'dirty'
             else 'the same state as IMAGE 1 (if it is old, dirty or broken, make it EXTREMELY dirty: ' + o['dirt'] + '; if new, clean and shiny)')
    return (f'I attach IMAGE 1 = {r["ref_name"]}: an original separate PART / piece ("{r["name"]}") of the {o["en"]} (the player moves, removes or installs it), and '
            f'IMAGE 2 = {master} (my NEW design of the {o["en"]}). Redesign this part so it belongs to the new design of IMAGE 2 (same palette, materials and decoration), '
            'with different shape details, colour, accent and decoration from IMAGE 1, but the same kind of part, the same size, orientation and position on the canvas and '
            f'the same outline where it attaches to the object. STATE: {state}. {size_rules(r["w"], r["h"], *r["pivot"])} {STYLE}' + tail(r['file']))


def p_bg(o, r):
    return (f'I attach IMAGE 1 = {r["ref_name"]}: the original backdrop drawn behind the {o["en"]} inside the level. Create a NEW backdrop for the same place: same camera, '
            'perspective, horizon line and floor / wall layout, the same empty area where the object stands (nothing may stand there), but different materials, colours, '
            'wall decoration and props at the edges. Keep it calm and slightly blurred so the object stays the focus. Fill the whole canvas (no transparency here). '
            f'{size_rules(r["w"], r["h"], *r["pivot"]).split(" BACKGROUND:")[0]} {STYLE}' + tail(r['file']))


def p_spine(o, r, en, design):
    return (f'I attach IMAGE 1 = {r["ref_name"]}: a SPRITE SHEET (texture atlas) of an animated {en} from my game: every separate piece on it is cut out by the game '
            'using its exact rectangle. Repaint EVERY piece in a new design — ' + design + ' — with different colours, accent and decoration, '
            'but keep each piece EXACTLY in place: same position, same size, same outline and same rotation on the sheet, transparent gaps stay transparent; '
            'every piece keeps the same viewing angle, perspective, facing and light direction (upper left) as in IMAGE 1, so the animation still moves the same way; '
            f'do not add, remove, merge or move pieces. Exactly {r["w"]}×{r["h"]} px, PNG with alpha. {STYLE}' + tail(r['file']))


def p_tool(t, r, anchor=None):
    icon = ' This picture is the small ICON of the tool shown in the tool chooser: centred, fills about 80% of the canvas.' if r.get('ui') else ''
    follow = (f' I also attach IMAGE 2 = {anchor}: the NEW design of this tool, already made — follow it exactly (same colours, materials, decoration and style), '
              'only the part / pose / framing comes from IMAGE 1.') if anchor else ' This is the FIRST picture of this tool: it sets the new design for all the others.'
    return (f'I attach IMAGE 1 = {r["ref_name"]}: an original picture of a cleaning TOOL from my game ({t["vi"]}, part "{r["name"]}"). Redesign it as {t["design"]}.{follow} '
            'Make it clearly DIFFERENT from IMAGE 1: different shape details, main colour, accent colour and decoration (stickers, stripes, grips). Keep the same kind of '
            'tool, the same orientation and angle, the same size and position on the canvas, and keep the WORKING TIP (nozzle, bristles, blade, cloth corner, disc, bin '
            f'opening) on the same pixels as in IMAGE 1 — the game sprays / cleans from that point. STATE: clean, new, attractive product look.{icon} '
            f'{size_rules(r["w"], r["h"], *r["pivot"])} {STYLE}' + tail(r['file']))


# ---- build --------------------------------------------------------------------------------------------
def main():
    items = []
    for room in playlist['rooms']:
        for it in room['items']:
            items.append((room, it))
    obj_rows, tool_rows, spine_rows, maps = [], [], [], []
    owner = {}          # sprite key -> new file (first object that uses it)
    tool_seen = {}      # tool sprite key -> row
    spine_seen = {}
    tool_count = collections.Counter()
    for room, it in items:
        oid = it['id']
        if not it.get('level') or oid not in OBJ:
            continue
        en, design, dirt = OBJ[oid]
        o = {'en': en, 'design': design, 'dirt': dirt, 'vi': it['name']}
        oslug = f'o{oid:02d}_{slug(it["name"])}'
        rel = f'{room["code"]}/{oslug}'
        sprites, spines = ocd_level(it['level']) if it.get('src') == 'ocd' else node_level(it['level'])
        objs = [s for s in sprites if not s['tool'] and not s['ui'] and s['w'] * s['h'] >= MIN_AREA]
        # (new parts handed over by a tool step — a clean panel, a door, a button — belong to the object)
        for s in sprites:
            if s['tool'] and not tool_kind(str(s['tool'])) and not tool_kind(s['name']) and PARTLIKE.search(s['name']):
                s['tool'] = None
        tools = [s for s in sprites if s['tool'] and s['w'] * s['h'] >= 64 * 64]
        # a big picture with no transparency at all is the wall + floor behind the object (Home Clean /
        # Cleaning-OCD); Clean Perfect stage pictures are whole scenes, so they stay the object
        def backdrop(x):
            return it.get('src') != 'cpo' and OPAQUE.get(x['src'], 0) >= 0.99 and x['w'] * x['h'] >= 500 * 500
        biggest = max([s['w'] * s['h'] for s in objs if not BG.search(s['name']) and not backdrop(s)] or [1])
        for s in objs:
            if (BG.search(s['name']) and s['w'] * s['h'] >= biggest * 0.8) or backdrop(s):
                s['role'] = 'bg'
            elif DIRT.search(s['name']) and not re.search(r'main|body|step', s['name'], re.I) and not re.search(r'.+dirty', s['name'], re.I):
                # (table_dirty, vent_dirty… are dirty pictures of the object itself, not a layer over it)
                s['role'] = 'dirt'
            elif re.search(r'shadow|glow|light|^mask|square|^cursor', s['name'], re.I):
                s['role'] = 'part'
            elif s['w'] * s['h'] >= biggest * 0.35:
                s['role'] = 'body'
            else:
                s['role'] = 'part'
            s['state'] = state_of(s['name'] + ' ' + ' '.join(s['gos'][:2]))
        bodies = [s for s in objs if s['role'] == 'body']
        # stage pictures numbered in order (Clean Perfect / Cleaning-OCD): the last one is the clean result
        num = [s for s in bodies if re.fullmatch(r'\d+(_\d+)?', s['name'])]
        if num and not any(x['state'] == 'clean' for x in bodies):
            last = max(num, key=lambda s: [int(v) for v in s['name'].split('_')])
            last['state'] = 'clean'
        base = (sorted([s for s in bodies if s['state'] == 'clean'], key=lambda s: -s['w'] * s['h']) or sorted(bodies, key=lambda s: -s['w'] * s['h']) or
                sorted(objs, key=lambda s: -s['w'] * s['h']))
        base = base[0] if base else None
        # the clean picture of the object, picked by eye where the guess is wrong
        pick = MASTER_BASE.get(oid)
        if pick:
            hit = next((x for x in objs if x['key'].startswith(pick)), None)
            if hit:
                base = hit
                hit['state'] = 'clean'
                if hit['role'] == 'bg':
                    hit['role'] = 'body'
        n = collections.Counter()
        master_file = f'{oslug}_master.png'
        order = {'master': 0, 'body': 1, 'part': 2, 'dirt': 3, 'bg': 4}
        objs.sort(key=lambda s: (0 if s is base else order[s['role']], -s['w'] * s['h']))
        # the MASTER replaces its base picture only when that picture shows the object clean; a dirty /
        # foamy base keeps a row of its own and the master is a design sheet only
        # (also when the base picture is shared with an object listed earlier: that object makes its picture, this one still needs its own master)
        if base and (base['state'] != 'clean' or base['key'] in owner):
            r = dict(base, file=master_file, folder=f'public/reskin/{rel}', ref=f'docs/reskin_refs/{rel}/{master_file[:-4]}_ref.webp', ref_name=f'{master_file[:-4]}_ref.webp',
                     state='clean')
            obj_rows.append({'room': room, 'it': it, 'oslug': oslug, 'role': 'master', 'r': r, 'prompt': p_master(o, r), 'prio': 'P1', 'used': 0})
            maps.append({'file': f'{r["folder"]}/{master_file}', 'replaces': None, 'src': base['src'], 'source': it.get('src'), 'level': it['level'], 'object': oid,
                         'role': 'master', 'w': base['w'], 'h': base['h'], 'pivot': base['pivot'], 'note': 'design only (the base picture is not clean)'})
            base = None
        for s in objs:
            role = 'master' if s is base else s['role']
            if s['key'] in owner:
                continue
            if role == 'master':
                fname = master_file
            else:
                n[role] += 1
                fname = f'{oslug}_{role}_{n[role]:02d}.png'
            owner[s['key']] = fname
            r = dict(s, file=fname, folder=f'public/reskin/{rel}', ref=f'docs/reskin_refs/{rel}/{fname[:-4]}_ref.webp', ref_name=f'{fname[:-4]}_ref.webp')
            prompt = (p_master(o, r) if role == 'master' else p_body(o, r, master_file) if role == 'body' else p_dirt(o, r, master_file) if role == 'dirt'
                      else p_part(o, r, master_file) if role == 'part' else p_bg(o, r))
            prio = 'P1' if role in ('master', 'body', 'bg') else 'P2' if role in ('dirt', 'part') and s['w'] * s['h'] >= 400 * 400 else 'P3'
            obj_rows.append({'room': room, 'it': it, 'oslug': oslug, 'role': role, 'r': r, 'prompt': prompt, 'prio': prio, 'used': len(s['gos'])})
            maps.append({'file': f'{r["folder"]}/{fname}', 'replaces': s['key'], 'src': s['src'], 'source': it.get('src'), 'level': it['level'], 'object': oid,
                         'role': role, 'w': s['w'], 'h': s['h'], 'pivot': s['pivot']})
        # cleaning tools (shared between levels: one row per picture)
        for s in tools:
            if s['key'] in tool_seen:
                tool_seen[s['key']]['levels'].add(f'{oid:02d} {it["name"]}')
                continue
            t = tool_kind_of(s)
            row = {'kind': t, 'r': dict(s), 'levels': {f'{oid:02d} {it["name"]}'}, 'source': it.get('src'), 'level': it['level']}
            tool_seen[s['key']] = row
            tool_rows.append(row)
        # Spine animations (Home Clean levels): object pieces or tool actions
        for sk in spines:
            if sk in spine_seen:
                spine_seen[sk]['levels'].add(f'{oid:02d} {it["name"]}')
                continue
            is_obj = bool(SPINE_OBJECT.search(sk))
            pages = spine_pages(sk)
            base_name = re.sub(r'(_skel)?(__[0-9a-f]{8})?$', '', sk)
            for pi, fp in enumerate(pages):
                w, h = webp_size(fp)
                # (variants of one animation — Chainsaw_skel__0bd2213e — keep their hash: different sheets)
                fname = f'spine_{slug(sk.replace("_skel", ""))}{"_" + str(pi + 1) if len(pages) > 1 else ""}.png'
                folder = f'public/reskin/{rel}' if is_obj else 'public/reskin/Tools/spine'
                refrel = (f'{rel}' if is_obj else 'Tools/spine')
                r = {'key': os.path.basename(fp)[:-5], 'name': sk, 'src': os.path.relpath(fp, ROOT), 'w': w, 'h': h, 'pivot': [0, 1], 'file': fname, 'folder': folder,
                     'ref': f'docs/reskin_refs/{refrel}/{fname[:-4]}_ref.webp', 'ref_name': f'{fname[:-4]}_ref.webp'}
                k = tool_kind(base_name) if not is_obj else None
                en_ = (base_name.replace('_', ' ').lower() + (' (part of the ' + en + ')' if is_obj else ' (a cleaning / repair tool action)'))
                des = (design if is_obj else (k[3] if k else 'a fresh colour scheme and new decoration for the tool and props'))
                row = {'sk': sk, 'is_obj': is_obj, 'r': r, 'prompt': p_spine(o, r, en_, des), 'levels': {f'{oid:02d} {it["name"]}'}, 'room': room, 'it': it}
                spine_seen[sk] = row
                spine_rows.append(row)
                maps.append({'file': f'{folder}/{fname}', 'replaces': r['key'], 'src': r['src'], 'source': 'hc', 'level': it['level'], 'object': oid if is_obj else None,
                             'role': 'spine', 'w': w, 'h': h, 'spine': sk})

    # tools: per kind, the biggest in-level picture first (_01 = the design every other picture follows)
    by_kind = collections.defaultdict(list)
    for row in tool_rows:
        by_kind[row['kind'][0]].append(row)
    for k, rows in by_kind.items():
        rows.sort(key=lambda x: (bool(x['r'].get('ui')), -x['r']['w'] * x['r']['h']))
        anchor = f'tool_{k}_01.png'
        for i, row in enumerate(rows, 1):
            s = row['r']
            fname = f'tool_{k}_{i:02d}.png'
            s.update(file=fname, folder=f'public/reskin/Tools/{k}', ref=f'docs/reskin_refs/Tools/{k}/{fname[:-4]}_ref.webp', ref_name=f'{fname[:-4]}_ref.webp')
            row['anchor'] = None if i == 1 else anchor
            row['prompt'] = p_tool({'vi': row['kind'][2], 'design': row['kind'][3]}, s, row['anchor'])
            maps.append({'file': f'{s["folder"]}/{fname}', 'replaces': s['key'], 'src': s['src'], 'source': row['source'], 'level': row['level'], 'object': None,
                         'role': 'tool', 'tool': k, 'w': s['w'], 'h': s['h'], 'pivot': s['pivot']})
    tool_rows.sort(key=lambda x: (x['kind'][0], x['r']['file']))
    plan = make_plan(obj_rows, tool_rows, spine_rows, items)

    # references + drop folders
    for row in obj_rows + tool_rows + spine_rows:
        r = row['r']
        dst = os.path.join(ROOT, r['ref'])
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if not os.path.exists(dst):
            shutil.copyfile(os.path.join(ROOT, r['src']), dst)
        os.makedirs(os.path.join(ROOT, r['folder']), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_MAP), exist_ok=True)
    json.dump({'note': 'new file -> original sprite it replaces (tools/reskin_sheet.py)', 'files': maps}, open(OUT_MAP, 'w'), ensure_ascii=False, indent=1)
    write_book(obj_rows, tool_rows, spine_rows, items, plan)
    write_team(plan)
    print('objects', len(obj_rows), 'tools', len(tool_rows), 'spine', len(spine_rows))


# ---- workbook -----------------------------------------------------------------------------------------
ARIAL = 'Arial'
HEAD = PatternFill('solid', fgColor='1F4E78')
INPUT = PatternFill('solid', fgColor='FFF2CC')
SUB = PatternFill('solid', fgColor='DDEBF7')
THIN = Side(style='thin', color='BFBFBF')
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
ROLE_VI = {'master': 'MASTER (thiết kế mới, sạch)', 'body': 'Thân đồ vật (giai đoạn)', 'part': 'Bộ phận / đồ rời', 'dirt': 'Lớp bẩn / rác / côn trùng', 'bg': 'Nền trong màn'}
STATE_VI = {'clean': 'Sạch', 'dirty': 'Bẩn', 'foam': 'Phủ bọt', 'wet': 'Ướt', '?': 'Theo ảnh gốc'}


def sheet(wb, title, headers, widths, rows, input_cols=(), wrap_cols=()):
    ws = wb.create_sheet(title)
    ws.append(headers)
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = w
    for c in ws[1]:
        c.font = Font(name=ARIAL, bold=True, color='FFFFFF')
        c.fill = HEAD
        c.alignment = Alignment(wrap_text=True, vertical='center')
        c.border = BOX
    for row in rows:
        ws.append(row)
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font = Font(name=ARIAL, size=10)
            c.border = BOX
            c.alignment = Alignment(wrap_text=c.column in wrap_cols, vertical='top')
            if c.column in input_cols:
                c.fill = INPUT
    ws.freeze_panes = 'A2'
    ws.auto_filter.ref = ws.dimensions
    if input_cols and ws.max_row >= 2:
        dv = DataValidation(type='list', formula1='"Chưa làm,Đang làm,Xong,Đã gắn vào game,Bỏ qua"', allow_blank=True)
        ws.add_data_validation(dv)
        col = openpyxl.utils.get_column_letter(min(input_cols))
        dv.add(f'{col}2:{col}{ws.max_row}')
    return ws


def write_book(obj_rows, tool_rows, spine_rows, items, plan):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    n_obj = sum(1 for _, it in items if it.get('level'))
    # 1. overview
    ws = wb.create_sheet('Tổng quan')
    ws.column_dimensions['A'].width = 34
    ws.column_dimensions['B'].width = 120
    lines = [
        ('TỔNG QUAN GAME', None),
        ('Tên dự án', 'Home Clean Makeover — bản web (GameKit: Vite + TypeScript + PixiJS + Spine), sẽ chuyển sang Unity.'),
        ('Thể loại', 'Dọn dẹp / sửa sang nhà (cleaning ASMR, home makeover) — chơi dọc trên điện thoại, một ngón tay.'),
        ('Vòng chơi', 'Trang chủ (cốt truyện, chương) → chọn phòng → mỗi đồ vật là một màn: làm sạch từng bước bằng dụng cụ (xịt nước, xịt bọt, chà, lau, mài, sơn, '
                      'kéo rác, vặn ốc…) → cuối màn chọn kiểu (skin) cho đồ vật → đồ vật sạch hiện trong phòng; xong cả phòng thì phòng đổi sang bản sạch.'),
        ('Số phòng / đồ vật', f'{len(playlist["rooms"])} phòng, {n_obj} đồ vật có màn chơi: ' + '; '.join(
            f'{r["name"]} ({len(r["items"])})' for r in playlist['rooms'])),
        ('Nguồn màn chơi', 'Home Clean (L_*), Cleaning-OCD (số), Clean Perfect OCD (C_*) — dữ liệu gốc từ game của studio, đang dùng hình gốc. '
                           'Mục tiêu reskin: thay TOÀN BỘ hình gốc bằng hình mới có hình dáng / màu / điểm nhấn / trang trí khác, giữ nguyên cách chơi.'),
        ('', None),
        ('CÁC TAB TRONG FILE NÀY', None),
        ('Phân công', '5 người: mỗi người phụ trách trọn đồ vật / loại dụng cụ / phòng (không trùng file). File riêng từng người: docs/reskin_team/.'),
        ('Lịch làm (cả nhóm)', 'Mọi ảnh, xếp theo Đợt → người → thứ tự làm.'),
        ('Quy ước tên file', 'Cách đặt tên, thư mục lưu, cách gửi ảnh cho Claude, giữ tên khi chuyển sang Unity.'),
        ('Phòng', 'Nền phòng sạch / bẩn / layout của 6 phòng (ảnh dùng trong màn xem phòng).'),
        ('Đồ vật (xem phòng)', 'Mỗi đồ vật trong màn xem phòng: bản sạch, bản bẩn, skin 2, skin 3 — vẽ theo THIẾT KẾ MỚI (master) của đồ vật.'),
        ('Đồ vật - tổng hợp', 'Mỗi đồ vật cần reskin những gì trong màn chơi (số ảnh theo loại).'),
        ('Ảnh trong màn', f'{len(obj_rows)} ảnh của đồ vật trong màn chơi: MASTER, thân theo từng giai đoạn bẩn → sạch, bộ phận, lớp bẩn / rác, nền màn. Có prompt từng ảnh.'),
        ('Dụng cụ', f'{len(tool_rows)} ảnh dụng cụ làm sạch (tách riêng, dùng chung nhiều màn). Có prompt từng ảnh.'),
        ('Anim (Spine)', f'{len(spine_rows)} sprite sheet hoạt ảnh Spine (côn trùng, đồ vật động, động tác dụng cụ) — sheet riêng, làm sau cùng (Đợt 6).'),
        ('Checklist', 'Kiểm tra trước khi gửi ảnh cho Claude.'),
        ('', None),
        ('THỨ TỰ GEN (cả nhóm)', None),
    ] + [(f'Đợt {k}', v) for k, v in PHASES.items()] + [
        ('', None),
        ('QUY TRÌNH LÀM (theo thứ tự)', None),
        ('Bước 1 — MASTER', 'Với mỗi đồ vật: tab "Ảnh trong màn", lọc cột Vai trò = MASTER. Mở một cuộc chat ChatGPT riêng cho đồ vật đó, dán "Phong cách chung" (dưới), '
                            'đính kèm ảnh mẫu (cột "Ảnh mẫu đính kèm") + dán prompt → tải về đúng tên file. Đây là thiết kế mới, các ảnh khác của đồ vật bám theo nó.'),
        ('Bước 2 — các ảnh còn lại', 'Cùng cuộc chat: với từng dòng còn lại của đồ vật, đính kèm IMAGE 1 = ảnh mẫu của dòng đó và IMAGE 2 = file master vừa làm, dán prompt.'),
        ('Bước 3 — dụng cụ', 'Tab "Dụng cụ": mỗi loại dụng cụ một cuộc chat; làm ảnh có số _01 trước, các ảnh sau đính kèm thêm ảnh _01 mới để cùng thiết kế.'),
        ('Bước 4 — phòng', 'Tab "Đồ vật (xem phòng)": làm sau khi có MASTER, để đồ vật trong phòng giống đồ vật trong màn.'),
        ('Bước 5 — gửi Claude', 'Thả ảnh vào đúng thư mục ở cột "Lưu vào" (đã tạo sẵn), đổi Trạng thái = Xong, báo Claude: Claude đọc docs/reskin/reskin_map.json, '
                                'tự đưa ảnh về đúng kích thước + tâm của ảnh gốc, nén và thay vào game, rồi chạy kiểm tra từng màn.'),
        ('', None),
        ('YÊU CẦU CHUNG (đã có trong mọi prompt)', None),
        ('Kích thước', 'Mỗi dòng ghi đúng kích thước ảnh gốc (px) và điểm neo (pivot). ChatGPT chỉ ra được 1024×1024 / 1024×1536 / 1536×1024: prompt yêu cầu giữ ĐÚNG bố cục và '
                       'tỉ lệ như ảnh mẫu, Claude sẽ co về đúng kích thước gốc khi gắn vào.'),
        ('Góc nhìn', 'Giữ nguyên góc máy, phối cảnh, hướng quay của ảnh mẫu (đồ vật trong màn hầu hết nhìn thẳng / ¾ từ phía trước).'),
        ('Nền', 'PNG nền trong suốt cho mọi ảnh, trừ "Nền trong màn" và nền phòng (phủ kín). Không vẽ sàn, tường, bóng đổ, khung, chữ, logo.'),
        ('Reskin', 'Khác ảnh gốc rõ ràng: hình dáng chi tiết khác (tối đa ~15% tỉ lệ bộ phận), màu chủ đạo khác, màu nhấn khác, trang trí khác; '
                   'GIỮ khung bao ngoài (±5%) và vị trí các chỗ người chơi chạm (cửa, núm, ốc, bộ phận tháo lắp) để vùng chơi vẫn khớp.'),
        ('Ảnh bẩn', 'Ảnh bẩn / lớp bẩn yêu cầu bẩn hơn bản gốc nhiều: bẩn phủ 80–90% bề mặt, nhiều lớp, tương phản mạnh (nâu, đen, xanh rêu, gỉ), có chảy, vệt, '
                    'mảng bám, nứt — vẫn dễ nhìn, không máu me.'),
        ('Ưu tiên', 'P1 = bắt buộc (master, thân, nền màn); P2 = nên làm (lớp bẩn, bộ phận lớn); P3 = làm sau (mảnh nhỏ). Ảnh nhỏ hơn 150×150 px giữ nguyên ảnh gốc.'),
        ('', None),
        ('PHONG CÁCH CHUNG (dán đầu mỗi cuộc chat)', None),
        ('Prompt', 'You are making game art for my mobile cleaning / home-makeover game. ' + STYLE + ' Every picture I ask for is a game sprite: keep the canvas, '
                   'composition, angle and transparency exactly as I describe; when I attach an original picture, use it only for composition, size, angle and state, '
                   'never copy its design or colours.'),
    ]
    for a, b in lines:
        ws.append([a, b])
        c = ws.cell(ws.max_row, 1)
        if b is None and a:
            c.font = Font(name=ARIAL, bold=True, size=12, color='FFFFFF')
            c.fill = HEAD
            ws.cell(ws.max_row, 2).fill = HEAD
        else:
            c.font = Font(name=ARIAL, bold=True)
            ws.cell(ws.max_row, 2).font = Font(name=ARIAL)
            ws.cell(ws.max_row, 2).alignment = Alignment(wrap_text=True, vertical='top')
            c.alignment = Alignment(vertical='top')

    # 2. naming rules
    ws = wb.create_sheet('Quy ước tên file')
    ws.column_dimensions['A'].width = 30
    ws.column_dimensions['B'].width = 60
    ws.column_dimensions['C'].width = 70
    rows = [
        ('Loại ảnh', 'Mẫu tên file', 'Lưu vào (web) — giữ y nguyên khi chuyển Unity: Assets/Art/<cùng đường dẫn sau public/>'),
        ('Nền phòng', 'bg_clean.png, bg_dirty.png, layout_ref.png', 'public/rooms/<Mã phòng>/'),
        ('Đồ vật xem phòng', 'obj_<ID ảnh phòng 2 số>_<tên>_clean / _dirty / _skin2 / _skin3.png', 'public/rooms/<Mã phòng>/'),
        ('MASTER đồ vật', 'o<ID>_<tên>_master.png', 'public/reskin/<Mã phòng>/o<ID>_<tên>/'),
        ('Thân đồ vật', 'o<ID>_<tên>_body_<nn>.png', 'public/reskin/<Mã phòng>/o<ID>_<tên>/'),
        ('Bộ phận', 'o<ID>_<tên>_part_<nn>.png', 'public/reskin/<Mã phòng>/o<ID>_<tên>/'),
        ('Lớp bẩn / rác', 'o<ID>_<tên>_dirt_<nn>.png', 'public/reskin/<Mã phòng>/o<ID>_<tên>/'),
        ('Nền trong màn', 'o<ID>_<tên>_bg_<nn>.png', 'public/reskin/<Mã phòng>/o<ID>_<tên>/'),
        ('Dụng cụ', 'tool_<loại>_<nn>.png', 'public/reskin/Tools/<loại>/'),
        ('Spine', 'spine_<tên hoạt ảnh>[_trang].png', 'public/reskin/<Mã phòng>/o<ID>_<tên>/ (đồ vật) hoặc public/reskin/Tools/spine/'),
        ('Ảnh mẫu để đính kèm', '<tên file>_ref.webp', 'docs/reskin_refs/<cùng thư mục con> (đã xuất sẵn từ game)'),
        ('', '', ''),
        ('Quy tắc', 'Chỉ chữ thường không dấu, số, gạch dưới; đuôi .png; không đổi tên sau khi tạo.', ''),
        ('', '<ID> = số thứ tự đồ vật trong sheet "Item + Step" (2 chữ số); <nn> = 01, 02…', ''),
        ('Bảng ánh xạ', 'docs/reskin/reskin_map.json: mỗi file mới thay cho sprite gốc nào (key, kích thước, pivot, màn).', 'Claude dùng file này để tự thay ảnh (web) và sau này nối sang Unity.'),
        ('ChatGPT đặt tên', 'Cuối mỗi prompt có "Output file name" và yêu cầu link tải đúng tên; nếu tải về tên khác, đổi lại đúng tên ở cột "Tên file mới".', ''),
    ]
    for r in rows:
        ws.append(list(r))
    for row in ws.iter_rows():
        for c in row:
            c.font = Font(name=ARIAL, bold=c.row == 1, color='FFFFFF' if c.row == 1 else '000000')
            c.alignment = Alignment(wrap_text=True, vertical='top')
            if c.row == 1:
                c.fill = HEAD

    assignment_sheet(wb, plan)
    ordered = sorted(plan['tasks'], key=lambda t: (t['phase'], PEOPLE.index(t['who']), t['seq']))
    sheet(wb, 'Lịch làm (cả nhóm)', ['Người làm'] + TASK_HEAD, [11] + TASK_W, [[t['who']] + task_row(t) for t in ordered], input_cols=(17, 18),
          wrap_cols=(6, 7, 11, 12, 13, 16))

    # 3. rooms + 4. room-view objects
    rooms_sheet(wb, plan)
    roomobj_sheet(wb, plan)

    # 5. per-object summary
    summ = []
    for room, it in items:
        if not it.get('level'):
            continue
        rs = [r for r in obj_rows if r['it'] is it]
        cnt = collections.Counter(r['role'] for r in rs)
        tl = sorted({r['kind'][2] for r in tool_rows if any(l.startswith(f'{it["id"]:02d} ') for l in r['levels'])})
        sp = [r['r']['file'] for r in spine_rows if r['is_obj'] and r['it'] is it]
        en, design, dirt = OBJ.get(it['id'], ('', '', ''))
        summ.append([plan['owner'].get(('obj', it['id']), ''), it['id'], room['name'], it['name'], {'hc': 'Home Clean', 'ocd': 'Cleaning-OCD', 'cpo': 'Clean Perfect OCD'}.get(it.get('src'), ''), it['level'],
                     cnt['master'], cnt['body'], cnt['part'], cnt['dirt'], cnt['bg'], len(sp), ', '.join(tl), design, dirt,
                     f'public/reskin/{room["code"]}/o{it["id"]:02d}_{slug(it["name"])}/', 'Chưa làm', ''])
    sheet(wb, 'Đồ vật - tổng hợp', ['Người làm', 'ID', 'Phòng', 'Đồ vật', 'Nguồn', 'Màn', 'Master', 'Thân', 'Bộ phận', 'Lớp bẩn/rác', 'Nền màn', 'Spine', 'Dụng cụ trong màn',
                                    'Thiết kế mới (dùng trong mọi prompt)', 'Kiểu bẩn (làm thật bẩn)', 'Lưu vào', 'Trạng thái', 'Ghi chú'],
          [11, 6, 12, 18, 16, 20, 8, 7, 8, 10, 8, 7, 40, 60, 50, 40, 14, 24], summ, input_cols=(17, 18), wrap_cols=(13, 14, 15))

    # 6. in-level pictures
    rows = []
    for r in sorted(obj_rows, key=lambda r: (r['phase'], PEOPLE.index(r['who']), r['it']['id'], r['r']['file'])):
        s = r['r']
        rows.append([r['who'], r['phase'], r['it']['id'], r['room']['name'], r['it']['name'], ROLE_VI[r['role']], STATE_VI.get(s.get('state', '?'), ''), r['prio'], s['name'],
                     f'{s["w"]} × {s["h"]}', f'{round(s["pivot"][0], 3)}, {round(s["pivot"][1], 3)}', s['ref'], s['file'], s['folder'] + '/', r['prompt'],
                     s['key'], '\n'.join(s['gos'][:3]), 'Chưa làm', ''])
    sheet(wb, 'Ảnh trong màn', ['Người làm', 'Đợt', 'ID', 'Phòng', 'Đồ vật', 'Vai trò', 'Trạng thái ảnh', 'Ưu tiên', 'Tên ảnh gốc', 'Kích thước gốc (px)', 'Pivot (x, y từ dưới)',
                                'Ảnh mẫu đính kèm (IMAGE 1)', 'Tên file mới', 'Lưu vào', 'Prompt ChatGPT', 'Sprite gốc (key)', 'Dùng ở (GameObject)', 'Trạng thái', 'Ghi chú'],
          [11, 6, 6, 12, 16, 22, 12, 8, 28, 14, 12, 46, 34, 40, 110, 30, 40, 14, 24], rows, input_cols=(18, 19), wrap_cols=(15, 17))

    # 7. tools
    rows = []
    for t in tool_rows:
        s = t['r']
        rows.append([t['who'], t['phase'], t['kind'][2], t['kind'][0], 'Icon chọn dụng cụ' if s.get('ui') else 'Hình trong màn', s['name'], s['tool'], f'{s["w"]} × {s["h"]}',
                     f'{round(s["pivot"][0], 3)}, {round(s["pivot"][1], 3)}', s['ref'], t.get('anchor') or '(ảnh MẪU của loại)', s['file'], s['folder'] + '/', t['kind'][3], t['prompt'],
                     '\n'.join(sorted(t['levels'])), s['key'], 'Chưa làm', ''])
    rows.sort(key=lambda r: (r[1], PEOPLE.index(r[0]), r[3], r[11]))
    sheet(wb, 'Dụng cụ', ['Người làm', 'Đợt', 'Dụng cụ', 'Loại (mã)', 'Dạng', 'Tên ảnh gốc', 'Thuộc dụng cụ (GameObject)', 'Kích thước gốc (px)', 'Pivot',
                          'Ảnh mẫu đính kèm (IMAGE 1)', 'Đính kèm IMAGE 2 (ảnh mẫu mới)', 'Tên file mới', 'Lưu vào', 'Thiết kế mới', 'Prompt ChatGPT', 'Dùng ở màn',
                          'Sprite gốc (key)', 'Trạng thái', 'Ghi chú'],
          [11, 6, 18, 14, 14, 28, 26, 14, 10, 46, 24, 26, 34, 40, 110, 30, 30, 14, 24], rows, input_cols=(18, 19), wrap_cols=(14, 15, 16))

    # 8. spine
    anim = sorted(plan['anim'], key=lambda a: (PEOPLE.index(a['who']), a['seq']))
    sheet(wb, 'Anim (Spine)', ['Người làm'] + ANIM_HEAD, [11] + ANIM_W, [anim_row(a, who=True) for a in anim], input_cols=(11, 12), wrap_cols=(9, 10, 12))

    # 9. checklist
    ws = wb.create_sheet('Checklist')
    ws.column_dimensions['A'].width = 110
    ws.column_dimensions['B'].width = 12
    checks = [
        'Ảnh đúng tên ở cột "Tên file mới" (chữ thường, không dấu, đuôi .png) và nằm đúng thư mục "Lưu vào".',
        'Nền trong suốt (trừ nền màn / nền phòng); không có sàn, tường, bóng đổ, khung, chữ, logo.',
        'Đặt ảnh mới chồng lên ảnh mẫu (_ref): cùng vị trí, cùng cỡ, cùng góc nhìn; khung bao ngoài lệch không quá ~5%.',
        'Các chỗ người chơi chạm (cửa, núm, ốc, bộ phận tháo lắp, miệng thùng rác, đầu vòi/đầu chổi) nằm đúng chỗ như ảnh mẫu.',
        'Thiết kế khác ảnh gốc rõ ràng: dáng chi tiết, màu chủ đạo, màu nhấn, trang trí.',
        'Mọi ảnh của cùng một đồ vật bám theo MASTER (cùng màu, chất liệu, trang trí).',
        'Ảnh bẩn / lớp bẩn bẩn hơn ảnh gốc rõ rệt (phủ 80–90%, nhiều lớp, tương phản mạnh).',
        'Dụng cụ cùng loại (cùng "Loại (mã)") cùng một thiết kế.',
        'Đã đổi Trạng thái = Xong trong sheet trước khi báo Claude.',
    ]
    ws.append(['Kiểm tra trước khi gửi ảnh cho Claude', 'Đạt?'])
    for c in checks:
        ws.append([c, 'Chưa'])
    for row in ws.iter_rows():
        for c in row:
            c.font = Font(name=ARIAL, bold=c.row == 1, color='FFFFFF' if c.row == 1 else '000000')
            c.alignment = Alignment(wrap_text=True, vertical='top')
            if c.row == 1:
                c.fill = HEAD
            elif c.column == 2:
                c.fill = INPUT
    dv = DataValidation(type='list', formula1='"Chưa,Đạt"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f'B2:B{ws.max_row}')
    wb.save(OUT_XLSX)


# ---- rooms (room view) ------------------------------------------------------------------------------
GARAGE_ROOM = ('Gara', 'Garage', 'Gara sáng sủa: tường gạch sơn xám xanh, sàn bê tông đánh bóng có vạch vàng, cửa cuốn bên phải, kệ trống trên tường.',
               'Create a game background: an empty home garage, freshly renovated — blue-grey painted brick walls, a polished light concrete floor with a yellow '
               'parking line, a white roll-up door on the right wall, an empty pegboard area and empty shelves on the back wall, bright cool daylight from a high window. '
               'The room must be completely EMPTY: no vehicles, no tools, no furniture, no objects on the floor (they are added as separate layers). ')
INDOOR_CAM = ('Camera: interior view toward the back corner of the room, two-point perspective, camera at standing eye height (about 1.5 m) tilted slightly down '
              '(about 10°), 28 mm lens. The back corner sits near the horizontal centre; the floor fills the lower ~45% of the picture, the ceiling is a thin strip at the top. '
              'Format: portrait 2:3 (1024 × 1536 or any 2:3 size — Claude rescales), PNG. ')


def art_id(it):
    return it.get('artId') or it['id']


def room_data():
    """The room backgrounds and layout: prompts and files per room."""
    old = openpyxl.load_workbook(os.path.join(ROOT, 'docs', 'Room_Prompts_ChatGPT.xlsx'))['Rooms']
    oldrows = {r[1]: r for r in old.iter_rows(min_row=2, values_only=True)}
    out = []
    for room in playlist['rooms']:
        code = room['code']
        have = all(os.path.exists(os.path.join(ROOT, 'public', 'rooms', code, f)) for f in ('bg_clean.png', 'bg_dirty.png', 'layout_ref.png'))
        layout = new_layout_prompt(room)
        if code in oldrows:
            r = oldrows[code]
            out.append({'room': room, 'desc': r[2], 'cam': r[3], 'clean': r[4], 'dirty': r[5], 'layout': layout, 'have_bg': have})
        else:
            vi, en_code, desc, clean = GARAGE_ROOM
            cp = clean + INDOOR_CAM + 'VIEW LOCK: keep this camera for every picture of this room (dirty version, layout, objects): same eye height, tilt and vanishing lines. ' + STYLE + tail('bg_clean.png')
            dp = ('Edit the attached image (the clean empty garage). Keep EXACTLY the same camera, framing, room shape, wall corners, door and window positions and size '
                  '1024×1536. VIEW LOCK: same camera, eye height, tilt and vanishing lines as the attached image — overlaid on it every wall corner, floor line and '
                  'door edge lines up exactly. Make it look abandoned for years: EXTREMELY dirty — oil puddles and black tyre marks on a cracked concrete floor, rust streaks, peeling '
                  'paint, thick dust, cobwebs in every corner, mud, scattered dead leaves, a dented rusty roll-up door, dim desaturated light. The room must stay '
                  'completely EMPTY (no vehicles, tools or objects). ' + STYLE + tail('bg_dirty.png'))
            out.append({'room': room, 'desc': desc, 'cam': INDOOR_CAM.strip(), 'clean': cp, 'dirty': dp, 'layout': layout, 'have_bg': False})
    return out


ROOM_VIEW_LOCK = ('VIEW LOCK (most important — the room picture is layered piece by piece in the game, so every object must sit in the room perspective): '
                  'one camera for the whole room — the same eye height, tilt and vanishing lines as the empty room image; every object stands on (or hangs from) '
                  'its spot with its base following the floor / wall perspective, objects against the left or right wall turned along that wall, the others turned '
                  'about 15–30° toward the camera; no object seen from below, from straight above or flat-on like an icon; light from the upper left with shadows '
                  'falling the same way for all. ')
ITEM_VIEW_LOCK = ('VIEW LOCK: keep EXACTLY the angle of IMAGE 1 — same facing direction, same perspective and visible sides, same ground-contact line, same light '
                  'from the upper left; overlaid on IMAGE 1 the outline must line up within a few pixels. Do not rotate, tilt, mirror, zoom or move it. ')


def new_layout_prompt(room):
    objs = '\n'.join(f'- the {OBJ[it["id"]][0]} in its NEW design ({it["name"]}, attach o{it["id"]:02d}_{slug(it["name"])}_master.png): {OBJ[it["id"]][1]}'
                     for it in room['items'] if it['id'] in OBJ)
    return ('Edit the attached image (bg_clean.png, the clean empty room). I also attach the MASTER picture of each object listed below. Keep the room exactly the same '
            'and add these objects, all clean and new, each in the NEW design shown by its master picture, standing correctly on the floor or ground (or hanging on '
            'its wall) in this perspective; place them like a real, cosy, well-arranged room. ' + ROOM_VIEW_LOCK +
            'Draw each object from the same three-quarter angle as its master picture as far as the room perspective allows:\n' + objs +
            '\nKeep every object inside 15–85% of the width and 12–85% of the height. No other objects. Portrait 2:3 (1024×1536 or any 2:3 size; Claude rescales). ' + STYLE + tail('layout_ref.png'))


def roomview_data():
    """Per object of the room view: the clean / dirty / skin 2 / skin 3 pictures and their prompts."""
    out = []
    for room in playlist['rooms']:
        for it in room['items']:
            if it['id'] not in OBJ:
                continue
            en, design, dirt = OBJ[it['id']]
            aid = art_id(it)
            base = f'obj_{aid:02d}_{slug(it["name"])}'
            master = f'o{it["id"]:02d}_{slug(it["name"])}_master.png'
            folder = f'public/rooms/{room["code"]}/'
            exists = os.path.exists(os.path.join(ROOT, folder, base + '_clean.png'))
            clean = (f'Edit the attached image layout_ref.png (the FINAL approved layout of the {room["name"]} room, 1024×1536) — IMAGE 2 = {master} is the new design '
                     f'of the {en}. Keep ONLY the {en} ({it["name"]}) and make EVERYTHING else fully transparent: walls, floor, ceiling, light, shadows on the floor and all '
                     'other objects. The object must stay EXACTLY where it is in the layout — same position, same size, same angle and perspective; do not move, re-centre, '
                     'zoom or redraw it from another angle (use IMAGE 2 only for the design: colours, materials, decoration — never for the angle). '
                     'VIEW LOCK: the object keeps exactly the angle, perspective, facing, visible sides and light (upper left) it has in layout_ref.png; overlaid on '
                     'the layout its outline must line up within a few pixels. Its look must match the new design of IMAGE 2. The output keeps the same 2:3 portrait framing as the layout (any size; Claude rescales) so it lines up with the room '
                     'background. Where another object covers part of it, paint the hidden part so the object is complete. Brand-new and clean. Output: PNG with alpha. If transparency is not possible, use a perfectly flat solid magenta (#FF00FF) background (one even colour, no shadow) and no magenta inside the object — Claude removes it.'
                     + tail(base + '_clean.png'))
            dirty = (f'Edit the attached image ({base}_clean.png: the clean {en} on a transparent 1024×1536 canvas). Keep EXACTLY the same object, outline, position, size, '
                     f'angle and the transparent background. ' + ITEM_VIEW_LOCK + 'The dirt follows the surface perspective of the object. Only change its surface: ' + dirty_text({'dirt': dirt}).replace('far dirtier than IMAGE 1', 'far dirtier') +
                     ' Do not add any background, floor, shadow or extra objects; same 2:3 framing (any size; Claude rescales).' + ' If transparency is not possible, use a perfectly flat solid magenta (#FF00FF) background (one even colour, no shadow) and no magenta inside the object — Claude removes it.' + tail(base + '_dirty.png'))
            sk = []
            for k, style in ((2, 'a second style: a different colour palette, a different pattern or trim and a different accent, same shape family'),
                             (3, 'a third style: a bold contrasting palette, different decoration and different small details (handles / legs / trims)')):
                sk.append(f'I attach IMAGE 1 = {base}_clean.png: the default clean {en} ({it["name"]}) cut out in its exact place on a transparent 1024×1536 canvas of the '
                          f'{room["name"]} room. Redraw it as {style}. Keep the same kind of object and its overall shape. GEOMETRY — keep it from IMAGE 1, exactly: same '
                          'place on the canvas, same overall size and footprint, same viewing angle and perspective, facing the same way, standing on the same spot, lit '
                          'from the upper left. ' + ITEM_VIEW_LOCK + 'The new skin must cover the same area as IMAGE 1. Brand new and clean. Transparent '
                          'background (PNG with alpha), no floor, wall, shadow or other objects; same 2:3 framing as IMAGE 1 (any size; Claude rescales). If transparency is not possible, use a perfectly flat solid magenta (#FF00FF) background (one even colour, no shadow) and no magenta inside the object — Claude removes it.' + tail(f'{base}_skin{k}.png'))
            out.append({'room': room, 'it': it, 'aid': aid, 'base': base, 'master': master, 'folder': folder, 'design': design, 'exists': exists,
                        'files': [(base + '_clean.png', clean, 'layout_ref.png', master), (base + '_dirty.png', dirty, base + '_clean.png', None),
                                  (base + '_skin2.png', sk[0], base + '_clean.png', None), (base + '_skin3.png', sk[1], base + '_clean.png', None)]})
    return out


def rooms_sheet(wb, plan):
    rows = []
    for d in room_data():
        code = d['room']['code']
        files = '\n'.join(f'public/rooms/{code}/{f}' for f in ('bg_clean.png', 'bg_dirty.png', 'layout_ref.png'))
        note = ('Nền đã có (giữ). Chỉ làm lại layout_ref theo thiết kế mới (Đợt 5).' if d['have_bg'] else 'Phòng mới: làm nền sạch, nền bẩn rồi layout_ref (Đợt 5).')
        rows.append([plan['room_owner'][code], 5, d['room']['name'], code, d['desc'], d['cam'], d['clean'], d['dirty'], d['layout'], files, 'Chưa làm', note])
    sheet(wb, 'Phòng', ['Người làm', 'Đợt', 'Phòng', 'Mã (code)', 'Mô tả (VI)', 'Góc máy & khung', 'Prompt nền SẠCH (tạo mới)', 'Prompt nền BẨN (sửa ảnh sạch)',
                        'Prompt ảnh bố cục layout_ref (sửa ảnh sạch + master)', 'File (đặt vào thư mục game)', 'Trạng thái', 'Ghi chú'],
          [11, 6, 14, 12, 34, 40, 70, 70, 80, 36, 14, 40], rows, input_cols=(11, 12), wrap_cols=(5, 6, 7, 8, 9, 10, 12))


def roomobj_sheet(wb, plan):
    rows = []
    for d in roomview_data():
        f = d['files']
        rows.append([plan['room_owner'][d['room']['code']], 5, d['it']['id'], d['aid'], d['room']['name'], d['it']['name'], d['design'], d['folder'],
                     f[0][0], f[0][1], f[1][0], f[1][1], f[2][0], f[2][1], f[3][0], f[3][1],
                     'Có ảnh cũ — làm lại theo thiết kế mới' if d['exists'] else 'Chưa có', ''])
    sheet(wb, 'Đồ vật (xem phòng)', ['Người làm', 'Đợt', 'ID', 'ID ảnh phòng', 'Phòng', 'Đồ vật', 'Thiết kế mới', 'Lưu vào', 'File sạch',
                                     'Prompt SẠCH (đính kèm layout_ref + master)', 'File bẩn', 'Prompt BẨN (sửa ảnh sạch)', 'File skin 2', 'Prompt SKIN 2', 'File skin 3',
                                     'Prompt SKIN 3', 'Trạng thái', 'Ghi chú'],
          [11, 6, 6, 8, 12, 16, 50, 28, 30, 90, 30, 90, 30, 90, 30, 90, 22, 24], rows, input_cols=(17, 18), wrap_cols=(7, 10, 12, 14, 16))


# ---- team plan: who makes what, in which order --------------------------------------------------------
# one person per room (all of its objects, background, layout, room view and their animation) and one for
# every cleaning tool: nobody needs a picture made by someone else
# 4 people: three take two rooms each (paired so the work is about even), one takes every tool
ROOM_GROUPS = [('Bathroom', 'LivingRoom'), ('Garage', 'Bedroom'), ('Kitchen', 'Yard')]
_ROOM_NAME = {room['code']: room['name'] for room in playlist['rooms']}
ROOM_PEOPLE = {code: f'Người {i} - ' + ' + '.join(_ROOM_NAME[c] for c in grp) for i, grp in enumerate(ROOM_GROUPS, 1) for code in grp}
assert set(ROOM_PEOPLE) == set(_ROOM_NAME), 'every room needs a person'
TOOL_PERSON = f'Người {len(ROOM_GROUPS) + 1} - Dụng cụ'
PEOPLE = list(dict.fromkeys(ROOM_PEOPLE.values())) + [TOOL_PERSON]
PHASES = {
    1: 'Đợt 1 — Thiết kế gốc: MASTER của mỗi đồ vật + ảnh _01 của mỗi loại dụng cụ (mọi ảnh khác bám theo các ảnh này)',
    2: 'Đợt 2 — Thân đồ vật theo từng giai đoạn (bẩn → sạch) + nền trong màn (P1)',
    3: 'Đợt 3 — Lớp bẩn / rác, bộ phận lớn (P2) + các ảnh dụng cụ còn lại',
    4: 'Đợt 4 — Mảnh nhỏ (P3)',
    5: 'Đợt 5 — Phòng: nền Gara, layout_ref mới, đồ vật xem phòng (cần MASTER của cả nhóm xong Đợt 1)',
    6: 'Đợt 6 — Anim (Spine): sprite sheet hoạt ảnh, làm sau cùng',
}
GROUP_ORDER = {'obj': 0, 'tool': 1, 'room': 2}


def make_plan(obj_rows, tool_rows, spine_rows, items):
    """Split the work into 5 people with no shared file: every object, every tool kind and every room belongs to one person."""
    load = {p: 0 for p in PEOPLE}
    owner = {}
    for room, it in items:
        if any(r['it'] is it for r in obj_rows):
            owner[('obj', it['id'])] = ROOM_PEOPLE[room['code']]
    for r in tool_rows:
        owner[('tool', r['kind'][0])] = TOOL_PERSON
    room_owner = dict(ROOM_PEOPLE)
    # every picture: who, phase
    for r in obj_rows:
        r['who'] = owner[('obj', r['it']['id'])]
        r['phase'] = 1 if r['role'] == 'master' else 2 if r['role'] in ('body', 'bg') else 3 if r['prio'] in ('P1', 'P2') else 4
    for r in tool_rows:
        r['who'] = owner[('tool', r['kind'][0])]
        r['phase'] = 1 if not r.get('anchor') else 3
    # animation: an object's animation goes to the object's owner, a tool action to that tool's owner, the rest evenly
    aload = {p: 0 for p in PEOPLE}
    for r in spine_rows:
        k = tool_kind(re.sub(r'(_skel)?(__[0-9a-f]{8})?$', '', r['sk']))
        r['who'] = owner.get(('obj', r['it']['id'])) if r['is_obj'] else TOOL_PERSON
    for r in spine_rows:
        if r['who'] is None:
            r['who'] = min(PEOPLE, key=lambda q: (aload[q], PEOPLE.index(q)))
        aload[r['who']] += 1
        r['phase'] = 6
    # one task list (pictures and rooms), ordered: phase, then room order, object, role
    room_idx = {room['code']: i for i, room in enumerate(playlist['rooms'])}
    role_idx = {'master': 0, 'body': 1, 'bg': 2, 'part': 3, 'dirt': 4}
    tasks = []
    for r in obj_rows:
        s = r['r']
        master = f'{r["oslug"]}_master.png'
        tasks.append({'who': r['who'], 'phase': r['phase'], 'group': 'obj', 'room': r['room']['name'], 'what': f'{r["it"]["id"]:02d} {r["it"]["name"]}',
                      'role': ROLE_VI[r['role']], 'state': STATE_VI.get(s.get('state', '?'), ''), 'prio': r['prio'], 'size': f'{s["w"]} × {s["h"]}',
                      'img1': s['ref'], 'img2': '' if r['role'] in ('master', 'bg') else f'{s["folder"]}/{master}', 'needs': '' if r['role'] in ('master', 'bg') else master + ' (Đợt 1, của bạn)',
                      'file': s['file'], 'folder': s['folder'] + '/', 'prompt': r['prompt'], 'w': s['w'], 'h': s['h'], 'opaque': r['role'] == 'bg',
                      'inputs': [s['ref']] + ([] if r['role'] in ('master', 'bg') else [f'{s["folder"]}/{master}']),
                      'depends': [] if r['role'] in ('master', 'bg') else [f'{s["folder"]}/{master}'],
                      'key': (r['phase'], 0, room_idx[r['room']['code']], r['it']['id'], role_idx[r['role']], s['file'])})
    for r in tool_rows:
        s = r['r']
        tasks.append({'who': r['who'], 'phase': r['phase'], 'group': 'tool', 'room': '—', 'what': f'{r["kind"][2]} ({r["kind"][0]})',
                      'role': 'Icon dụng cụ' if s.get('ui') else ('Dụng cụ — ảnh MẪU' if not r.get('anchor') else 'Dụng cụ'), 'state': 'Sạch', 'prio': 'P1' if not r.get('anchor') else 'P2',
                      'size': f'{s["w"]} × {s["h"]}', 'img1': s['ref'], 'img2': f'{s["folder"]}/{r["anchor"]}' if r.get('anchor') else '',
                      'needs': f'{r["anchor"]} (Đợt 1, của bạn)' if r.get('anchor') else '', 'file': s['file'], 'folder': s['folder'] + '/', 'prompt': r['prompt'],
                      'w': s['w'], 'h': s['h'], 'opaque': False,
                      'inputs': [s['ref']] + ([f'{s["folder"]}/{r["anchor"]}'] if r.get('anchor') else []),
                      'depends': [f'{s["folder"]}/{r["anchor"]}'] if r.get('anchor') else [],
                      'key': (r['phase'], 1, 0, r['kind'][0], 0, s['file'])})
    for d in room_data():
        code = d['room']['code']
        who = room_owner[code]
        mpaths = [f'public/reskin/{code}/o{it["id"]:02d}_{slug(it["name"])}/o{it["id"]:02d}_{slug(it["name"])}_master.png'
                  for it in d['room']['items'] if ('obj', it['id']) in owner]
        bgc = f'public/rooms/{code}/bg_clean.png'
        steps = []
        if not d['have_bg']:
            steps += [('bg_clean.png', 'Nền phòng SẠCH', d['clean'], []), ('bg_dirty.png', 'Nền phòng BẨN', d['dirty'], [bgc])]
        steps.append(('layout_ref.png', 'Bố cục phòng (layout_ref)', d['layout'], [bgc] + mpaths))
        for i, (f, role, prompt, ins) in enumerate(steps):
            tasks.append({'who': who, 'phase': 5, 'group': 'room', 'room': d['room']['name'], 'what': f'Phòng {d["room"]["name"]}', 'role': role, 'state': 'Sạch' if 'BẨN' not in role else 'Bẩn',
                          'prio': 'P1', 'size': '1024 × 1536', 'img1': ins[0] if ins else '', 'img2': '\n'.join(ins[1:]),
                          'needs': ', '.join(os.path.basename(x) for x in ins) + (' (của bạn)' if ins else ''), 'file': f, 'folder': f'public/rooms/{code}/', 'prompt': prompt,
                          'w': 1024, 'h': 1536, 'opaque': True, 'inputs': ins, 'depends': ins, 'key': (5, 2, room_idx[code], 0, i, f)})
    for d in roomview_data():
        code = d['room']['code']
        who = room_owner[code]
        mo = owner.get(('obj', d['it']['id']), '?')
        for i, (f, prompt, i1, i2) in enumerate(d['files']):
            role = ['Xem phòng — SẠCH', 'Xem phòng — BẨN', 'Xem phòng — SKIN 2', 'Xem phòng — SKIN 3'][i]
            tasks.append({'who': who, 'phase': 5, 'group': 'room', 'room': d['room']['name'], 'what': f'{d["it"]["id"]:02d} {d["it"]["name"]}', 'role': role,
                          'state': 'Bẩn' if i == 1 else 'Sạch', 'prio': 'P1' if i < 2 else 'P2', 'size': '1024 × 1536',
                          'img1': f'public/rooms/{code}/{i1}', 'img2': (f'public/reskin/{code}/o{d["it"]["id"]:02d}_{slug(d["it"]["name"])}/{i2}' if i2 else ''),
                          'needs': (f'layout_ref.png + {d["master"]} (của bạn)' if i == 0 else f'{d["base"]}_clean.png (của bạn)'),
                          'file': f, 'folder': d['folder'], 'prompt': prompt, 'w': 1024, 'h': 1536, 'opaque': False,
                          'inputs': [f'public/rooms/{code}/{i1}'] + ([f'public/reskin/{code}/o{d["it"]["id"]:02d}_{slug(d["it"]["name"])}/{i2}'] if i2 else []),
                          'depends': [f'public/rooms/{code}/{i1}'] + ([f'public/reskin/{code}/o{d["it"]["id"]:02d}_{slug(d["it"]["name"])}/{i2}'] if i2 else []),
                          'key': (5, 2, room_idx[code], d['it']['id'] + 1, i, f)})
    tasks.sort(key=lambda t: (t['who'], t['key']))
    seq = collections.Counter()
    for t in tasks:
        seq[t['who']] += 1
        t['seq'] = seq[t['who']]
    anim = []
    for r in spine_rows:
        s = r['r']
        anim.append({'who': r['who'], 'kind': 'Đồ vật / côn trùng' if r['is_obj'] else 'Động tác dụng cụ', 'sk': r['sk'], 'size': f'{s["w"]} × {s["h"]}', 'img1': s['ref'],
                     'file': s['file'], 'folder': s['folder'] + '/', 'prompt': r['prompt'], 'levels': '\n'.join(sorted(r['levels']))})
    anim.sort(key=lambda a: (a['who'], a['kind'], a['file']))
    for i, a in enumerate(anim):
        a['seq'] = sum(1 for b in anim[:i + 1] if b['who'] == a['who'])
    own = collections.defaultdict(lambda: {'obj': [], 'tool': [], 'room': []})
    for (g, k), p in owner.items():
        own[p][g].append(k)
    for code, p in room_owner.items():
        own[p]['room'].append(code)
    return {'owner': owner, 'room_owner': room_owner, 'tasks': tasks, 'anim': anim, 'own': own, 'load': load}


TASK_HEAD = ['STT', 'Đợt', 'Nhóm', 'Phòng', 'Đồ vật / dụng cụ', 'Ảnh cần làm', 'Trạng thái ảnh', 'Ưu tiên', 'Kích thước (px)', 'Đính kèm IMAGE 1',
             'Đính kèm IMAGE 2', 'Cần có trước', 'Tên file mới', 'Lưu vào', 'Prompt ChatGPT', 'Trạng thái', 'Ghi chú']
TASK_W = [6, 6, 10, 12, 22, 24, 12, 8, 13, 44, 44, 40, 32, 36, 110, 14, 24]
GROUP_VI = {'obj': 'Đồ vật', 'tool': 'Dụng cụ', 'room': 'Phòng'}


def task_row(t):
    return [t['seq'], t['phase'], GROUP_VI[t['group']], t['room'], t['what'], t['role'], t['state'], t['prio'], t['size'], t['img1'], t['img2'], t['needs'],
            t['file'], t['folder'], t['prompt'], 'Chưa làm', '']


ANIM_HEAD = ['STT', 'Loại', 'Hoạt ảnh (skeleton)', 'Kích thước (px)', 'Đính kèm IMAGE 1 (sprite sheet gốc)', 'Tên file mới', 'Lưu vào', 'Prompt ChatGPT', 'Dùng ở màn',
             'Trạng thái', 'Ghi chú']
ANIM_W = [6, 18, 34, 14, 50, 32, 40, 110, 30, 14, 40]


def anim_row(a, who=False):
    row = [a['seq'], a['kind'], a['sk'], a['size'], a['img1'], a['file'], a['folder'], a['prompt'], a['levels'], 'Chưa làm',
           'Mọi mảnh giữ đúng vị trí. Nếu ChatGPT làm lệch, báo Claude cắt từng mảnh riêng.']
    return ([a['who']] + row) if who else row


def assignment_sheet(wb, plan):
    ws = wb.create_sheet('Phân công', 1)
    rows = []
    for p in PEOPLE:
        mine = [t for t in plan['tasks'] if t['who'] == p]
        ph = collections.Counter(t['phase'] for t in mine)
        own = plan['own'][p]
        objs = [f'{i:02d} {it["name"]}' for room in playlist['rooms'] for it in room['items'] for i in [it['id']] if i in own['obj']]
        rooms = [room['name'] for room in playlist['rooms'] if room['code'] in own['room']]
        rows.append([p, len(mine), ph[1], ph[2], ph[3], ph[4], ph[5], sum(1 for a in plan['anim'] if a['who'] == p), '\n'.join(objs), ', '.join(sorted(own['tool'])),
                     ', '.join(rooms), f'docs/reskin_team/{slug(p)}/ (Reskin.xlsx, tasks.json, CODEX.md)', ''])
    head = ['Người', 'Tổng ảnh', 'Đợt 1', 'Đợt 2', 'Đợt 3', 'Đợt 4', 'Đợt 5', 'Anim', 'Đồ vật phụ trách (toàn bộ ảnh của món)', 'Loại dụng cụ phụ trách',
            'Phòng phụ trách (nền + layout + xem phòng)', 'File giao cho người này', 'Tên thật (điền)']
    ws.append(head)
    for r in rows:
        ws.append(r)
    ws.append([])
    ws.append(['THỨ TỰ LÀM (cả nhóm)', ''])
    for k, v in PHASES.items():
        ws.append([f'Đợt {k}', v])
    ws.append([])
    ws.append(['KHÔNG CHỜ NHAU', 'Mỗi người HAI phòng (riêng 1 người làm dụng cụ): mọi ảnh của các đồ vật trong phòng (MASTER, thân, bộ phận, lớp bẩn, nền màn), nền phòng, layout_ref, ảnh xem phòng '
                                 'và anim của các đồ vật đó. Riêng 1 người làm TOÀN BỘ dụng cụ + anim dụng cụ. Mọi ảnh một người cần đính kèm đều là ảnh gốc (docs/reskin_refs) '
                                 'hoặc ảnh do chính người đó làm trước → không ai chờ ai, không ai ghi vào thư mục của người khác.'])
    ws.append(['CODEX', 'Mỗi người có thư mục docs/reskin_team/<người>/ với tasks.json (danh sách việc cho máy đọc), CODEX.md (hướng dẫn cho Codex) và Reskin.xlsx '
                        '(cùng nội dung, cho người xem). Mỗi Codex chỉ đọc thư mục của người mình.'])
    widths = [10, 9, 7, 7, 7, 7, 7, 7, 46, 46, 30, 40, 20]
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = w
    for row in ws.iter_rows():
        for c in row:
            c.font = Font(name=ARIAL, bold=c.row == 1 or c.column == 1, color='FFFFFF' if c.row == 1 else '000000')
            c.alignment = Alignment(wrap_text=True, vertical='top')
            if c.row == 1:
                c.fill = HEAD
            elif c.row <= len(PEOPLE) + 1 and c.column == 13:
                c.fill = INPUT
    ws.freeze_panes = 'A2'


def api_size(w, h, opaque):
    ar = w / h if h else 1
    return '1024x1024' if 0.8 <= ar <= 1.25 else ('1024x1536' if ar < 1 else '1536x1024')


def write_codex(d, who, mine, anim, own):
    """Machine-readable task list + instructions for the Codex agent working for one person."""
    def job(t, kind):
        prompt = t['prompt'].split('\n\nOutput file name:')[0]
        out = (t['folder'] if t['folder'].endswith('/') else t['folder'] + '/') + t['file']
        return {'seq': t['seq'], 'phase': t.get('phase', 6), 'kind': kind, 'what': t.get('what') or t.get('sk'), 'role': t.get('role') or t.get('kind'),
                'output': out, 'inputs': t.get('inputs', [t.get('img1')]), 'depends_on': t.get('depends', []),
                'original_size': [t.get('w'), t.get('h')] if t.get('w') else None, 'preferred_size': api_size(t.get('w') or 1024, t.get('h') or 1024, t.get('opaque')), 'any_size_ok': True,
                'background': 'opaque' if t.get('opaque') else 'transparent', 'prompt': prompt, 'status': 'todo'}
    jobs = [job(t, 'image') for t in mine]
    n = len(jobs)
    for a in anim:
        w, h = [int(x) for x in a['size'].replace(' ', '').split('×')]
        a2 = dict(a, phase=6, inputs=[a['img1']], depends=[], w=w, h=h, opaque=False, seq=n + a['seq'])
        jobs.append(job(a2, 'anim'))
    # keep the progress of a run already started (status / note per output file)
    old = os.path.join(d, 'tasks.json')
    if os.path.exists(old):
        prev = {j['output']: j for j in json.load(open(old)).get('jobs', [])}
        for j in jobs:
            if j['output'] in prev and prev[j['output']].get('status') == 'done':
                j['status'] = prev[j['output']]['status']
                if prev[j['output']].get('note'):
                    j['note'] = prev[j['output']]['note']
    json.dump({'person': who, 'rule': 'Do ALL jobs in "seq" order without stopping. Generate at preferred_size (or the largest size with that orientation); a few pixels off is fine (Claude rescales). Skip only status done/failed; overwrite old files at output. Write ONLY the "output" files listed here.',
               'jobs': jobs}, open(os.path.join(d, 'tasks.json'), 'w'), ensure_ascii=False, indent=1)
    md = f'''# Reskin — {who}

You are the image-generation agent of **{who}** for the game *Home Clean Makeover* (repo root = the folder that holds `package.json`).
Your whole job list is `docs/reskin_team/{slug(who)}/tasks.json` ({len(jobs)} jobs). Nobody else writes your files and you never need a file made
by someone else: every input is either an original reference in `docs/reskin_refs/` or a file you made earlier in this list.

## Work continuously
Run through ALL jobs in one go, in ascending `seq` (phases 1 → 6). Do not stop to ask questions, do not wait for approval between jobs.
Only stop when every job is `done` or `failed`, or when no image tool works at all (then say which one you tried and why it failed).
Every 10 jobs write a one-line progress note, then carry on.

## For each job
1. Skip it only if its `status` is `done` (or `failed`). A file that already exists at `output` does NOT mean done: older room pictures
   (`public/rooms/...`, e.g. `layout_ref.png`, `obj_XX_..._clean.png`) were made for the old design and MUST be regenerated and overwritten.
2. `depends_on`: these are always earlier jobs of yours; if one is not `done` yet, do it first.
3. Generate the image with any image tool you have — the built-in image generation of this session is fine; the OpenAI Images API
   (`gpt-image-1`) only if a key is set. Attach **all** `inputs` in order (input 1 = IMAGE 1, input 2 = IMAGE 2 …) and send `prompt` exactly as written.
   - SIZE: ask the tool for `preferred_size` (1024x1024, 1024x1536 or 1536x1024 — the supported size closest to the original). If it cannot set the size, ask for the
     largest size with that orientation (at least 1024 px on the long side). Whatever it then returns (e.g. 1051×1496) is accepted: never stop or retry because of a
     few pixels — only retry if the orientation is wrong (portrait vs landscape vs square) or the picture is clearly small (under 1024 px on the long side).
   - BACKGROUND: `transparent` → PNG with alpha if the tool can; otherwise a flat solid magenta #FF00FF background (the prompt already asks for it). `opaque` → fully painted.
4. Save the PNG at `output` exactly (create the folder if needed, overwrite an old file). Do NOT rename, crop, resize, re-encode to JPG or remove the
   background yourself: Claude rescales every picture to `original_size` and removes a magenta background when it is put in the game.
5. Quick check: nothing cut off, same composition and viewing angle as IMAGE 1, design clearly different from the original, dirty pictures much dirtier.
   If it clearly fails, generate again (max 2 more tries); if it still fails, keep the best one, set `status` to `failed` with a short `note`, and go on.
6. Set the job `status` to `done` in `tasks.json` right after saving (so a restart continues where you stopped). Updating `Reskin.xlsx` is optional.

## Rules
- Write ONLY the `output` paths of your jobs and `tasks.json` / `Reskin.xlsx` in this folder. Never touch other folders of `docs/reskin_team/`.
- Never change `docs/reskin_refs/`, game code or `public/data/`.
- Keep every file name exactly (lower case, no accents): the same names are used later in Unity.
- Phase 1 pictures (MASTER of each object / `_01` of each tool) set the new design: every later picture of the same object or tool attaches its master as IMAGE 2.
- Animation jobs (`kind: anim`, phase 6) are sprite sheets: each piece must keep its exact place and size. Do them last.

## Scope
- Objects: {', '.join(str(x) for x in sorted(own['obj'])) or '—'}
- Rooms: {', '.join(own['room']) or '—'}
- Tool kinds: {', '.join(sorted(own['tool'])) or '—'}
'''
    open(os.path.join(d, 'CODEX.md'), 'w').write(md)


def write_team(plan):
    out = os.path.join(ROOT, 'docs', 'reskin_team')
    os.makedirs(out, exist_ok=True)
    for p in PEOPLE:
        mine = [t for t in plan['tasks'] if t['who'] == p]
        anim = [a for a in plan['anim'] if a['who'] == p]
        own = plan['own'][p]
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        ws = wb.create_sheet('Hướng dẫn')
        ws.column_dimensions['A'].width = 30
        ws.column_dimensions['B'].width = 120
        objs = ', '.join(f'{it["id"]:02d} {it["name"]}' for room in playlist['rooms'] for it in room['items'] if it['id'] in own['obj'])
        folders = sorted({t['folder'] for t in mine} | {a['folder'] for a in anim})
        ph = collections.Counter(t['phase'] for t in mine)
        lines = [
            (f'PHẦN VIỆC CỦA {p.upper()}', None),
            ('Tổng', f'{len(mine)} ảnh + {len(anim)} sprite sheet anim. Theo đợt: ' + ', '.join(f'Đợt {k}: {ph[k]}' for k in sorted(ph))),
            ('Đồ vật (toàn bộ ảnh của món)', objs or '—'),
            ('Loại dụng cụ', ', '.join(sorted(own['tool'])) or '—'),
            ('Phòng (nền + layout + xem phòng)', ', '.join(room['name'] for room in playlist['rooms'] if room['code'] in own['room']) or '—'),
            ('Chỉ lưu vào các thư mục', '\n'.join(folders)),
            ('', None),
            ('LÀM THEO THỨ TỰ', None),
            ('Tab "Việc của bạn"', 'Làm từ trên xuống theo cột STT (đã xếp theo Đợt). Xong ảnh nào đổi Trạng thái = Xong. Cột "Cần có trước" ghi ảnh phải có trước khi làm dòng đó.'),
            ('Tab "Anim"', 'Hoạt ảnh Spine: làm SAU CÙNG (Đợt 6), sau khi xong mọi ảnh khác.'),
        ] + [(f'Đợt {k}', v) for k, v in PHASES.items()] + [
            ('', None),
            ('CÁCH LÀM MỖI ẢNH', None),
            ('1', 'Mỗi đồ vật / mỗi loại dụng cụ dùng MỘT cuộc chat ChatGPT riêng; dán "Phong cách chung" (dưới) làm tin nhắn đầu.'),
            ('2', 'Đính kèm file ở cột "Đính kèm IMAGE 1" (và IMAGE 2 nếu có), dán nguyên prompt, tải ảnh về đúng "Tên file mới", lưu vào "Lưu vào".'),
            ('3', 'Không sửa / ghi đè file của người khác. Cần MASTER của người khác (Đợt 5): chờ họ báo xong Đợt 1 rồi chỉ đọc file đó.'),
            ('4', 'Xong một đợt: gửi file Excel này + ảnh cho trưởng nhóm / Claude để gắn vào game.'),
            ('', None),
            ('PHONG CÁCH CHUNG', None),
            ('Prompt', 'You are making game art for my mobile cleaning / home-makeover game. ' + STYLE + ' Every picture I ask for is a game sprite: keep the canvas, '
                       'composition, angle and transparency exactly as I describe; when I attach an original picture, use it only for composition, size, angle and state, '
                       'never copy its design or colours.'),
            ('Yêu cầu', 'Khác ảnh gốc (dáng chi tiết, màu chủ đạo, màu nhấn, trang trí) nhưng giữ khung bao ±5%, góc nhìn và chỗ người chơi chạm; nền trong suốt; '
                        'ảnh bẩn phải bẩn hơn bản gốc rõ rệt (phủ 80–90%). Tên file: chữ thường không dấu, giữ đúng tên (dùng tiếp trong Unity).'),
        ]
        for a, b in lines:
            ws.append([a, b])
            c = ws.cell(ws.max_row, 1)
            if b is None and a:
                c.font = Font(name=ARIAL, bold=True, size=12, color='FFFFFF')
                c.fill = HEAD
                ws.cell(ws.max_row, 2).fill = HEAD
            else:
                c.font = Font(name=ARIAL, bold=True)
                ws.cell(ws.max_row, 2).font = Font(name=ARIAL)
                ws.cell(ws.max_row, 2).alignment = Alignment(wrap_text=True, vertical='top')
                c.alignment = Alignment(vertical='top')
        sheet(wb, 'Việc của bạn', TASK_HEAD, TASK_W, [task_row(t) for t in mine], input_cols=(16, 17), wrap_cols=(5, 6, 10, 11, 12, 15))
        sheet(wb, 'Anim', ANIM_HEAD, ANIM_W, [anim_row(a) for a in anim], input_cols=(10, 11), wrap_cols=(8, 9, 11))
        d = os.path.join(out, slug(p))
        os.makedirs(d, exist_ok=True)
        wb.save(os.path.join(d, 'Reskin.xlsx'))
        write_codex(d, p, mine, anim, own)


if __name__ == '__main__':
    main()
