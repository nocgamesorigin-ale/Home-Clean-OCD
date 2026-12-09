# Reskin bổ sung — nguoi_3_phong_bep_san_nha

Ảnh còn thiếu của bạn: **30** (`docs/reskin_missing/nguoi_3_phong_bep_san_nha/tasks.json`). Làm như lần trước (xem `docs/reskin_team/nguoi_3_phong_bep_san_nha/CODEX.md`), chỉ khác:

- Chỉ làm các job trong file `tasks.json` này, theo `seq`. Đọc `missing_note` của từng job trước khi vẽ.
- `output` giữ nguyên đường dẫn và tên file như lần trước (ghi đè file cũ).
- Ảnh mẫu (`inputs`) vẫn là các file cũ: IMAGE 1 = ảnh gốc trong `docs/reskin_refs/`, IMAGE 2 = master bạn đã vẽ.
- Job có `previous_note` là ghi chú failed lần trước của bạn; job có `optional` là lớp mask/bóng: làm được thì tốt, không thì bỏ qua (game giữ lớp gốc).
- Prompt của ảnh nền sai đã được thêm đoạn `IMPORTANT (redo)` ở cuối: gửi nguyên văn cả prompt.

## Vì sao các ảnh này chưa vào game

- **29 ảnh — Ảnh gốc là cả cảnh kín khung (tường/sàn) nhưng ảnh nộp là đồ vật cắt rời → để vào game sẽ thủng nền.** Lần này nền = `opaque`.
- **1 ảnh — Ảnh gốc là đồ vật có nền trong suốt nhưng ảnh nộp vẽ kín khung (không có nền trong suốt / magenta).** Lần này nền = `transparent`.

## Nộp lại

- Nén thư mục `public/reskin/...` (chỉ các file đã làm lại) + `tasks.json` này, gửi lại như lần trước.
- Ảnh nền kín khung (`background: opaque`): vẽ kín từ mép tới mép, không chừa nền trong suốt/hồng.
- Ảnh đồ vật (`background: transparent`): chỉ có đồ vật, nền trong suốt hoặc hồng #FF00FF phẳng.
