# Reskin — ảnh còn thiếu

Sinh bởi `python3 tools/reskin_missing.py` (chạy lại sau mỗi lần ráp ảnh mới).

## Đã vào game

| Phòng | Đã thay | Cần thay |
|---|---|---|
| Phòng tắm | 157 | 173 |
| Phòng ngủ | 89 | 135 |
| Gara | 110 | 158 |
| Phòng bếp | 129 | 148 |
| Phòng khách (cũ) | 97 | 102 |
| Dụng cụ | 351 | 351 |
| Sân nhà | 132 | 143 |

Ảnh phòng (màn xem cả phòng): cả 6 phòng đã có ảnh mới.

## Còn thiếu theo người

| Người | Số ảnh | Theo phòng | Lý do | Mask/bóng (có thể bỏ qua) |
|---|---|---|---|---|
| `nguoi_1_phong_tam_phong_khach` | 21 | Phòng tắm 16, Phòng khách (cũ) 5 | backdrop 16, no_alpha 5 | 0 |
| `nguoi_2_gara_phong_ngu` | 94 | Phòng ngủ 46, Gara 48 | failed 84, backdrop 9, missing 1 | 16 |
| `nguoi_3_phong_bep_san_nha` | 30 | Phòng bếp 19, Sân nhà 11 | backdrop 29, no_alpha 1 | 0 |

Lý do:

- `backdrop`: Ảnh gốc là cả cảnh kín khung (tường/sàn) nhưng ảnh nộp là đồ vật cắt rời → để vào game sẽ thủng nền.
- `no_alpha`: Ảnh gốc là đồ vật có nền trong suốt nhưng ảnh nộp vẽ kín khung (không có nền trong suốt / magenta).
- `missing`: Chưa nộp ảnh này.
- `failed`: Đã thử nhưng đánh dấu failed / chưa xong.

Mỗi người: `docs/reskin_missing/<người>/` = `tasks.json` (job làm lại, prompt đã sửa) + `CODEX.md` + `Missing.xlsx`.
Ráp vào game: `tools/reskin_import.py` như cũ (map `docs/reskin/reskin_map.json`; Người 1–3 lần đầu dùng `reskin_map_v1.json`, tên file giống nhau).

Phòng khách mới (nhánh `phong-khach-moi`) có danh sách riêng: `docs/LivingRoom_New/`.
