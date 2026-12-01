# Export levels of "Clean Perfect OCD" (the studio's Unity game, com.pl.clean.perfect.asrm.ocd) into
# this project's level format (public/data/levels/C_<n>.json, same node/component layout as the
# Home-Clean levels), with their sprites (public/data/sprites, meta.json merged), particle textures
# (public/data/fx) and the game's sorting layers (public/data/cpo_sorting_layers.json).
#
# usage: <venv with UnityPy 1.25 + TypeTreeGeneratorAPI>/bin/python -I tools/cpo_export.py <dir> <level numbers...>
#   <dir>: the unzipped game: <dir>/x/assets/bin/Data (from the base apk), <dir>/x/lib/arm64-v8a/libil2cpp.so
#          (from config.arm64_v8a.apk) and <dir>/remote/*.bundle (level bundles from the game's CDN)
import glob, hashlib, json, os, sys
import UnityPy
from UnityPy.helpers.TypeTreeGenerator import TypeTreeGenerator, TypeTreeNode

SRC = sys.argv[1]
LEVELS = [int(a) for a in sys.argv[2:]]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public/data')
DATA = f'{SRC}/x/assets/bin/Data'

env = UnityPy.load(DATA, *sorted(glob.glob(f'{SRC}/remote/*lvl*.bundle')))
VER = next(iter(env.objects)).assets_file.unity_version
gen = TypeTreeGenerator(VER)
gen.load_il2cpp(open(f'{SRC}/x/lib/arm64-v8a/libil2cpp.so', 'rb').read(), open(f'{DATA}/Managed/Metadata/global-metadata.dat', 'rb').read())
ALIGN = 0x4000


def _up(assembly, fullname, _g=gen):
    assembly = assembly[:-4] if assembly.endswith('.dll') else assembly
    key = (assembly, fullname)
    if key in _g.cache:
        return _g.cache[key]
    base = _g.get_nodes(assembly, fullname)
    flags = [b.m_MetaFlag for b in base]
    # the generator flags the field an alignment comes before; Unity the field it comes after: keep both
    fixed = list(flags)
    for i, b in enumerate(base):
        if flags[i] & ALIGN:
            j = i - 1
            while j >= 0 and base[j].m_Level > b.m_Level:
                j -= 1
            if j >= 0 and base[j].m_Level == b.m_Level:
                fixed[j] |= ALIGN
    node = TypeTreeNode.from_list([TypeTreeNode(b.m_Level, b.m_Type, b.m_Name, 0, 0, m_MetaFlag=fixed[i]) for i, b in enumerate(base)])
    _g.cache[key] = node
    return node


gen.get_nodes_up = _up
env.typetree_generator = gen
BY = {(os.path.basename(o.assets_file.name).lower(), o.path_id): o for o in env.objects}


def res(o, ref):
    if not isinstance(ref, dict):
        return None
    fid, pid = ref.get('m_FileID', 0), ref.get('m_PathID', 0)
    if not pid:
        return None
    try:
        b = os.path.basename(o.assets_file.name) if fid == 0 else os.path.basename(o.assets_file.externals[fid - 1].path)
    except IndexError:
        return None
    return BY.get((b.lower(), pid))


def uid(o):
    return hashlib.md5(f'{os.path.basename(o.assets_file.name).lower()}:{o.path_id}'.encode()).hexdigest()[:8]


def tt(o):
    return o.read_typetree()


def cls(mb):
    s = res(mb, tt(mb)['m_Script'])
    if not s:
        return '?'
    d = tt(s)
    return d['m_ClassName']


# ---- assets ---------------------------------------------------------------------------------------
meta_path = os.path.join(OUT, 'sprites/meta.json')
META = json.load(open(meta_path))
SPRITES = {}
FX = {}


def safe(n):
    return ''.join(ch if ch.isalnum() or ch in '-_' else '_' for ch in n).strip('_') or 'x'


_ATLAS = None


def ATLAS_DATA():
    """render-data key -> (texture object, rect) over every SpriteAtlas in the loaded files"""
    global _ATLAS
    if _ATLAS is None:
        _ATLAS = {}
        for o in env.objects:
            if o.type.name != 'SpriteAtlas':
                continue
            try:
                for k, v in tt(o).get('m_RenderDataMap', []):
                    t = res(o, v.get('texture'))
                    if t is not None:
                        _ATLAS[json.dumps(k, sort_keys=True)] = (t, v['textureRect'])
            except Exception as e:
                print('atlas fail', e)
        print('atlases', len(_ATLAS), 'sprites')
    return _ATLAS


def sprite_key(so):
    k = SPRITES.get(so.path_id, None)
    if k:
        return k
    d = tt(so)
    key = f"{safe(d['m_Name'])}__{uid(so)}"
    SPRITES[so.path_id] = key
    fp = os.path.join(OUT, 'sprites', key + '.webp')
    try:
        try:
            img = so.read().image
        except Exception:
            # skinned sprites (SpriteSkin) trip UnityPy's mesh cut, and packed ones keep their
            # picture in the sprite atlas: crop the rect from the texture
            rd = d['m_RD']
            texo, tr = res(so, rd.get('texture')), rd.get('textureRect')
            if texo is None:
                # late-bound atlases are not linked from the sprite: look the key up in every atlas
                want = json.dumps(d.get('m_RenderDataKey'), sort_keys=True)
                hit = ATLAS_DATA().get(want)
                if hit:
                    texo, tr = hit
            if texo is None:
                atl = res(so, d.get('m_SpriteAtlas'))
                if atl is None:
                    if os.environ.get('CPO_DEBUG'):
                        print('no atlas', d['m_Name'], {k: v for k, v in d.items() if k not in ('m_RD',)}, {k: v for k, v in rd.items() if k in ('texture', 'alphaTexture', 'textureRect')})
                    raise
                want = json.dumps(d.get('m_RenderDataKey'), sort_keys=True)
                for k, v in tt(atl).get('m_RenderDataMap', []):
                    if json.dumps(k, sort_keys=True) == want:
                        texo, tr = res(atl, v['texture']), v['textureRect']
                        break
            if texo is None:
                raise
            tex = texo.read().image
            tr = tr or d['m_Rect']
            x, y, w, h = int(round(tr['x'])), int(round(tr['y'])), int(round(tr['width'])), int(round(tr['height']))
            img = tex.crop((x, tex.height - y - h, x + w, tex.height - y))
        if not os.path.exists(fp):
            img.save(fp, 'WEBP', quality=88, method=4)
        r = d['m_Rect']
        b = d.get('m_Border', {'x': 0, 'y': 0, 'z': 0, 'w': 0})
        pv = d.get('m_Pivot', {'x': 0.5, 'y': 0.5})
        META[key] = {'w': r['width'], 'h': r['height'], 'ppu': d['m_PixelsToUnits'], 'pivot': [pv['x'], pv['y']], 'iw': img.width, 'ih': img.height, 'border': [b['x'], b['y'], b['z'], b['w']]}
    except Exception as e:
        print('sprite fail', key, e)
    return key


def tex_key(mat):
    """A particle material's main texture, as data/fx/<key>.webp."""
    if not mat:
        return None
    d = tt(mat)
    for name, te in d.get('m_SavedProperties', {}).get('m_TexEnvs', []):
        if name in ('_MainTex', '_BaseMap'):
            t = res(mat, te['m_Texture'])
            if not t:
                return None
            if t.path_id in FX:
                return FX[t.path_id]
            td = tt(t)
            key = f"{safe(td['m_Name'])}__{uid(t)}"
            fp = os.path.join(OUT, 'fx', key + '.webp')
            try:
                if not os.path.exists(fp):
                    t.read().image.save(fp, 'WEBP', quality=88)
            except Exception as e:
                print('tex fail', key, e)
            FX[t.path_id] = key
            return key
    return None


def blend_add(mat):
    if not mat:
        return False
    d = tt(mat)
    sh = res(mat, d.get('m_Shader'))
    n = ''
    try:
        n = sh.read().m_ParsedForm.m_Name if sh else ''
    except Exception:
        pass
    return 'Additive' in n or 'Add' in d.get('m_Name', '')


# ---- particle systems (to particles.ts PSData) -----------------------------------------------------
def mmc(c, scale=1.0):
    """MinMaxCurve -> [min, max]"""
    if not isinstance(c, dict):
        return [0, 0]
    st = c.get('minMaxState', 0)
    s = c.get('scalar', 0) * scale
    if st == 3:  # two constants
        return [c.get('minScalar', 0) * scale, s]
    if st in (1, 2):  # curve(s): scalar times the curve's peak
        keys = [k['value'] for k in c.get('maxCurve', {}).get('m_Curve', [])] or [1]
        mn = [k['value'] for k in c.get('minCurve', {}).get('m_Curve', [])] or keys
        return [s * min(mn + keys), s * max(keys)]
    return [s, s]


def curve_keys(c):
    if not isinstance(c, dict) or c.get('minMaxState', 0) not in (1, 2):
        return None
    s = c.get('scalar', 1)
    return [[k['time'], k['value'] * s] for k in c.get('maxCurve', {}).get('m_Curve', [])] or None


def color(c):
    return [c.get('r', 1), c.get('g', 1), c.get('b', 1), c.get('a', 1)]


def mmg(g):
    """MinMaxGradient -> list of start colours"""
    st = g.get('minMaxState', 0)
    if st == 0:
        return [color(g['maxColor'])]
    if st == 2:
        return [color(g['minColor']), color(g['maxColor'])]
    gr = g.get('maxGradient', {})
    n = gr.get('m_NumColorKeys', 2)
    return [color(gr.get(f'key{i}', {})) for i in range(min(n, 8))] or [[1, 1, 1, 1]]


def gradient(gr):
    nc, na = gr.get('m_NumColorKeys', 0), gr.get('m_NumAlphaKeys', 0)
    cs = [[gr.get(f'ctime{i}', 0) / 65535] + color(gr.get(f'key{i}', {}))[:3] for i in range(nc)]
    al = [[gr.get(f'atime{i}', 0) / 65535, gr.get(f'key{i}', {}).get('a', 1)] for i in range(na)]
    return {'c': cs, 'a': al}


def particle(d):
    ini = d.get('InitialModule', {})
    em = d.get('EmissionModule', {})
    sh = d.get('ShapeModule', {})
    out = {
        't': 'ParticleSystem',
        'dur': d.get('lengthInSec', 5), 'loop': bool(d.get('looping', 1)), 'awake': bool(d.get('playOnAwake', 1)),
        'delay': mmc(d.get('startDelay', {}))[0], 'space': d.get('moveWithTransform', 0), 'scaling': d.get('scalingMode', 1),
        'life': mmc(ini.get('startLifetime')), 'speed': mmc(ini.get('startSpeed')), 'size': mmc(ini.get('startSize')),
        'rot': mmc(ini.get('startRotation')), 'colors': mmg(ini.get('startColor', {})),
        'gravity': mmc(ini.get('gravityModifier'))[1], 'max': ini.get('maxNumParticles', 1000),
        'rate': mmc(em.get('rateOverTime')) if em.get('enabled', 1) else [0, 0],
        'bursts': [[b.get('time', 0), int(mmc(b.get('countCurve'))[1] if 'countCurve' in b else b.get('minCount', 0))] for b in em.get('m_Bursts', [])] if em.get('enabled', 1) else [],
        'shape': {'type': sh.get('type', 4), 'angle': sh.get('angle', 25), 'radius': (sh.get('radius') or {}).get('value', sh.get('radius', 1)) if isinstance(sh.get('radius'), dict) else sh.get('radius', 1),
                  'pos': [sh.get('m_Position', {}).get(k, 0) for k in 'xyz'], 'rot': [sh.get('m_Rotation', {}).get(k, 0) for k in 'xyz'],
                  'scale': [sh.get('m_Scale', {}).get(k, 1) for k in 'xyz'], 'on': bool(sh.get('enabled', 0))},
    }
    so = d.get('SizeModule', {})
    if so.get('enabled'):
        out['sizeOver'] = curve_keys(so.get('curve'))
    co = d.get('ColorModule', {})
    if co.get('enabled'):
        g = co.get('gradient', {})
        if g.get('minMaxState', 0) == 1:
            out['colorOver'] = gradient(g.get('maxGradient', {}))
    ro = d.get('RotationModule', {})
    if ro.get('enabled'):
        out['spin'] = mmc(ro.get('curve'))
    vo = d.get('VelocityModule', {})
    if vo.get('enabled'):
        out['vel'] = [mmc(vo.get('x'))[1], mmc(vo.get('y'))[1]]
    fo = d.get('ForceModule', {})
    if fo.get('enabled'):
        out['force'] = [mmc(fo.get('x'))[1], mmc(fo.get('y'))[1]]
    ua = d.get('UVModule', {})
    if ua.get('enabled'):
        out['sheet'] = [ua.get('tilesX', 1), ua.get('tilesY', 1), 1 if ua.get('animationType', 0) == 0 and mmc(ua.get('frameOverTime'))[0] == 0 and False else 0]
    return out


# ---- level -------------------------------------------------------------------------------------------
def find_root(name):
    for o in env.objects:
        if o.type.name != 'GameObject':
            continue
        try:
            d = tt(o)
        except Exception:
            continue
        if d['m_Name'] != name:
            continue
        for c in d['m_Component']:
            r = res(o, c['component'])
            if r and r.type.name == 'Transform' and not tt(r)['m_Father']['m_PathID']:
                return o
    return None


STEP_NOTES = {
    48: ['Gỡ túi cỏ', 'Đổ cỏ trong túi', 'Vá túi', 'Nhặt linh kiện rơi', 'Tháo ốc', 'Mở nắp lọc gió', 'Nhổ cỏ kẹt',
         'Chải gỉ trục bánh', 'Lắp bánh xe', 'Lắp lọc gió mới', 'Vặn ốc lại', 'Xịt bọt', 'Lau sạch', 'Treo túi lại', 'Nổ máy'],
}


def export_level(n):
    root = find_root(f'Level{n}')
    if not root:
        print('no level', n)
        return
    gos = []
    idx = {}
    comps_of = {}

    def walk(go, parent):
        i = len(gos)
        idx[(os.path.basename(go.assets_file.name).lower(), go.path_id)] = i
        gos.append((go, parent))
        d = tt(go)
        cs = [res(go, c['component']) for c in d['m_Component']]
        comps_of[i] = cs
        for c in cs:
            if c and c.type.name in ('Transform', 'RectTransform'):
                for ch in tt(c)['m_Children']:
                    t = res(c, ch)
                    if t:
                        walk(res(t, tt(t)['m_GameObject']), i)

    walk(root, -1)
    cidx = {}
    for i, cs in comps_of.items():
        k = 0
        for c in cs:
            if c is None or c.type.name in ('Transform', 'RectTransform'):
                continue
            cidx[(os.path.basename(c.assets_file.name).lower(), c.path_id)] = (i, k)
            k += 1

    def conv(owner, v, depth=0):
        """typetree value -> JSON: PPtrs become {go}, {go, comp}, {sprite}, {audio}, {tex}, a name, or null"""
        if isinstance(v, dict):
            if set(v.keys()) == {'m_FileID', 'm_PathID'}:
                o = res(owner, v)
                if not o:
                    return None
                key = (os.path.basename(o.assets_file.name).lower(), o.path_id)
                t = o.type.name
                if t == 'GameObject':
                    return {'go': idx[key]} if key in idx else None
                if t in ('Transform', 'RectTransform'):
                    g = res(o, tt(o)['m_GameObject'])
                    gk = (os.path.basename(g.assets_file.name).lower(), g.path_id) if g else None
                    return {'go': idx[gk]} if gk in idx else None
                if key in cidx:
                    return {'go': cidx[key][0], 'comp': cidx[key][1]}
                if t == 'Sprite':
                    return {'sprite': sprite_key(o)}
                if t == 'AudioClip':
                    return {'audio': tt(o)['m_Name']}
                if t == 'Texture2D':
                    return {'tex': tt(o)['m_Name']}
                if t == 'MonoScript':
                    return None
                try:
                    return {'asset': t, 'name': tt(o).get('m_Name', '')}
                except Exception:
                    return {'asset': t}
            return {k: conv(owner, x, depth + 1) for k, x in v.items()}
        if isinstance(v, list):
            if len(v) > 4000:
                return v[:0]
            return [conv(owner, x, depth + 1) for x in v]
        if isinstance(v, (bytes, bytearray)):
            return None
        return v

    nodes = []
    for i, (go, parent) in enumerate(gos):
        d = tt(go)
        node = {'name': d['m_Name'], 'parent': parent, 'active': bool(d['m_IsActive']), 'pos': [0, 0, 0], 'scale': [1, 1], 'q': [0, 0, 0, 1], 'comps': []}
        for c in comps_of[i]:
            if c is None:
                node['comps'].append(None)
                continue
            t = c.type.name
            try:
                cd = tt(c)
            except Exception as e:
                print('read fail', d['m_Name'], t, e)
                if t not in ('Transform', 'RectTransform'):
                    node['comps'].append({'t': t, 'err': 1})
                continue
            if t in ('Transform', 'RectTransform'):
                p, s, q = cd['m_LocalPosition'], cd['m_LocalScale'], cd['m_LocalRotation']
                node['pos'] = [p['x'], p['y'], p['z']]
                node['scale'] = [s['x'], s['y'], s['z']]
                node['q'] = [q['x'], q['y'], q['z'], q['w']]
                if t == 'RectTransform':
                    node['rect'] = {'size': [cd['m_SizeDelta']['x'], cd['m_SizeDelta']['y']], 'pivot': [cd['m_Pivot']['x'], cd['m_Pivot']['y']]}
                continue
            if t == 'SpriteRenderer':
                sp = res(c, cd['m_Sprite'])
                col = cd['m_Color']
                node['comps'].append({'t': t, 'sprite': sprite_key(sp) if sp else None, 'order': cd['m_SortingOrder'], 'layer': cd['m_SortingLayerID'],
                                      'flip': [bool(cd['m_FlipX']), bool(cd['m_FlipY'])], 'color': [col['r'], col['g'], col['b'], col['a']],
                                      'mask': cd.get('m_MaskInteraction', 0), 'enabled': bool(cd['m_Enabled']), 'drawMode': cd.get('m_DrawMode', 0),
                                      'size': [cd['m_Size']['x'], cd['m_Size']['y']]})
            elif t == 'SpriteMask':
                sp = res(c, cd['m_Sprite'])
                node['comps'].append({'t': t, 'sprite': sprite_key(sp) if sp else None, 'front': cd.get('m_FrontSortingOrder', 0), 'back': cd.get('m_BackSortingOrder', 0),
                                      'alphaCutoff': cd.get('m_SpriteAlphaCutoff', 0.2), 'enabled': bool(cd['m_Enabled'])})
            elif t == 'SortingGroup':
                node['comps'].append({'t': t, 'order': cd['m_SortingOrder'], 'layer': cd['m_SortingLayerID'], 'enabled': bool(cd['m_Enabled'])})
            elif t == 'BoxCollider2D':
                node['comps'].append({'t': t, 'offset': [cd['m_Offset']['x'], cd['m_Offset']['y']], 'size': [cd['m_Size']['x'], cd['m_Size']['y']], 'enabled': bool(cd['m_Enabled']), 'trigger': bool(cd['m_IsTrigger'])})
            elif t == 'CircleCollider2D':
                node['comps'].append({'t': t, 'offset': [cd['m_Offset']['x'], cd['m_Offset']['y']], 'radius': cd['m_Radius'], 'enabled': bool(cd['m_Enabled']), 'trigger': bool(cd['m_IsTrigger'])})
            elif t == 'PolygonCollider2D':
                paths = [[[p['x'], p['y']] for p in path] for path in cd['m_Points']['m_Paths']]
                node['comps'].append({'t': t, 'offset': [cd['m_Offset']['x'], cd['m_Offset']['y']], 'paths': paths, 'enabled': bool(cd['m_Enabled']), 'trigger': bool(cd['m_IsTrigger'])})
            elif t == 'ParticleSystem':
                node['comps'].append(particle(cd))
            elif t == 'ParticleSystemRenderer':
                mats = cd.get('m_Materials', [])
                mat = res(c, mats[0]) if mats else None
                node['comps'].append({'t': t, 'order': cd['m_SortingOrder'], 'layer': cd['m_SortingLayerID'], 'tex': tex_key(mat), 'additive': blend_add(mat), 'enabled': bool(cd['m_Enabled']),
                                      'mode': cd.get('m_RenderMode', 0), 'vscale': cd.get('m_VelocityScale', 0), 'lscale': cd.get('m_LengthScale', 2)})
            elif t == 'AudioSource':
                clip = res(c, cd.get('m_audioClip') or cd.get('m_AudioClip'))
                node['comps'].append({'t': t, 'clip': tt(clip)['m_Name'] if clip else None, 'loop': bool(cd.get('Loop', 0)), 'volume': cd.get('m_Volume', 1), 'awake': bool(cd.get('m_PlayOnAwake', 0))})
            elif t == 'MonoBehaviour':
                name = cls(c)
                body = {k: v for k, v in cd.items() if k not in ('m_GameObject', 'm_Script', 'm_Name', 'm_Enabled')}
                node['comps'].append({'t': name, 'enabled': bool(cd.get('m_Enabled', 1)), **conv(c, body)})
            elif t in ('LineRenderer', 'MeshRenderer'):
                node['comps'].append({'t': t, 'order': cd.get('m_SortingOrder', 0), 'layer': cd.get('m_SortingLayerID', 0), 'enabled': bool(cd['m_Enabled'])})
            elif t == 'MeshFilter':
                m = res(c, cd.get('m_Mesh'))
                if m:
                    try:
                        md = tt(m); bb = md['m_LocalAABB']
                        node['comps'].append({'t': t, 'center': [bb['m_Center']['x'], bb['m_Center']['y']], 'extent': [bb['m_Extent']['x'], bb['m_Extent']['y']]})
                    except Exception:
                        node['comps'].append({'t': t})
                else:
                    node['comps'].append({'t': t})
            elif t == 'Animator':
                ctl = res(c, cd.get('m_Controller'))
                node['comps'].append({'t': t, 'controller': tt(ctl)['m_Name'] if ctl else None, 'enabled': bool(cd['m_Enabled'])})
            else:
                node['comps'].append({'t': t})
        nodes.append(node)
    fp = os.path.join(OUT, 'levels', f'C_{n}.json')
    # levels whose steps have no note: the step names shown in the game (Vietnamese)
    for nd in nodes:
        for c in nd['comps']:
            if c.get('t') == 'SpriteCleaningLevelController':
                for st, note in zip(c.get('steps') or [], STEP_NOTES.get(n, [])):
                    if st and not st.get('stepNote'):
                        st['stepNote'] = note
    json.dump({'name': f'C_{n}', 'nodes': nodes}, open(fp, 'w'), separators=(',', ':'))
    print(f'C_{n}: {len(nodes)} nodes -> {fp}')


for n in LEVELS:
    export_level(n)
json.dump(META, open(meta_path, 'w'), separators=(',', ':'))

# the game's sorting layers (TagManager), in drawing order
for o in env.objects:
    if o.type.name == 'TagManager':
        layers = [{'id': l['uniqueID'] & 0xFFFFFFFF, 'name': l['name']} for l in tt(o)['m_SortingLayers']]
        json.dump(layers, open(os.path.join(OUT, 'cpo_sorting_layers.json'), 'w'))
        print('sorting layers', [l['name'] for l in layers])
print('sprites', len(SPRITES), 'fx', len(FX))

# the original sounds the exported levels name (AudioSource clips, handler audio fields), as
# data/audio/c_<clip>.mp3 (the player prefers them to the Home Clean sounds); needs ffmpeg
import re, shutil, subprocess, tempfile
want = set()
for fp in glob.glob(os.path.join(OUT, 'levels', 'C_*.json')):
    for m in re.finditer(r'"clip":"([^"]+)"|"audio":"([^"]+)"', open(fp, encoding='utf8').read()):
        want.add(json.loads('"' + (m.group(1) or m.group(2)) + '"'))
ff = shutil.which('ffmpeg')
done = 0
for o in env.objects:
    if not ff or o.type.name != 'AudioClip':
        continue
    try:
        name = o.peek_name()
    except Exception:
        continue
    dst = os.path.join(OUT, 'audio', 'c_' + safe(name) + '.mp3')
    if name not in want or os.path.exists(dst):
        continue
    try:
        wav = next(iter(o.read().samples.values()))
        with tempfile.NamedTemporaryFile(suffix='.wav') as t:
            t.write(wav)
            t.flush()
            subprocess.run([ff, '-v', 'error', '-y', '-i', t.name, '-ac', '1', '-b:a', '96k', dst], check=True)
        done += 1
    except Exception as e:
        print('audio fail', name, e)
print('audio', done, 'new of', len(want))
