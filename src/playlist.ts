// Play order of the design sheet "Item + Step": rooms and their objects, each one taken from
// this game (src "hc", a level file) or from the Cleaning-OCD game copied into /ocd (src "ocd",
// its level id). public/ocd/js/playlist.js reads the same file and progress key.
import { ocdSrc, reskinReady, spriteSrc } from './engine/reskin';

const BASE = import.meta.env.BASE_URL;

/** A picture: 'h:<sprite key>' (data/sprites), 'o:<file>' (the Cleaning-OCD copy) or 'r:<room>/<file>'
 * (the room art made with ChatGPT, prepared from public/rooms into data/rooms). */
export type Pic = string;

export interface PArt {
  /** centre and width, as fractions of the room picture */
  x: number;
  y: number;
  w: number;
  /** no dirty picture: the clean one with grime */
  dirty?: Pic;
  clean: Pic;
  /** where the round marker sits inside the object (fractions of its box); default the centre */
  pin?: [number, number];
  /** drawn under the clean look only (a TV's cabinet), dy / w as fractions of the room */
  cleanUnder?: { src: Pic; dy: number; w: number };
  /** name of the clean look (skin 1) in the end-of-level picker */
  skinName?: string;
  /** other clean looks the player can pick at the end of the level (same outline as `clean`):
   * a picture, or a CSS filter on the clean picture (a stand-in until the picture is made) */
  skins?: Skin[];
}

export interface Skin {
  name: string;
  pic?: Pic;
  filter?: string;
}

export interface PItem {
  id: number;
  name: string;
  /** hc: a Home-Clean level · ocd: the Cleaning-OCD copy · cpo: a Clean Perfect OCD level (C_<n>) */
  src: 'hc' | 'ocd' | 'cpo' | null;
  /** the sheet ID the object's room art was made with (its file names), when the sheet renumbered it */
  artId?: number;
  level: string | null;
  art?: PArt;
  /** Home-Clean level: its step that picks the object's style; it shows the room skins instead of
   * the level's own options (the level's other style picks take their first option). */
  pick?: string;
}

export interface PRoom {
  code: string;
  name: string;
  /** story pictures of this room (a chapter code of home.ts) */
  story: string;
  bg?: { w: number; h: number; dirty: Pic; clean: Pic | { src: Pic; x: number; y: number; w: number; h: number }[]; cleanWith?: number };
  /** play order (sheet IDs) */
  items: PItem[];
  /** drawing order in the room (back to front), as written in playlist.json */
  layers: PItem[];
}

const DONE_KEY = 'playlist.done';
const SKIN_KEY = 'playlist.skin';
/** The sheet's numbering the saved progress belongs to: a renumbered sheet starts the progress over. */
const VERSION = '3';
try {
  if (localStorage.getItem('playlist.v') !== VERSION) {
    localStorage.removeItem(DONE_KEY);
    localStorage.removeItem(SKIN_KEY);
    localStorage.setItem('playlist.v', VERSION);
  }
} catch {
  /* private mode */
}

export const picUrl = (p: Pic): string =>
  p.startsWith('o:') ? ocdSrc(p.slice(2)) : p.startsWith('r:') ? `${BASE}data/rooms/${p.slice(2)}` : spriteSrc(p.replace(/^h:/, ''));

export async function loadPlaylist(): Promise<PRoom[]> {
  await reskinReady;
  const r = await fetch(BASE + 'data/playlist.json');
  if (!r.ok) throw new Error('playlist.json');
  const rooms = ((await r.json()) as { rooms: PRoom[] }).rooms;
  for (const room of rooms) {
    room.layers = room.items;
    room.items = [...room.items].sort((a, b) => a.id - b.id);
  }
  return rooms;
}

export const roomUrl = (code: string, fresh?: number): string => `${BASE}?sroom=${encodeURIComponent(code)}${fresh ? `&fresh=${fresh}` : ''}`;

export const playable = (it: PItem): boolean => !!it.src && !!it.level;

export function itemUrl(it: PItem): string {
  if (it.src === 'ocd') return `${BASE}ocd/index.html?id=${encodeURIComponent(it.level!)}&p=${it.id}`;
  return `${BASE}?level=${encodeURIComponent(it.level!)}&p=${it.id}`;
}

/** Every object in play order (with its room). */
export function allItems(rooms: PRoom[]): (PItem & { room: PRoom })[] {
  return rooms.flatMap((room) => room.items.map((it) => ({ ...it, room })));
}

export function findItem(rooms: PRoom[], id: number): (PItem & { room: PRoom }) | undefined {
  return allItems(rooms).find((it) => it.id === id);
}

/** The next object that has a level, after `id` (wraps to the start). */
export function nextAfter(rooms: PRoom[], id: number): (PItem & { room: PRoom }) | undefined {
  const all = allItems(rooms).filter(playable);
  const i = all.findIndex((it) => it.id > id);
  return all[i >= 0 ? i : 0];
}

/** Every clean look of an object: skin 1 (its clean picture), then its other skins. */
export function skinsOf(art: PArt): { name: string; pic: Pic; filter?: string }[] {
  return [{ name: art.skinName ?? 'Kiểu 1', pic: art.clean }, ...(art.skins ?? []).map((k) => ({ name: k.name, pic: k.pic ?? art.clean, filter: k.filter }))];
}

/** The skin the player picked for each object (index into skinsOf), shared with the Cleaning-OCD copy. */
export const pskin = {
  get(id: number): number {
    try {
      return (JSON.parse(localStorage.getItem(SKIN_KEY) ?? '{}') as Record<string, number>)[id] ?? 0;
    } catch {
      return 0;
    }
  },
  set(id: number, i: number): void {
    try {
      const m = JSON.parse(localStorage.getItem(SKIN_KEY) ?? '{}') as Record<string, number>;
      m[id] = i;
      localStorage.setItem(SKIN_KEY, JSON.stringify(m));
    } catch {
      /* private mode */
    }
  },
  reset(): void {
    try {
      localStorage.removeItem(SKIN_KEY);
    } catch {
      /* private mode */
    }
  },
};

/** The clean look the room shows for an object: the skin the player picked. */
export function cleanLook(it: PItem): { pic: Pic; filter?: string } {
  const all = skinsOf(it.art!);
  return all[Math.min(all.length - 1, Math.max(0, pskin.get(it.id)))];
}

export const pdone = {
  get(): Set<number> {
    try {
      return new Set(JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as number[]);
    } catch {
      return new Set();
    }
  },
  mark(id: number): void {
    const s = pdone.get();
    s.add(id);
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify([...s]));
    } catch {
      /* private mode */
    }
  },
  reset(): void {
    try {
      localStorage.removeItem(DONE_KEY);
    } catch {
      /* private mode */
    }
  },
};
