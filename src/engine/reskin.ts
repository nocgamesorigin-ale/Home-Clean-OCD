// Reskin art made by the team (tools/reskin_import.py): pictures listed in data/reskin/manifest.json
// are drawn instead of the originals, which stay untouched. ?reskin=0 shows the original art.
const DATA = import.meta.env.BASE_URL + 'data/';

let sprites = new Set<string>();
let ocd = new Set<string>();
let spine = new Set<string>();

const off = (): boolean => new URLSearchParams(location.search).get('reskin') === '0';

/** Load the list once (before any picture URL is built). */
export const reskinReady: Promise<void> = (async () => {
  if (off()) return;
  try {
    const r = await fetch(DATA + 'reskin/manifest.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const m = (await r.json()) as { sprites?: string[]; ocd?: string[]; spine?: string[] };
    sprites = new Set(m.sprites ?? []);
    ocd = new Set(m.ocd ?? []);
    spine = new Set(m.spine ?? []);
  } catch {
    /* no reskin yet */
  }
})();

/** URL of a sprite picture (data/sprites/<key>.webp or its reskin). */
export const spriteSrc = (key: string): string => (sprites.has(key) ? `${DATA}reskin/sprites/${key}.webp` : `${DATA}sprites/${key}.webp`);

/** URL of a Cleaning-OCD picture (ocd/assets/sp/<file> or its reskin). */
export const ocdSrc = (file: string): string => (ocd.has(file) ? `${DATA}reskin/ocd/${file}` : `${import.meta.env.BASE_URL}ocd/assets/sp/${file}`);

/** Reskinned pages of a Spine atlas, for the atlas loader's `images` option (page name -> URL). */
export function spinePages(skeleton: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const p of spine) if (p.startsWith(skeleton + '__')) out[p + '.webp'] = `${DATA}reskin/spine/${p}.webp`;
  return Object.keys(out).length ? out : undefined;
}
