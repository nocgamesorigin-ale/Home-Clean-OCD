# Reskin — Người 4 - Dụng cụ

You are the image-generation agent of **Người 4 - Dụng cụ** for the game *Home Clean Makeover* (repo root = the folder that holds `package.json`).
Your whole job list is `docs/reskin_team/nguoi_4_dung_cu/tasks.json` (351 jobs). Nobody else writes your files and you never need a file made
by someone else: every input is either an original reference in `docs/reskin_refs/` or a file you made earlier in this list.

## Work continuously
Run through ALL jobs in one go, in ascending `seq` (phases 1 → 6). Do not stop to ask questions, do not wait for approval between jobs.
Only stop when every job is `done` or `failed`, or when no image tool works at all (then say which one you tried and why it failed).
Every 10 jobs write a one-line progress note, then carry on.

## For each job
1. Skip it only if its `status` is `done` (or `failed`). A file that already exists at `output` does NOT mean done: older room pictures
   (`public/rooms/...`, e.g. `layout_ref.png`, `obj_XX_..._clean.png`) were made for the old design and MUST be regenerated and overwritten.
2. `depends_on`: these are always earlier jobs of yours; if one is not `done` yet, do it first.
3. Generate the image with any image tool you have — the built-in image generation of this session is fine; the OpenAI Images API
   (`gpt-image-1`) only if a key is set. Attach **all** `inputs` in order (input 1 = IMAGE 1, input 2 = IMAGE 2 …) and send `prompt` exactly as written.
   - SIZE: ask the tool for `preferred_size` (1024x1024, 1024x1536 or 1536x1024 — the supported size closest to the original). If it cannot set the size, ask for the
     largest size with that orientation (at least 1024 px on the long side). Whatever it then returns (e.g. 1051×1496) is accepted: never stop or retry because of a
     few pixels — only retry if the orientation is wrong (portrait vs landscape vs square) or the picture is clearly small (under 1024 px on the long side).
   - BACKGROUND: `transparent` → PNG with alpha if the tool can; otherwise a flat solid magenta #FF00FF background (the prompt already asks for it). `opaque` → fully painted.
4. Save the PNG at `output` exactly (create the folder if needed, overwrite an old file). Do NOT rename, crop, resize, re-encode to JPG or remove the
   background yourself: Claude rescales every picture to `original_size` and removes a magenta background when it is put in the game.
5. Quick check: nothing cut off, same composition and viewing angle as IMAGE 1, design clearly different from the original, dirty pictures much dirtier.
   If it clearly fails, generate again (max 2 more tries); if it still fails, keep the best one, set `status` to `failed` with a short `note`, and go on.
6. Set the job `status` to `done` in `tasks.json` right after saving (so a restart continues where you stopped). Updating `Reskin.xlsx` is optional.

## Rules
- Write ONLY the `output` paths of your jobs and `tasks.json` / `Reskin.xlsx` in this folder. Never touch other folders of `docs/reskin_team/`.
- Never change `docs/reskin_refs/`, game code or `public/data/`.
- Keep every file name exactly (lower case, no accents): the same names are used later in Unity.
- Phase 1 pictures (MASTER of each object / `_01` of each tool) set the new design: every later picture of the same object or tool attaches its master as IMAGE 2.
- Animation jobs (`kind: anim`, phase 6) are sprite sheets: each piece must keep its exact place and size. Do them last.

## Scope
- Objects: —
- Rooms: —
- Tool kinds: 8, blower, boom, brush, bucket, cao_da_tham, cement_tool, cementtool, chisel, cleanfoam_1, cloth, co_le, crowbar, dao_cao_dat, dao_got_ngua, dinh, dry_1, drymachine, drytool, dustbin, duster, e1, e2_1, fire_extinguisher, fireextinguisher, fly_swatter, foam_mix, foam_shower, garbagetong, gel_danh_bong_choi, gio_xanh_truoc, glue, got_mong_ngua, grinder, hammer, hand, heatdrymachine, horsenail, insect_spray, kep_bui_toc, kho_lua, kim_thao_dinh, layer_47_merged, layer_874, may_say, newbutton, p1, paint, peeler, peeltool, peeltoolmud, pliers, polisher, poolswatter, raker, saw, scew_machine, scissors, scraper, screwdriver, scrubber_fake, scrubber_machine, scythe, shower, slipper, smoke, soiltool, sorttool, spinscrubber, spray_bottle, spray_bottle_rust_anti, tool_fan, tool_thumb_dryer, tool_thumb_fly_swatter, tool_thumb_hair_dryer, tool_thumb_peel_tool, tool_thumb_slipper, tui_bong, tweezer_01_0, tweezer_02_0, vacuum, vanh_ngua_nong, wash_spray, wiper, wood, wood_alcohol, xeng
