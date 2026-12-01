// End of a level opened from a sheet room: the "done" card shows the object with the room's own
// pictures (dirty, then it turns clean), so the new look the player sees here is the one waiting in
// the room — not the level's own final art. When the object has several skins, the player picks one
// here and the room shows that skin.
import { play } from './engine/audio';
import { picUrl, pskin, skinsOf, type PItem, type PRoom } from './playlist';

/** `choose`: false when the level already had the style pick (the card then only shows it);
 * `test`: an automatic run, nothing saved. */
export function showObjectDone(it: PItem & { room: PRoom }, buttons: { label: string; url: string; alt?: boolean }[], choose = true, test = false): void {
  const art = it.art!;
  const all = skinsOf(art);
  const skins = choose ? all : [all[Math.min(all.length - 1, pskin.get(it.id))]];
  let pick = choose ? Math.min(skins.length - 1, pskin.get(it.id)) : 0;
  const el = document.createElement('div');
  el.className = 'odone';
  const style = (i: number) => (skins[i].filter ? ` style="filter:${skins[i].filter}"` : '');
  el.innerHTML = `<div class="card">
      <h2>Hoàn thành!</h2>
      <div class="pic"><img class="d${art.dirty ? '' : ' grime'}" src="${picUrl(art.dirty ?? art.clean)}" alt=""><img class="c" src="${picUrl(skins[pick].pic)}" alt=""${style(pick)}></div>
      ${skins.length > 1 ? `<p class="ask">Chọn kiểu cho ${it.name}</p><div class="skins">${skins
        .map((k, i) => `<button class="skin${i === pick ? ' on' : ''}" data-i="${i}" aria-label="${k.name}"><img src="${picUrl(k.pic)}" alt=""${style(i)}><span>${k.name}</span></button>`)
        .join('')}</div>` : `<p>${it.name} đã được làm mới</p>`}
      ${buttons.map((b) => `<a class="go${b.alt ? ' alt' : ''}" href="${b.url}">${b.label}</a>`).join('')}
    </div>`;
  document.body.appendChild(el);
  const big = el.querySelector<HTMLImageElement>('.pic img.c')!;
  // the pick is saved at once (also when the player leaves by another way)
  if (choose && !test) pskin.set(it.id, pick);
  for (const b of el.querySelectorAll<HTMLButtonElement>('.skin')) {
    b.addEventListener('click', () => {
      pick = Number(b.dataset.i);
      if (!test) pskin.set(it.id, pick);
      for (const o of el.querySelectorAll('.skin')) o.classList.toggle('on', o === b);
      big.src = picUrl(skins[pick].pic);
      big.style.filter = skins[pick].filter ?? '';
      big.classList.remove('swap');
      void big.offsetWidth;
      big.classList.add('swap');
      play('Pick_Items');
    });
  }
  // dirty first, then the new look comes in with a sparkle
  setTimeout(() => {
    el.classList.add('on');
    play('Success_Magic');
    const pic = el.querySelector<HTMLElement>('.pic')!;
    for (let i = 0; i < 18; i++) {
      const s = document.createElement('i');
      s.className = 'spark';
      const ang = (i / 18) * Math.PI * 2 + Math.random() * 0.5;
      const d = 50 + Math.random() * 80;
      s.style.setProperty('--dx', `${Math.cos(ang) * d}px`);
      s.style.setProperty('--dy', `${Math.sin(ang) * d}px`);
      s.style.animationDelay = `${Math.random() * 0.15}s`;
      pic.appendChild(s);
      setTimeout(() => s.remove(), 1400);
    }
  }, 700);
}
