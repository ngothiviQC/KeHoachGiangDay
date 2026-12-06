# Kế hoạch giảng dạy theo tuần

Trang web tĩnh (không cần máy chủ) giúp xuất **kế hoạch giảng dạy theo tuần** (.docx): bảng *Lịch báo giảng* + các *giáo án* của tuần, theo đúng biểu mẫu `Format kế hoạch giảng dạy.docx`.

## Cách dùng
1. Mở `index.html` (bấm đúp, hoặc qua GitHub Pages).
2. Mục **1**: chọn file biểu mẫu và thư mục giáo án (một lần; trình duyệt sẽ nhớ — file chỉ nằm trong trình duyệt của bạn, **không** được tải lên mạng, **không** có trong repo này).
3. Mục **2**: chọn tuần (tuần 1 bắt đầu 07/09/2026), ngày soạn, tên giáo viên.
4. Mục **3**: lịch báo giảng được điền sẵn theo thời khóa biểu; sửa trực tiếp, chọn giáo án cho từng tiết.
5. Mục **4**: với mỗi giáo án chọn *Đầy đủ* hoặc *Đã gửi ở tuần …* (bài kéo dài nhiều tuần: tuần đầu soạn đủ, các tuần sau chỉ ghi tiêu đề + dòng nhắc).
6. Bấm **Xuất file Word**.

Mỗi buổi luôn có 3 hàng (Sáng 3, Chiều 3); hàng không có tiết thì để trống như biểu mẫu.

## Cấu trúc
- `index.html`, `css/style.css`, `js/app.js` — giao diện.
- `js/builder.js` — ghép file .docx (xử lý OOXML, chép ảnh/biểu đồ, chuẩn hoá cỡ chữ, giãn dòng, bề rộng bảng theo biểu mẫu).
- `js/plan.js` — logic tuần: ngày tháng, đọc tên file giáo án, gợi ý lịch.
- `data/lich.js` — thời khóa biểu mẫu và lịch đã soạn (tuần 14, 15). Sửa để đổi dữ liệu mặc định.
- `vendor/jszip.min.js` — [JSZip](https://stuk.github.io/jszip/) (MIT).
- `tests/` — chạy thử bằng Node:

```
npm install
node tests/build-week.js 15 "<thư mục giáo án>" "<biểu mẫu.docx>" ra.docx
node tests/ui-smoke.js   "<thư mục giáo án>" "<biểu mẫu.docx>" 15 ra.docx
```

## Lưu ý
- Chỉ đọc được giáo án **.docx** (file .doc cũ cần lưu sang .docx).
- Biểu mẫu phải giữ các mục: “Ngày soạn”, “*MÔN TOÁN”, “CHƯƠNG …”, “BÀI …”, “HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP”, “TIẾT 1 …”, “MÔN CÔNG NGHỆ”, dòng `=====` (builder lấy các đoạn này làm mẫu định dạng).
- Tên file giáo án nên có “Tuần …” (và “Tiết …” với HĐTN/Công nghệ) để trang tự gợi ý.
