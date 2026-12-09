// Levels of "Clean Perfect OCD" (the studio's Unity game, exported by tools/cpo_export.py as C_<n>):
// a SpriteCleaningLevelController lists the steps. A plain step scrubs a skin of the object with
// the step's tool (erase the dirt layer, or paint a layer in: foam), the next skin showing under
// it; a step with a handler is an action (drag the trash to the bin, plug the wires...). Each step
// has its own camera framing (a mesh's bounds), its tool slides in from below and out when done.
import { Assets, Point, Rectangle, Texture, type Application } from 'pixi.js';
import { play, stopLoops, type Voice } from './audio';
import { Fx, HandHint } from './fx';
import { buildEmitters, withChildren, type Emitter } from './particles';
import { Scene, type GO } from './scene';
import { ScratchCard } from './scratch';
import { refs, num, type CompData, type Ref } from './types';
import { ChooserUI } from './ui';
import { CpoLook } from './cpofx';

/** A step is done at 85% of the original's own target (no hunting for the last bits). */
const ENOUGH = 0.85;
const TOOL_KINDS = /Tool$|DropZone$/;
/** One gesture of a CabinetServiceStepHandler: drag a part along a direction (a drawer, a liner). */
type CabinetAction = {
  item: Ref; target?: Ref | null; grabPoint?: Ref | null; direction?: { x: number; y: number }; distance?: number; radius?: number;
  hideItem?: number; settleAtTarget?: number; peel?: number; showAfter?: Ref[]; hideAfter?: Ref[]; showOnBegin?: Ref[];
  grabSound?: { audio?: string } | null; finishSound?: { audio?: string } | null; peelSounds?: { audio?: string }[]; keepPositionOnRelease?: number;
};
/** a sprite's picture size (texture pixels × scale) */
const area = (g: GO) => {
  const s = g.sprite;
  return s ? s.texture.width * s.texture.height * Math.abs(s.scale.x * s.scale.y) : 0;
};

interface Step {
  stepName: string;
  stepNote: string;
  interactionMode: number;
  stepHandler: Ref | null;
  tools: Ref[];
  overlaySkins: Ref[];
  revealSkins: Ref[];
  activeObjectsOnBegin: Ref[];
  activeObjectsOnComplete: Ref[];
  activeObjectsToHideOnComplete: Ref[];
  useStepCompletionThreshold: number;
  stepCompletionThreshold: number;
  brushSize: number;
  cameraFitMesh: Ref | null;
  /** (new living room levels) the camera view the step is played in: a group of the level shown
   * alone, switched to with a zoom and a crossfade */
  view?: Ref | null;
  /** (new living room levels) pictures of the view put away when the step begins */
  hideObjectsOnBegin?: Ref[];
}
/** Look-only motions of the new living room levels (components named Nr*): fish swimming,
 * plants swaying, rubbish floating, bubbles rising in water, drops falling from a carried item. */
type Ambient = { g: GO; c: CompData; t: number; acc: number; base: { x: number; y: number; r: number; sx: number } | null };

type Drag =
  | { kind: 'tool'; go: GO; last: Point }
  | { kind: 'item'; go: GO; grab: Point; start: Point; onDrop: (go: GO) => boolean; onMove?: (go: GO, moved: number, dir: Point) => boolean; pull?: number; pulled?: boolean; pullScale?: [number, number]; base?: [number, number] };

export class CpoLevel {
  finished = false;
  stepIndex = 0;
  stepNames: string[] = [];
  stepProgress = 0;
  fastForwardTo = -1;
  autoPlay = false;
  onStep?: (name: string, index: number, total: number) => void;
  onStepDone?: (name: string, index: number) => void;
  readonly ui: ChooserUI;
  readonly fx = new Fx();
  readonly hint = new HandHint();
  /** QA: steps whose handler is not implemented (played as taps), and the time each step took */
  readonly qa = { fallback: new Set<string>(), stepTimes: [] as { step: string; t: number }[] };
  time = 0;

  private readonly ctrl: CompData;
  private readonly steps: Step[];
  private readonly emitters: Map<number, Emitter>;
  private frames: ((dt: number) => boolean | void)[] = [];
  private drag: Drag | null = null;
  private tool: GO | null = null;
  private tip: () => Point = () => new Point();
  private onScrub: ((p: Point, from: Point | null) => boolean) | null = null;
  private lastTip: Point | null = null;
  private scrubVoice: Voice | null = null;
  private scrubAt = -1;
  private items: { go: GO; onDrop: (go: GO) => boolean; onMove?: (go: GO, moved: number, dir: Point) => boolean; pull?: number; pullScale?: [number, number]; grab?: () => Point; r?: number }[] = [];
  private taps: { at: () => Point; r: number; fn: () => void; go?: GO }[] = [];
  private look!: CpoLook;
  /** GameObjects named as some step's tools (the rest of the scene stays where it is) */
  private stepTools = new Set<number>();
  /** the original sounds this level names (exported as data/audio/c_<clip>.mp3) */
  private clips = new Set<string>();
  /** also outlined (worked with a tool, not tapped) */
  private marked: GO[] = [];
  private idle = 0;
  private hintGoal: (() => [Point, Point | null] | null) | null = null;
  private hintFor: (() => [Point, Point | null] | null) | null = null;
  private hintAt = 0;
  private auto: (() => void) | null = null;
  private cam = { x: 0, y: 0, size: 6.5 };
  private curView: GO | null = null;
  private readonly amb: Ambient[] = [];
  /** water pictures whose level is moving */
  private readonly cutting = new Set<GO>();

  constructor(
    readonly scene: Scene,
    readonly app: Application,
  ) {
    this.ui = new ChooserUI(app, scene);
    for (const v of [this.fx.view, this.hint.view]) {
      scene.world.addChild(v);
      scene.layer.attach(v);
      v.zIndex = 1e16 + (v === this.hint.view ? 1 : 0);
    }
    this.emitters = buildEmitters(scene.gos);
    this.look = new CpoLook(scene);
    // the original's tutorial hands move only by their Animator: the game's own hint hand does that job
    for (const g of scene.gos) if (/^Hand/i.test(String(g.comp('Animator')?.controller ?? ''))) g.view.renderable = false;
    for (const g of scene.gos)
      for (const c of g.comps()) {
        if (c.t === 'AudioSource' && typeof c.clip === 'string') this.clips.add(c.clip);
        for (const v of Object.values(c)) if (v && typeof v === 'object' && typeof (v as { audio?: unknown }).audio === 'string') this.clips.add((v as { audio: string }).audio);
      }
    for (const e of this.emitters.values()) {
      scene.world.addChild(e.view);
      scene.layer.attach(e.view);
      const r = e.go.comp('ParticleSystemRenderer');
      e.view.zIndex = scene.sortKeyFor(num(r?.layer), num(r?.order));
    }
    // (on the level's root, or on a child of it)
    this.ctrl = scene.gos.map((g) => g.comp('SpriteCleaningLevelController')).find(Boolean) ?? { t: 'SpriteCleaningLevelController' };
    this.steps = ((this.ctrl.steps as Step[]) ?? []).filter(Boolean);
    this.stepNames = this.steps.map((s) => s.stepNote || s.stepName);
    // every tool waits off screen until its step
    // (not the drop zones parts are placed on: what lands there stays under them)
    const stepTools = (this.stepTools = new Set(this.steps.flatMap((s) => refs(s.tools).map((r) => r.go))));
    const zones = new Set<number>();
    for (const g of scene.gos)
      for (const c of g.comps()) {
        for (const b of (c.patchBindings as { targetZone?: Ref }[] | undefined) ?? []) if (b?.targetZone) zones.add(b.targetZone.go);
        if (c.t === 'DragToTargetItem' && (c.targetDropZone as Ref | null)?.go != null) zones.add((c.targetDropZone as Ref).go);
      }
    for (const g of scene.gos) {
      if (zones.has(g.id) && !stepTools.has(g.id)) continue;
      if (g.comps().some((c) => TOOL_KINDS.test(c.t) && 'collisionPoint' in c)) g.setActive(false);
    }
    // the progress helpers and camera meshes draw nothing
    for (const g of scene.gos) if (g.comp('MeshRenderer') && !g.sprite) g.view.visible = false;
    for (const g of scene.gos) if (/^(Limit|limit|Square|Quad)/.test(g.name) && g.sprite) g.sprite.visible = false;
    scene.camSize = num(this.ctrl.referenceOrthoSize, 6.5);
    this.cam.size = scene.camSize;
    for (const g of scene.gos) for (const c of g.comps()) if (/^Nr(Swim|Sway|Bob|Bubbles|Drip)$/.test(c.t)) this.amb.push({ g, c, t: Math.random() * 10, acc: 0, base: null });
  }

  // ---- time -----------------------------------------------------------------------------------
  private every(fn: (dt: number) => boolean | void): void {
    this.frames.push(fn);
  }
  private sleep(s: number): Promise<void> {
    let t = 0;
    return new Promise((res) => this.every((dt) => ((t += dt) >= s ? (res(), true) : false)));
  }
  private tween(s: number, fn: (k: number) => void): Promise<void> {
    let t = 0;
    return new Promise((res) =>
      this.every((dt) => {
        t = Math.min(s, t + dt);
        const k = s > 0 ? t / s : 1;
        fn(k);
        if (k >= 1) res();
        return k >= 1;
      }),
    );
  }

  update(dt: number): void {
    this.time += dt;
    for (const e of this.emitters.values()) e.update(dt, this.scene.world);
    // outlines on what the step waits for: the draggables and the things to tap
    this.look.marks = new Set([...this.marked, ...this.items.map((i) => i.go), ...this.taps.flatMap((t) => (t.go ? [t.go] : []))]);
    this.look.update(dt);
    this.fx.update(dt);
    this.ambient(dt);
    // camera eases to the step's framing
    const s = this.scene;
    const k = Math.min(1, dt * 4);
    s.camX += (this.cam.x - s.camX) * k;
    s.camY += (this.cam.y - s.camY) * k;
    s.camSize += (this.cam.size - s.camSize) * k;
    this.updateToolFx();
    if (this.scrubVoice && this.time - this.scrubAt > 0.18) {
      this.scrubVoice.stop(0.1);
      this.scrubVoice = null;
    }
    // the tutorial hand: as soon as a step waits for the player (for a few seconds), and again
    // after a few idle seconds
    this.idle += dt;
    if (this.hintGoal !== this.hintFor) {
      this.hintFor = this.hintGoal;
      this.hintAt = this.time;
    }
    const intro = this.time - this.hintAt > 0.7 && this.time - this.hintAt < 3.2;
    const goal = (intro || this.idle > 3) && !this.drag ? this.hintGoal?.() : null;
    // (shown once per showing: show() restarts the hand's animation)
    if (goal && !this.hint.shown) this.hint.show(goal[0], goal[1]);
    else if (!goal && this.hint.shown) this.hint.hide();
    this.hint.update(dt, Math.abs(s.world.scale.x));
    const cur = this.frames;
    this.frames = [];
    const keep = cur.filter((f) => !f(dt));
    this.frames = keep.concat(this.frames);
  }

  // ---- helpers ------------------------------------------------------------------------------------
  private go(r: Ref | null | undefined): GO | undefined {
    return r ? this.scene.gos[r.go] : undefined;
  }
  private comp(r: Ref | null | undefined): CompData | undefined {
    return r ? this.scene.compOf(r) : undefined;
  }
  private gos(v: unknown): GO[] {
    return refs(v).map((r) => this.scene.gos[r.go]).filter((g): g is GO => !!g);
  }
  private sprites(g: GO): GO[] {
    const out: GO[] = [];
    const walk = (x: GO) => {
      if (x.sprite && x.selfActive) out.push(x);
      for (const c of x.children) walk(c);
    };
    walk(g);
    return out;
  }
  private boundsOf(g: GO): { x: number; y: number; w: number; h: number } {
    const b = g.view.getBounds();
    const a = this.scene.toWorld(b.x, b.y + b.height);
    const c = this.scene.toWorld(b.x + b.width, b.y);
    return { x: a.x, y: a.y, w: c.x - a.x, h: c.y - a.y };
  }
  private inside(g: GO, p: Point, pad = 0.2): boolean {
    // colliders are in the GameObject's own space (offset, size, radius, points)
    const local = g.view.toLocal(this.scene.world.toGlobal(p));
    const m = g.view.worldTransform;
    const k = Math.abs(this.scene.world.scale.x) || 1;
    const sx = Math.hypot(m.a, m.b) / k || 1;
    const sy = Math.hypot(m.c, m.d) / k || 1;
    const px = pad / sx;
    const py = pad / sy;
    for (const c of g.colliders) {
      if (!c.enabled) continue;
      const ox = c.offset?.[0] ?? 0;
      const oy = c.offset?.[1] ?? 0;
      if (c.kind === 'box' && Math.abs(local.x - ox) <= c.size[0] / 2 + px && Math.abs(local.y - oy) <= c.size[1] / 2 + py) return true;
      if (c.kind === 'circle' && Math.hypot((local.x - ox) * sx, (local.y - oy) * sy) <= (c.radius + 0) * Math.max(sx, sy) + pad) return true;
      if (c.kind === 'poly')
        for (const path of c.paths ?? []) {
          let inPoly = false;
          for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
            const [xi, yi] = path[i];
            const [xj, yj] = path[j];
            if (yi + oy > local.y !== yj + oy > local.y && local.x < ((xj - xi) * (local.y - yi - oy)) / (yj - yi || 1e-9) + xi + ox) inPoly = !inPoly;
          }
          if (inPoly) return true;
        }
    }
    const b = this.boundsOf(g);
    return b.w > 0 && p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
  }

  /** Move a GameObject under another one, keeping where it is on screen (a placed part belongs
   * to its place from then on, not to the tray that brought it). */
  private reparent(g: GO, to: GO): void {
    if (g.parent === to) return;
    const m = g.view.worldTransform.clone();
    const local = to.view.worldTransform.clone().invert().append(m);
    if (g.parent) g.parent.children.splice(g.parent.children.indexOf(g), 1);
    to.children.push(g);
    g.parent = to;
    to.view.addChild(g.view);
    g.view.setFromMatrix(local);
  }

  /** Where a dragged thing is: the middle of its drawing (its root's origin can sit far from it). */
  private centre(g: GO): Point {
    const b = this.boundsOf(g);
    return b.w > 0 ? new Point(b.x + b.w / 2, b.y + b.h / 2) : g.worldPos();
  }

  /** Centre of a GameObject's first collider (where to aim), else its position. */
  private aim(g: GO): Point {
    const c = g.colliders.find((x) => x.enabled);
    if (!c || c.kind === 'poly') return g.worldPos();
    return this.scene.world.toLocal(g.view.toGlobal(new Point(c.offset?.[0] ?? 0, c.offset?.[1] ?? 0)));
  }

  /** The camera frames a step's mesh (its local bounds, placed by its GameObject). */
  private frame(mesh: Ref | null | undefined): void {
    const g = this.go(mesh);
    const mf = g?.comp('MeshFilter');
    if (!g || !mf || !mf.center) return;
    const c = mf.center as number[];
    const e = mf.extent as number[];
    const w = this.scene.world;
    const at = (x: number, y: number) => w.toLocal(g.view.toGlobal(new Point(x, y)));
    const mid = at(c[0], c[1]);
    const a = at(c[0] - e[0], c[1] - e[1]);
    const b = at(c[0] + e[0], c[1] + e[1]);
    this.cam.x = mid.x;
    this.cam.y = mid.y;
    const hw = Math.abs(b.x - a.x) / 2;
    const hh = Math.abs(b.y - a.y) / 2;
    this.cam.size = Math.max(0.5, hh, hw / Scene.DESIGN_ASPECT);
  }

  // ---- tools -----------------------------------------------------------------------------------------
  private toolComp(g: GO): CompData | undefined {
    return g.comps().find((c) => TOOL_KINDS.test(c.t) && 'collisionPoint' in c);
  }
  /** How much a tool is scaled with the camera: the original keeps tools the same size on screen
   * (laid out for the controller's referenceOrthoSize) however close the step frames the object. */
  private toolScale(): number {
    return this.cam.size / Math.max(0.1, num(this.ctrl.referenceOrthoSize, 6.5));
  }
  private toolBase = new Map<GO, { x: number; y: number }>();
  private fitTool(g: GO): void {
    if (!g.comp('ToolPlacementSettings') && !this.toolComp(g)) return;
    if (!this.toolBase.has(g)) this.toolBase.set(g, { x: g.view.scale.x, y: g.view.scale.y });
    const b = this.toolBase.get(g)!;
    const k = this.toolScale();
    g.view.scale.set(b.x * k, b.y * k);
    // never wider than the screen (a bin drawn for a closer framing)
    const w = g.view.getBounds().width;
    const W = this.app.screen.width * 0.9;
    if (w > W) g.view.scale.set(g.view.scale.x * (W / w), g.view.scale.y * (W / w));
  }
  private placement(g: GO): { on: Point; off: Point } {
    const ps = g.comp('ToolPlacementSettings');
    const a = (ps?.activePosition as { x: number; y: number } | undefined) ?? { x: 0, y: -1.5 };
    const h = (ps?.hiddenPosition as { x: number; y: number } | undefined) ?? { x: 0, y: -8 };
    // (offsets from the camera's centre, at the reference zoom: scaled like the tool)
    const k = this.toolScale();
    return { on: new Point(this.cam.x + a.x * k, this.cam.y + a.y * k), off: new Point(this.cam.x + h.x * k, this.cam.y - this.cam.size - 3 * k) };
  }
  /** A tool is drawn over the object (above every level sprite, keeping its own parts' order). */
  private onTop(g: GO): void {
    const walk = (x: GO) => {
      for (const v of [x.sprite, x.spine]) if (v) v.zIndex = 9e15 + x.sortKey / 1e6;
      x.children.forEach(walk);
    };
    walk(g);
    this.scene.layer.sortRenderLayerChildren();
  }
  /** The data places some tools for a wider screen (a bin far below a tall framing): lift / pull
   * the waiting spot in so that most of the tool shows on this screen. */
  private keepOnScreen(g: GO, on: Point): void {
    const s = this.scene;
    // the framing the camera eases to, not the one it is at
    const keep = { x: s.camX, y: s.camY, size: s.camSize };
    Object.assign(s, { camX: this.cam.x, camY: this.cam.y, camSize: this.cam.size });
    s.layout(this.app.screen.width, this.app.screen.height);
    g.setWorldPos(on.x, on.y);
    const b = g.view.getBounds();
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    Object.assign(s, { camX: keep.x, camY: keep.y, camSize: keep.size });
    s.layout(W, H);
    if (!(b.width > 0 && b.height > 0)) return;
    let dx = 0;
    let dy = 0;
    // a bin only has to rise from the bottom edge: its top in the lower part of the screen
    if (g.comp('DragToTargetDropZone')) {
      if (b.y > H * 0.78) dy = b.y - H * 0.78;
      else if (b.y < H * 0.55 && b.y + b.height > H) dy = Math.max(b.y - H * 0.55, b.y + b.height - H * 1.6);
      if (dy) {
        const a = s.world.toLocal({ x: 0, y: 0 });
        const c = s.world.toLocal({ x: 0, y: dy });
        on.set(on.x, on.y - (c.y - a.y));
      }
      return;
    }
    // (screen pixels; at most up to the screen's middle for the top of a tall tool)
    if (b.y + b.height > H * 0.97) dy = Math.max(0, Math.min(b.y + b.height - H * 0.97, b.y - H * 0.45));
    if (b.y < H * 0.03) dy = b.y - H * 0.03;
    if (b.x < 0 && b.x + b.width < W) dx = Math.max(b.x, b.x + b.width - W);
    else if (b.x + b.width > W && b.x > 0) dx = Math.min(b.x + b.width - W, b.x);
    if (!dx && !dy) return;
    const a = s.world.toLocal({ x: 0, y: 0 });
    const c = s.world.toLocal({ x: dx, y: dy });
    on.set(on.x - (c.x - a.x), on.y - (c.y - a.y));
  }
  private async showTool(g: GO): Promise<void> {
    g.setActive(true);
    this.fitTool(g);
    this.onTop(g);
    const { on, off } = this.placement(g);
    this.keepOnScreen(g, on);
    g.setWorldPos(off.x, off.y);
    play('Take_Item_1', { volume: 0.6 });
    await this.tween(0.45, (k) => {
      const e = 1 - (1 - k) * (1 - k);
      g.setWorldPos(off.x + (on.x - off.x) * e, off.y + (on.y - off.y) * e);
    });
  }
  private async hideTool(g: GO): Promise<void> {
    const p0 = g.worldPos();
    const { off } = this.placement(g);
    await this.tween(0.35, (k) => g.setWorldPos(p0.x + (off.x - p0.x) * k * k, p0.y + (off.y - p0.y) * k * k));
    g.setActive(false);
  }
  /** One tool of a step: picked by the player when there are several (the original's variants). */
  private async pickTool(tools: GO[]): Promise<GO | null> {
    if (tools.length <= 1) return tools[0] ?? null;
    const icons = tools.map((t) => {
      const ic = (this.toolComp(t)?.iconSprite as { sprite?: string } | undefined)?.sprite;
      const own = ic ? Assets.get<Texture>('s:' + ic) : undefined;
      // no icon in the data: the tool's own picture (its largest sprite)
      if (own) return own;
      const big = [t, ...this.sprites(t)].filter((x) => x.sprite).sort((a, b) => area(b) - area(a))[0];
      return big?.sprite?.texture;
    });
    if (icons.some((t) => !t)) return tools[0];
    await this.ui.choose(tools, 'Chọn dụng cụ', icons as Texture[]);
    return tools[this.ui.picked] ?? tools[0];
  }
  /** An original clip by name when the level has it, else a Home Clean sound. */
  private snd(name: string | null | undefined, fallback: string): string {
    return name && this.clips.has(name) ? 'c_' + name.replace(/[^\p{L}\p{N}_-]/gu, '_').replace(/^_+|_+$/g, '') : fallback;
  }
  /** The clip of the first AudioSource on a GameObject or under it. */
  private clipOf(g: GO | null | undefined): string | null {
    const stack = g ? [g] : [];
    while (stack.length) {
      const x = stack.shift()!;
      const a = x.comp('AudioSource');
      if (a && typeof a.clip === 'string') return a.clip;
      stack.push(...x.children);
    }
    return null;
  }
  private refClip(r: unknown): string | null {
    const c = this.comp(r as Ref);
    if (c && typeof c.clip === 'string') return c.clip;
    const a = (r as { audio?: unknown } | null)?.audio;
    return typeof a === 'string' ? a : null;
  }
  private toolSound(c: CompData | undefined): string {
    const t = c?.t ?? '';
    return /Soap|Foam/.test(t) ? 'Soap_Loop' : /Shower/.test(t) ? 'Water_Nozzle_Spray_1_Loop' : /Cloth|Wiper/.test(t) ? 'Rubbing' : /Scraper/.test(t) ? 'Rubbing' : 'Rubbing';
  }
  /** A tool's working effects: every particle system it carries (the original lists only some
   * of them), on while it works: while it is held, or only while it touches the surface for tools
   * with playEffectsOnTouch. A water / foam / paint tool without any gets a stream at its tip. */
  private fxOn: GO | null = null;
  private toolFx(g: GO | null, on: boolean): void {
    if (!g) return;
    if (on === (this.fxOn === g)) return;
    this.fxOn = on ? g : null;
    const own = withChildren(g, this.emitters);
    for (const e of own) {
      // a held tool is drawn above everything: so is its spray
      if (on) e.view.zIndex = Math.max(e.view.zIndex, 9.5e15);
      on ? e.play() : e.stop();
    }
    if (own.length) return;
    const t = this.toolComp(g)?.t ?? '';
    // tools the original gives no particle system: a matching stand-in
    const kind = /Soap|Foam/.test(t)
      ? 'foam'
      : /Shower/.test(t)
        ? /paint/i.test(g.name) ? 'paint' : 'spray'
        : /Suction/.test(t)
          ? 'suck'
          : /Scraper|Brush/.test(t)
            ? 'dust'
            : null;
    if (!kind) return;
    const id = 'cpo-tool-' + g.id;
    if (on) this.fx.loop(id, kind, () => (g.activeInHierarchy ? g.worldPos() : null), () => (g.activeInHierarchy ? this.tip() : null), g.name);
    else this.fx.stop(id);
  }
  /** Every frame: the held tool's effects follow whether it is working. */
  private updateToolFx(): void {
    const d = this.drag;
    const g = d?.kind === 'tool' ? d.go : null;
    if (!g) {
      if (this.fxOn) this.toolFx(this.fxOn, false);
      return;
    }
    const touch = !!this.toolComp(g)?.playEffectsOnTouch;
    this.toolFx(g, !touch || this.time - this.scrubAt < 0.15);
  }


  // ---- run ---------------------------------------------------------------------------------------------
  async run(): Promise<void> {
    // the first framing at once
    this.frame(this.steps[0]?.cameraFitMesh);
    Object.assign(this.scene, { camX: this.cam.x, camY: this.cam.y, camSize: this.cam.size });
    this.curView = this.go(this.steps[0]?.view) ?? null;
    for (let i = 0; i < this.steps.length; i++) {
      const st = this.steps[i];
      const t0 = this.time;
      this.stepIndex = i;
      this.stepProgress = 0;
      this.onStep?.(this.stepNames[i], i, this.steps.length);
      const view = this.go(st.view);
      if (view && view !== this.curView) await this.switchView(view);
      for (const g of this.gos(st.hideObjectsOnBegin)) g.setActive(false);
      for (const g of this.gos(st.activeObjectsOnBegin)) g.setActive(true);
      this.hideCoveringSkins(st);
      this.frame(st.cameraFitMesh);
      await this.sleep(0.25);
      const handler = this.comp(st.stepHandler);
      if (handler) {
        const hg = this.go(st.stepHandler)!;
        await this.runHandler(st, handler, hg);
        // a drag step kept on a picture of its own (the car with the bags): that picture goes with it
        if (handler.t === 'DragToTargetStepHandler' && hg.sprite && hg !== this.scene.gos[0]) hg.setActive(false);
      }
      else await this.scrubStep(st);
      this.stepProgress = 1;
      for (const g of this.gos(st.activeObjectsOnComplete)) g.setActive(true);
      for (const g of this.gos(st.activeObjectsToHideOnComplete)) g.setActive(false);
      this.qa.stepTimes.push({ step: this.stepNames[i], t: Math.round(this.time - t0) });
      if (i < this.steps.length - 1) {
        play('Success_Short', { volume: 0.7 });
        this.fx.burst('sparkle', this.cam.x, this.cam.y, 16, this.cam.size * 0.55);
        this.onStepDone?.(this.stepNames[i], i);
      }
      stopLoops(0.2);
      await this.sleep(num(this.ctrl.betweenStepsDelay, 0.2) + 0.3);
    }
    this.frame(this.ctrl.completeCameraFitMesh as Ref);
    this.fx.burst('sparkle', this.cam.x, this.cam.y, 40, this.cam.size * 1.2);
    play('Success_Long');
    await this.sleep(0.6);
    this.finished = true;
  }

  /** The controller shows only the step's own skins: an older stage's picture drawn above this
   * step's (the dirty microwave above the clean, unpainted and painted ones) is put away. */
  private hideCoveringSkins(st: Step): void {
    const mine = new Set([...this.gos(st.overlaySkins), ...this.gos(st.revealSkins)]);
    if (!mine.size) return;
    const key = (g: GO) => Math.max(g.sortKey, ...this.sprites(g).map((s) => s.sortKey));
    const floor = Math.min(...[...mine].map(key));
    const all = new Set(this.steps.flatMap((s) => [...this.gos(s.overlaySkins), ...this.gos(s.revealSkins)]));
    // (a level in views: only the pictures of the view on screen)
    for (const g of all) if (!mine.has(g) && g.selfActive && key(g) > floor && (!st.view || g.activeInHierarchy)) g.setActive(false);
  }

  /** A plain step: the step's tool scrubs the overlay skin away (mode 0) or paints it in (mode 1). */
  private async scrubStep(st: Step): Promise<void> {
    const tools = this.gos(st.tools);
    const overlay = this.gos(st.overlaySkins)[0];
    for (const g of this.gos(st.revealSkins)) g.setActive(true);
    if (!overlay || !tools.length) {
      await this.tapStep(st, 'không có lớp bẩn');
      return;
    }
    // the layer's mask first (a layer painted in starts empty), then the tool
    overlay.setActive(true);
    const paint = num(st.interactionMode) === 1;
    const cards = this.sprites(overlay).map((sg) => new ScratchCard(sg, { t: 'ScratchCard', Mode: paint ? 1 : 0 }, sg, this.app.renderer));
    if (!cards.length) {
      await this.tapStep(st, 'lớp bẩn không có hình');
      return;
    }
    const tool = (await this.pickTool(tools))!;
    const target = st.useStepCompletionThreshold ? num(st.stepCompletionThreshold, 0.9) : num(this.ctrl.defaultCompletionThreshold, 0.95);
    const need = target * ENOUGH;
    const r = 0.55 * num(st.brushSize, 1) * (this.cam.size / 6.5);
    const tc = this.toolComp(tool);
    const tipGo = this.go(tc?.collisionPoint as Ref);
    this.tip = () => (tipGo ?? tool).worldPos();
    await this.showTool(tool);
    this.tool = tool;
    const progress = () => cards.reduce((s, k) => s + k.progress, 0) / cards.length;
    const sound = this.snd(this.clipOf(tool), this.toolSound(tc));
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    this.onScrub = (p, from) => {
      const toG = (q: Point) => this.scene.world.toGlobal(q);
      let hit = false;
      for (const k of cards) hit = (from ? k.scratchLine(from, p, r, toG) : k.scratchAt(p, r, toG)) || hit;
      if (!hit) return false;
      this.scrubAt = this.time;
      if (!this.scrubVoice) this.scrubVoice = play(sound, { loop: true, volume: 0.7 });
      // what the tool does where it touches: water splashes, foam bubbles, dust
      const tt = tc?.t ?? '';
      const kz = this.cam.size / 6.5;
      if (/^ShowerTool$/.test(tt) && !/paint|mixer|insect|killer/i.test(tool.name)) this.fx.burst('splash', p.x, p.y, 2, 0.35 * kz);
      else if (/Soap|Foam/.test(tt) || paint) { if (Math.random() < 0.5) this.fx.burst('bubble', p.x, p.y, 1, 0.4 * kz); }
      else if (Math.random() < 0.3) this.fx.burst('dust', p.x, p.y, 1, 0.4 * kz);
      this.stepProgress = Math.min(1, progress() / need);
      if (progress() >= need) done();
      return true;
    };
    this.hintGoal = () => {
      const left = cards.flatMap((k) => k.remaining(1))[0];
      return left ? [this.tip(), left] : null;
    };
    this.auto = () => {
      for (const k of cards) k.complete();
      done();
    };
    await finished;
    this.onScrub = null;
    this.hintGoal = null;
    this.auto = null;
    this.toolFx(tool, false);
    this.drag = null;
    // the rest clears / fills by itself
    await this.tween(0.45, () => cards.forEach((k) => k.fadeRest(0.16)));
    cards.forEach((k) => k.complete());
    if (!paint) overlay.setActive(false);
    this.tool = null;
    await this.hideTool(tool);
  }

  /** Steps with a handler: drag items to a drop zone, assemble parts, tap items; others are taps. */
  private async runHandler(st: Step, h: CompData, hg: GO): Promise<void> {
    const t = h.t;
    // drag items to a drop zone (the trash bin that slides in)
    const itemRefs = refs(h.items).filter((r) => this.comp(r)?.t === 'DragToTargetItem');
    if (itemRefs.length) {
      const zoneGo = this.go(h.dropZone as Ref) ?? this.gos(st.tools)[0];
      await this.dragToZone(itemRefs.map((r) => this.go(r)!), zoneGo);
      return;
    }
    // parts carried to their places (AssemblyManager calling this handler)
    const asm = this.scene.gos.flatMap((g) => g.comps().filter((c) => c.t === 'AssemblyManager')).find((c) => JSON.stringify(c.OnPartAssembled ?? '').includes(`"go":${hg.id},`));
    if (asm) {
      const tool = this.gos(st.tools)[0];
      if (tool) await this.showTool(tool);
      await this.assemble(asm);
      for (const g of this.gos(h.objectsToEnable)) g.setActive(true);
      if (tool) await this.hideTool(tool);
      return;
    }
    const tool = this.gos(st.tools)[0];
    switch (t) {
      case 'ClickItemStepHandler': {
        const gs = this.gos(h.itemsToClick);
        if (!gs.length) break;
        await this.tapItems(gs, false);
        if (h.ChangeImage) {
          this.go(h._imgOff as Ref)?.setActive(false);
          this.go(h._imgOn as Ref)?.setActive(true);
        }
        this.go(h._gameObjectOff as Ref)?.setActive(false);
        return;
      }
      case 'MudPiecesStepHandler': {
        const mc = this.comp(h.mudPiecesController as Ref) ?? h;
        const pieces = this.gos(mc.mudPieces).filter((g) => g.activeInHierarchy);
        if (pieces.length) {
          await this.knockPieces(pieces, tool);
          return;
        }
        const screws = refs(mc.screwTargets).map((r) => ({ g: this.go(r)!, c: this.comp(r)! })).filter((x) => x.g && x.c);
        if (!screws.length) break;
        await this.screws(screws, tool);
        return;
      }
      case 'MouseStepHandler': {
        const mice = refs(h.mice).map((r) => ({ g: this.go(r)!, c: this.comp(r)! })).filter((x) => x.g && x.c);
        if (!mice.length) break;
        await this.mice(mice, tool);
        return;
      }
      case 'SawWoodStepHandler': {
        const zone = this.go(h.sawZone as Ref);
        if (!zone || !tool) break;
        await this.saw(h, zone, tool);
        return;
      }
      case 'SmashGlassStepHandler': {
        const zones = ((h.zones as { zoneCollider: Ref; smashActions: { objectsToHide: Ref[]; particleSpawnPoint: Ref; toolPosition: Ref }[] }[]) ?? []).filter((z) => z && this.go(z.zoneCollider));
        if (!zones.length) break;
        await this.smash(h, zones, this.go(h.mainTool as Ref) ?? tool);
        return;
      }
      case 'HydraulicJackStepHandler': {
        if (!this.go(h.liftingArmTransform as Ref) && !this.go(h.targetObjectTransform as Ref)) break;
        await this.jack(h, tool);
        return;
      }
      case 'EngineStartStepHandler': {
        await this.engine(h);
        return;
      }
      case 'MatchStrikeStepHandler': {
        if (!this.go(h.match as Ref)) break;
        await this.matchStrike(h);
        return;
      }
      case 'PatchPlacementStepHandler':
      case 'SequentialPatchStepHandler': {
        const binds = ((h.patchBindings as { patchItem: Ref; targetZone: Ref; placeholder?: Ref; revealOnPlaced?: Ref }[]) ?? []).filter((b) => b && this.go(b.patchItem) && this.go(b.targetZone));
        if (!binds.length) break;
        await this.placePatches(binds, t === 'SequentialPatchStepHandler', tool);
        for (const g of this.gos(h.showOnAllPlaced)) g.setActive(true);
        for (const g of this.gos(h.hideOnAllPlaced)) g.setActive(false);
        return;
      }
      case 'SequencedDragToTargetStepHandler': {
        const groups = ((h.groups as { items: Ref[] }[]) ?? []).filter(Boolean);
        for (const gr of groups) {
          const items = gr.items.map((r) => this.go(r)).filter((g): g is GO => !!g);
          const zoneRef = (this.comp(gr.items[0])?.targetDropZone as Ref | null) ?? (h.dropZone as Ref | null);
          await this.dragToZone(items, this.go(zoneRef) ?? undefined, !!zoneRef);
        }
        return;
      }
      case 'PeelOffStepHandler': {
        const its = ((h.items as { peelRoot: Ref; objectToEnable?: Ref }[]) ?? []).filter((x) => x && this.go(x.peelRoot));
        if (!its.length) break;
        await this.peelOff(h, its);
        return;
      }
      case 'CabinetServiceStepHandler': {
        const acts = ((h.actions as CabinetAction[]) ?? []).filter((a) => a && this.go(a.item));
        if (!acts.length) break;
        await this.cabinet(h, acts);
        return;
      }
      case 'DragUpRevealStepHandler': {
        const its = ((h.items as { dragRoot: Ref; dragCollider?: Ref; objectToDisable?: Ref; objectToEnable?: Ref }[]) ?? []).filter((x) => x && this.go(x.dragRoot));
        // the part (and the view it sits in) on screen: the original turns it on from an animation
        for (const x of its)
          for (const r of [x.dragRoot, x.dragCollider]) for (let a = this.go(r); a && a.parent; a = a.parent) if (!a.selfActive) a.setActive(true);
        if (!its.length) break;
        await this.pullItems(its, Math.max(0.35, num(h.maxMoveDistance, 0.6) * num(h.reachThreshold, 0.9)));
        return;
      }
      case 'TapSwapStepHandler': {
        const from = this.go(h.from as Ref);
        const to = this.go(h.to as Ref);
        if (!from || !to) break;
        await this.tapSwap(from, to, h);
        return;
      }
      case 'WaterLevelStepHandler': {
        const water = this.go(h.water as Ref);
        if (!water?.sprite) break;
        await this.waterLevel(h, water, tool);
        return;
      }
      case 'DrainWaterStepHandler': {
        const trig = this.go(h.clickTrigger as Ref);
        if (!trig) break;
        await this.tapItems([trig], false);
        const water = this.go(h.waterTexture as Ref);
        play('Water_Nozzle_Spray_1_Loop', { volume: 0.5 }).stop(num(h.drainDuration, 1));
        if (water) {
          const base = water.view.alpha;
          await this.tween(num(h.drainDuration, 1), (k) => (water.view.alpha = base * (1 - k)));
          water.setActive(false);
        }
        return;
      }
    }
    this.qa.fallback.add(`${st.stepNote || st.stepName}: ${t}`);
    await this.tapStep(st, t);
  }

  /** The draggable a finger on it would pick up first (the topmost of the ones still to do): the
   * hand points the way for that one, not for one hidden under it. */
  private topItem(): GO | undefined {
    return [...this.items].filter((i) => i.go.activeInHierarchy).sort((a, b) => b.go.sortKey - a.go.sortKey)[0]?.go;
  }

  /** The original DragToTargetItem settings of a draggable (on it, or naming it as its dragRoot). */
  private dragItemOf(g: GO): CompData | undefined {
    return g.comps().find((c) => c.t === 'DragToTargetItem') ?? this.scene.gos.flatMap((o) => o.comps()).find((c) => c.t === 'DragToTargetItem' && (c.dragRoot as Ref | undefined)?.go === g.id);
  }

  private async dragToZone(items: GO[], zone: GO | undefined, fixedZone = false): Promise<void> {
    // (a bin that comes for the step slides in; a tray / slots of the scene stay put)
    const slides = !!zone && !fixedZone && this.stepTools.has(zone.id);
    if (zone && slides) await this.showTool(zone);
    const zc = zone ? this.toolComp(zone) : undefined;
    // slots named after the parts (SlotZone_wrench for Tool_wrench): each part to its own
    const zm = zone && /^(.+_)([^_]+)$/.exec(zone.name);
    const named = (g: GO): GO | undefined => {
      if (!zm) return undefined;
      const suf = /_([^_]+)$/.exec(g.name)?.[1];
      return suf ? this.scene.gos.find((o) => o.name === zm[1] + suf && o.comp('DragToTargetDropZone')) : undefined;
    };
    const ownZone = (g: GO): GO | undefined => named(g) ?? this.go(this.dragItemOf(g)?.targetDropZone as Ref | null | undefined);
    const snaps = zc ? this.gos(zc.snapPoints) : [];
    const area = (zc?.collider2D ? this.go(zc.collider2D as Ref) : undefined) ?? zone;
    const live = items.map((g) => this.go(this.dragItemOf(g)?.dragRoot as Ref) ?? g).filter((g) => g.activeInHierarchy);
    let left = live.length;
    const total = left;
    if (!total) return;
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    let n = 0;
    const gone = new Set<GO>();
    const taken = new Map<GO, number>();
    // an item with a place of its own (targetDropZone) goes there, not into the step's bin
    const ownArea = (g: GO): GO | undefined => {
      const zg = ownZone(g);
      const zc2 = zg?.comp('DragToTargetDropZone');
      return (zc2?.collider2D ? this.go(zc2.collider2D as Ref) : undefined) ?? zg;
    };
    const count = () => {
      this.stepProgress = 1 - --left / total;
      if (left <= 0) done();
    };
    const landed = (c: CompData | undefined) => {
      for (const g of this.gos(c?._listObjectOnLanded)) g.setActive(true);
      for (const g of this.gos(c?._listObjectOffOnLanded)) g.setActive(false);
      for (const g of this.gos(c?._listObjectOnEnd)) g.setActive(true);
    };
    // into the bin / onto its place: the original's delivery (time, hop, shrink, pose, hide)
    const deliver = (g: GO) => {
      if (gone.has(g)) return;
      gone.add(g);
      const c = this.dragItemOf(g);
      const oz = ownZone(g);
      const ownRef = oz ? ({ go: oz.id } as Ref) : null;
      const ownSnaps = oz ? this.gos(oz.comp('DragToTargetDropZone')?.snapPoints) : [];
      // (each part to the next free spot of its place: six tools, six spots on the tray)
      const used = oz ? (taken.get(oz) ?? 0) : 0;
      if (oz) taken.set(oz, used + 1);
      const snap = ownRef ? ownSnaps[used % Math.max(1, ownSnaps.length)] : snaps[n++ % Math.max(1, snaps.length)];
      const dest = ownRef ? snap ?? ownArea(g) : snap ?? area;
      // (the item's drawing lands on the spot, wherever its root's origin is)
      const off = new Point(g.worldPos().x - this.centre(g).x, g.worldPos().y - this.centre(g).y);
      const to0 = c?.snapToDropZone === 0 || !dest ? g.worldPos() : ownRef && !snap ? this.aim(dest) : dest.worldPos();
      const to = c?.snapToDropZone === 0 || !dest ? to0 : new Point(to0.x + off.x, to0.y + off.y);
      const p0 = g.worldPos();
      const s0 = [g.view.scale.x, g.view.scale.y];
      const r0 = g.view.rotation;
      const r1 = c?.matchSnapPointPose && snap ? snap.view.rotation : r0;
      const hop = c?.useJumpOnDrop ? num(c.jumpPowerOnDrop, 3) * 0.25 : 0.3;
      const shrink = c?.scaleDownOnDrop ? 1 - num(c.scaleDownAmount, 0.2) : 1;
      this.items = this.items.filter((x) => x.go !== g);
      // (the bin's own sound, or the part's drop sound in the data)
      play(this.snd(this.refClip(c?.dropSound) ?? this.clipOf(ownRef ? this.go(ownRef) : zone), 'Item_Drop'), { volume: 0.8 });
      void this.tween(Math.max(0.2, num(c?.deliverDuration, 0.45)), (k) => {
        g.setWorldPos(p0.x + (to.x - p0.x) * k, p0.y + (to.y - p0.y) * k + Math.sin(k * Math.PI) * hop);
        g.view.scale.set(s0[0] * (1 + (shrink - 1) * k), s0[1] * (1 + (shrink - 1) * k));
        g.view.rotation = r0 + (r1 - r0) * k;
      }).then(() => {
        if (!c || c.disableAfterDelivery || c.deactiveWhenDelivered) g.setActive(false);
        landed(c);
        count();
      });
    };
    // pulled away far enough (throwAwayOnDrag): it flies off the way it was pulled and is gone
    const throwAway = (g: GO, dir: Point) => {
      if (gone.has(g)) return;
      gone.add(g);
      const c = this.dragItemOf(g);
      this.items = this.items.filter((x) => x.go !== g);
      play('Take_Item_1', { volume: 0.8 });
      const p0 = g.worldPos();
      const r0 = g.view.rotation;
      const fall = !!c?.throwFallOffScreen;
      const far = this.cam.size * 2.2;
      void this.tween(fall ? 0.7 : 0.45, (k) => {
        const dx = dir.x * far * 0.6 * k;
        const dy = fall ? dir.y * 1.5 * k + 0.8 * Math.sin(k * Math.PI * 0.5) - far * k * k : dir.y * far * 0.6 * k;
        g.setWorldPos(p0.x + dx, p0.y + dy);
        g.view.rotation = r0 + (dir.x >= 0 ? -1 : 1) * k * 1.4;
        g.view.alpha = 1 - k * k;
      }).then(() => {
        g.setActive(false);
        g.view.alpha = 1;
        landed(c);
        count();
      });
    };
    // the outline each part goes into (Shape_wrench for Tool_wrench), drawn while the step waits
    if (zm)
      for (const g of live) {
        const suf = /_([^_]+)$/.exec(g.name)?.[1];
        const shape = suf ? this.scene.gos.find((o) => o.name === 'Shape_' + suf) : undefined;
        if (shape) for (const x of [shape, ...this.sprites(shape)]) if (x.sprite) x.sprite.renderable = true;
      }
    for (const g of live) {
      const c = this.dragItemOf(g);
      const throws = !!c?.throwAwayOnDrag;
      const reach = num(c?.throwAwayDragDistance, -1) > 0 ? num(c?.throwAwayDragDistance) : Math.max(0.6, num(c?._distanceDrop, 1));
      const onRelease = !!c?.throwOnReleaseOnly;
      const start = g.worldPos();
      let lastDir = new Point(0, 1);
      this.items.push({
        go: g,
        pull: c?.requirePullOut ? Math.max(0.4, num(c.pullOutDistance, 1)) : undefined,
        pullScale: c?.requirePullOut ? [num(c.pullScaleX, 0.85), num(c.pullScaleY, 1.2)] : undefined,
        onMove: throws
          ? (x, moved, dir) => {
              lastDir = dir;
              if (onRelease || moved < reach) return false;
              throwAway(x, dir);
              return true;
            }
          : undefined,
        onDrop: (x) => {
          if (throws && Math.hypot(x.worldPos().x - start.x, x.worldPos().y - start.y) >= reach) {
            throwAway(x, lastDir);
            return true;
          }
          const at = this.centre(x);
          const own = ownArea(x);
          if ((own && this.inside(own, at, 0.6)) || (!own && ((area && this.inside(area, at, 0.6)) || (zone && this.inside(zone, at, 0.2))))) {
            deliver(x);
            return true;
          }
          return false;
        },
      });
    }
    this.hintGoal = () => {
      const it = this.topItem();
      if (!it) return null;
      const c = this.dragItemOf(it);
      const own = ownArea(it);
      if (c?.throwAwayOnDrag || (!area && !own)) {
        const p = this.centre(it);
        return [p, new Point(p.x + (p.x >= this.cam.x ? 1.5 : -1.5), p.y + 1)];
      }
      return [this.centre(it), this.aim(own ?? area!)];
    };
    this.auto = () => [...this.items].forEach((x) => (this.dragItemOf(x.go)?.throwAwayOnDrag ? throwAway(x.go, new Point(0, 1)) : deliver(x.go)));
    await finished;
    this.hintGoal = null;
    this.auto = null;
    await this.sleep(0.3);
    if (zone && slides) await this.hideTool(zone);
  }

  /** Mud / leaves / roaches: the tool (or the finger) knocks each piece off; it hops and falls. */
  private async knockPieces(pieces: GO[], tool: GO | undefined): Promise<void> {
    let left = pieces.length;
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    const hit = new Set<GO>();
    // where a piece really is: its collider (leaves are full-frame pictures placed at the origin)
    const spot = (g: GO) => (g.colliders.some((c) => c.enabled) ? this.aim(g) : g.worldPos());
    const knock = (g: GO) => {
      if (hit.has(g)) return;
      hit.add(g);
      this.look.spent.add(g);
      const p0 = g.worldPos();
      const at = spot(g);
      const leaf = g.comp('LeafPiece');
      if (leaf) {
        // blown away: along the piece's direction, turning and fading out
        const d = (leaf.customDirection as { x: number; y: number } | undefined) ?? { x: num(leaf.flyDistanceX, 3), y: num(leaf.flyDistanceY, 5) };
        const sx = leaf.randomDirection ? (Math.random() < 0.5 ? -1 : 1) : 1;
        const dur = num(leaf.flyDuration, 1.5) * (0.8 + Math.random() * 0.4);
        const spin = (Math.random() - 0.5) * 4;
        const k0 = this.cam.size / 6.5;
        if (Math.random() < 0.5) play('Pick_Items', { volume: 0.35 });
        void this.tween(dur, (k) => {
          const e = 1 - (1 - k) * (1 - k);
          g.setWorldPos(p0.x + d.x * sx * e * k0 + Math.sin(k * 9) * 0.15, p0.y + d.y * e * k0 * 0.6);
          g.view.rotation = spin * k;
          g.view.alpha = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
        }).then(() => g.setActive(false));
      } else {
        play('Pick_Items', { volume: 0.6 });
        this.fx.burst('dust', at.x, at.y, 6, 0.4);
        const dir = Math.random() < 0.5 ? -1 : 1;
        void this.tween(0.65, (k) => {
          g.setWorldPos(p0.x + dir * 0.6 * k, p0.y + Math.sin(Math.min(1, k * 2) * Math.PI) * 0.4 - (k > 0.5 ? (k - 0.5) * 2 * 3 : 0));
          g.view.rotation = dir * k * 1.2;
          g.view.alpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        }).then(() => g.setActive(false));
      }
      this.stepProgress = 1 - --left / pieces.length;
      if (left <= Math.floor(pieces.length * (1 - ENOUGH)) && left > 0) for (const x of pieces) knock(x);
      if (left <= 0) done();
    };
    if (tool) {
      const tc = this.toolComp(tool);
      const tipGo = this.go(tc?.collisionPoint as Ref);
      this.tip = () => (tipGo ?? tool).worldPos();
      await this.showTool(tool);
      this.tool = tool;
      // the tool works with its whole contact area (a blower's air, a scraper's blade)
      const area = tipGo && tipGo.colliders.some((c) => c.enabled) ? tipGo : null;
      this.onScrub = (p) => {
        let any = false;
        for (const g of pieces)
          if (!hit.has(g) && (this.inside(g, p, 0.3) || (area && this.inside(area, spot(g), 0.1)) || Math.hypot(spot(g).x - p.x, spot(g).y - p.y) < 0.45)) {
            knock(g);
            any = true;
          }
        // (a tool with a sound of its own runs it while it works: the blower's air)
        const own = this.clipOf(tool);
        if (own && (any || pieces.some((g) => !hit.has(g) && area && this.inside(area, spot(g), 1.2)))) {
          this.scrubAt = this.time;
          if (!this.scrubVoice) this.scrubVoice = play(this.snd(own, 'Rubbing'), { loop: true, volume: 0.6 });
        } else if (any) this.scrubAt = this.time;
        return true;
      };
    }
    for (const g of pieces) this.taps.push({ at: () => spot(g), r: 0.6, fn: () => knock(g), go: g });
    this.hintGoal = () => {
      // the nearest piece still there
      const from = tool ? this.tip() : null;
      const left = pieces.filter((x) => !hit.has(x));
      const g = from ? left.sort((a, b) => Math.hypot(spot(a).x - from.x, spot(a).y - from.y) - Math.hypot(spot(b).x - from.x, spot(b).y - from.y))[0] : left[0];
      return g ? (tool ? [this.tip(), spot(g)] : [spot(g), null]) : null;
    };
    this.auto = () => pieces.forEach(knock);
    await finished;
    this.onScrub = null;
    this.taps = [];
    this.hintGoal = null;
    this.auto = null;
    this.tool = null;
    if (tool) await this.hideTool(tool);
  }

  /** New parts carried onto their places (one after another for a sequential step). */
  private async placePatches(binds: { patchItem: Ref; targetZone: Ref; placeholder?: Ref; revealOnPlaced?: Ref }[], oneByOne: boolean, tray?: GO): Promise<void> {
    // the new parts come in on the step's tray (they are its children), and leave it when placed
    const onTray = tray && binds.some((b) => { for (let a = this.go(b.patchItem) ?? null; a; a = a.parent) if (a === tray) return true; return false; });
    if (onTray && tray) await this.showTool(tray);
    for (let i = 0; i < binds.length; i += oneByOne ? 1 : binds.length) {
      const group = oneByOne ? [binds[i]] : binds;
      let left = group.length;
      let done!: () => void;
      const finished = new Promise<void>((res) => (done = res));
      const place = (b: (typeof group)[number], g: GO) => {
        const z = this.go(b.targetZone)!;
        this.items = this.items.filter((x) => x.go !== g);
        const p0 = g.worldPos();
        // (the part's drawing lands on the zone, wherever its root's origin is)
        // (a part with a collider: its collider on the zone's, as the original lines them up)
        const c0 = g.colliders.some((c) => c.enabled && c.kind !== 'poly') ? this.aim(g) : this.centre(g);
        const aimAt = this.aim(z);
        // a part made the zone's size in the data (the jack, the new glass) takes the zone's place
        // exactly: same position, same scale (as the original snaps it)
        const ds = (x: GO) => { let v = 1; for (let a: GO | null = x; a; a = a.parent) v *= Math.abs((a.data.scale as number[] | undefined)?.[0] ?? 1); return v; };
        const snap = Math.abs(ds(g) / ds(z) - 1) < 0.06;
        const to = snap ? z.worldPos() : new Point(aimAt.x + p0.x - c0.x, aimAt.y + p0.y - c0.y);
        play('Item_Drop', { volume: 0.8 });
        this.reparent(g, z);
        const s0 = { x: g.view.scale.x, y: g.view.scale.y, r: g.view.rotation };
        // (the data's signed scales: a mirrored part on a mirrored zone is not mirrored under it)
        const dsg = (x: GO, i: number) => { let v = 1; for (let a: GO | null = x; a; a = a.parent) v *= (a.data.scale as number[] | undefined)?.[i] ?? 1; return v; };
        const end = { x: Math.sign(dsg(g, 0) / dsg(z, 0)) || 1, y: Math.sign(dsg(g, 1) / dsg(z, 1)) || 1 };
        void this.tween(0.25, (k) => {
          g.setWorldPos(p0.x + (to.x - p0.x) * k, p0.y + (to.y - p0.y) * k);
          if (snap) {
            g.view.scale.set(s0.x + (end.x - s0.x) * k, s0.y + (end.y - s0.y) * k);
            g.view.rotation = s0.r * (1 - k);
          }
        }).then(() => {
          this.fx.burst('sparkle', to.x, to.y, 8, 0.5);
          this.go(b.placeholder)?.setActive(false);
          this.go(b.revealOnPlaced)?.setActive(true);
          this.stepProgress = (i + group.length - --left) / binds.length;
          if (left <= 0) done();
        });
      };
      for (const b of group) {
        const g = this.go(b.patchItem)!;
        g.setActive(true);
        this.go(b.placeholder)?.setActive(true);
        const z = this.go(b.targetZone)!;
        this.items.push({ go: g, onDrop: (x) => (this.inside(z, this.centre(x), 0.8) || Math.hypot(this.centre(x).x - this.aim(z).x, this.centre(x).y - this.aim(z).y) < 1 ? (place(b, x), true) : false) });
      }
      this.hintGoal = () => {
        const it = this.topItem();
        const b = group.find((x) => this.go(x.patchItem) === it);
        if (!it || !b) return null;
        // where the part's drawing ends up when its collider is on the zone's
        const z = this.go(b.targetZone)!;
        const c = this.centre(it);
        const ref = it.colliders.some((k) => k.enabled && k.kind !== 'poly') ? this.aim(it) : c;
        return [c, new Point(this.aim(z).x + c.x - ref.x, this.aim(z).y + c.y - ref.y)];
      };
      this.auto = () => [...this.items].forEach((x) => {
        const b = group.find((y) => this.go(y.patchItem) === x.go);
        if (b) place(b, x.go);
      });
      await finished;
    }
    this.hintGoal = null;
    this.auto = null;
    if (onTray && tray) await this.hideTool(tray);
  }

  /** Lift / pull a part away (a bag, a cover): far enough and it comes off, what was under shows. */
  private async pullItems(its: { dragRoot: Ref; dragCollider?: Ref; objectToDisable?: Ref; objectToEnable?: Ref }[], reach: number): Promise<void> {
    let left = its.length;
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    const take = (x: (typeof its)[number], g: GO) => {
      this.items = this.items.filter((y) => y.go !== g);
      play('Take_Item_1');
      const p0 = g.worldPos();
      void this.tween(0.35, (k) => {
        g.setWorldPos(p0.x, p0.y + k * 2);
        g.view.alpha = 1 - k;
      }).then(() => {
        this.go(x.objectToDisable)?.setActive(false);
        this.go(x.objectToEnable)?.setActive(true);
        g.view.alpha = 1;
        this.stepProgress = 1 - --left / its.length;
        if (left <= 0) done();
      });
    };
    // (a handle with no drawing of its own is pulled by the drawn part it holds)
    const grip = (x: (typeof its)[number]) => {
      const root = this.go(x.dragRoot)!;
      return this.boundsOf(root).w > 0 ? root : this.go(x.dragCollider) ?? root;
    };
    for (const x of its) {
      const g = grip(x);
      const start = g.worldPos();
      this.items.push({ go: g, onDrop: (y) => (Math.hypot(y.worldPos().x - start.x, y.worldPos().y - start.y) >= reach ? (take(x, y), true) : false) });
    }
    this.hintGoal = () => {
      const it = this.topItem();
      const c = it && this.centre(it);
      return c ? [c, new Point(c.x, c.y + 1.5)] : null;
    };
    this.auto = () => [...this.items].forEach((y) => {
      const x = its.find((z) => grip(z) === y.go);
      if (x) take(x, y.go);
    });
    await finished;
    this.hintGoal = null;
    this.auto = null;
  }

  private async assemble(asm: CompData): Promise<void> {
    const parts = ((asm.items as { partTransform: Ref; snapPoint: Ref; targetZone: Ref }[]) ?? []).filter(Boolean);
    let left = parts.length;
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    const place = (g: GO, to: Point) => {
      this.items = this.items.filter((x) => x.go !== g);
      const p0 = g.worldPos();
      play('Item_Drop', { volume: 0.8 });
      void this.tween(0.25, (k) => g.setWorldPos(p0.x + (to.x - p0.x) * k, p0.y + (to.y - p0.y) * k)).then(() => {
        this.fx.burst('sparkle', to.x, to.y, 8, 0.4);
        this.stepProgress = 1 - --left / parts.length;
        if (left <= 0) done();
      });
    };
    for (const pt of parts) {
      const g = this.go(pt.partTransform);
      const snap = this.go(pt.snapPoint);
      if (!g || !snap) {
        left--;
        continue;
      }
      g.setActive(true);
      this.items.push({ go: g, onDrop: (x) => (Math.hypot(x.worldPos().x - snap.worldPos().x, x.worldPos().y - snap.worldPos().y) < 1.2 ? (place(x, snap.worldPos()), true) : false) });
    }
    if (left <= 0) return;
    this.hintGoal = () => {
      const it = this.topItem();
      const pt = parts.find((p) => this.go(p.partTransform) === it);
      const sn = this.go(pt?.snapPoint);
      return it && sn ? [this.centre(it), sn.worldPos()] : null;
    };
    this.auto = () => [...this.items].forEach((x) => {
      const pt = parts.find((p) => this.go(p.partTransform) === x.go);
      const sn = this.go(pt?.snapPoint);
      if (sn) place(x.go, sn.worldPos());
    });
    await finished;
    this.hintGoal = null;
    this.auto = null;
  }

  private async tapItems(gs: GO[], hide = true): Promise<void> {
    let left = gs.length;
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    for (const g of gs)
      this.taps.push({
        at: () => g.worldPos(),
        r: 1,
        go: g,
        fn: () => {
          this.look.spent.add(g);
          play('Pick_Items');
          this.fx.burst('sparkle', g.worldPos().x, g.worldPos().y, 10, 0.5);
          if (hide) void this.tween(0.25, (k) => (g.view.alpha = 1 - k)).then(() => g.setActive(false));
          this.stepProgress = 1 - --left / gs.length;
          if (left <= 0) done();
        },
      });
    this.hintGoal = () => (this.taps[0] ? [this.taps[0].at(), null] : null);
    this.auto = () => [...this.taps].forEach((t) => t.fn());
    await finished;
    this.taps = [];
    this.hintGoal = null;
    this.auto = null;
  }


  // ---- the game's special actions -------------------------------------------------------------------
  /** A tool of the step on screen, driven by the finger (its working tip reported to onScrub). */
  private async useTool(tool: GO): Promise<void> {
    const tc = this.toolComp(tool);
    const tipGo = this.go(tc?.collisionPoint as Ref);
    this.tip = () => (tipGo ?? tool).worldPos();
    await this.showTool(tool);
    this.tool = tool;
  }
  private async dropTool(tool: GO | undefined): Promise<void> {
    this.onScrub = null;
    this.tool = null;
    this.drag = null;
    if (tool) await this.hideTool(tool);
  }
  /** Stickers: pulled far enough (any way) they come off and fly away. */
  private async peelOff(h: CompData, its: { peelRoot: Ref; objectToEnable?: Ref }[]): Promise<void> {
    const { finished, done } = this.wait();
    let left = its.length;
    const reach = Math.max(0.4, num(h.peelDistance, 1.2) * (this.cam.size / 6.5));
    const fly = (x: (typeof its)[number], g: GO, dir: Point) => {
      this.items = this.items.filter((y) => y.go !== g);
      this.look.spent.add(g);
      play(this.snd(this.refClip(h.detachSound), 'Peel'), { volume: 0.7 });
      const p0 = g.worldPos();
      const s0 = [g.view.scale.x, g.view.scale.y];
      const k0 = this.cam.size / 6.5;
      const far = num(h.flyDistance, 4) * k0;
      const rise = num(h.flyRise, 1.5) * k0;
      const end = num(h.flyEndScale, 0.5);
      const spin = (num(h.spinAngle, 220) * Math.PI) / 180 * (dir.x < 0 ? 1 : -1);
      void this.tween(num(h.flyDuration, 0.6) + 0.2, (k) => {
        g.setWorldPos(p0.x + dir.x * far * k, p0.y + dir.y * far * k + Math.sin(k * Math.PI) * rise);
        g.view.rotation = spin * k;
        g.view.scale.set(s0[0] * (1 + (end - 1) * k), s0[1] * (1 + (end - 1) * k));
        if (h.fadeOutWhileFlying) g.view.alpha = 1 - k;
      }).then(() => {
        g.setActive(false);
        this.go(x.objectToEnable)?.setActive(true);
        this.stepProgress = 1 - --left / its.length;
        if (left <= 0) done();
      });
    };
    for (const x of its) {
      const g = this.go(x.peelRoot)!;
      g.setActive(true);
      this.items.push({
        go: g,
        onDrop: () => false,
        onMove: (y, moved, dir) => {
          if (moved < 0.05) play(this.snd(this.refClip(h.peelSound), 'Peel'), { volume: 0.5 });
          if (moved < reach) return false;
          fly(x, y, dir);
          return true;
        },
      });
    }
    this.hintGoal = () => {
      const it = this.topItem();
      return it ? [this.centre(it), new Point(this.centre(it).x + reach, this.centre(it).y + reach * 0.4)] : null;
    };
    this.auto = () => [...this.items].forEach((i) => { const x = its.find((y) => this.go(y.peelRoot) === i.go); if (x) fly(x, i.go, new Point(1, 0.4)); });
    await finished;
    this.clear();
  }

  /** Drawers and liners: dragged along their way, far enough they open / close / come out. */
  private async cabinet(h: CompData, acts: CabinetAction[]): Promise<void> {
    for (const g of this.gos(h.hideOnBegin)) g.setActive(false);
    for (const g of this.gos(h.showOnBegin)) g.setActive(true);
    const setup = this.gos(h.setupItems);
    const at = (h.setupPositions as { x: number; y: number }[] | undefined) ?? [];
    setup.forEach((g, i) => { if (at[i]) { g.view.position.set(at[i].x, at[i].y); } g.setActive(true); });
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i];
      const g = this.go(a.item)!;
      for (const x of this.gos(a.showOnBegin)) x.setActive(true);
      for (let p = g.parent; p; p = p.parent) if (!p.selfActive) p.setActive(true);
      g.setActive(true);
      const grip = this.go(a.grabPoint) ?? g;
      // the way to drag, in world units on screen
      const dl = Math.hypot(a.direction?.x ?? 0, a.direction?.y ?? 1) || 1;
      const dir = new Point((a.direction?.x ?? 0) / dl, (a.direction?.y ?? 1) / dl);
      const dist = Math.max(0.3, num(a.distance, 1.5));
      const { finished, done } = this.wait();
      const start = g.worldPos();
      let made = 0;
      let over = false;
      const finish = async () => {
        if (over) return;
        over = true;
        this.items = this.items.filter((x) => x.go !== g);
        this.drag = null;
        play(this.snd(this.refClip(a.finishSound), 'Item_Drop'), { volume: 0.7 });
        const tgt = this.go(a.target);
        if (a.settleAtTarget && tgt && tgt !== g) {
          const p0 = g.worldPos();
          const q = tgt.worldPos();
          await this.tween(0.2, (k) => g.setWorldPos(p0.x + (q.x - p0.x) * k, p0.y + (q.y - p0.y) * k));
        }
        if (a.hideItem) {
          if (a.peel) await this.tween(0.25, (k) => (g.view.alpha = 1 - k));
          g.setActive(false);
          g.view.alpha = 1;
        }
        for (const x of this.gos(a.showAfter)) x.setActive(true);
        for (const x of this.gos(a.hideAfter)) x.setActive(false);
        this.stepProgress = (i + 1) / acts.length;
        done();
      };
      let lastSnd = -1;
      this.items.push({
        go: g,
        grab: () => grip.worldPos(),
        r: Math.max(0.6, num(a.radius, 0.6) * 1.5) * (this.cam.size / 6.5),
        onDrop: () => !!a.keepPositionOnRelease,
        onMove: (y) => {
          // only along its way, never back past where it started
          const w = y.worldPos();
          const along = Math.max(0, Math.min(dist, (w.x - start.x) * dir.x + (w.y - start.y) * dir.y));
          y.setWorldPos(start.x + dir.x * along, start.y + dir.y * along);
          if (along > made) {
            made = along;
            this.stepProgress = (i + made / dist) / acts.length;
            const n = a.peelSounds?.length ?? 0;
            const step = Math.floor((made / dist) * 4);
            if (step !== lastSnd) {
              lastSnd = step;
              const s = n ? a.peelSounds![step % n] : a.grabSound;
              play(this.snd(s?.audio, 'Peel'), { volume: 0.5 });
            }
          }
          if (along >= dist * 0.92) {
            void finish();
            return true;
          }
          return false;
        },
      });
      this.hintGoal = () => (over ? null : [grip.worldPos(), new Point(grip.worldPos().x + dir.x * (dist - made), grip.worldPos().y + dir.y * (dist - made))]);
      this.auto = () => void finish();
      await finished;
    }
    this.clear();
  }

  private wait(): { finished: Promise<void>; done: () => void } {
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    return { finished, done };
  }
  private clear(): void {
    this.hintGoal = null;
    this.auto = null;
    this.taps = [];
    this.marked = [];
  }
  /** Rotate a GameObject to Unity degrees (z) from where it is. */
  private turnTo(g: GO, deg: number, s: number): Promise<void> {
    const r0 = g.view.rotation;
    const r1 = (deg * Math.PI) / 180;
    return this.tween(s, (k) => (g.view.rotation = r0 + (r1 - r0) * k));
  }

  /** Screws: the screwdriver's tip on a screw, turned (rubbed) long enough: out it pops / in it goes. */
  private async screws(list: { g: GO; c: CompData }[], tool: GO | undefined): Promise<void> {
    const { finished, done } = this.wait();
    const need = 2.2;
    const work = new Map<GO, number>();
    let left = list.length;
    const finish = (x: { g: GO; c: CompData }) => {
      if (work.get(x.g) === -1) return;
      work.set(x.g, -1);
      this.look.spent.add(x.g);
      const target = this.go(x.c.targetInsertPosition as Ref);
      const p0 = x.g.worldPos();
      play('Pick_Items', { volume: 0.7 });
      if (target) {
        const to = target.worldPos();
        void this.tween(0.4, (k) => {
          x.g.setWorldPos(p0.x + (to.x - p0.x) * k, p0.y + (to.y - p0.y) * k);
          x.g.view.rotation += 0.4;
        }).then(() => {
          this.go(x.c.idleGraphic as Ref)?.setActive(false);
          this.go(x.c.activeGraphic as Ref)?.setActive(true);
          this.fx.burst('sparkle', to.x, to.y, 8, 0.3);
        });
      } else {
        const h = num(x.c.popOutHeight, 2) * 0.5;
        void this.tween(num(x.c.popOutDuration, 0.5) + 0.2, (k) => {
          x.g.setWorldPos(p0.x + k * 0.5, p0.y + Math.sin(Math.min(1, k * 1.6) * Math.PI) * h - (k > 0.6 ? (k - 0.6) * 4 : 0));
          x.g.view.rotation += 0.3;
          x.g.view.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        }).then(() => x.g.setActive(false));
        this.fx.burst('spark', p0.x, p0.y, 8, 0.3);
      }
      this.stepProgress = 1 - --left / list.length;
      if (left <= 0) void this.sleep(0.5).then(done);
    };
    for (const x of list) {
      x.g.setActive(true);
      work.set(x.g, 0);
    }
    this.marked = list.map((x) => x.g);
    if (tool) {
      await this.useTool(tool);
      this.onScrub = (p, from) => {
        const d = from ? Math.hypot(p.x - from.x, p.y - from.y) : 0;
        for (const x of list) {
          const w = work.get(x.g)!;
          if (w < 0) continue;
          const at = this.go(x.c.targetInsertPosition as Ref) ?? x.g;
          if (!this.inside(x.g, p, 0.35) && Math.hypot(p.x - at.worldPos().x, p.y - at.worldPos().y) > 0.5) continue;
          work.set(x.g, w + d);
          x.g.view.rotation += d * 2;
          this.scrubAt = this.time;
          if (!this.scrubVoice) this.scrubVoice = play(this.snd(this.clipOf(tool), 'Rubbing'), { loop: true, volume: 0.6 });
          if (w + d >= need) finish(x);
        }
        return true;
      };
    } else for (const x of list) this.taps.push({ at: () => x.g.worldPos(), r: 0.7, fn: () => finish(x), go: x.g });
    this.hintGoal = () => {
      const x = list.find((y) => work.get(y.g)! >= 0);
      return x ? [tool ? this.tip() : x.g.worldPos(), tool ? x.g.worldPos() : null] : null;
    };
    this.auto = () => list.forEach(finish);
    await finished;
    this.clear();
    await this.dropTool(tool);
  }

  /** Mice run along their paths; catch each one (tap it, or hit it with the step's tool). */
  private async mice(list: { g: GO; c: CompData }[], tool: GO | undefined): Promise<void> {
    const { finished, done } = this.wait();
    let left = list.length;
    const dead = new Set<GO>();
    for (const m of list) {
      m.g.setActive(true);
      const path = this.go(m.c.pathParent as Ref)?.children.map((w) => w.worldPos()) ?? [];
      if (path.length < 2) continue;
      let i = 0;
      let pause = 0;
      const speed = Math.max(0.3, num(m.c.speed, 0.5)) * 1.6;
      this.every((dt) => {
        if (dead.has(m.g) || !m.g.activeInHierarchy) return true;
        if ((pause -= dt) > 0) return false;
        const to = path[(i + 1) % path.length];
        const p = m.g.worldPos();
        const dx = to.x - p.x;
        const dy = to.y - p.y;
        const L = Math.hypot(dx, dy);
        if (L < 0.05) {
          i = (i + 1) % path.length;
          pause = num(m.c.waitTimeAtWaypoint, 0.5);
          return false;
        }
        const st = Math.min(L, speed * dt);
        m.g.setWorldPos(p.x + (dx / L) * st, p.y + (dy / L) * st);
        const right = dx > 0 !== !!m.c.facesRightByDefault;
        m.g.view.scale.x = Math.abs(m.g.view.scale.x) * (right ? -1 : 1);
        return false;
      });
    }
    const kill = (m: { g: GO; c: CompData }) => {
      if (dead.has(m.g)) return;
      dead.add(m.g);
      this.look.spent.add(m.g);
      play('Slapping', { volume: 0.8 });
      const p0 = m.g.worldPos();
      this.fx.burst('dust', p0.x, p0.y, 8, 0.4);
      const hj = num(m.c.deathJumpHeight, 0.5);
      void this.tween(num(m.c.deathJumpDuration, 0.4) + 0.4, (k) => {
        m.g.setWorldPos(p0.x, p0.y + Math.sin(Math.min(1, k * 1.5) * Math.PI) * hj - (k > 0.66 ? (k - 0.66) * 3 : 0));
        m.g.view.scale.y = Math.abs(m.g.view.scale.y) * (k > 0.3 ? -1 : 1);
        m.g.view.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      }).then(() => m.g.setActive(false));
      this.stepProgress = 1 - --left / list.length;
      if (left <= 0) void this.sleep(0.6).then(done);
    };
    if (tool) {
      await this.useTool(tool);
      this.onScrub = (p) => {
        for (const m of list) if (!dead.has(m.g) && this.inside(m.g, p, 0.3)) kill(m);
        return true;
      };
    }
    for (const m of list) this.taps.push({ at: () => m.g.worldPos(), r: 0.8, fn: () => kill(m), go: m.g });
    this.hintGoal = () => {
      const m = list.find((x) => !dead.has(x.g));
      return m ? [m.g.worldPos(), null] : null;
    };
    this.auto = () => list.forEach(kill);
    await finished;
    this.clear();
    await this.dropTool(tool);
  }

  /** Another camera view of the object (new living room levels): the camera moves in on the old
   * view as it fades, the new one fades in close up and the camera settles back. */
  private async switchView(to: GO): Promise<void> {
    const from = this.curView;
    this.curView = to;
    if (!from) {
      to.setActive(true);
      return;
    }
    const s = this.scene;
    const s0 = this.cam.size;
    play('Swoosh', { volume: 0.5 });
    await this.tween(0.3, (k) => {
      s.camSize = this.cam.size = s0 * (1 - 0.2 * k * k);
      from.view.alpha = 1 - 0.3 * k;
    });
    to.setActive(true);
    to.view.alpha = 0;
    await this.tween(0.22, (k) => {
      from.view.alpha = 0.7 * (1 - k);
      to.view.alpha = k;
    });
    from.setActive(false);
    from.view.alpha = 1;
    to.view.alpha = 1;
    this.cam.size = s0;
    await this.sleep(0.3);
  }

  /** Tap to open a door / lid: the closed picture gives way to the open one with a small jolt and a puff. */
  private async tapSwap(from: GO, to: GO, h: CompData): Promise<void> {
    const { finished, done } = this.wait();
    from.setActive(true);
    const b = this.boundsOf(from);
    const at = () => new Point(b.x + b.w / 2, b.y + b.h / 2);
    this.taps.push({ at, r: Math.max(1.2, Math.min(b.w, b.h) * 0.45), fn: () => done(), go: from });
    this.hintGoal = () => [at(), null];
    this.auto = () => done();
    await finished;
    this.clear();
    play(typeof h.sound === 'string' ? h.sound : 'Wood_Door', { volume: 0.8 });
    const sx = from.view.scale.x;
    await this.tween(0.12, (k) => (from.view.scale.x = sx * (1 - 0.05 * k)));
    to.setActive(true);
    to.view.alpha = 0;
    const c = at();
    this.fx.burst(h.puff === 'smoke' ? 'smoke' : 'dust', c.x, c.y, 12, Math.min(b.w, b.h) * 0.3);
    await this.tween(0.28, (k) => {
      to.view.alpha = k;
      from.view.alpha = 1 - k;
      from.view.scale.x = sx * (0.95 + 0.05 * k);
    });
    from.setActive(false);
    from.view.alpha = 1;
    from.view.scale.x = sx;
    this.stepProgress = 1;
  }

  /** Water going down (a siphon held in the tank) or rising (the hose held over it): the water
   * picture shown below a level line that moves between range[0] and range[1] (shares of the
   * picture's height from its top). Without a tool a tap starts it. */
  private async waterLevel(h: CompData, water: GO, tool: GO | undefined): Promise<void> {
    const { finished, done } = this.wait();
    const up = h.dir === 'up';
    const [top, bot] = (h.range as number[] | undefined) ?? [0, 1];
    const dur = Math.max(0.5, num(h.duration, 2.5));
    const sp = water.sprite!;
    const tex = sp.texture;
    const ax = sp.anchor.x;
    const ay = sp.anchor.y;
    const fr = tex.frame;
    water.setActive(true);
    this.cutting.add(water);
    let k = 0;
    let shown = -1;
    const level = () => (up ? bot - (bot - top) * k : top + (bot - top) * k);
    // the water picture cut at the level line (its top rows left out, the rest kept in place)
    const draw = () => {
      const cut = Math.round(fr.height * level());
      if (cut === shown) return;
      shown = cut;
      if (cut >= fr.height) {
        sp.visible = false;
        return;
      }
      sp.visible = true;
      sp.texture = new Texture({ source: tex.source, frame: new Rectangle(fr.x, fr.y + cut, fr.width, fr.height - cut) });
      sp.anchor.set(ax, (ay * fr.height - cut) / (fr.height - cut));
    };
    draw();
    const b = this.boundsOf(water);
    const yAt = (f: number) => b.y + b.h - b.h * f;
    const mid = () => new Point(b.x + b.w / 2, yAt((top + bot) / 2));
    const sound = up ? 'Water_Pouring' : 'Water_Drainage_Loop';
    let last = this.time;
    const advance = (dt: number) => {
      k = Math.min(1, k + dt / dur);
      this.stepProgress = k;
      draw();
      this.scrubAt = this.time;
      if (!this.scrubVoice) this.scrubVoice = play(sound, { loop: true, volume: 0.6 });
      if (Math.random() < dt * 14) this.fx.burst('bubble', b.x + b.w * (0.15 + Math.random() * 0.7), yAt(level()) - Math.random() * 0.8, 1, 0.1);
      if (k >= 1) done();
    };
    if (tool) {
      await this.useTool(tool);
      this.onScrub = () => true;
      this.every((dt) => {
        if (k >= 1) return true;
        const p = this.tip();
        const over = this.drag?.kind === 'tool' && p.x > b.x && p.x < b.x + b.w && p.y > yAt(bot) - 0.4 && p.y < yAt(top) + (up ? 4 : 0.6);
        if (over) advance(Math.min(0.05, this.time - last));
        last = this.time;
        return false;
      });
      this.hintGoal = () => [this.tip(), mid()];
    } else {
      this.taps.push({ at: mid, r: Math.max(1, b.w * 0.4), fn: () => {
        this.taps = [];
        this.every((dt) => (advance(dt), k >= 1));
      }, go: water });
      this.hintGoal = () => (this.taps[0] ? [mid(), null] : null);
    }
    this.auto = () => advance(dur);
    await finished;
    this.clear();
    play(up ? 'Water_Tap_End' : 'Water_Drainage_End', { volume: 0.6 });
    sp.texture = tex;
    sp.anchor.set(ax, ay);
    sp.visible = true;
    this.cutting.delete(water);
    if (!up) water.setActive(false);
    await this.dropTool(tool);
  }

  /** The Nr* look-only motions, every frame (on the picture only: dragging and colliders untouched). */
  private ambient(dt: number): void {
    for (const a of this.amb) {
      const { g, c } = a;
      const sp = g.sprite;
      if (!sp) continue;
      if (c.t === 'NrDrip') {
        if (this.drag?.kind === 'item' && this.drag.go === g && (a.acc += dt * 7) >= 1) {
          a.acc = 0;
          const p = g.worldPos();
          this.fx.burst('drop', p.x + (Math.random() - 0.5) * 0.4, p.y - 0.3, 1, 0.1);
        }
        continue;
      }
      if (!g.activeInHierarchy) continue;
      a.t += dt;
      const b = (a.base ??= { x: sp.x, y: sp.y, r: sp.rotation, sx: sp.scale.x });
      const v = num(c.speed, 1);
      if (c.t === 'NrSwim') {
        const r = num(c.range, 0.5);
        const ph = a.t * v;
        sp.x = b.x + Math.sin(ph) * r;
        sp.y = b.y + Math.sin(ph * 2.3) * r * 0.12;
        const ahead = Math.cos(ph) > 0 === !!c.facesRight;
        sp.scale.x = Math.abs(b.sx) * (ahead ? Math.sign(b.sx) || 1 : -(Math.sign(b.sx) || 1));
      } else if (c.t === 'NrSway') sp.rotation = b.r + Math.sin(a.t * v) * ((num(c.deg, 4) * Math.PI) / 180);
      else if (c.t === 'NrBob') {
        sp.y = b.y + Math.sin(a.t * v) * num(c.amp, 0.06);
        sp.rotation = b.r + Math.sin(a.t * v * 0.7) * 0.05;
      } else if (c.t === 'NrBubbles' && sp.visible && !this.cutting.has(g)) {
        // (not while its level moves: the bubbles there follow the level line)
        a.acc += dt * num(c.rate, 3);
        if (a.acc < 1) continue;
        a.acc = 0;
        const bb = this.boundsOf(g);
        const ar = (c.area as number[] | undefined) ?? [0.1, 0.1, 0.9, 0.9];
        const x = bb.x + bb.w * (ar[0] + Math.random() * (ar[2] - ar[0]));
        const y = bb.y + bb.h - bb.h * (ar[3] - Math.random() * 0.2 * (ar[3] - ar[1]));
        this.fx.burst('bubble', x, y, 1, 0.05);
      }
    }
  }

  /** A saw worked back and forth over the cut (time while moving inside the zone): the piece drops. */
  private async saw(h: CompData, zone: GO, tool: GO): Promise<void> {
    const { finished, done } = this.wait();
    const need = Math.max(0.8, num(h.requiredSawTime, 1.5));
    const wood = this.go(h.woodPiece as Ref);
    const spawn = this.go(h.particleSpawnPoint as Ref) ?? zone;
    let t = 0;
    let last = this.time;
    let ended = false;
    const fell = () => {
      if (ended) return;
      ended = true;
      this.stepProgress = 1;
      play('Hammer_Wood', { volume: 0.8 });
      if (wood) {
        const p0 = wood.worldPos();
        const r0 = wood.view.rotation;
        const r1 = r0 + ((num(h.targetAngleZ, 30) + num(h.fallExtraAngleZ, 25)) * Math.PI) / 180;
        void this.tween(0.7, (k) => {
          wood.setWorldPos(p0.x, p0.y + num(h.fallOffsetY, -0.4) * k * 3 - k * k * 2);
          wood.view.rotation = r0 + (r1 - r0) * k;
          wood.view.alpha = 1 - k * k;
        }).then(() => wood.setActive(false));
      }
      void this.sleep(0.8).then(done);
    };
    await this.useTool(tool);
    this.onScrub = (p, from) => {
      const dt = Math.min(0.1, this.time - last);
      last = this.time;
      const d = from ? Math.hypot(p.x - from.x, p.y - from.y) : 0;
      if (d < 0.01 || !this.inside(zone, p, 0.35)) return false;
      // (time spent sawing, and how far the blade travels: quick strokes cut faster)
      t += dt + Math.min(0.15, d * 0.25);
      this.scrubAt = this.time;
      if (!this.scrubVoice) this.scrubVoice = play(this.snd(this.refClip(h.sawAudio) ?? this.clipOf(tool), 'Rubbing'), { loop: true, volume: 0.8 });
      if (Math.random() < 0.4) this.fx.burst('dust', spawn.worldPos().x, spawn.worldPos().y, 2, 0.3);
      if (wood && h.tiltWhileSawing) wood.view.rotation = (((t / need) * num(h.targetAngleZ, 30) * 0.3) * Math.PI) / 180;
      this.stepProgress = Math.min(1, t / (need * ENOUGH));
      if (t >= need * ENOUGH) fell();
      return true;
    };
    this.hintGoal = () => [this.tip(), this.aim(zone)];
    this.auto = fell;
    await finished;
    this.clear();
    await this.dropTool(tool);
  }

  /** Tap a cracked pane: the hammer winds up and smashes it, piece by piece. */
  private async smash(h: CompData, zones: { zoneCollider: Ref; smashActions: { objectsToHide: Ref[]; particleSpawnPoint: Ref; toolPosition: Ref }[] }[], tool: GO | undefined): Promise<void> {
    const { finished, done } = this.wait();
    const queue = zones.map((z) => ({ zone: this.go(z.zoneCollider)!, acts: [...z.smashActions] }));
    const total = queue.reduce((s, q) => s + q.acts.length, 0);
    let left = total;
    let busy = false;
    if (tool) await this.showTool(tool);
    // (a tap while the hammer is still swinging waits for its turn instead of being lost)
    const waiting: (typeof queue)[number][] = [];
    const hit = async (q: (typeof queue)[number]) => {
      if (busy) {
        if (waiting.length < 2) waiting.push(q);
        return;
      }
      const a = q.acts.shift();
      if (!a) return;
      busy = true;
      const at = (this.go(a.toolPosition) ?? q.zone).worldPos();
      if (tool) {
        const p0 = tool.worldPos();
        await this.tween(0.18, (k) => tool.setWorldPos(p0.x + (at.x - p0.x) * k, p0.y + (at.y + 0.6 - p0.y) * k));
        await this.turnTo(tool, 30, 0.15);
        await this.turnTo(tool, -40, 0.08);
      }
      play(this.snd(this.refClip(h.smashAudio), 'Hammer_Wood'), { volume: 0.9 });
      const sp = (this.go(a.particleSpawnPoint) ?? q.zone).worldPos();
      this.fx.burst('spark', sp.x, sp.y, 14, 0.6);
      this.fx.burst('dust', sp.x, sp.y, 8, 0.5);
      for (const g of this.gos(a.objectsToHide)) {
        const p0 = g.worldPos();
        void this.tween(0.45, (k) => {
          g.setWorldPos(p0.x, p0.y - k * k * 2);
          g.view.alpha = 1 - k;
        }).then(() => g.setActive(false));
      }
      if (tool) await this.turnTo(tool, 0, 0.15);
      busy = false;
      this.stepProgress = 1 - --left / total;
      if (left <= 0) void this.sleep(0.5).then(done);
      else {
        const next = waiting.shift();
        if (next) void hit(next.acts.length ? next : queue.find((x) => x.acts.length) ?? next);
      }
    };
    for (const q of queue) this.taps.push({ at: () => this.aim(q.zone), r: 1.2, fn: () => void hit(q) });
    this.hintGoal = () => {
      const q = queue.find((x) => x.acts.length);
      return q ? [this.aim(q.zone), null] : null;
    };
    this.auto = () => {
      for (const q of queue) for (const a of q.acts.splice(0)) for (const g of this.gos(a.objectsToHide)) g.setActive(false);
      left = 0;
      done();
    };
    await finished;
    this.clear();
    if (tool) await this.hideTool(tool);
  }

  /** The hydraulic jack: swipe the handle down to pump (the car rises), or once to let it down. */
  private async jack(h: CompData, tool: GO | undefined): Promise<void> {
    const { finished, done } = this.wait();
    const arm = this.go(h.liftingArmTransform as Ref);
    const target = this.go(h.targetObjectTransform as Ref);
    const release = num(h.actionType) === 1;
    const need = release ? 1 : Math.max(1, num(h.requiredPumps, 3));
    const lift = (h.targetLiftOffsetPerPump as { y: number } | undefined)?.y ?? 0.1;
    let n = 0;
    let busy = false;
    if (tool) await this.showTool(tool);
    const pump = async () => {
      if (busy || n >= need) return;
      busy = true;
      n++;
      play(this.snd(this.refClip(release ? h.releaseAudioClip : h.pumpAudioClip), 'Hammer_Wood'), { volume: 0.7 });
      if (release) {
        const off = (h.targetReleaseOffset as { y: number } | undefined)?.y ?? -1.5;
        const p0 = target?.worldPos();
        await Promise.all([
          arm ? this.turnTo(arm, num(h.armReleaseAngleZ, -30), 0.4) : Promise.resolve(),
          target && p0 ? this.tween(num(h.releaseDuration, 1.5) * 0.6, (k) => target.setWorldPos(p0.x, p0.y + off * 0.1 * k)) : Promise.resolve(),
        ]);
      } else {
        if (arm) await this.turnTo(arm, num(h.armEndAngleZ, 6), 0.15);
        if (target) {
          const p0 = target.worldPos();
          void this.tween(0.25, (k) => target.setWorldPos(p0.x, p0.y + lift * 3 * k));
        }
        if (arm) await this.turnTo(arm, num(h.armStartAngleZ, -12), 0.2);
      }
      this.stepProgress = n / need;
      busy = false;
      if (n >= need) void this.sleep(0.5).then(done);
    };
    const handle = arm ?? target!;
    // each tap / press on the handle is one pump
    this.taps.push({ at: () => handle.worldPos(), r: 1.8, fn: () => void pump() });
    this.hintGoal = () => [handle.worldPos(), new Point(handle.worldPos().x, handle.worldPos().y - 1)];
    this.auto = () => {
      n = need;
      done();
    };
    await finished;
    this.onScrub = null;
    this.clear();
    if (tool) await this.hideTool(tool);
    // the jack rolls away once the car is down
    const away = this.go(h.moveAwayTransform as Ref);
    if (away?.activeInHierarchy) {
      const p0 = away.worldPos();
      const dx = Math.sign((h.moveAwayOffset as { x: number } | undefined)?.x ?? -1) || -1;
      const far = this.cam.size * 2.5;
      play('Take_Item_1', { volume: 0.6 });
      await this.tween(Math.min(1.5, num(h.moveAwayDuration, 1)), (k) => away.setWorldPos(p0.x + dx * far * k * k, p0.y));
      away.setActive(false);
    }
  }

  /** Turn the key: the engine roars, the lights flash, the car shakes. */
  private async engine(h: CompData): Promise<void> {
    const { finished, done } = this.wait();
    const car = this.go(h.carTransform as Ref);
    const light = this.go(h.lightRenderer as Ref);
    // the lights come on with the engine
    if (light?.sprite) light.sprite.alpha = 0;
    let started = false;
    const start = async () => {
      if (started) return;
      started = true;
      const orig = this.refClip(h.engineAudio);
      const v = play(this.snd(orig, 'Vacuum_Cleaner_Liquid'), { volume: 0.8 });
      if (!orig || !this.clips.has(orig)) v.stop(2.5);
      const p0 = car?.worldPos();
      const dur = Math.min(3, num(h.stepDuration, 4));
      const flashes = Math.max(1, num(h.flashCount, 2));
      if (light) light.setActive(true);
      const amp = 0.012 * (this.cam.size / 6.5);
      await this.tween(dur, (k) => {
        // the engine catches (a kick), then idles with a fine shiver
        const kick = k < 0.15 ? Math.sin((k / 0.15) * Math.PI) * 4 : 1;
        if (car && p0) car.setWorldPos(p0.x + Math.sin(k * 230) * amp * 0.5 * kick, p0.y + Math.abs(Math.sin(k * 170)) * amp * kick);
        // flashes, then the lights stay on
        const f = k * (flashes + 0.5);
        if (light?.sprite) light.sprite.alpha = f < flashes ? Math.max(0, Math.sin(f * Math.PI * 2 - Math.PI / 2) * 0.5 + 0.5) : 1;
        this.stepProgress = k;
      });
      if (car && p0) car.setWorldPos(p0.x, p0.y);
      if (light?.sprite) light.sprite.alpha = 1;
      this.fx.burst('sparkle', this.cam.x, this.cam.y, 20, this.cam.size * 0.6);
      done();
    };
    const at = () => (car ?? light)?.worldPos() ?? new Point(this.cam.x, this.cam.y);
    this.taps.push({ at, r: 99, fn: () => void start() });
    this.hintGoal = () => (started ? null : [at(), null]);
    this.auto = () => void start();
    await finished;
    this.clear();
  }

  /** Strike the match on the box (drag it along the strip), then bring the flame to the logs. */
  private async matchStrike(h: CompData): Promise<void> {
    const { finished, done } = this.wait();
    const match = this.go(h.match as Ref)!;
    const flame = this.go(h.matchFlame as Ref);
    const s0 = this.go(h.strikeStart as Ref)?.worldPos();
    const s1 = this.go(h.strikeEnd as Ref)?.worldPos();
    const fire = this.go(h.fireTarget as Ref);
    const group = this.go(h.fireGroup as Ref);
    const radius = Math.max(0.9, num(h.fireRadius, 0.9)) + 0.4;
    let lit = false;
    let burning = false;
    flame?.setActive(false);
    match.setActive(true);
    this.go(h.strikeHint as Ref)?.setActive(true);
    const ignite = async () => {
      if (burning) return;
      burning = true;
      this.items = [];
      play(this.snd('Noel_FireIgnition_Short', 'Success_Magic'), { volume: 0.7 });
      if (this.clips.has('Noel_FireplaceLoop')) play(this.snd('Noel_FireplaceLoop', ''), { loop: true, volume: 0.4 });
      this.go(h.fireHint as Ref)?.setActive(false);
      group?.setActive(true);
      const layers = this.gos(h.fireLayers);
      for (const g of layers) g.view.alpha = 0;
      for (const ps of this.gos(h.loopEffects).concat(this.gos(h.igniteBurst))) for (const e of withChildren(ps, this.emitters)) e.play();
      await this.tween(num(h.fireGrowDuration, 1.1) + 0.4, (k) => layers.forEach((g, i) => (g.view.alpha = Math.max(0, Math.min(1, k * 1.6 - i * 0.08)))));
      const p = (fire ?? match).worldPos();
      this.fx.burst('fire', p.x, p.y, 16, 0.8);
      match.setActive(false);
      this.stepProgress = 1;
      await this.sleep(num(h.completionPauseDuration, 1.2) * 0.6);
      done();
    };
    const strike = () => {
      if (lit) return;
      lit = true;
      play(this.snd('Noel_MatchStrike_Short', 'Squirt'), { volume: 0.7 });
      const p = match.worldPos();
      this.fx.burst('spark', p.x, p.y, 12, 0.3);
      flame?.setActive(true);
      for (const e of withChildren(this.go(h.strikeSparks as Ref) ?? match, this.emitters)) e.play();
      this.go(h.strikeHint as Ref)?.setActive(false);
      this.go(h.fireHint as Ref)?.setActive(true);
      this.stepProgress = 0.5;
    };
    let along = 0;
    let prev: Point | null = null;
    const head = this.go(h.matchHead as Ref);
    const box = this.go(h.matchbox as Ref);
    const segDist = (p: Point, a: Point, b: Point) => {
      const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2));
      return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
    };
    const onDrop = (g: GO) => {
      const at = head ? head.worldPos() : this.centre(g);
      if (lit && fire && Math.hypot(at.x - fire.worldPos().x, at.y - fire.worldPos().y) <= radius + 0.6) {
        void ignite();
        return true;
      }
      return false;
    };
    this.items.push({ go: match, onDrop });
    // dragging the match along the strip strikes it
    this.every(() => {
      if (burning) return true;
      if (this.drag?.kind === 'item' && this.drag.go === match && !lit) {
        // the head rubbed on the box's strip (or anywhere on the box) strikes it
        const p = head ? head.worldPos() : this.centre(match);
        const onBox = (box && this.inside(box, p, 0.35)) || (s0 && s1 && segDist(p, s0, s1) < 0.6);
        if (prev && onBox) along += Math.hypot(p.x - prev.x, p.y - prev.y);
        prev = p;
        if (along > 0.6) strike();
      } else prev = null;
      return false;
    });
    this.hintGoal = () => {
      const m = this.centre(match);
      if (lit) return fire ? [m, fire.worldPos()] : null;
      const target = box ? this.centre(box) : s0 && s1 ? new Point((s0.x + s1.x) / 2, (s0.y + s1.y) / 2) : null;
      return target ? [m, target] : null;
    };
    this.auto = () => {
      strike();
      void ignite();
    };
    await finished;
    this.clear();
    this.items = [];
  }

  /** A step this player does not know yet: its tool comes, three taps on the object finish it. */
  private async tapStep(st: Step, why: string): Promise<void> {
    console.warn('cpo: step played as taps', st.stepNote || st.stepName, why);
    const tool = this.gos(st.tools)[0];
    if (tool) await this.showTool(tool);
    let n = 0;
    let done!: () => void;
    const finished = new Promise<void>((res) => (done = res));
    const at = () => new Point(this.cam.x, this.cam.y);
    this.taps.push({
      at,
      r: 99,
      fn: () => {
        n++;
        play('Pick_Items');
        const p = at();
        this.fx.burst('sparkle', p.x + (Math.random() - 0.5) * 2, p.y + (Math.random() - 0.5) * 2, 12, 0.6);
        this.stepProgress = n / 3;
        if (n >= 3) done();
      },
    });
    this.hintGoal = () => [at(), null];
    this.auto = () => {
      n = 3;
      done();
    };
    await finished;
    for (const g of this.gos(st.revealSkins)) g.setActive(true);
    for (const g of this.gos(st.overlaySkins)) g.setActive(false);
    this.taps = [];
    this.hintGoal = null;
    this.auto = null;
    if (tool) await this.hideTool(tool);
  }

  // ---- input ---------------------------------------------------------------------------------------------
  pointerDown(x: number, y: number): void {
    this.idle = 0;
    this.hint.hide();
    if (this.ui.busy) return;
    const p = this.scene.toWorld(x, y);
    const it = this.items
      .filter((i) => i.go.activeInHierarchy && (this.inside(i.go, p, 0.15) || (!!i.grab && Math.hypot(i.grab().x - p.x, i.grab().y - p.y) <= (i.r ?? 0.6))))
      .sort((a, b) => b.go.sortKey - a.go.sortKey)[0];
    if (it) {
      this.look.pick(it.go);
      const gp = it.go.worldPos();
      this.drag = { kind: 'item', go: it.go, grab: new Point(gp.x - p.x, gp.y - p.y), start: gp, onDrop: it.onDrop, onMove: it.onMove, pull: it.pull, pullScale: it.pullScale, base: [it.go.view.scale.x, it.go.view.scale.y] };
      this.onTop(it.go);
      for (const v of [it.go.sprite]) if (v) v.zIndex += 1e14;
      this.scene.layer.sortRenderLayerChildren();
      play('Pick_Items', { volume: 0.7 });
      return;
    }
    const tap = this.taps.find((t) => Math.hypot(t.at().x - p.x, t.at().y - p.y) <= t.r);
    if (tap) {
      tap.fn();
      return;
    }
    if (this.tool) {
      this.drag = { kind: 'tool', go: this.tool, last: p };
      this.lastTip = null;
    }
  }

  pointerMove(x: number, y: number): void {
    const d = this.drag;
    if (!d) return;
    const p = this.scene.toWorld(x, y);
    if (d.kind === 'item') {
      const want = new Point(p.x + d.grab.x, p.y + d.grab.y);
      const moved = Math.hypot(want.x - d.start.x, want.y - d.start.y);
      // a stuck part (requirePullOut): it stretches and lags behind the finger until it pops out
      if (d.pull && !d.pulled) {
        const k = Math.min(1, moved / d.pull);
        const [sx, sy] = d.pullScale ?? [0.85, 1.2];
        d.go.view.scale.set(d.base![0] * (1 + (sx - 1) * k), d.base![1] * (1 + (sy - 1) * k));
        d.go.setWorldPos(d.start.x + (want.x - d.start.x) * 0.25, d.start.y + (want.y - d.start.y) * 0.25);
        if (moved < d.pull) return;
        d.pulled = true;
        d.go.view.scale.set(d.base![0], d.base![1]);
        play('Peel', { volume: 0.7 });
        this.fx.burst('dust', want.x, want.y, 6, 0.3);
      }
      d.go.setWorldPos(want.x, want.y);
      if (d.onMove && moved > 0.01) {
        const dir = new Point((want.x - d.start.x) / moved, (want.y - d.start.y) / moved);
        if (d.onMove(d.go, moved, dir)) this.drag = null;
      }
      return;
    }
    const g = d.go.worldPos();
    d.go.setWorldPos(g.x + p.x - d.last.x, g.y + p.y - d.last.y);
    d.last = p;
    const tip = this.tip();
    const from = this.lastTip;
    this.lastTip = tip;
    this.onScrub?.(tip, from);
  }

  pointerUp(): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'tool') return;
    if (d.pull && !d.pulled) d.go.view.scale.set(d.base![0], d.base![1]);
    const ok = d.onDrop(d.go);
    this.look.drop(d.go, ok);
    if (ok) return;
    const p0 = d.go.worldPos();
    void this.tween(0.25, (k) => d.go.setWorldPos(p0.x + (d.start.x - p0.x) * k, p0.y + (d.start.y - p0.y) * k));
  }

  /** QA / cheat: finish what the current step waits for. */
  autoStep(): void {
    if (this.ui.busy) {
      this.ui.pickFirst();
      return;
    }
    this.auto?.();
  }
}
