"""Hair-part workbench v02. Loopback only. No external requests, no generation, no learning.

Inherits v01's approval boundary (nothing is cut before explicit approval, undo/redo,
append-only events). Adds: one-stroke strand selection, fixed-value judgments
(not_now / not_hair) kept apart from deselection, measured values kept apart from
any prediction, coordinates stored in source pixels + normalized + separate
transform records, and membership (belongsTo) kept apart from draw order.
"""
import copy, hashlib, io, json, math, os, secrets, threading, zipfile
from datetime import datetime, timezone
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import cv2
import numpy as np
from PIL import Image

BASE = Path(__file__).resolve().parent
SOURCE = Path(os.environ.get('PART_WORKBENCH_SOURCE',str(BASE/'assets/sample-illustration.png'))).expanduser().resolve()
RECT = tuple(json.loads(os.environ.get('PART_WORKBENCH_RECT','[0,0,220,265]')))
with Image.open(SOURCE) as _image:
    _source_size = _image.size
if (len(RECT)!=4 or any(type(v) is not int for v in RECT)
        or RECT[2]-RECT[0]!=220 or RECT[3]-RECT[1]!=265
        or RECT[0]<0 or RECT[1]<0 or RECT[2]>_source_size[0] or RECT[3]>_source_size[1]):
    raise ValueError('PART_WORKBENCH_RECT must define a 220x265 crop inside the source image')
TOKEN = secrets.token_urlsafe(32)
LOCK = threading.RLock()
SESSIONS = BASE / 'sessions'
SCHEMA_VERSION = 2
GROUPS = ['未分類', '髪', '衣服', '布・リボン', '装飾', 'その他', '前髪', '後頭部・襟足', '頭頂部', '側頭部の編み込み', '結び目の先', '飾り']
DECISIONS = ('not_now', 'not_target', 'not_hair')  # not_hair retained for hair-specific records


def digest(data):
    return hashlib.sha256(data).hexdigest()


def png(a):
    b = io.BytesIO()
    Image.fromarray(a).save(b, format='PNG')
    return b.getvalue()


with Image.open(SOURCE) as _image:
    ORIGINAL = np.array(_image.convert('RGBA').crop(RECT))
H, W = ORIGINAL.shape[:2]
SOURCE_META = dict(file=SOURCE.name, sha256=digest(SOURCE.read_bytes()), width=W, height=H,
                   cropRect=list(RECT), cropHash=digest(png(ORIGINAL)),
                   rightsStatus='MIT sample; AI-generated' if SOURCE==BASE/'assets/sample-illustration.png' else 'user-provided; permissions not reviewed')

# Transforms are records, not a shared frame. Work stays in crop pixels.
TRANSFORMS = [
    dict(id='crop_to_source',kind='translate',offset=[RECT[0],RECT[1]],
         note='Crop pixels to source pixels. No character-specific registration is assumed.'),
]


def location(sid):
    if not isinstance(sid, str) or len(sid) != 24 or any(c not in '0123456789abcdef' for c in sid):
        raise ValueError('セッションIDが不正です')
    p = SESSIONS / sid
    if not (p / 'project.json').exists():
        raise ValueError('セッションがありません')
    return p


def read(p):
    s = json.loads((p / 'project.json').read_text(encoding='utf8'))
    if any(s['source'].get(k)!=SOURCE_META.get(k) for k in ('sha256','cropRect','cropHash','width','height')):
        raise ValueError('原画像の版が変わっています。新規セッションが必要です')
    return s


def write(p, s):
    tmp = p / 'project.tmp'
    tmp.write_text(json.dumps(s, ensure_ascii=False, indent=2), encoding='utf8')
    tmp.replace(p / 'project.json')


def event(p, s, action, payload):
    events = p / 'events.jsonl'
    seq = 1
    if events.exists():
        with events.open(encoding='utf8') as f:
            seq = sum(1 for _ in f) + 1
    item = dict(seq=seq, at=datetime.now(timezone.utc).isoformat(), action=action,
                payload=payload, sourceHash=SOURCE_META['sha256'])
    with events.open('a', encoding='utf8') as f:
        f.write(json.dumps(item, ensure_ascii=False) + '\n')
    s['lastEvent'] = item
    write(p, s)


def asset(p, arr, prefix):
    name = prefix + '_' + secrets.token_hex(6) + '.png'
    (p / name).write_bytes(png(arr))
    return name


def array(p, name):
    with Image.open(p / name) as image:
        return np.array(image)


STATE_KEYS = ('base', 'parts', 'candidate', 'library', 'fill', 'revision')


def checkpoint(s):
    return copy.deepcopy({k: s[k] for k in STATE_KEYS})


def savepoint(s):
    s['undo'].append(checkpoint(s))
    s['redo'] = []


def remember(s, c):
    s['library'] = [c if x['entryId'] == c['entryId'] else x for x in s['library']]
    if not any(x['entryId'] == c['entryId'] for x in s['library']):
        s['library'].append(c)


def entry(s, eid):
    c = next((x for x in s['library'] if x['entryId'] == eid), None)
    if not c:
        raise ValueError('候補がありません')
    return c


def label(name):
    if not isinstance(name, str) or not name.strip() or len(name) > 80:
        raise ValueError('80文字以内の名前を入力してください')
    return name.strip()


def group(g):
    if g not in GROUPS:
        raise ValueError('所属が不正です')
    return g


def point(pt, clamp=False):
    if not isinstance(pt, list) or len(pt) != 2 or any(type(v) not in (float, int) or not math.isfinite(v) for v in pt):
        raise ValueError('座標が不正です')
    if clamp:
        pt = [min(max(pt[0], 0), W - 1), min(max(pt[1], 0), H - 1)]
    if not 0 <= pt[0] < W or not 0 <= pt[1] < H:
        raise ValueError('画像外の座標です')
    return [round(float(pt[0]), 2), round(float(pt[1]), 2)]


def ipt(q):
    return (int(round(q[0])), int(round(q[1])))


def coords(q):
    """One point in three recorded forms. Transforms beyond the sheet are separate records."""
    if q is None:
        return None
    return dict(crop=q, sheet=[round(q[0] + RECT[0], 2), round(q[1] + RECT[1], 2)],
                normalized=[round(q[0] / W, 5), round(q[1] / H, 5)])


def polyline(points, lo=2, hi=4000):
    if not isinstance(points, list) or not lo <= len(points) <= hi:
        raise ValueError('軌跡が不正です')
    return [point(q, clamp=True) for q in points]


def length(pts):
    return float(sum(math.dist(a, b) for a, b in zip(pts, pts[1:])))


def resample(pts, step=1.0):
    """Even spacing along the stroke, so a slow or jittery hand does not weight the mask."""
    if len(pts) < 2:
        return pts
    out, carry = [pts[0]], 0.0
    for a, b in zip(pts, pts[1:]):
        seg = math.dist(a, b)
        if seg == 0:
            continue
        t = step - carry
        while t <= seg:
            out.append([a[0] + (b[0] - a[0]) * t / seg, a[1] + (b[1] - a[1]) * t / seg])
            t += step
        carry = (carry + seg) % step
    if math.dist(out[-1], pts[-1]) > 1e-6:
        out.append(pts[-1])
    return out


def measure(mask, stroke=None):
    """Measured values only. Nothing here predicts sway, hidden area, effort, or failure."""
    m = mask > 0
    area = int(m.sum())
    cs, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    perim = float(sum(cv2.arcLength(c, True) for c in cs))
    ys, xs = np.nonzero(m)
    out = dict(areaPx=area, boundaryPx=round(perim, 1),
               boundaryPerArea=round(perim / area, 4) if area else None,
               regions=len(cs),
               bbox=[int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())] if area else None,
               unit='作業座標の画素（220×265切出し）')
    if stroke:
        out['strokeLengthPx'] = round(length(stroke), 1)
        out['rootToTipPx'] = round(math.dist(stroke[0], stroke[-1]), 1)
    out['note'] = '測定値のみ。揺れ幅・隠れ面積・修正回数・破綻の予測ではない'
    return out


def polygon_mask(points):
    if not isinstance(points, list) or not 3 <= len(points) <= 4000:
        raise ValueError('3点以上で囲んでください')
    pts = [point(q, clamp=True) for q in points]
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.array([ipt(q) for q in pts], np.int32)], 255)
    if np.count_nonzero(m) < 4 or np.count_nonzero(m) > W * H * .85:
        raise ValueError('範囲が小さすぎるか大きすぎます')
    return m, pts


def band(pts, width):
    m = np.zeros((H, W), np.uint8)
    w = max(1, int(round(width)))
    for a, b in zip(pts, pts[1:]):
        cv2.line(m, ipt(a), ipt(b), 255, w)
    for q in (pts[0], pts[-1]):
        cv2.circle(m, ipt(q), max(1, w // 2), 255, -1)
    return m


def grabcut(base, gc):
    cv2.setRNGSeed(0)
    cv2.grabCut(base[:, :, :3].copy(), gc, None, np.zeros((1, 65)), np.zeros((1, 65)), 5, cv2.GC_INIT_WITH_MASK)
    return np.where((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)


def stroke_mask(base, pts, width):
    """The stroke is the strand's centre. Core = sure hair, a band = maybe, a wider band
    = maybe not, everything else = not. The result never leaves the outer band."""
    core = band(pts, max(1.0, width * 0.35))
    inner = band(pts, width)
    outer = band(pts, width * 2.2)
    gc = np.full((H, W), cv2.GC_BGD, np.uint8)
    gc[outer > 0] = cv2.GC_PR_BGD
    gc[inner > 0] = cv2.GC_PR_FGD
    gc[core > 0] = cv2.GC_FGD
    m = grabcut(base, gc)
    m[outer == 0] = 0
    return m


def new_candidate(p, s, base, m, method, name, belongs, selection=None, stroke=None,
                  strokeRaw=None, root=None, rootSource=None, params=None):
    m = m.copy()
    m[base[:, :, 3] == 0] = 0      # already-cut pixels cannot be cut again
    if not np.any(m):
        raise ValueError('候補が空です。なぞり方か太さを変えてください')
    cid = secrets.token_hex(12)
    tip = stroke[-1] if stroke else None
    return dict(id=cid, entryId=cid, mask=asset(p, m, 'candidate'), maskHash=digest(m.tobytes()),
                method=method, params=params or {}, selection=selection, stroke=stroke, strokeRaw=strokeRaw,
                root=root, rootSource=rootSource, tip=tip,
                rootCoords=coords(root), tipCoords=coords(tip),
                name=label(name), belongsTo=group(belongs),
                sourceRevision=s['revision'], state='candidate', decision=None, decisionHistory=[],
                measured=measure(m, stroke))


def snapshot(s):
    out = {k: v for k, v in s.items() if k not in ('undo', 'redo')}
    out.update(canUndo=bool(s['undo']), canRedo=bool(s['redo']), groups=GROUPS, transforms=TRANSFORMS)
    return out


def act(p, s, action, d):
    base = array(p, s['base'])
    if action in ('propose', 'stroke_propose'):
        if s['fill']:
            raise ValueError('先に補完案を採用するか、穴を残すか決めてください')
        if s['candidate']:
            raise ValueError('選択中の候補があります。選択解除してから新しい束を選んでください')
        name = d.get('name') or 'パーツ候補'
        belongs = d.get('belongsTo', '未分類')
        if action == 'stroke_propose':
            stroke = polyline(d.get('stroke'))
            if length(stroke) < 4:
                raise ValueError('なぞりが短すぎます')
            width = d.get('width')
            if type(width) not in (int, float) or not 1 <= width <= 40:
                raise ValueError('太さが不正です')
            raw = d.get('rawCount')
            m = stroke_mask(base, resample(stroke), float(width))
            c = new_candidate(p, s, base, m, 'stroke-grabcut-v1', name, belongs, stroke=stroke,
                              strokeRaw=dict(samples=raw if type(raw) is int else None,
                                             stabilizer=d.get('stabilizer')),
                              root=stroke[0], rootSource='stroke_start',
                              params=dict(width=width, core=0.35, outer=2.2, iterations=5))
        else:
            m, pts = polygon_mask(d.get('points'))
            mode = d.get('method', 'grabcut')
            if mode not in ('grabcut', 'polygon'):
                raise ValueError('方式が不正です')
            if mode == 'grabcut':
                gc = np.zeros((H, W), np.uint8)
                gc[m > 0] = cv2.GC_PR_FGD
                inner = cv2.erode(m, np.ones((5, 5), np.uint8))
                gc[(inner if np.any(inner) else m) > 0] = cv2.GC_FGD
                m = grabcut(base, gc)
            c = new_candidate(p, s, base, m, 'lasso-' + mode + '-v1', name, belongs, selection=pts,
                              params=dict(stabilizer=d.get('stabilizer')))
        savepoint(s)
        s['candidate'] = c
        remember(s, c)
        event(p, s, 'candidate_proposed', c)
    elif action == 'refine':
        c = s['candidate']
        if not c or c['id'] != d.get('candidateId'):
            raise ValueError('候補が変わっています')
        if c['sourceRevision'] != s['revision']:
            raise ValueError('古い候補です。現在の下地で作り直してください')
        pts = polyline(d.get('points'), lo=1)
        radius = d.get('radius', 3)
        if type(radius) not in (int, float) or not 0.5 <= radius <= 20 or d.get('mode') not in ('add', 'subtract'):
            raise ValueError('ブラシ設定が不正です')
        m = array(p, c['mask'])
        value = 255 if d['mode'] == 'add' else 0
        for q in (resample(pts, 0.5) if len(pts) > 1 else pts):
            cv2.circle(m, ipt(q), max(0, int(round(radius))), value, -1)
        m[base[:, :, 3] == 0] = 0
        if not np.any(m):
            raise ValueError('候補が空になりました')
        savepoint(s)
        s['candidate'] = dict(c, id=secrets.token_hex(12), mask=asset(p, m, 'candidate'),
                              maskHash=digest(m.tobytes()), measured=measure(m, c.get('stroke')))
        remember(s, s['candidate'])
        event(p, s, 'candidate_refined', dict(candidate=s['candidate'], points=pts, mode=d['mode'], radius=radius))
    elif action == 'edit_candidate':
        c = s['candidate']
        if not c or c['entryId'] != d.get('entryId'):
            raise ValueError('選択中の候補だけ編集できます')
        root = point(d['root']) if d.get('root') is not None else c.get('root')
        src = 'user' if root != c.get('root') else c.get('rootSource')
        savepoint(s)
        c = dict(c, name=label(d.get('name', c['name'])), belongsTo=group(d.get('belongsTo', c['belongsTo'])),
                 root=root, rootSource=src, rootCoords=coords(root))
        s['candidate'] = c
        remember(s, c)
        event(p, s, 'candidate_edited', dict(entryId=c['entryId'], name=c['name'], belongsTo=c['belongsTo'],
                                             root=root, rootSource=src))
    elif action == 'approve':
        c = s['candidate']
        if not c or c['id'] != d.get('candidateId') or c['sourceRevision'] != s['revision']:
            raise ValueError('有効な候補の確認・承認が必要です')
        if s['fill']:
            raise ValueError('先に補完案を採用するか、穴を残すか決めてください')
        if not c.get('root'):
            raise ValueError('根元を指定してください')
        m = array(p, c['mask']) > 0
        part = base.copy()
        part[~m] = 0
        remaining = base.copy()
        remaining[m] = 0
        savepoint(s)
        pid = secrets.token_hex(8)
        order = max([x['drawOrder'] for x in s['parts']], default=-1) + 1
        item = dict(id=pid, entryId=c['entryId'], name=c['name'], belongsTo=c['belongsTo'], drawOrder=order,
                    root=c['root'], rootSource=c.get('rootSource'), rootCoords=c.get('rootCoords'),
                    tip=c.get('tip'), tipCoords=c.get('tipCoords'),
                    rgbaAsset=asset(p, part, 'part'), approvedMaskHash=c['maskHash'], mask=c['mask'],
                    method=c['method'], stroke=c.get('stroke'), selection=c.get('selection'),
                    measured=c['measured'], visible=True, locked=False, status='承認済み切出し・未リグ')
        s['parts'] = s['parts'] + [item]
        remember(s, dict(c, state='adopted', partId=pid))
        s['base'] = asset(p, remaining, 'base')
        s['fill'] = dict(status='not_proposed', partId=pid, holeMask=c['mask'])
        s['candidate'] = None
        s['revision'] += 1
        event(p, s, 'part_approved', item)
    elif action == 'decide':
        c = s['candidate']
        dec = d.get('decision')
        if dec not in DECISIONS:
            raise ValueError('判定は not_now / not_target / not_hair です')
        if not c or c['entryId'] != d.get('entryId'):
            raise ValueError('選択中の候補だけ判定できます')
        savepoint(s)
        h = c['decisionHistory'] + [dict(decision=dec, at=datetime.now(timezone.utc).isoformat(),
                                         maskHash=c['maskHash'], by='user')]
        c = dict(c, state=dec, decision=dec, decisionHistory=h)
        remember(s, c)
        s['candidate'] = None
        event(p, s, 'candidate_decided', dict(entryId=c['entryId'], decision=dec, maskHash=c['maskHash']))
    elif action == 'restore_decision':
        c = entry(s, d.get('entryId'))
        if c['state'] not in DECISIONS:
            raise ValueError('判定済みの候補ではありません')
        if s['candidate']:
            raise ValueError('選択解除してから戻してください')
        savepoint(s)
        h = c['decisionHistory'] + [dict(decision='restored', previous=c['decision'],
                                         at=datetime.now(timezone.utc).isoformat(), by='user')]
        c = dict(c, state='candidate', decision=None, decisionHistory=h)
        remember(s, c)
        event(p, s, 'decision_restored', dict(entryId=c['entryId'], previous=h[-1]['previous']))
    elif action == 'select_candidate':
        if s['candidate']:
            raise ValueError('選択中の候補があります。選択解除してから選び直してください')
        c = entry(s, d.get('entryId'))
        if c['state'] != 'candidate':
            raise ValueError('未判定の候補だけ選択できます')
        s['candidate'] = copy.deepcopy(c)
        event(p, s, 'candidate_selected', dict(entryId=c['entryId']))
    elif action == 'clear_selection':
        # Deselection only. Not a judgment, not a rejection.
        if s['candidate']:
            eid = s['candidate']['entryId']
            s['candidate'] = None
            event(p, s, 'selection_cleared', dict(entryId=eid))
    elif action == 'fill':
        f = s['fill']
        if not f or f['status'] != 'not_proposed':
            raise ValueError('補完する直前の穴がありません')
        m = array(p, f['holeMask'])
        restored = cv2.inpaint(base[:, :, :3].copy(), m, 3, cv2.INPAINT_TELEA)
        out = base.copy()
        out[m > 0, :3] = restored[m > 0]
        out[m > 0, 3] = 255
        savepoint(s)
        s['fill'] = dict(f, status='proposed', algorithm='opencv-telea-radius3-v1',
                         before=s['base'], after=asset(p, out, 'fill'))
        event(p, s, 'fill_proposed', s['fill'])
    elif action in ('accept_fill', 'keep_hole'):
        f = s['fill']
        if not f or (action == 'accept_fill' and f['status'] != 'proposed'):
            raise ValueError('補完案がありません')
        savepoint(s)
        if action == 'accept_fill':
            s['base'] = f['after']
        s['fill'] = None
        s['revision'] += 1
        event(p, s, action, f)
    elif action == 'edit_part':
        i = next((i for i, x in enumerate(s['parts']) if x['id'] == d.get('partId')), None)
        if i is None:
            raise ValueError('パーツがありません')
        x = s['parts'][i]
        root = point(d['root']) if d.get('root') is not None else x['root']
        savepoint(s)
        s['parts'][i] = dict(x, name=label(d.get('name', x['name'])),
                             belongsTo=group(d.get('belongsTo', x['belongsTo'])),
                             root=root, rootSource='user' if root != x['root'] else x.get('rootSource'),
                             rootCoords=coords(root))
        event(p, s, 'part_edited', dict(partId=x['id'], name=s['parts'][i]['name'],
                                        belongsTo=s['parts'][i]['belongsTo'], root=root))
    elif action == 'part_flags':
        i = next((i for i, x in enumerate(s['parts']) if x['id'] == d.get('partId')), None)
        if i is None:
            raise ValueError('パーツがありません')
        flags = {k: bool(d[k]) for k in ('visible', 'locked') if k in d}
        s['parts'][i] = dict(s['parts'][i], **flags)   # display only, not an undo step
        event(p, s, 'part_flags', dict(partId=s['parts'][i]['id'], **flags))
    elif action == 'reorder':
        ids = d.get('order')
        if not isinstance(ids, list) or sorted(ids) != sorted(x['id'] for x in s['parts']):
            raise ValueError('並び順が不正です')
        savepoint(s)
        rank = {pid: i for i, pid in enumerate(ids)}       # bottom → top
        s['parts'] = [dict(x, drawOrder=rank[x['id']]) for x in s['parts']]   # belongsTo untouched
        event(p, s, 'draw_order_changed', dict(order=ids))
    elif action == 'undo':
        if not s['undo']:
            raise ValueError('取り消す操作がありません')
        s['redo'].append(checkpoint(s))
        s.update(s['undo'].pop())
        event(p, s, 'undo', dict(restoredRevision=s['revision']))
    elif action == 'redo':
        if not s['redo']:
            raise ValueError('やり直す操作がありません')
        s['undo'].append(checkpoint(s))
        s.update(s['redo'].pop())
        event(p, s, 'redo', dict(restoredRevision=s['revision']))
    else:
        raise ValueError('未対応の操作です')
    return snapshot(s)


def create():
    sid = secrets.token_hex(12)
    p = SESSIONS / sid
    p.mkdir(parents=True)
    name = asset(p, ORIGINAL, 'original')
    s = dict(schemaVersion=SCHEMA_VERSION, id=sid, source=SOURCE_META, base=name, original=name, parts=[],
             candidate=None, library=[], fill=None, revision=0, undo=[], redo=[])
    event(p, s, 'project_created', dict(source=SOURCE_META, transforms=TRANSFORMS))
    return snapshot(s)


STATIC = {'/app.js': 'text/javascript; charset=utf-8', '/style.css': 'text/css; charset=utf-8'}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def host_ok(self):
        return self.headers.get('Host') == f'127.0.0.1:{self.server.server_port}'

    def send(self, code, data, kind='application/json; charset=utf-8'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; "
                         "style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'self'")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        from urllib.parse import urlsplit, parse_qs
        try:
            if not self.host_ok():
                return self.send(403, b'Forbidden')
            u = urlsplit(self.path)
            if u.path == '/':
                return self.send(200, (BASE / 'index.html').read_bytes().replace(b'__TOKEN__', TOKEN.encode()),
                                 'text/html; charset=utf-8')
            if u.path in STATIC:
                return self.send(200, (BASE / u.path[1:]).read_bytes(), STATIC[u.path])
            q = parse_qs(u.query)
            p = location(q.get('sid', [''])[0])
            with LOCK:
                s = read(p)
                if u.path == '/state':
                    return self.send(200, json.dumps(snapshot(s), ensure_ascii=False).encode())
                if u.path == '/image':
                    name = q.get('name', [''])[0]
                    if '/' in name or '\\' in name or not name.endswith('.png') or not (p / name).is_file():
                        raise ValueError('画像がありません')
                    return self.send(200, (p / name).read_bytes(), 'image/png')
                if u.path == '/export':
                    b = io.BytesIO()
                    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
                        for path in p.iterdir():
                            if path.suffix in ('.png', '.json', '.jsonl'):
                                z.writestr(path.name, path.read_bytes())
                        z.writestr('recipe.json', json.dumps(dict(
                            source=s['source'], transforms=TRANSFORMS,
                            parts=[dict(name=x['name'], belongsTo=x['belongsTo'], drawOrder=x['drawOrder'],
                                        stroke=x.get('stroke'), selection=x.get('selection'), root=x['root'],
                                        method=x['method'], requiresApproval=True) for x in s['parts']],
                            automation='propose_only'), ensure_ascii=False, indent=2))
                    return self.send(200, b.getvalue(), 'application/zip')
            raise ValueError('未対応のURLです')
        except (ValueError, KeyError, FileNotFoundError) as e:
            self.send(400, json.dumps(dict(error=str(e)), ensure_ascii=False).encode())

    def do_POST(self):
        origin = self.headers.get('Origin')
        if (not self.host_ok() or self.headers.get('X-Workbench-Token') != TOKEN
                or origin not in (None, f'http://127.0.0.1:{self.server.server_port}')):
            return self.send(403, b'Forbidden')
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 400000:
                raise ValueError('リクエストサイズが不正です')
            d = json.loads(self.rfile.read(size))
            if not isinstance(d,dict):
                raise ValueError('JSON object required')
            with LOCK:
                if self.path == '/new':
                    result = create()
                elif self.path == '/action':
                    p = location(d.get('sid'))
                    result = act(p, read(p), d.get('action'), d)
                else:
                    raise ValueError('未対応のURLです')
            self.send(200, json.dumps(result, ensure_ascii=False).encode())
        except (ValueError, KeyError, TypeError, cv2.error) as e:
            self.send(400, json.dumps(dict(error=str(e)), ensure_ascii=False).encode())


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8795)
    a = ap.parse_args()
    srv = ThreadingHTTPServer(('127.0.0.1', a.port), Handler)
    print(f'Workbench v02: http://127.0.0.1:{srv.server_port}', flush=True)
    srv.serve_forever()
