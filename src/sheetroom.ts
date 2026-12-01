// Rooms of the design sheet (?sroom=CODE): the room's empty picture with every object of the room
// drawn in place, dirty until its level is done, then clean. Back from a level (&fresh=ID) the
// object changes in front of the player; when the whole room is done its walls and floor get clean
// too and the room's ending story shows. Objects come from both games (playlist.json).
import { play, unlockAudio } from './engine/audio';
import { progress, showStory } from './home';
import { cleanLook, itemUrl, pdone, picUrl, playable, roomUrl, type PItem, type PRoom } from './playlist';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function showSheetRoom(rooms: PRoom[], code: string, freshId: number): Promise<void> {
  const room = rooms.find((r) => r.code === code);
  if (!room || !room.bg) {
    location.href = './';
    return;
  }
  const bg = room.bg;
  const done = pdone.get();
  const fresh = done.has(freshId) && room.items.some((it) => it.id === freshId) ? freshId : 0;
  // what the room shows when it opens: the fresh object still dirty, it changes in a moment
  const shown = new Set(done);
  if (fresh) shown.delete(fresh);
  // layout check: &view=dirty / &view=clean shows the room in that state (progress untouched)
  const view = new URLSearchParams(location.search).get('view');
  if (view === 'dirty') shown.clear();
  if (view === 'clean') for (const it of room.items) shown.add(it.id);
  const own = room.items.filter(playable);
  const complete = (s: Set<number>) => own.every((it) => s.has(it.id));
  const bgClean = (s: Set<number>) => (bg.cleanWith ? s.has(bg.cleanWith) : complete(s));

  // ---- the room: a picture box covering the screen, dragged sideways when wider ----
  const host = document.createElement('div');
  host.className = 'sroom';
  const box = document.createElement('div');
  box.className = 'sroom-box';
  box.style.aspectRatio = `${bg.w} / ${bg.h}`;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const cleanBg =
    typeof bg.clean === 'string'
      ? `<img class="full" src="${picUrl(bg.clean)}" alt="">`
      : bg.clean.map((l) => `<img src="${picUrl(l.src)}" alt="" style="left:${pct(l.x, bg.w)};top:${pct(l.y, bg.h)};width:${pct(l.w, bg.w)};height:${pct(l.h, bg.h)}">`).join('');
  box.innerHTML = `<div class="bg dirty"><img class="full" src="${picUrl(bg.dirty)}" alt=""></div><div class="bg clean">${cleanBg}</div>`;
  const bgEl = box.querySelector<HTMLElement>('.bg.clean')!;
  bgEl.classList.toggle('on', bgClean(shown));

  const els = new Map<number, HTMLAnchorElement>();
  for (const it of room.layers) {
    const art = it.art;
    if (!art) continue;
    // an object of the room with no level yet: drawn as decoration, dirty / clean with the room
    if (!playable(it)) {
      const d = document.createElement('div');
      d.className = 'sobj deco';
      d.style.left = `${art.x * 100}%`;
      d.style.top = `${art.y * 100}%`;
      d.style.width = `${art.w * 100}%`;
      d.innerHTML = `<span class="look clean"><img src="${picUrl(art.clean)}" alt=""></span><span class="look dirty"><img class="${art.dirty ? '' : 'grime'}" src="${picUrl(art.dirty ?? art.clean)}" alt=""></span>`;
      box.appendChild(d);
      continue;
    }
    const a = document.createElement('a');
    a.className = 'sobj';
    a.href = itemUrl(it);
    a.style.left = `${art.x * 100}%`;
    a.style.top = `${art.y * 100}%`;
    a.style.width = `${art.w * 100}%`;
    // a part of the clean look drawn under the object (a TV's cabinet): its own box in the room
    if (art.cleanUnder) {
      const u = document.createElement('img');
      u.className = 'sunder';
      u.src = picUrl(art.cleanUnder.src);
      u.alt = '';
      u.style.left = `${art.x * 100}%`;
      u.style.top = `${(art.y + art.cleanUnder.dy) * 100}%`;
      u.style.width = `${art.cleanUnder.w * 100}%`;
      u.dataset.id = String(it.id);
      box.appendChild(u);
    }
    // the clean look is the skin the player picked at the end of the level
    const look = cleanLook(it);
    a.innerHTML = `<span class="look clean"><img src="${picUrl(look.pic)}" alt=""${look.filter ? ` style="filter:${look.filter}"` : ''}></span><span class="look dirty"><img class="${art.dirty ? '' : 'grime'}" src="${picUrl(art.dirty ?? art.clean)}" alt=""></span><i class="mark"></i><em>${it.name}</em>`;
    a.setAttribute('aria-label', it.name);
    if (art.pin) {
      a.style.setProperty('--px', `${art.pin[0] * 100}%`);
      a.style.setProperty('--py', `${art.pin[1] * 100}%`);
    }
    box.appendChild(a);
    els.set(it.id, a);
  }
  host.appendChild(box);
  document.body.appendChild(host);

  // ---- overlay: header, footer ----
  const ui = document.createElement('div');
  ui.className = 'room-ui';
  ui.innerHTML = `<header><a class="back" href="./" aria-label="Về trang chủ">‹</a><div><b>${room.name}</b><span class="count"></span></div></header><footer></footer>`;
  document.body.appendChild(ui);
  const footer = ui.querySelector('footer')!;
  const count = ui.querySelector('.count')!;

  const nextItem = (): PItem | undefined => own.find((it) => !shown.has(it.id));
  const draw = () => {
    const next = nextItem();
    for (const [id, el] of els) {
      el.classList.toggle('done', shown.has(id));
      el.classList.toggle('next', next?.id === id);
    }
    for (const u of box.querySelectorAll<HTMLElement>('.sunder')) u.classList.toggle('on', shown.has(Number(u.dataset.id)));
    for (const d of box.querySelectorAll<HTMLElement>('.sobj.deco')) d.classList.toggle('done', bgClean(shown));
    const n = own.filter((it) => shown.has(it.id)).length;
    count.textContent = `${n}/${own.length} món đã làm mới`;
    const idx = rooms.indexOf(room);
    const nextRoom = rooms.slice(idx + 1).find((r) => r.bg && r.items.some(playable)) ?? rooms.find((r) => r !== room && r.items.some((it) => playable(it) && !done.has(it.id)));
    if (complete(shown))
      footer.innerHTML = `<div class="go done">✓ Căn phòng đã hoàn thiện</div>${nextRoom ? `<a class="go" href="${roomUrl(nextRoom.code)}">Phòng tiếp theo · ${nextRoom.name} ›</a>` : '<a class="go" href="./">Về trang chủ</a>'}`;
    else if (next) footer.innerHTML = `<a class="go" href="${itemUrl(next)}">${n ? 'Dọn tiếp' : 'Bắt đầu dọn dẹp'} · ${next.name}</a>`;
  };
  draw();

  // ---- fit: the picture covers the screen; wider than the screen = drag sideways ----
  const fit = () => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const k = Math.max(W / bg.w, H / bg.h);
    box.style.width = `${bg.w * k}px`;
    box.style.height = `${bg.h * k}px`;
  };
  fit();
  window.addEventListener('resize', fit);
  const focus = (id: number) => {
    const el = els.get(id);
    if (!el) return;
    host.scrollLeft = el.offsetLeft - host.clientWidth / 2;
    host.scrollTop = el.offsetTop - host.clientHeight / 2;
  };
  host.scrollLeft = (host.scrollWidth - host.clientWidth) / 2;
  host.scrollTop = (host.scrollHeight - host.clientHeight) / 2;
  host.addEventListener('pointerdown', () => unlockAudio(), { once: true });

  // ---- back from a level: the object changes, then maybe the whole room ----
  if (fresh) {
    focus(fresh);
    await wait(700);
    const el = els.get(fresh);
    shown.add(fresh);
    if (el) {
      el.classList.add('done', 'pop');
      box.querySelector<HTMLElement>(`.sunder[data-id="${fresh}"]`)?.classList.add('on');
      sparkle(el);
    }
    play('Success_Magic');
    await wait(1100);
    draw();
    if (bgClean(shown) && !bgEl.classList.contains('on')) {
      await wait(300);
      bgEl.classList.add('on');
      for (const d of box.querySelectorAll<HTMLElement>('.sobj.deco')) d.classList.add('done');
      play('Success_Long');
    }
  }
  if (complete(shown) && !view) {
    const key = `sroom:${room.code}:ed`;
    if (!progress.seen().has(key)) {
      progress.markSeen(key);
      for (const el of els.values()) sparkle(el, 8);
      await wait(1200);
      await showStory(room.story, 'ed');
    }
  }
}

function sparkle(el: HTMLElement, n = 16): void {
  const r = el.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    s.className = 'spark';
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    const d = 40 + Math.random() * 70;
    s.style.left = `${r.left + r.width / 2}px`;
    s.style.top = `${r.top + r.height / 2}px`;
    s.style.position = 'fixed';
    s.style.setProperty('--dx', `${Math.cos(ang) * d}px`);
    s.style.setProperty('--dy', `${Math.sin(ang) * d}px`);
    s.style.animationDelay = `${Math.random() * 0.15}s`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1300);
  }
}
