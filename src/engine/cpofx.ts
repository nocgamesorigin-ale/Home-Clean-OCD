// Small Clean Perfect OCD components that only change how things look, played every frame:
// green pulsing outlines on what the step waits for (SpriteOutlineHighlighter), spinning cursors
// (RotateContinuous), flickering flames (FlameFlicker), objects that remove themselves
// (DestroyObj), trash squished while held (TrashSquishEffect), parts that change picture
// when picked up (SwapSpriteOnDrag) and the empty slot shown while a part is carried
// (DragDestinationHint).
import { ColorMatrixFilter, Container, Sprite, Texture, Assets, type Matrix } from 'pixi.js';
import type { GO, Scene } from './scene';
import { refs, num, type CompData, type Ref } from './types';

type Outline = { box: Container; copies: Sprite[]; hole: Sprite; src: GO };

export class CpoLook {
  /** what the current step still waits for: these get their outline */
  marks = new Set<GO>();
  /** done with (knocked, killed, tapped): no outline any more */
  readonly spent = new Set<GO>();
  private readonly outlines = new Map<GO, Outline[]>();
  private readonly spinners: { g: GO; speed: number }[] = [];
  private readonly flames: { c: CompData; parts: { g: GO; sx: number; sy: number; a: number; r: number }[]; t: number }[] = [];
  private readonly timers: { g: GO; delay: number; t: number; gone: boolean }[] = [];
  private time = 0;

  constructor(private readonly scene: Scene) {
    for (const g of scene.gos)
      for (const c of g.comps()) {
        if (c.t === 'RotateContinuous') {
          const tgt = scene.get(c.targetToRotate as Ref) ?? g;
          const ax = (c.rotationAxis as { z?: number } | undefined)?.z ?? 1;
          if (ax) this.spinners.push({ g: tgt, speed: (num(c.rotationSpeed, 0) * Math.sign(ax) * Math.PI) / 180 });
        } else if (c.t === 'FlameFlicker') {
          const parts = refs(c.renderers)
            .map((r) => scene.get(r))
            .filter((x): x is GO => !!x?.sprite)
            .map((x) => ({ g: x, sx: x.sprite!.scale.x, sy: x.sprite!.scale.y, a: x.sprite!.alpha, r: x.sprite!.rotation }));
          if (parts.length) this.flames.push({ c, parts, t: Math.random() * 10 });
        } else if (c.t === 'DestroyObj') this.timers.push({ g, delay: num(c.destroyDelay, 2), t: 0, gone: false });
      }
  }

  private highlighter(g: GO): CompData | undefined {
    const stack = [g];
    while (stack.length) {
      const x = stack.shift()!;
      const c = x.comp('SpriteOutlineHighlighter');
      if (c) return c;
      stack.push(...x.children);
    }
    return undefined;
  }

  private makeOutline(src: GO, c: CompData): Outline[] {
    const col = (c.outlineColor1 as { r: number; g: number; b: number } | undefined) ?? { r: 0.12, g: 1, b: 0.02 };
    const out: Outline[] = [];
    for (const r of refs(c.targetRenderers)) {
      const t = this.scene.get(r);
      const s = t?.sprite;
      if (!t || !s || s.constructor !== Sprite) continue;
      const box = new Container();
      const f = new ColorMatrixFilter();
      // every pixel the outline colour, keeping its alpha
      f.matrix = [0, 0, 0, 0, col.r, 0, 0, 0, 0, col.g, 0, 0, 0, 0, col.b, 0, 0, 0, 1, 0];
      box.filters = [f];
      const copies: Sprite[] = [];
      for (let i = 0; i < 8; i++) {
        const k = new Sprite(s.texture);
        k.anchor.copyFrom(s.anchor);
        box.addChild(k);
        copies.push(k);
      }
      // the shape itself is cut out: only the ring shows (see-through pictures stay as they are)
      const hole = new Sprite(s.texture);
      hole.anchor.copyFrom(s.anchor);
      box.addChild(hole);
      box.setMask({ mask: hole, inverse: true });
      t.view.addChildAt(box, 0);
      this.scene.layer.attach(box);
      out.push({ box, copies, hole, src: t });
    }
    return out;
  }

  /** world units per local unit of a GO */
  private unit(g: GO): number {
    const m: Matrix = this.scene.world.worldTransform.clone().invert().append(g.view.worldTransform);
    return Math.hypot(m.a, m.b) || 1;
  }

  update(dt: number): void {
    this.time += dt;
    for (const s of this.spinners) if (s.g.activeInHierarchy) s.g.view.rotation += s.speed * dt;
    for (const f of this.flames) {
      if (!f.parts.some((p) => p.g.activeInHierarchy)) continue;
      f.t += dt * num(f.c.speed, 10);
      const k = num(f.c.intensity, 1);
      const sa = (f.c.scaleAmount as { x: number; y: number } | undefined) ?? { x: 0.1, y: 0.15 };
      const n1 = Math.sin(f.t) * 0.6 + Math.sin(f.t * 2.37 + 1) * 0.4;
      const n2 = Math.sin(f.t * 0.71 + 2) * 0.7 + Math.sin(f.t * 1.9) * 0.3;
      const n3 = 0.5 + 0.5 * Math.sin(f.t * 1.53 + 4);
      for (const p of f.parts) {
        const s = p.g.sprite!;
        s.scale.set(p.sx * (1 + sa.x * n2 * k), p.sy * (1 + sa.y * n1 * k));
        s.rotation = p.r + ((num(f.c.swayDegrees, 5) * n2 * k) * Math.PI) / 180;
        s.alpha = p.a * (1 - num(f.c.alphaAmount, 0.1) * n3 * k);
      }
    }
    for (const t of this.timers) {
      if (t.gone || !t.g.activeInHierarchy) continue;
      if ((t.t += dt) >= t.delay) {
        t.gone = true;
        t.g.setActive(false);
      }
    }
    this.syncOutlines();
  }

  private syncOutlines(): void {
    const want = new Set<GO>();
    for (const g of this.marks) if (!this.spent.has(g) && g.activeInHierarchy && g.view.alpha > 0.5) want.add(g);
    for (const [g, list] of this.outlines)
      if (!want.has(g)) {
        for (const o of list) o.box.destroy({ children: true });
        this.outlines.delete(g);
      }
    const pulse = 0.55 + 0.45 * Math.sin(this.time * Math.PI * 2);
    for (const g of want) {
      let list = this.outlines.get(g);
      if (!list) {
        const c = this.highlighter(g);
        if (!c) continue;
        list = this.makeOutline(g, c);
        this.outlines.set(g, list);
      }
      for (const o of list) {
        const s = o.src.sprite!;
        o.box.visible = o.src.activeInHierarchy && s.visible && s.renderable;
        o.box.zIndex = s.zIndex - 1;
        o.box.alpha = pulse;
        o.box.position.copyFrom(s.position);
        o.box.rotation = s.rotation;
        // a few screen pixels wide whatever the object's scale
        const d = 0.035 / this.unit(o.src);
        o.hole.texture = s.texture;
        o.hole.scale.copyFrom(s.scale);
        o.copies.forEach((k, i) => {
          const a = (i / 8) * Math.PI * 2;
          k.texture = s.texture;
          k.scale.copyFrom(s.scale);
          k.position.set(Math.cos(a) * d, Math.sin(a) * d);
        });
      }
    }
  }

  // ---- picking things up ----------------------------------------------------------------------
  private swap(g: GO, held: boolean): void {
    for (const c of g.comps()) {
      if (c.t === 'TrashSquishEffect') {
        this.scene.get(c.visualIdle as Ref)?.setActive(!held);
        this.scene.get(c.visualPressed as Ref)?.setActive(held);
      } else if (c.t === 'SwapSpriteOnDrag') {
        const key = ((held ? c.dragSprite : c.idleSprite) as { sprite?: string } | undefined)?.sprite;
        const sc = (held ? c.dragScale : c.idleScale) as { x: number; y: number } | undefined;
        const host = this.scene.get(c.sr as Ref) ?? g;
        const tex = key ? Assets.get<Texture>('s:' + key) : undefined;
        if (tex && host.sprite) host.sprite.texture = tex;
        if (sc) g.view.scale.set(Math.sign(g.view.scale.x || 1) * Math.abs(sc.x), Math.sign(g.view.scale.y || 1) * Math.abs(sc.y));
      } else if (c.t === 'DragDestinationHint') {
        for (const r of [c.placeholder, c.outline]) {
          const x = this.scene.get(r as Ref);
          if (!x) continue;
          x.setActive(held);
          if (held) this.marks.add(x);
          else this.marks.delete(x);
        }
      }
    }
  }
  /** a draggable is picked up */
  pick(g: GO): void {
    this.swap(g, true);
  }
  /** it was let go: back where it was (or kept as carried when it was delivered) */
  drop(g: GO, delivered: boolean): void {
    if (delivered) {
      for (const c of g.comps()) if (c.t === 'DragDestinationHint') for (const r of [c.placeholder, c.outline]) this.scene.get(r as Ref)?.setActive(false);
      return;
    }
    this.swap(g, false);
  }
}
