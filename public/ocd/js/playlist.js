// Sheet play order (shared with Home-Clean, ../data/playlist.json). Opened as ?id=<level>&p=<sheet ID>,
// this level is one object of a room: its name shows in the HUD, the win popup goes back to the room
// (where the object turns clean) and the grid button goes back to the room.
const PL = {
  active: false, item: null, room: null, next: null,
  roomUrl(fresh) { return '../?sroom=' + encodeURIComponent(this.room.code) + (fresh ? '&fresh=' + this.item.id : ''); },
  url(it) {
    return it.src === 'ocd' ? 'index.html?id=' + encodeURIComponent(it.level) + '&p=' + it.id : '../?level=' + encodeURIComponent(it.level) + '&p=' + it.id;
  },
  markDone() {
    if (!this.item) return;
    try {
      const s = JSON.parse(localStorage.getItem('playlist.done') || '[]');
      if (!s.includes(this.item.id)) s.push(this.item.id);
      localStorage.setItem('playlist.done', JSON.stringify(s));
    } catch (e) { }
  },
  ready: null,
  /** a room picture ('h:' sprite key, 'o:' this game's sprite, 'r:' room art) as a URL from /ocd/ */
  pic(p) {
    if (p.startsWith('o:')) return spPath(p.slice(2));
    if (p.startsWith('r:')) return '../data/rooms/' + p.slice(2);
    const k = p.replace(/^h:/, '');
    return RESKIN.sprites.has(k) ? '../data/reskin/sprites/' + k + '.webp' : '../data/sprites/' + k + '.webp';
  },
  /** Every clean look of the object (skin 1 = its clean picture), as in src/playlist.ts skinsOf. */
  skins() {
    const a = this.item.art;
    return [{ name: a.skinName || 'Kiểu 1', pic: a.clean }].concat((a.skins || []).map(k => ({ name: k.name, pic: k.pic || a.clean, filter: k.filter })));
  },
  getSkin() { try { return JSON.parse(localStorage.getItem('playlist.skin') || '{}')[this.item.id] || 0; } catch (e) { return 0; } },
  setSkin(i) { try { const m = JSON.parse(localStorage.getItem('playlist.skin') || '{}'); m[this.item.id] = i; localStorage.setItem('playlist.skin', JSON.stringify(m)); } catch (e) { } },
  /** The win card shows the object with the room's own pictures: dirty, then it turns clean; with
   * several skins the player picks one here and the room shows it. */
  showObject(card) {
    const art = this.item && this.item.art;
    if (!art) return;
    const skins = this.skins();
    let pick = Math.min(skins.length - 1, this.getSkin());
    this.setSkin(pick);
    let pic = card.querySelector('.plpic');
    if (!pic) {
      pic = document.createElement('div');
      pic.className = 'plpic';
      card.insertBefore(pic, card.querySelector('.stars') || card.children[2]);
      const st = card.querySelector('.stars'); if (st) st.style.display = 'none';
    }
    const st = (i) => skins[i].filter ? ' style="filter:' + skins[i].filter + '"' : '';
    pic.classList.remove('on');
    pic.innerHTML = '<img class="d' + (art.dirty ? '' : ' grime') + '" src="' + this.pic(art.dirty || art.clean) + '" alt=""><img class="c" src="' + this.pic(skins[pick].pic) + '" alt=""' + st(pick) + '>';
    let row = card.querySelector('.plskins');
    if (row) row.remove();
    if (skins.length > 1) {
      row = document.createElement('div');
      row.className = 'plskins';
      row.innerHTML = skins.map((k, i) => '<button class="plskin' + (i === pick ? ' on' : '') + '" data-i="' + i + '"><img src="' + this.pic(k.pic) + '" alt=""' + st(i) + '><span>' + k.name + '</span></button>').join('');
      pic.after(row);
      const big = pic.querySelector('img.c');
      for (const b of row.querySelectorAll('.plskin')) b.onclick = () => {
        pick = Number(b.dataset.i);
        this.setSkin(pick);
        for (const o of row.querySelectorAll('.plskin')) o.classList.toggle('on', o === b);
        big.src = this.pic(skins[pick].pic);
        big.style.filter = skins[pick].filter || '';
        big.classList.remove('swap'); void big.offsetWidth; big.classList.add('swap');
      };
    }
    setTimeout(() => pic.classList.add('on'), 650);
  },
};
(() => {
  const css = document.createElement('style');
  css.textContent = '.plpic{position:relative;height:min(34vh,240px);margin:6px 0 10px;border-radius:18px;background:radial-gradient(#fff7e0,#f3e6d0)}'
    + '.plpic img{position:absolute;inset:10px;width:calc(100% - 20px);height:calc(100% - 20px);object-fit:contain;filter:drop-shadow(0 8px 10px rgba(0,0,0,.25));transition:opacity .9s ease}'
    + '.plpic img.grime{filter:sepia(.85) saturate(.55) brightness(.55) contrast(1.15) drop-shadow(0 8px 10px rgba(0,0,0,.25))}'
    + '.plpic img.c{opacity:0}.plpic.on img.c{opacity:1;animation:plpop .7s ease-out}.plpic.on img.d{opacity:0;transition-delay:.35s}'
    + '.plpic img.c.swap{animation:plpop .45s ease-out}'
    + '.plskins{display:flex;gap:8px;justify-content:center;margin:0 0 10px}'
    + '.plskin{flex:1;max-width:96px;padding:6px 4px 5px;border:3px solid #dfe8ef;border-radius:16px;background:#f6f9fb;display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;font:inherit}'
    + '.plskin img{width:100%;height:52px;object-fit:contain}.plskin span{font-size:11px;font-weight:700;color:#5b6b78;white-space:nowrap}'
    + '.plskin.on{border-color:#5bbf72;background:#eaf8ec;box-shadow:0 3px 0 #3f9653}'
    + '@keyframes plpop{0%{transform:scale(1)}40%{transform:scale(1.12)}100%{transform:scale(1)}}';
  document.head.appendChild(css);
})();
// a renumbered sheet starts the progress over (same version as src/playlist.ts)
try { if (localStorage.getItem('playlist.v') !== '3') { localStorage.removeItem('playlist.done'); localStorage.removeItem('playlist.skin'); localStorage.setItem('playlist.v', '3'); } } catch (e) { }
PL.ready = (async () => {
  const p = Number(new URLSearchParams(location.search).get('p'));
  if (!p) return;
  try {
    const rooms = (await (await fetch('../data/playlist.json')).json()).rooms;
    const all = rooms.flatMap(r => r.items.map(it => Object.assign({}, it, { room: r })));
    PL.item = all.find(it => it.id === p) || null;
    if (!PL.item) return;
    PL.active = true;
    PL.room = PL.item.room;
    const playable = all.filter(it => it.src && it.level);
    PL.next = playable.find(it => it.id > p) || playable[0];
  } catch (e) { }
})();
window.PL = PL;
