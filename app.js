'use strict';
// 毛束パーツ作業台 v02 — 描画ソフト型の画面。サーバーが承認境界と記録を持ち、ここは操作と表示だけ。
const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name="workbench-token"]').content;
const canvas = $('stage'), ctx = canvas.getContext('2d');
const wrap = $('stageWrap');
const KEY = 'part-selection-workbench-v02';

let state = null, busy = false;
let tool = localStorage.getItem(KEY + ':tool') || 'stroke';
let listMode = localStorage.getItem(KEY + ':list') || 'group';
let view = { z: 2, ox: 0, oy: 0 };
let selectedPartId = null;       // パーツの選択は画面側だけ（画素は変えない）
let hover = null;                // {kind:'part'|'cand', id} 確認表示だけ
let drawing = null;              // 進行中のなぞり
let poly = [];                   // 点で囲む途中
let cursor = null;               // 画面座標
let spaceDown = false, panning = null;
let popDirty = false;
let pending = false;             // 描画の予約
const IMW = 220, IMH = 265;

// ---------- 通信 ----------
function message(s) { $('status').textContent = s; }
async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workbench-Token': token }, body: JSON.stringify(body) } : {});
  const d = await r.json();
  if (!r.ok) throw Error(d.error || '通信に失敗しました');
  return d;
}
async function action(type, data = {}) {
  if (busy) return false;
  busy = true; syncControls();
  try { state = await api('/action', { sid: state.id, action: type, ...data }); return true; }
  catch (e) { message(e.message); return false; }
  finally { busy = false; refresh(); }
}

// ---------- 画像キャッシュ ----------
const loaded = new Map(), loading = new Set(), tinted = new Map();
function img(name) {
  if (!name) return null;
  if (loaded.has(name)) return loaded.get(name);
  if (!loading.has(name)) {
    loading.add(name);
    const i = new Image();
    i.onload = () => { loaded.set(name, i); loading.delete(name); requestDraw(); renderLists(); };
    i.onerror = () => { loading.delete(name); message('画像の読み込みに失敗しました'); };
    i.src = '/image?sid=' + state.id + '&name=' + encodeURIComponent(name);
  }
  return null;
}
function tint(name, rgb) {
  const key = name + '|' + rgb;
  if (tinted.has(key)) return tinted.get(key);
  const m = img(name); if (!m) return null;
  const c = document.createElement('canvas'); c.width = m.width; c.height = m.height;
  const x = c.getContext('2d'); x.drawImage(m, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height); const [r, g, b] = rgb.split(',').map(Number);
  for (let i = 0; i < d.data.length; i += 4) { const on = d.data[i] > 0; d.data[i] = r; d.data[i + 1] = g; d.data[i + 2] = b; d.data[i + 3] = on ? 255 : 0; }
  x.putImageData(d, 0, 0); tinted.set(key, c); return c;
}

// ---------- 座標 ----------
function toImg(sx, sy) { return [(sx - view.ox) / view.z, (sy - view.oy) / view.z]; }
function toScr(ix, iy) { return [ix * view.z + view.ox, iy * view.z + view.oy]; }
function local(e) { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
function clampImg(p) { return [Math.max(0, Math.min(IMW - 1, p[0])), Math.max(0, Math.min(IMH - 1, p[1]))]; }
function fit() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  view.z = Math.max(0.5, Math.min(w / IMW, h / IMH) * 0.9);
  view.ox = (w - IMW * view.z) / 2; view.oy = (h - IMH * view.z) / 2; requestDraw();
}
function zoomAt(sx, sy, f) {
  const nz = Math.max(0.5, Math.min(32, view.z * f)); const [ix, iy] = toImg(sx, sy);
  view.z = nz; view.ox = sx - ix * nz; view.oy = sy - iy * nz; requestDraw();
}
function zoomTo(b) {
  if (!b) return;
  const w = canvas.clientWidth, h = canvas.clientHeight, pad = 14;
  const bw = b[2] - b[0] + 1 + pad * 2, bh = b[3] - b[1] + 1 + pad * 2;
  view.z = Math.max(0.5, Math.min(32, Math.min((w - 320) / bw, h / bh)));
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  view.ox = (w - 320) / 2 - cx * view.z; view.oy = h / 2 - cy * view.z; requestDraw();
}

// ---------- 選択と状態 ----------
function cand() { return state?.candidate || null; }
function part(id) { return state?.parts.find(p => p.id === id) || null; }
function selected() {
  if (cand()) return { kind: 'cand', item: cand() };
  const p = selectedPartId && part(selectedPartId); if (p) return { kind: 'part', item: p };
  selectedPartId = null; return null;
}
function lockLabel() {
  const s = selected();
  $('selectedLabel').textContent = s ? (s.kind === 'cand' ? '候補「' : 'パーツ「') + s.item.name + '」を選択中 · 他はロック' : '選択なし';
}

// ---------- 道具 ----------
const TOOLNAME = { stroke: '一筆', lasso: '囲む', polygon: '点で囲む', add: '塗り足す', subtract: '消す', root: '根元', hand: '移動' };
function setTool(t) {
  tool = t; localStorage.setItem(KEY + ':tool', t); poly = []; drawing = null;
  for (const b of document.querySelectorAll('#tools button')) b.classList.toggle('on', b.dataset.tool === t);
  $('toolName').textContent = TOOLNAME[t];
  for (const el of document.querySelectorAll('#optionbar .opt')) el.hidden = !el.dataset.for.split(' ').includes(t);
  canvas.style.cursor = t === 'hand' ? 'grab' : 'crosshair';
  requestDraw();
}
for (const b of document.querySelectorAll('#tools button')) b.onclick = () => setTool(b.dataset.tool);
for (const [inp, out, fmt] of [['stabilizer', 'stabilizerOut', v => v], ['width', 'widthOut', v => v + 'px'], ['brush', 'brushOut', v => v + 'px']]) {
  const saved = localStorage.getItem(KEY + ':' + inp); if (saved) $(inp).value = saved;
  const upd = () => { $(out).textContent = fmt($(inp).value); localStorage.setItem(KEY + ':' + inp, $(inp).value); requestDraw(); };
  $(inp).oninput = upd; upd();
}
const stab = () => Number($('stabilizer').value);
const strandWidth = () => Number($('width').value);
const brushWidth = () => Number($('brush').value);

// ---------- 手ブレ補正（紐で引く方式） ----------
// 筆先はカーソルから紐の長さ R だけ遅れて追う。小さな揺れは紐のたるみに吸収される。
function stabRadius() { return stab() * 0.5; }   // 画面px
function beginStroke(p, kind) {
  drawing = { kind, brush: p.slice(), pts: [clampImg(toImg(...p))], raw: 1 };
}
function moveStroke(p) {
  const d = drawing; d.raw++;
  const dx = p[0] - d.brush[0], dy = p[1] - d.brush[1], L = Math.hypot(dx, dy), R = stabRadius();
  if (L > R) {
    d.brush[0] += dx * (L - R) / L; d.brush[1] += dy * (L - R) / L;
    const q = clampImg(toImg(...d.brush)), last = d.pts[d.pts.length - 1];
    if (Math.hypot(q[0] - last[0], q[1] - last[1]) * view.z >= 1) d.pts.push(q);
  }
}
function chaikin(pts, closed, iter = 2) {
  let a = pts;
  for (let k = 0; k < iter; k++) {
    if (a.length < 3) break;
    const out = closed ? [] : [a[0]];
    const n = closed ? a.length : a.length - 1;
    for (let i = 0; i < n; i++) {
      const p = a[i], q = a[(i + 1) % a.length];
      out.push([p[0] * .75 + q[0] * .25, p[1] * .75 + q[1] * .25], [p[0] * .25 + q[0] * .75, p[1] * .25 + q[1] * .75]);
    }
    if (!closed) out.push(a[a.length - 1]);
    a = out;
  }
  return a;
}
function thin(pts, step = 0.4) {
  const out = [pts[0]];
  for (const q of pts.slice(1)) { const l = out[out.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) >= step) out.push(q); }
  if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  return out.map(q => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]);
}
async function endStroke() {
  const d = drawing; drawing = null; if (!d) return;
  if (d.kind === 'stroke') {
    if (cursor) { const q = clampImg(toImg(...cursor)), l = d.pts[d.pts.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.5) d.pts.push(q); }
    const pts = thin(chaikin(d.pts, false));
    if (pts.length < 2) { message('なぞりが短すぎます'); requestDraw(); return; }
    message('境界を推定中…');
    if (await action('stroke_propose', { stroke: pts, width: strandWidth(), rawCount: d.raw, stabilizer: stab() })) {
      message('この毛束をパーツにしますか？ 根元は一筆の始点を仮に置きました。');
    }
  } else if (d.kind === 'lasso') {
    const pts = thin(chaikin(d.pts, true));
    if (pts.length < 3) { message('囲みが小さすぎます'); requestDraw(); return; }
    await proposeLasso(pts);
  } else if (d.kind === 'add' || d.kind === 'subtract') {
    const c = cand(); if (!c) return;
    const pts = thin(d.pts.length > 2 ? chaikin(d.pts, false, 1) : d.pts, 0.3);
    if (await action('refine', { candidateId: c.id, points: pts, radius: brushWidth(), mode: d.kind })) message('候補を直しました');
  }
  requestDraw();
}
async function proposeLasso(pts) {
  message('境界を推定中…');
  if (await action('propose', { points: pts, method: 'grabcut', stabilizer: stab() })) {
    message('この範囲をパーツにしますか？ 根元を置いてから採用してください。');
    setTool('root');
  }
  poly = [];
}

// ---------- キャンバス操作 ----------
function capture(e) { try { canvas.setPointerCapture(e.pointerId); } catch { /* 合成イベントなど */ } }
canvas.addEventListener('pointerdown', async e => {
  if (busy || !state) return;
  const p = local(e); cursor = p;
  if (e.button === 1 || spaceDown || tool === 'hand') { panning = { p, ox: view.ox, oy: view.oy }; capture(e); canvas.style.cursor = 'grabbing'; return; }
  if (e.button !== 0) return;
  const s = selected();
  if (tool === 'stroke' || tool === 'lasso' || tool === 'polygon') {
    if (s) { message('選択中のものがあります。選択解除（Esc）してから次の束を選んでください'); return; }
    if (state.fill) { message('先に補完案を作るか、穴を残すか決めてください'); return; }
  }
  if (tool === 'stroke' || tool === 'lasso') { beginStroke(p, tool); capture(e); requestDraw(); return; }
  if (tool === 'add' || tool === 'subtract') {
    if (!cand()) { message('直す候補がありません。先に一筆か囲みで候補を作ってください'); return; }
    beginStroke(p, tool); capture(e); requestDraw(); return;
  }
  if (tool === 'polygon') {
    const q = clampImg(toImg(...p));
    if (poly.length >= 3) { const f = toScr(...poly[0]); if (Math.hypot(f[0] - p[0], f[1] - p[1]) < 9) { await proposeLasso(poly.slice()); return; } }
    poly.push(q); requestDraw(); return;
  }
  if (tool === 'root') {
    const q = clampImg(toImg(...p)).map(v => Math.round(v * 100) / 100);
    if (s?.kind === 'cand') { if (await action('edit_candidate', { entryId: s.item.entryId, root: q })) message('根元を置き直しました（ユーザー指定）'); }
    else if (s?.kind === 'part') { if (await action('edit_part', { partId: s.item.id, root: q })) message('パーツの根元を置き直しました。画素は変えていません'); }
    else message('根元を置く候補かパーツを、一覧から選んでください');
  }
});
canvas.addEventListener('pointermove', e => {
  const p = local(e); cursor = p;
  if (panning) { view.ox = panning.ox + p[0] - panning.p[0]; view.oy = panning.oy + p[1] - panning.p[1]; requestDraw(); return; }
  if (drawing) moveStroke(p);
  requestDraw();
});
canvas.addEventListener('pointerup', async () => {
  if (panning) { panning = null; canvas.style.cursor = (tool === 'hand' || spaceDown) ? 'grab' : 'crosshair'; return; }
  if (drawing) await endStroke();
});
canvas.addEventListener('pointercancel', () => { drawing = null; panning = null; requestDraw(); });
canvas.addEventListener('pointerleave', () => { cursor = null; requestDraw(); });
canvas.addEventListener('wheel', e => { e.preventDefault(); const p = local(e); zoomAt(p[0], p[1], Math.pow(1.0015, -e.deltaY)); }, { passive: false });

window.addEventListener('keydown', async e => {
  const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
  if (e.code === 'Space' && !typing) { if (!spaceDown) { spaceDown = true; canvas.style.cursor = 'grab'; } e.preventDefault(); return; }
  if (typing) { if (e.key === 'Escape') document.activeElement.blur(); return; }
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); await history(e.shiftKey ? 'redo' : 'undo'); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); await history('redo'); return; }
  if ((e.ctrlKey || e.metaKey) && k === '0') { e.preventDefault(); fit(); return; }
  if ((e.ctrlKey || e.metaKey) && k === '3') { e.preventDefault(); zoomSelection(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { if (drawing || poly.length) { drawing = null; poly = []; requestDraw(); message('取りやめました'); } else deselect(); return; }
  if (e.key === 'Enter' && tool === 'polygon' && poly.length >= 3) { await proposeLasso(poly.slice()); return; }
  const map = { s: 'stroke', l: 'lasso', p: 'polygon', b: 'add', e: 'subtract', r: 'root', h: 'hand' };
  if (map[k]) { setTool(map[k]); return; }
  if (k === '[' || k === ']') {
    const el = tool === 'stroke' ? $('width') : $('brush'); const step = Number(el.step || 1) * (k === ']' ? 1 : -1);
    el.value = Math.max(Number(el.min), Math.min(Number(el.max), Number(el.value) + step)); el.oninput();
  }
});
window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; canvas.style.cursor = tool === 'hand' ? 'grab' : 'crosshair'; } });
window.addEventListener('resize', () => { resizeCanvas(); });

// ---------- 描画 ----------
function requestDraw() { if (!pending) { pending = true; requestAnimationFrame(draw); } }
function resizeCanvas() {
  const r = window.devicePixelRatio || 1, w = wrap.clientWidth, h = wrap.clientHeight;
  canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); requestDraw();
}
function layerOrder() { return [...state.parts].sort((a, b) => a.drawOrder - b.drawOrder); }
function draw() {
  pending = false; if (!state) return;
  const r = window.devicePixelRatio || 1;
  ctx.setTransform(r, 0, 0, r, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save(); ctx.translate(view.ox, view.oy); ctx.scale(view.z, view.z);
  ctx.imageSmoothingEnabled = view.z < 1;
  ctx.fillStyle = '#b6b2b8'; ctx.globalAlpha = 0.08; ctx.fillRect(0, 0, IMW, IMH); ctx.globalAlpha = 1;
  const v = $('view').value;
  if (v === 'original') { const o = img(state.original); if (o) ctx.drawImage(o, 0, 0); }
  else if (v === 'fill' && state.fill?.after) { const f = img(state.fill.after); if (f) ctx.drawImage(f, 0, 0); }
  else {
    const b = img(state.base); if (b) ctx.drawImage(b, 0, 0);
    if (v === 'composite') for (const p of layerOrder()) if (p.visible !== false) { const a = img(p.rgbaAsset); if (a) ctx.drawImage(a, 0, 0); }
  }
  // 候補・選択・ホバーの塗り（線ではなく面で見せる）
  const s = selected();
  const overlay = (name, rgb, alpha) => { const t = name && tint(name, rgb); if (t) { ctx.globalAlpha = alpha; ctx.drawImage(t, 0, 0); ctx.globalAlpha = 1; } };
  if (hover) {
    const it = hover.kind === 'part' ? part(hover.id) : state.library.find(x => x.entryId === hover.id);
    if (it && !(s && (s.item.entryId === it.entryId))) overlay(it.mask, '255,209,102', 0.5);
  }
  if (s?.kind === 'cand') overlay(s.item.mask, '60,230,170', 0.45);
  if (s?.kind === 'part') overlay(s.item.mask, '90,190,255', 0.35);
  if (state.fill && !s && v !== 'original') overlay(state.fill.holeMask, '232,168,74', v === 'fill' ? 0.18 : 0.0);
  ctx.restore();

  // ここから画面座標（線の太さが拡大に左右されない）
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (s?.item.stroke) pathScr(s.item.stroke, false, 'rgba(255,255,255,.55)', 1.2);
  if (s?.item.root) marker(s.item.root, '#ff7caa', s.item.rootSource === 'stroke_start');
  if (s?.item.tip) { const [x, y] = toScr(...s.item.tip); ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.stroke(); }
  if (drawing) drawLive();
  if (poly.length) {
    pathScr(poly, false, '#ffce75', 1.5);
    if (cursor) { const l = toScr(...poly[poly.length - 1]); ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(...l); ctx.lineTo(...cursor); ctx.stroke(); ctx.setLineDash([]); }
    for (const q of poly) { const [x, y] = toScr(...q); ctx.fillStyle = '#ffce75'; ctx.fillRect(x - 2.5, y - 2.5, 5, 5); }
  }
  if (cursor && !panning && !spaceDown && tool !== 'hand') cursorGhost();
  $('zoomOut').textContent = Math.round(view.z * 100) + '%';
  placePopover();
}
function pathScr(pts, closed, color, width) {
  if (!pts || pts.length < 2) return;
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
  const s = pts.map(q => toScr(...q));
  ctx.moveTo(...s[0]);
  for (let i = 1; i < s.length - 1; i++) { const mx = (s[i][0] + s[i + 1][0]) / 2, my = (s[i][1] + s[i + 1][1]) / 2; ctx.quadraticCurveTo(s[i][0], s[i][1], mx, my); }
  ctx.lineTo(...s[s.length - 1]); if (closed) ctx.closePath(); ctx.stroke();
}
function marker(q, color, provisional) {
  const [x, y] = toScr(...q); ctx.strokeStyle = color; ctx.lineWidth = 2;
  if (provisional) ctx.setLineDash([3, 2]);
  ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y); ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
}
function drawLive() {
  const d = drawing; const pts = d.kind === 'lasso' || d.kind === 'stroke' ? chaikin(d.pts, false, 1) : d.pts;
  if (d.kind === 'stroke') {
    pathScr(pts, false, 'rgba(60,230,170,.22)', Math.max(2, strandWidth() * view.z));
    pathScr(pts, false, '#3ce6aa', 2);
  } else if (d.kind === 'lasso') {
    pathScr(pts, false, '#ffce75', 1.6);
  } else {
    pathScr(pts, false, d.kind === 'add' ? 'rgba(60,230,170,.45)' : 'rgba(255,110,110,.45)', Math.max(2, brushWidth() * 2 * view.z));
  }
  // 紐（筆先とカーソルの間）
  if (cursor && stabRadius() > 0) { ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(...d.brush); ctx.lineTo(...cursor); ctx.stroke(); }
}
function cursorGhost() {
  const [x, y] = cursor;
  let r = 0;
  if (tool === 'stroke') r = strandWidth() * view.z / 2;
  if (tool === 'add' || tool === 'subtract') r = brushWidth() * view.z;
  if (r > 0) { ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
  if (drawing && stabRadius() > 0) { ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(...drawing.brush, stabRadius(), 0, Math.PI * 2); ctx.stroke(); }
}

// ---------- 近くの確認（ポップオーバー） ----------
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function groupOptions(cur) { return state.groups.map(g => `<option ${g === cur ? 'selected' : ''}>${esc(g)}</option>`).join(''); }
function measHtml(m) {
  if (!m) return '';
  const rows = [['面積', m.areaPx + ' px'], ['境界の長さ', m.boundaryPx + ' px'], ['境界÷面積', m.boundaryPerArea ?? '—'], ['まとまりの数', m.regions]];
  if (m.strokeLengthPx != null) rows.push(['なぞりの長さ', m.strokeLengthPx + ' px'], ['根元→毛先', m.rootToTipPx + ' px']);
  return `<div class="meas"><h4>測定値（予測ではない・作業座標px）</h4><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></div>`;
}
function rootHtml(it) {
  if (!it.root) return `<div class="rootline">根元：<b>未指定</b>　左の「根元」で画像をクリック</div>`;
  const src = it.rootSource === 'stroke_start' ? '仮：一筆の始点' : 'ユーザー指定';
  return `<div class="rootline">根元：<b>${it.root.map(v => Math.round(v)).join(', ')}</b>（${src}）<button id="pRoot">置き直す</button></div>`;
}
let popKey = '';
let popMoved = null;            // ユーザーがカードを動かした位置（選択が変わると戻す）
function popoverModel() {
  const s = selected();
  if (s?.kind === 'cand') return { key: 'c:' + s.item.id + ':' + s.item.root + ':' + s.item.name + ':' + s.item.belongsTo, bbox: s.item.measured?.bbox };
  if (s?.kind === 'part') return { key: 'p:' + s.item.id + ':' + s.item.root + ':' + s.item.name + ':' + s.item.belongsTo, bbox: s.item.measured?.bbox };
  if (state?.fill) { const p = part(state.fill.partId); return { key: 'f:' + state.fill.status + ':' + state.fill.partId, bbox: p?.measured?.bbox }; }
  return null;
}
function buildPopover() {
  const pop = $('popover'), m = popoverModel();
  if (!m) { pop.hidden = true; popKey = ''; return; }
  if (m.key === popKey && !pop.hidden) return;
  if (popKey.split(':')[1] !== m.key.split(':')[1]) popMoved = null;
  popKey = m.key; pop.hidden = false;
  const s = selected();
  if (s?.kind === 'cand') {
    const c = s.item;
    pop.innerHTML = `<h3>この範囲をパーツにしますか？</h3>
      <label>名前<input type="text" id="pName" maxlength="80" value="${esc(c.name)}"></label>
      <label>所属<select id="pGroup">${groupOptions(c.belongsTo)}</select></label>
      ${rootHtml(c)}${measHtml(c.measured)}
      <div class="row"><button class="primary" id="pAdopt">採用してパーツ化</button><button id="pFix">範囲を直す</button></div>
      <div class="row"><button class="hold" id="pNotNow">今回は動かさない</button><button class="nh" id="pNotHair">対象ではない</button></div>
      <p class="hint">採用まで原画像は変わりません。「範囲を直す」は塗り足す／消すに切り替えます。</p>`;
    $('pName').oninput = $('pGroup').onchange = () => { popDirty = true; };
    $('pAdopt').onclick = adopt;
    $('pFix').onclick = () => { setTool('add'); message('塗り足す（B）／消す（E）で範囲を直します。ブラシ幅は [ ] で変えられます'); };
    $('pNotNow').onclick = () => decide('not_now');
    $('pNotHair').onclick = () => decide('not_target');
    if ($('pRoot')) $('pRoot').onclick = () => { setTool('root'); message('画像上の根元の位置をクリック'); };
  } else if (s?.kind === 'part') {
    const p = s.item;
    pop.innerHTML = `<h3>パーツ：${esc(p.name)}</h3>
      <label>名前<input type="text" id="pName" maxlength="80" value="${esc(p.name)}"></label>
      <label>所属<select id="pGroup">${groupOptions(p.belongsTo)}</select></label>
      ${rootHtml(p)}${measHtml(p.measured)}
      <div class="row"><button class="primary" id="pSave">名前・所属を保存</button></div>
      <p class="hint">重ね順は右の「重ね順で見る」で変えます。所属を変えても重ね順は変わりません。画素は変えません。</p>`;
    $('pSave').onclick = async () => { if (await action('edit_part', { partId: p.id, name: $('pName').value, belongsTo: $('pGroup').value })) message('保存しました'); };
    if ($('pRoot')) $('pRoot').onclick = () => { setTool('root'); message('画像上の根元の位置をクリック'); };
  } else if (state.fill) {
    const f = state.fill, p = part(f.partId);
    pop.innerHTML = `<h3>外した下を補完しますか？</h3>
      <p class="hint">「${esc(p?.name || '')}」を外した穴。合成表示ではパーツが覆うので見えません。<button id="pSeeHole">穴を見る</button></p>
      <div class="row">${f.status === 'proposed'
        ? '<button class="primary" id="pAccept">補完案を採用</button><button id="pKeep">穴を残す</button>'
        : '<button class="primary" id="pFill">局所補完案を作る</button><button id="pKeep">穴を残す</button>'}</div>
      <p class="hint">周囲の画素で埋める Telea 補間（暫定・ぼける）。隠れた形の描き起こしではありません。次のパーツへ進む前に、補完するか穴を残すかを決めます。</p>`;
    $('pSeeHole').onclick = () => { $('view').value = 'base'; requestDraw(); };
    if ($('pFill')) $('pFill').onclick = async () => { if (await action('fill')) { $('view').value = 'fill'; message('補完案です。表示を切り替えて比べてから決めてください'); } };
    if ($('pAccept')) $('pAccept').onclick = async () => { if (await action('accept_fill')) { $('view').value = 'composite'; message('補完案を採用しました'); } };
    $('pKeep').onclick = async () => { if (await action('keep_hole')) { $('view').value = 'composite'; message('穴を残しました'); } };
  }
}
function placePopover() {
  const pop = $('popover'); if (pop.hidden) return;
  if (popMoved) { pop.style.left = popMoved[0] + 'px'; pop.style.top = popMoved[1] + 'px'; return; }
  const m = popoverModel(); const b = m?.bbox; if (!b) return;
  const W = wrap.clientWidth, H = wrap.clientHeight, pw = pop.offsetWidth, ph = pop.offsetHeight;
  const [x1, y1] = toScr(b[2] + 1, b[1]), [x0] = toScr(b[0], b[1]);
  let x = x1 + 16; if (x + pw > W - 8) x = x0 - pw - 16; if (x < 8) x = W - pw - 8;
  let y = Math.max(8, Math.min(H - ph - 8, y1));
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
}
async function savePopIfDirty(c) {
  if (!popDirty) return true;
  const ok = await action('edit_candidate', { entryId: c.entryId, name: $('pName').value, belongsTo: $('pGroup').value });
  if (ok) popDirty = false;
  return ok;
}
async function adopt() {
  const c = cand(); if (!c) return;
  if (!(await savePopIfDirty(c))) return;
  const cur = cand(); if (!cur) return;
  if (!cur.root) { setTool('root'); message('根元を置いてから採用してください'); return; }
  if (await action('approve', { candidateId: cur.id })) message('パーツにしました。下の穴は、補完するか残すか選べます');
}
async function decide(dec) {
  const c = cand(); if (!c) return;
  if (await action('decide', { entryId: c.entryId, decision: dec })) message(dec === 'not_now' ? '保留にしました（今回は動かさない）。右の「保留」から戻せます' : '「対象ではない」と記録しました。一覧から隠しますが、判定は取り消せます');
}
async function deselect() {
  if (cand()) { if (!(await action('clear_selection'))) return; }
  selectedPartId = null; popDirty = false; message('選択を解除しました（判定ではありません）'); refresh();
}
function zoomSelection() { const s = selected(); if (s) zoomTo(s.item.measured?.bbox); }
async function history(type) {
  drawing = null; poly = [];
  if (await action(type)) { selectedPartId = null; message(type === 'undo' ? 'ひとつ戻りました' : 'ひとつ進みました'); }
}

// カードは見出しをつかんで動かせる（束や顔に被った時のため）
$('popover').addEventListener('pointerdown', e => {
  if (e.target.tagName !== 'H3') return;
  const pop = $('popover'), sx = e.clientX, sy = e.clientY, l = pop.offsetLeft, t = pop.offsetTop;
  const mv = ev => { popMoved = [l + ev.clientX - sx, t + ev.clientY - sy]; pop.style.left = popMoved[0] + 'px'; pop.style.top = popMoved[1] + 'px'; };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); e.preventDefault();
});

// ---------- 右の一覧 ----------
function thumb(name, bbox, rgb) {
  const c = document.createElement('canvas'); c.width = 68; c.height = 68;
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
  const src = rgb ? tint(name, rgb) : img(name);
  if (src && bbox) {
    const w = bbox[2] - bbox[0] + 1, h = bbox[3] - bbox[1] + 1, s = Math.min(64 / w, 64 / h);
    x.drawImage(src, bbox[0], bbox[1], w, h, (68 - w * s) / 2, (68 - h * s) / 2, w * s, h * s);
  }
  return c;
}
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function hoverable(row, kind, id) {
  row.onmouseenter = () => { hover = { kind, id }; row.classList.add('hovered'); requestDraw(); };
  row.onmouseleave = () => { if (hover?.id === id) hover = null; row.classList.remove('hovered'); requestDraw(); };
}
function partRow(p, mode) {
  const s = selected(), mine = s?.kind === 'part' && s.item.id === p.id, locked = !!s && !mine;
  const row = el('div', 'layer' + (mine ? ' selected' : '') + (locked ? ' locked-out' : ''));
  row.dataset.id = p.id;
  if (mode === 'order') { const h = el('span', 'handle', '⋮⋮'); h.title = 'ドラッグで重ね順を変える'; row.append(h); }
  row.append(thumb(p.rgbaAsset, p.measured?.bbox));
  const chips = mode === 'order' ? `<span class="chip">${esc(p.belongsTo)}</span>` : `<span class="chip">重ね ${p.drawOrder + 1}</span>`;
  const meta = el('div', 'meta', `<b>${esc(p.name)}</b><small>${chips}${p.root ? (p.rootSource === 'stroke_start' ? '根元(仮)' : '根元あり') : '根元なし'}</small>`);
  meta.title = locked ? '選択解除してから選び直してください' : 'クリックで選択（画素は変えません）';
  meta.onclick = () => {
    if (busy || locked || p.locked) { if (p.locked) message('ロック中のパーツです'); else if (locked) message('選択中のものがあります。選択解除してから選び直してください'); return; }
    selectedPartId = mine ? null : p.id; refresh();
  };
  const icons = el('div', 'icons');
  const eye = el('button', p.visible === false ? 'off' : '', '👁'); eye.title = '表示／非表示';
  eye.onclick = () => action('part_flags', { partId: p.id, visible: p.visible === false });
  const lock = el('button', p.locked ? '' : 'off', '🔒'); lock.title = 'ロック（選択できなくする）';
  lock.onclick = () => action('part_flags', { partId: p.id, locked: !p.locked });
  eye.disabled = lock.disabled = busy || locked;
  icons.append(eye, lock);
  if (mode === 'order') {
    const up = el('button', '', '↑'), dn = el('button', '', '↓'); up.title = '一つ上へ'; dn.title = '一つ下へ';
    up.onclick = () => move(p.id, +1); dn.onclick = () => move(p.id, -1); icons.append(up, dn);
    up.disabled = dn.disabled = busy || locked || p.locked;
  }
  row.append(meta, icons);
  hoverable(row, 'part', p.id);
  if (mode === 'order' && !s && !p.locked) dragRow(row, p.id);
  return row;
}
function move(id, dir) {
  const ids = layerOrder().map(p => p.id), i = ids.indexOf(id), j = i + dir;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]]; action('reorder', { order: ids }).then(ok => ok && message('重ね順を変えました。所属はそのままです'));
}
let dragId = null;
function dragRow(row, id) {
  row.draggable = true;
  row.ondragstart = e => { dragId = id; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
  row.ondragend = () => { dragId = null; row.classList.remove('dragging'); for (const r of document.querySelectorAll('.dropbefore')) r.classList.remove('dropbefore'); };
  row.ondragover = e => { if (dragId && dragId !== id) { e.preventDefault(); row.classList.add('dropbefore'); } };
  row.ondragleave = () => row.classList.remove('dropbefore');
  row.ondrop = e => {
    e.preventDefault(); row.classList.remove('dropbefore'); if (!dragId || dragId === id) return;
    // 一覧は上が手前。ドロップ先の行の「上」に置く＝その行より手前
    const top = layerOrder().map(p => p.id).reverse().filter(x => x !== dragId);
    top.splice(top.indexOf(id), 0, dragId);
    action('reorder', { order: top.reverse() }).then(ok => ok && message('重ね順を変えました。所属はそのままです'));
  };
}
function libRow(c, kind) {
  const s = selected(), mine = s?.kind === 'cand' && s.item.entryId === c.entryId;
  const row = el('div', 'layer' + (mine ? ' selected' : '') + (s && !mine ? ' locked-out' : ''));
  const rgb = kind === 'cand' ? '60,230,170' : kind === 'hold' ? '125,139,214' : '156,107,107';
  row.append(thumb(c.mask, c.measured?.bbox, rgb));
  const chip = kind === 'cand' ? '<span class="chip cand">候補</span>' : kind === 'hold' ? '<span class="chip hold">今回は動かさない</span>' : '<span class="chip nh">対象ではない</span>';
  const how = c.method.startsWith('stroke') ? '一筆' : '囲み';
  row.append(el('div', 'meta', `<b>${esc(c.name)}</b><small>${chip}${esc(c.belongsTo)} · ${how}${c.sourceRevision !== state.revision ? ' · 古い下地' : ''}</small>`));
  const icons = el('div', 'icons');
  if (kind === 'cand') {
    const b = el('button', '', mine ? '選択中' : '選択');
    b.disabled = busy || !!s || c.sourceRevision !== state.revision;
    b.title = c.sourceRevision !== state.revision ? '下地が変わった後の候補です。作り直してください' : s ? '選択解除してから選び直してください' : '';
    b.onclick = async () => { if (await action('select_candidate', { entryId: c.entryId })) message('候補を選びました'); };
    icons.append(b);
  } else {
    const b = el('button', '', kind === 'hold' ? '候補に戻す' : '判定を取り消す');
    b.disabled = busy || !!s; b.title = s ? '選択解除してから戻してください' : '';
    b.onclick = async () => { if (await action('restore_decision', { entryId: c.entryId })) message('判定を取り消して候補に戻しました。履歴には残っています'); };
    icons.append(b);
  }
  row.append(icons); hoverable(row, 'cand', c.entryId);
  return row;
}
function renderLists() {
  if (!state) return;
  $('byGroup').setAttribute('aria-selected', String(listMode === 'group'));
  $('byOrder').setAttribute('aria-selected', String(listMode === 'order'));
  const L = $('layers'); L.replaceChildren();
  if (!state.parts.length) L.append(el('p', 'empty', 'まだパーツはありません。左の「一筆」で、根元から毛先へ束の中心をなぞってください。'));
  else if (listMode === 'group') {
    for (const g of state.groups) {
      const ps = state.parts.filter(p => p.belongsTo === g).sort((a, b) => b.drawOrder - a.drawOrder);
      if (!ps.length) continue;
      L.append(el('div', 'grouphead', `<span>▼ ${esc(g)}</span><small>${ps.length}</small>`));
      for (const p of ps) L.append(partRow(p, 'group'));
    }
  } else {
    L.append(el('div', 'grouphead', '<span>手前</span>'));
    for (const p of layerOrder().reverse()) L.append(partRow(p, 'order'));
    L.append(el('div', 'layer locked-out', '<div class="meta"><b>下地（残り）</b><small>常に最背面</small></div>'));
  }
  const lib = state.library || [];
  const cs = lib.filter(c => c.state === 'candidate'), hs = lib.filter(c => c.state === 'not_now'), ns = lib.filter(c => ['not_hair','not_target'].includes(c.state));
  $('candCount').textContent = cs.length ? cs.length + '件' : '';
  $('candidates').replaceChildren(...(cs.length ? cs.map(c => libRow(c, 'cand')) : [el('p', 'empty', '未判定の候補はありません')]));
  $('holdCount').textContent = hs.length + '件';
  $('holds').replaceChildren(...(hs.length ? hs.map(c => libRow(c, 'hold')) : [el('p', 'empty', 'ありません')]));
  $('nhCount').textContent = ns.length + '件';
  $('notHair').replaceChildren(...($('showNotHair').checked ? (ns.length ? ns.map(c => libRow(c, 'nh')) : [el('p', 'empty', 'ありません')]) : []));
}
$('byGroup').onclick = () => { listMode = 'group'; localStorage.setItem(KEY + ':list', listMode); renderLists(); };
$('byOrder').onclick = () => { listMode = 'order'; localStorage.setItem(KEY + ':list', listMode); renderLists(); };
$('showNotHair').onchange = renderLists;

// ---------- 上部 ----------
function syncControls() {
  $('undo').disabled = busy || !state?.canUndo; $('redo').disabled = busy || !state?.canRedo;
  $('deselect').disabled = busy || !selected(); $('zoomSel').disabled = !selected();
  $('view').querySelector('option[value=fill]').disabled = !state?.fill?.after;
  lockLabel();
}
function refresh() { syncControls(); renderLists(); buildPopover(); requestDraw(); }
$('undo').onclick = () => history('undo'); $('redo').onclick = () => history('redo');
$('deselect').onclick = deselect; $('zoomFit').onclick = fit; $('zoomSel').onclick = zoomSelection;
$('view').onchange = requestDraw;
$('export').onclick = () => { const a = document.createElement('a'); a.href = '/export?sid=' + state.id; a.download = 'part-selection-' + state.id + '.zip'; a.click(); };
$('newSession').onclick = async () => {
  if (!confirm('今の作業は残したまま、新しい作業を始めますか？')) return;
  state = await api('/new', {}); localStorage.setItem(KEY, state.id);
  loaded.clear(); tinted.clear(); selectedPartId = null; hover = null; refresh(); message('新しい作業を始めました。前の作業は sessions に残っています');
};

// ---------- 起動 ----------
(async () => {
  try {
    resizeCanvas();
    const sid = localStorage.getItem(KEY);
    if (sid) { try { state = await api('/state?sid=' + sid); } catch { message('以前の作業が見つからないので、新しく始めます'); } }
    if (!state) state = await api('/new', {});
    localStorage.setItem(KEY, state.id);
    setTool(tool); fit(); refresh();
    message('左の「一筆」で、動かしたい束を根元から毛先へなぞってください');
    window.Workbench = { ready: true, getState: () => state, getView: () => ({ ...view }), setTool, toScr, toImg };
  } catch (e) { message(e.message); }
})();
