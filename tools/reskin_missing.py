#!/usr/bin/env python3
"""What is still missing in the reskin, per person: docs/reskin_missing/<person>/ (tasks.json + CODEX.md + Missing.xlsx)
and docs/reskin_missing/README.md.

    python3 tools/reskin_missing.py [<dry import report.json> ...]

A picture of the game is missing while its original sprite (map `replaces`) is not in public/data/reskin/manifest.json.
The reason comes from dry runs of tools/reskin_import.py over each person's delivery (`--dry`, report saved per person):
a skip reason found there is kept, otherwise the picture was not delivered. Jobs are copied from
docs/reskin_team/<person>/tasks.json with the background / prompt fixed for the reason (needs openpyxl).
"""
import json, os, sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEAM = os.path.join(ROOT, 'docs', 'reskin_team')
OUT = os.path.join(ROOT, 'docs', 'reskin_missing')
ROOM_VI = {'Bathroom': 'Phòng tắm', 'LivingRoom': 'Phòng khách (cũ)', 'Garage': 'Gara', 'Bedroom': 'Phòng ngủ',
           'Kitchen': 'Phòng bếp', 'Yard': 'Sân nhà', 'Tools': 'Dụng cụ'}

FIX = {
    'backdrop': ('Ảnh gốc là cả cảnh kín khung (tường/sàn) nhưng ảnh nộp là đồ vật cắt rời → để vào game sẽ thủng nền.',
                 'opaque',
                 'IMPORTANT (redo): IMAGE 1 is a FULL-FRAME picture. Paint the whole frame edge to edge with an opaque '
                 'background (the same wall / floor / scene as IMAGE 1, in the new style). NO transparent and NO magenta background.'),
    'no_alpha': ('Ảnh gốc là đồ vật có nền trong suốt nhưng ảnh nộp vẽ kín khung (không có nền trong suốt / magenta).',
                 'transparent',
                 'IMPORTANT (redo): only the object itself, on a TRANSPARENT background (or a flat solid magenta #FF00FF if '
                 'transparency is impossible). Nothing else may be painted around it.'),
    'missing': ('Chưa nộp ảnh này.', None, ''),
    'failed': ('Đã thử nhưng đánh dấu failed / chưa xong.', None, ''),
}


def reason_of(why):
    if why.startswith('the original fills the frame'):
        return 'backdrop'
    if why.startswith('no transparent background'):
        return 'no_alpha'
    if why.startswith('status'):
        return 'failed'
    return None


def main():
    man = json.load(open(os.path.join(ROOT, 'public', 'data', 'reskin', 'manifest.json')))
    have = {k: set(v) for k, v in man.items()}
    cur = json.load(open(os.path.join(ROOT, 'docs', 'reskin', 'reskin_map.json')))['files']
    v1 = {f['file']: f for f in json.load(open(os.path.join(ROOT, 'docs', 'reskin', 'reskin_map_v1.json')))['files']}

    def imported(m):
        if m['role'] == 'spine':
            return m['replaces'] in have['spine']
        if m.get('source') == 'ocd':
            return os.path.basename(m['src']) in have['ocd']
        return m['replaces'] in have['sprites']

    # skip reasons of the deliveries, by original sprite
    why_by_rep = {}
    for rep in sys.argv[1:]:
        for s in json.load(open(rep))['skipped']:
            m = v1.get(s['file'])
            r = reason_of(s['why'])
            if m and m.get('replaces') and r:
                why_by_rep[m['replaces']] = (r, s['file'], s['why'])

    jobs_of = {}
    for person in sorted(os.listdir(TEAM)):
        t = os.path.join(TEAM, person, 'tasks.json')
        if os.path.exists(t):
            for j in json.load(open(t))['jobs']:
                jobs_of[j['output']] = (person, j)

    missing = defaultdict(list)
    seen = set()
    for m in cur:
        if not m.get('replaces') or imported(m) or m['file'] in seen:
            continue
        seen.add(m['file'])
        person, job = jobs_of.get(m['file'], (None, None))
        if not job:
            continue
        r, delivered, why = why_by_rep.get(m['replaces'], ('missing', '', ''))
        missing[person].append((m, dict(job), r, delivered, why))

    os.makedirs(OUT, exist_ok=True)
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment
    summary = []
    for person, rows in sorted(missing.items()):
        d = os.path.join(OUT, person)
        os.makedirs(d, exist_ok=True)
        jobs = []
        # masters a redo needs as its IMAGE 2 are already delivered: inputs stay the same files
        for n, (m, job, r, delivered, why) in enumerate(sorted(rows, key=lambda x: int(x[1]['seq'])), 1):
            label, bg, extra = FIX[r]
            job['seq'] = str(n)
            job['status'] = 'todo'
            job['missing_reason'] = r
            job['missing_note'] = label
            if why.startswith('status'):
                job['previous_note'] = why.split(':', 1)[-1].strip()
            mask = any(w in (job.get('previous_note', '') + job['prompt'][:400]).lower() for w in ('mask', 'shadow', 'black layer'))
            if mask:
                job['optional'] = 'Lớp mask/bóng (không nhìn thấy như một hình): có thể bỏ qua, game giữ lớp gốc.'
            if bg:
                job['background'] = bg
            if extra:
                job['prompt'] = job['prompt'].rstrip() + '\n\n' + extra
            job['depends_on'] = '[]'
            jobs.append(job)
        json.dump({'person': person, 'rule': 'Redo ONLY these jobs, in seq order. Read missing_note first. '
                   'Same output paths and names as before (overwrite). Set status done after saving.',
                   'jobs': jobs}, open(os.path.join(d, 'tasks.json'), 'w'), ensure_ascii=False, indent=1)

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'Missing'
        head = ['seq', 'Phòng', 'Món', 'File cần nộp (output)', 'Lý do thiếu', 'Ghi chú lần trước', 'Có thể bỏ qua', 'Nền', 'Cỡ gốc', 'Ảnh mẫu (inputs)', 'Prompt (đã sửa)', 'status']
        ws.append(head)
        for job in jobs:
            room = job['output'].split('/')[2]
            ws.append([int(job['seq']), ROOM_VI.get(room, room), job.get('what', ''), job['output'], job['missing_note'],
                       job.get('previous_note', ''), job.get('optional', ''), job['background'], str(job.get('original_size', '')), str(job.get('inputs', '')), job['prompt'], 'todo'])
        for c in ws[1]:
            c.font = Font(name='Arial', bold=True, color='FFFFFF')
            c.fill = PatternFill('solid', fgColor='4F6D7A')
        for row in ws.iter_rows(min_row=2):
            for c in row:
                c.font = Font(name='Arial')
                c.alignment = Alignment(vertical='top', wrap_text=c.column in (5, 6, 7, 11))
        for col, w in zip('ABCDEFGHIJKL', (6, 16, 20, 62, 40, 40, 24, 12, 12, 50, 90, 8)):
            ws.column_dimensions[col].width = w
        ws.freeze_panes = 'A2'
        wb.save(os.path.join(d, 'Missing.xlsx'))

        by_room = Counter(j['output'].split('/')[2] for j in jobs)
        by_reason = Counter(j['missing_reason'] for j in jobs)
        summary.append((person, len(jobs), by_room, by_reason, sum(1 for j in jobs if j.get('optional'))))
        open(os.path.join(d, 'CODEX.md'), 'w').write(codex(person, jobs, by_reason))

    open(os.path.join(OUT, 'README.md'), 'w').write(readme(summary, cur, imported))
    for p, n, rooms, reasons, opt in summary:
        print(p, n, dict(rooms), dict(reasons), 'optional', opt)


def codex(person, jobs, by_reason):
    lines = [f'# Reskin bổ sung — {person}', '',
             f'Ảnh còn thiếu của bạn: **{len(jobs)}** (`docs/reskin_missing/{person}/tasks.json`). Làm như lần trước '
             f'(xem `docs/reskin_team/{person}/CODEX.md`), chỉ khác:', '',
             '- Chỉ làm các job trong file `tasks.json` này, theo `seq`. Đọc `missing_note` của từng job trước khi vẽ.',
             '- `output` giữ nguyên đường dẫn và tên file như lần trước (ghi đè file cũ).',
             '- Ảnh mẫu (`inputs`) vẫn là các file cũ: IMAGE 1 = ảnh gốc trong `docs/reskin_refs/`, IMAGE 2 = master bạn đã vẽ.',
             '- Job có `previous_note` là ghi chú failed lần trước của bạn; job có `optional` là lớp mask/bóng: làm được thì tốt, không thì bỏ qua (game giữ lớp gốc).',
             '- Prompt của ảnh nền sai đã được thêm đoạn `IMPORTANT (redo)` ở cuối: gửi nguyên văn cả prompt.', '',
             '## Vì sao các ảnh này chưa vào game', '']
    for r, n in by_reason.most_common():
        label, bg, _ = FIX[r]
        lines.append(f'- **{n} ảnh — {label}**' + (f' Lần này nền = `{bg}`.' if bg else ''))
    lines += ['', '## Nộp lại', '',
              '- Nén thư mục `public/reskin/...` (chỉ các file đã làm lại) + `tasks.json` này, gửi lại như lần trước.',
              '- Ảnh nền kín khung (`background: opaque`): vẽ kín từ mép tới mép, không chừa nền trong suốt/hồng.',
              '- Ảnh đồ vật (`background: transparent`): chỉ có đồ vật, nền trong suốt hoặc hồng #FF00FF phẳng.', '']
    return '\n'.join(lines)


def readme(summary, cur, imported):
    tot = defaultdict(lambda: [0, 0])
    seen = set()
    for m in cur:
        if not m.get('replaces') or m['file'] in seen:
            continue
        seen.add(m['file'])
        room = m['file'].split('/')[2]
        tot[room][1] += 1
        tot[room][0] += bool(imported(m))
    lines = ['# Reskin — ảnh còn thiếu', '',
             'Sinh bởi `python3 tools/reskin_missing.py` (chạy lại sau mỗi lần ráp ảnh mới).', '',
             '## Đã vào game', '', '| Phòng | Đã thay | Cần thay |', '|---|---|---|']
    for room, (a, b) in sorted(tot.items()):
        lines.append(f'| {ROOM_VI.get(room, room)} | {a} | {b} |')
    lines += ['', 'Ảnh phòng (màn xem cả phòng): cả 6 phòng đã có ảnh mới.', '',
              '## Còn thiếu theo người', '', '| Người | Số ảnh | Theo phòng | Lý do | Mask/bóng (có thể bỏ qua) |', '|---|---|---|---|---|']
    for p, n, rooms, reasons, opt in summary:
        lines.append(f'| `{p}` | {n} | ' + ', '.join(f'{ROOM_VI.get(r, r)} {c}' for r, c in rooms.items()) + ' | '
                     + ', '.join(f'{r} {c}' for r, c in reasons.items()) + f' | {opt} |')
    lines += ['', 'Lý do:', '']
    for r, (label, bg, _) in FIX.items():
        lines.append(f'- `{r}`: {label}')
    lines += ['', 'Mỗi người: `docs/reskin_missing/<người>/` = `tasks.json` (job làm lại, prompt đã sửa) + `CODEX.md` + `Missing.xlsx`.',
              'Ráp vào game: `tools/reskin_import.py` như cũ (map `docs/reskin/reskin_map.json`; Người 1–3 lần đầu dùng `reskin_map_v1.json`, tên file giống nhau).',
              '', 'Phòng khách mới (nhánh `phong-khach-moi`) có danh sách riêng: `docs/LivingRoom_New/`.', '']
    return '\n'.join(lines)


if __name__ == '__main__':
    main()
