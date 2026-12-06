# Kế hoạch giảng dạy theo tuần

Trang web tĩnh (không cần máy chủ) giúp xuất **kế hoạch giảng dạy theo tuần** (.docx): bảng *Lịch báo giảng* + các *giáo án* của tuần, theo đúng biểu mẫu `Format kế hoạch giảng dạy.docx`.

## Cách dùng
1. Đăng nhập bằng **họ tên** và **tên trường** (phải có trong `data/lich.js` → `giaoVienDuocPhep`).
2. Mục **1 – Dữ liệu** (đã có dữ liệu mẫu của cô Vân; muốn dùng dữ liệu riêng thì nạp):
   - **Chọn file THỜI KHÓA BIỂU (.docx)** – bảng sáng rồi bảng chiều, ô dạng “Môn – Giáo viên”.
   - **Chọn các file KẾ HOẠCH GIÁO DỤC (.docx)** – “Phụ lục III” của Toán, HĐTN, Công nghệ (chọn cả 3 file cùng lúc).
   - **Chọn THƯ MỤC GIÁO ÁN** (hoặc **Thêm 1 vài file giáo án lẻ**) – chỉ nhận .docx; tên file có “Tuần …”, Toán có “BÀI n”, HĐTN/Công nghệ có “Tiết …”.
   - Danh sách **Kiểm tra dữ liệu** báo thiếu gì.
3. Mục **2**: chọn tuần và ngày soạn. Trang tự lập lịch báo giảng (tiết, lớp, bài, tiết PPCT) và chọn giáo án; bài kéo dài nhiều tuần tự ghi “[Đã gửi ở tuần …]”.
4. Mục **3**: **Xem trước kế hoạch**, rồi **Xuất file Word** (sửa tiếp trong Word nếu cần).

Cách lập tự động: `js/auto.js` lọc tiết của giáo viên trong thời khóa biểu (theo tên ngắn + môn trong `data/lich.js`), đánh số tiết PPCT theo kế hoạch giáo dục (Toán dùng mốc `tienDo` trong `data/lich.js`; HĐTN/Công nghệ tra theo tuần), rồi ghép giáo án theo số bài / tuần / tiết trong tên file. Điều gì không tự xác định được sẽ hiện dòng cảnh báo ở mục 2.

> **Lưu ý về đăng nhập:** đây chỉ là bước xác nhận cho đúng người dùng, **không phải bảo mật**. Repo công khai nên ai cũng tải được các file trong `data/`.

## Cấu trúc
- `index.html`, `css/style.css`, `js/app.js` — giao diện.
- `js/builder.js` — ghép file .docx (xử lý OOXML, chép ảnh/biểu đồ, chuẩn hoá cỡ chữ, giãn dòng, bề rộng bảng theo biểu mẫu).
- `js/plan.js` — logic tuần: ngày tháng, đọc tên file giáo án, gợi ý lịch.
- `js/auto.js` — đọc thời khóa biểu + kế hoạch giáo dục, lập lịch báo giảng và chọn giáo án của tuần.
- `data/lich.js` — danh sách giáo viên được vào và cấu hình từng người (tên ngắn, môn, lớp chủ nhiệm, mốc tiến độ Toán…).
- `data/mac-dinh/` — thời khóa biểu và kế hoạch giáo dục mặc định.
- `data/files.js`, `data/giaoan/`, `data/template.docx` — giáo án và biểu mẫu có sẵn.
- `vendor/docx-preview.min.js` — xem trước file Word (Apache-2.0).
- `vendor/jszip.min.js` — [JSZip](https://stuk.github.io/jszip/) (MIT).
- `tests/` — chạy thử bằng Node:

```
npm install
node tests/auto-test.js        # so với lịch tuần 14, 15 đã soạn tay
node tests/ui-smoke.js 15 ra.docx
```

## Lưu ý
- Chỉ đọc được giáo án **.docx** (file .doc cũ cần lưu sang .docx).
- Biểu mẫu phải giữ các mục: “Ngày soạn”, “*MÔN TOÁN”, “CHƯƠNG …”, “BÀI …”, “HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP”, “TIẾT 1 …”, “MÔN CÔNG NGHỆ”, dòng `=====` (builder lấy các đoạn này làm mẫu định dạng).
- Tên file giáo án nên có “Tuần …” (và “Tiết …” với HĐTN/Công nghệ) để trang tự gợi ý.
