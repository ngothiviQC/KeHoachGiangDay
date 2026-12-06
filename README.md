# Kế hoạch giảng dạy theo tuần

Trang web tĩnh (không cần máy chủ) giúp xuất **kế hoạch giảng dạy theo tuần** (.docx): bảng *Lịch báo giảng* + các *giáo án* của tuần, theo đúng biểu mẫu `Format kế hoạch giảng dạy.docx`.

## Cách dùng
1. Mở trang, nhập **họ tên** và **tên trường** (phải có trong `data/lich.js` → `giaoVienDuocPhep`).
2. Chọn **tuần** (tuần 1 bắt đầu 07/09/2026), ngày soạn.
3. Mục **2**: lịch báo giảng điền sẵn theo thời khóa biểu; sửa trực tiếp, chọn giáo án cho từng tiết.
4. Mục **3**: mỗi giáo án chọn *Đầy đủ* hoặc *Đã gửi ở tuần …* (bài kéo dài nhiều tuần: tuần đầu soạn đủ, các tuần sau chỉ ghi tiêu đề + dòng nhắc).
5. Bấm **Xem trước kế hoạch** để xem bản cuối, rồi **Xuất file Word**.

Dữ liệu có sẵn trong repo: biểu mẫu `data/template.docx`, giáo án `data/giaoan/*.docx`. Thêm/xoá giáo án thì chạy `python tools/gen-files.py` để cập nhật `data/files.js`.

> **Lưu ý về đăng nhập:** đây chỉ là bước xác nhận cho đúng người dùng, **không phải bảo mật**. Repo công khai nên ai cũng tải được các file trong `data/`. Không đưa thông tin nhạy cảm vào repo.

## Dữ liệu giáo viên cần nạp
Mục **“Chuẩn bị dữ liệu”** trên trang có danh sách kiểm tra (✓/!) cho từng thứ:
1. **Biểu mẫu** – nút *Chọn file BIỂU MẪU (.docx)* → `Format kế hoạch giảng dạy.docx` (trang kiểm tra file có đủ các mục cần thiết).
2. **Giáo án** – nút *Chọn THƯ MỤC GIÁO ÁN* → thư mục `Giáo án` (trong đó TOÁN 7, HĐTN 7, CÔNG NGHỆ 6). Chỉ nhận `.docx`; tên file nên có “Tuần …”, riêng HĐTN/Công nghệ thêm “Tiết …”.
   Nút *Thêm 1 vài file giáo án lẻ* để bổ sung; *Xoá dữ liệu đã nạp* để làm lại.
Thời khóa biểu hiện được điền sẵn trong `data/lich.js` (cô Vân); giáo viên khác tự điền bảng ở mục 2.

## Cấu trúc
- `index.html`, `css/style.css`, `js/app.js` — giao diện.
- `js/builder.js` — ghép file .docx (xử lý OOXML, chép ảnh/biểu đồ, chuẩn hoá cỡ chữ, giãn dòng, bề rộng bảng theo biểu mẫu).
- `js/plan.js` — logic tuần: ngày tháng, đọc tên file giáo án, gợi ý lịch.
- `data/lich.js` — danh sách giáo viên được vào, thời khóa biểu mẫu và lịch đã soạn (tuần 14, 15).
- `data/files.js`, `data/giaoan/`, `data/template.docx` — giáo án và biểu mẫu có sẵn.
- `vendor/docx-preview.min.js` — xem trước file Word (Apache-2.0).
- `vendor/jszip.min.js` — [JSZip](https://stuk.github.io/jszip/) (MIT).
- `tests/` — chạy thử bằng Node:

```
npm install
node tests/build-week.js 15 "<thư mục giáo án>" "<biểu mẫu.docx>" ra.docx
node tests/ui-smoke.js 15 ra.docx
```

## Lưu ý
- Chỉ đọc được giáo án **.docx** (file .doc cũ cần lưu sang .docx).
- Biểu mẫu phải giữ các mục: “Ngày soạn”, “*MÔN TOÁN”, “CHƯƠNG …”, “BÀI …”, “HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP”, “TIẾT 1 …”, “MÔN CÔNG NGHỆ”, dòng `=====` (builder lấy các đoạn này làm mẫu định dạng).
- Tên file giáo án nên có “Tuần …” (và “Tiết …” với HĐTN/Công nghệ) để trang tự gợi ý.
