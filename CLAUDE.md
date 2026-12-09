# Home Clean Makeover — project notes for the AI assistant

Web remake of the Unity game "Home Clean: Makeover ASMR" (the user's own game), made with GameKit.
Vite + TypeScript + PixiJS v8 + Spine (spine-pixi-v8). The levels are the original Unity prefabs
exported to JSON and replayed by a small runtime that implements the game's own script components
(TweenStep / TweenSequence actions and interactive tasks).

## Commands
- `npm run typecheck` — run after every change; the build fails on type errors.
- `npm run build` — `dist/` = `index.html` + `assets/` + `data/` (NOT a single file: the data is ~175 MB).
- `npm run dev` — dev server on http://127.0.0.1:5210 (the GameKit preview runs it itself; do not start a second one).
- `npm run asset -- "<prompt>" src/assets/<name>.png` — Gemini asset generation (see the global rules).

## Pages
- `./` home (chapters, story, progress) · `?room=Kitchen` a chapter's room · `?level=L_Sink` one object (level).
- `?debug=1` exposes `rt`, `scene`, `app` on window. `?auto=1` plays the level by itself and leaves a QA
  report in `window.__result` (finished, stuck steps, quiet steps, missing animations, tools left on screen…).
- The 🛠 button opens the cheat popup (skip step, jump to step, autoplay, unlock all, reset progress).

## Where things are
- `src/main.ts` — boot, routes, HUD, auto-test; registers the 57 levels with GameKit (`registerLevels`) and
  emits `levelStart`, `step`, `win`.
- `src/home.ts`, `src/room.ts`, `src/cheat.ts` — home page and story, room overview, cheat popup.
- `src/engine/scene.ts` — builds a level: GameObjects, sprites (simple / 9-slice / tiled), Spine, colliders, sorting.
- `src/engine/runtime.ts` — the script player: `action()` = one-shot tweens, `makeTask()` = interactive tasks
  (scratch, drag, slots, hold, tap/break, choose option, bug kill, multi-tool…), input, hints, tool badge, QA.
- `src/engine/scratch.ts` — ScratchCardManager (erase / fill masks, progress grid, foam fill for soap layers).
- `src/engine/particles.ts` — Unity ParticleSystem emulation with the original textures.
- `src/engine/behaviors.ts` — bone followers, insects, drop-in objects, highlight flashes.
- `src/engine/fx.ts`, `ui.ts`, `audio.ts` — fallback effects + hand hint, option picker / tool bar / tool badge, sounds.
- `src/playlist.ts`, `src/sheetroom.ts`, `public/data/playlist.json` — play order of the design sheet
  "Item + Step" (6 rooms, objects from this game or the Cleaning-OCD copy in `public/ocd/`) and the
  room view `?sroom=<Room>` (objects dirty → clean; `&view=dirty|clean` to check a layout).
  End of a level from a room: `src/objdone.ts` (Home-Clean) / `public/ocd/js/playlist.js` show the
  object in the room's pictures and let the player pick a skin (`art.skins`, saved in `playlist.skin`);
  the room shows the picked skin. Skins with only a CSS `filter` are stand-ins until `_skinN.png` art exists.
  One style pick per object, after the last step: a Home-Clean item with `"pick": "<TweenStep name>"`
  shows the room skins in that in-level ChooseOption step (`rt.skinPick`) when only style picks /
  scenery follow it; otherwise (or without `pick`) every style pick takes its first option and the
  room-skin picker shows once the last step is done. The end card then only shows the skin.
- Room art made with ChatGPT: dropped in `public/rooms/<Room>/` (full size, left out of the build),
  prepared with `node tools/rooms-import.mjs [Room]` into `public/data/rooms/` + `playlist.json`
  (full-frame cut-outs are placed from the picture itself; `"manual": true` keeps a position).
  Prompts: `docs/Room_Prompts_ChatGPT.xlsx`.
- Reskin plan (new art for every in-level picture and tool): `python3 tools/reskin_sheet.py` writes
  `docs/Reskin_ChatGPT.xlsx` (prompts), `docs/reskin/reskin_map.json` (new file → original sprite key,
  size, pivot) and the reference pictures in `docs/reskin_refs/`; the art is dropped in `public/reskin/<Room>/o<ID>_<name>/`
  and `public/reskin/Tools/<kind>/` (left out of the build). File names stay the same in Unity.
  The work is split into 4 people: three with two rooms each (all their objects, room art and animation,
  `ROOM_GROUPS`) + one for every tool (`make_plan`), ordered in phases 1–6 (animation last), with no input made by someone else.
  Each person: `docs/reskin_team/<person>/` = Reskin.xlsx + tasks.json + CODEX.md (for a Codex agent).
  Big fully opaque pictures (wall + floor) are backdrops, never the master: `tools/reskin_opaque.py` (venv, Pillow)
  writes `docs/reskin/opaque.json`; wrong automatic masters are fixed by hand in `MASTER_BASE`.
  The team's art goes into the game with `tools/reskin_import.py` (venv with Pillow: `../.venv-reskin`):
  done jobs are checked, keyed (magenta), cut to the original aspect, scaled to the original size and
  saved in `public/data/reskin/` (sprites/, ocd/, spine/) + `manifest.json`; `src/engine/reskin.ts` and
  `public/ocd/js/core.js` (`RESKIN`) prefer those pictures, `?reskin=0` shows the originals. Room art is
  copied to `public/rooms/` (old copies in `public/rooms/_old/`) then `node tools/rooms-import.mjs <Room>`
  (one room per run). The new living room (levels `C_N01..06`, `tools/newroom_*.py`, `docs/LivingRoom_New/`) is on the
  branch `phong-khach-moi`; main keeps the old LivingRoom. Persons 1–3 used the first map: `docs/reskin/reskin_map_v1.json`
  (person 1 imported 2026-12-07, its old-LivingRoom room art included); person 4 (tools) used the current map (2026-12-08).
  Report: `docs/reskin/import_report.json`; what is still missing: `docs/reskin_missing/`.
- Feel rules shared by both games: a cleaning step completes at 85% (`AUTO_DONE` in runtime.ts,
  `ENOUGH` / `needOf` in `public/ocd/js/steps.js` for many-object steps: blow, scrape, vacuum); a done
  cleaning step plays `Success_Short` + sparkle + a praise word (`rt.onStepDone` → `praise()` in main.ts);
  a held tool leans with the finger (`updateLean`). Newspapers drawn only by a UI "book" (BookCurl) get
  their page picture (`makeBookPages` / `placePage`); a page that cannot land on screen is dropped and
  the sticker peels with a tap.
- Clean Perfect OCD (the studio's Unity game, playlist `src: "cpo"`, levels `C_<n>`): exported by
  `tools/cpo_export.py` (UnityPy venv; base apk + `config.arm64_v8a.apk` libil2cpp + level bundles
  from the game's CDN) into `public/data/levels/C_<n>.json` (same node format), sprites, fx and
  `cpo_sorting_layers.json`; played by `src/engine/cpo.ts` (`SpriteCleaningLevelController` steps:
  scrub/paint skins with the step's tool, drag to bin, mud pieces, screws, patches, pull, drain,
  mice, saw, smash glass, hydraulic jack, engine start, match strike; a handler not written yet
  plays as 3 taps and is listed in `?auto=1` `fallback`). A held tool plays the particle systems
  under it (`toolFx`; `playEffectsOnTouch` tools only while scrubbing). CPO exports also carry the
  particle `scaling` mode and the renderer's stretched-billboard `mode`/`vscale`/`lscale`
  (HC data has neither, so HC effects draw as before).
  A step shows only its own skins: older stage pictures drawn above it are hidden (`hideCoveringSkins`).
  Look-only components (outlines on what the step waits for, RotateContinuous, FlameFlicker,
  DestroyObj, TrashSquishEffect, SwapSpriteOnDrag, DragDestinationHint) are in `src/engine/cpofx.ts`.
  Tools are capped to the screen width and bins rise from the bottom edge (`keepOnScreen`).
  Step names missing in the data come from `STEP_NOTES` in `tools/cpo_export.py`. Levels used: 1 washer,
  3 basin, 5 fridge, 6 microwave, 13 fountain, 24 car, 46 red tool cabinet (Gara item 23), 48 mower, 51 fireplace.
  The exporter also writes the original sounds the levels name as `data/audio/c_<clip>.mp3` (needs ffmpeg);
  the player prefers them (`snd()` / `clipOf()` in cpo.ts) and falls back to Home Clean sounds.
- `public/data/` — exported game data: `levels/*.json`, `sprites/`, `spine/`, `fx/`, `audio/`, `story/`.
- `tools/` — data tools: `tree.py` / `outline.py` (print a level's GameObject tree), `refs.py` (every component that drives a GameObject), `spine_export.py` +
  `apply_spine_variants.py` (re-export Spine skeletons from the XAPK), `gen-asset.mjs` (Gemini).

## Rules
- Behaviour comes from the original data: before changing how a tool or step works, read the step with
  `python3 tools/tree.py public/data/levels/L_<Level>.json <node name|index> [depth]` and follow its components.
- Mobile first: portrait, one finger, safe areas (`env(safe-area-inset-*)`).
- After a change: `npm run typecheck`, then check the level in the preview; for wide changes run the
  `?auto=1` report on all levels (57 should finish).
- Do not change the `package.json` scripts unless asked. No new dependencies without saying why.
