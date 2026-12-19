# Kế hoạch giảng dạy theo tuần

Trang web tĩnh (không cần máy chủ) giúp xuất **kế hoạch giảng dạy theo tuần** (.docx): bảng *Lịch báo giảng* + các *giáo án* của tuần, theo đúng biểu mẫu `Format kế hoạch giảng dạy.docx`.

## Cách dùng
1. **Tải dữ liệu lên** (mỗi nút chọn được cả thư mục, hoặc "chọn file"):
   - **Thời khóa biểu** – file Word có bảng sáng và bảng chiều, mỗi ô dạng “Môn – Giáo viên”.
   - **Kế hoạch giảng dạy** – các file “Phụ lục III” (Toán, HĐTN, Công nghệ). Trang tự nhận môn theo nội dung bảng.
   - **Giáo án** – thư mục “Giáo án” (chỉ .docx). Tuần dạy lấy từ kế hoạch giáo dục, không đọc từ tên file. Tên file cần nhận ra môn; HĐTN, Công nghệ có “Tiết …”.
2. **Tên giáo viên** – điền đúng như ghi trong thời khóa biểu (có gợi ý); gõ cả họ tên cũng được, trang so khớp theo tên cuối. Chọn **tuần** và ngày soạn.
3. **Xem trước kế hoạch** rồi **Xuất file Word**. Nếu thiếu dữ liệu, trang cảnh báo và chặn xuất (thiếu nặng) hoặc hỏi lại (thiếu nhẹ).

Nút “Dùng dữ liệu mẫu (cô Vân)” nạp sẵn dữ liệu có trong repo để thử nhanh.

Cách lập tự động (`js/auto.js`): lọc tiết của giáo viên trong thời khóa biểu; lớp chủ nhiệm lấy từ ô SHCN và HĐTNHN; số tiết PPCT lấy từ kế hoạch giảng dạy (Toán: Hình học theo tuần ghi trong kế hoạch, các tiết còn lại dạy tiếp Đại số); giáo án ghép theo nội dung bài (Toán) và số tiết trong tên file (HĐTN, Công nghệ); tuần lấy từ kế hoạch giáo dục; bài kéo dài nhiều tuần tự ghi “[Đã gửi ở tuần …]”. Điều không tự xác định được hiện thành cảnh báo. Phần chỉnh tay lịch và giáo án đang ẩn (mở bằng `?nangcao=1`).

## Đăng nhập Google, lưu trên Google Drive (Firebase)
Bản deploy trên Firebase có nút **Đăng nhập bằng Google**. Sau khi đăng nhập:
- Giáo án, thời khóa biểu, kế hoạch giáo dục tải lên được lưu vào **Google Drive của chính bạn** (thư mục `KeHoachGiangDay/`). Mở trang trên máy khác (iPad) thì trang tự tải về.
- Trang chỉ xin quyền `drive.file`: chỉ thấy file nó tự tạo, không đọc phần còn lại của Drive.
- **Thư viện bài dạy** (tab thứ hai): xem giáo án, gắn slide (link Google Slides/Drive hoặc tải file lên Drive) và video (YouTube/Drive), **▶ Chiếu** toàn màn hình để đưa lên tivi.
- **Lưu vào Google Drive**: lưu file kế hoạch tuần vào `KeHoachGiangDay/kehoach/`.

Không có `js/firebase-config.js` (chạy trên máy, GitHub Pages) thì trang chạy như trước, dữ liệu chỉ lưu trên máy. Cách tạo project, bật Drive API, GitHub Secrets và CI/CD: xem [docs/firebase.md](docs/firebase.md).

## Cấu trúc
- `index.html`, `css/style.css` — ứng dụng một trang, 4 tab: **Tuần này** (lịch tiết + giáo án/slide/video, ▶ Chiếu), **Thư viện bài dạy** (+ chi tiết bài `#/bai/<khóa>`), **Kế hoạch tuần** (xem trước + xuất Word), **Dữ liệu** (nạp file, đồng bộ Drive); màn hình đăng nhập và chế độ chiếu nằm trong cùng trang. `thuvien.html` chỉ chuyển hướng về `#/thu-vien`.
- `js/shell.js` — đăng nhập, định tuyến theo `#/…`, menu tài khoản; `js/week.js` — tab Tuần này; `js/library.js` — thư viện, chi tiết bài, chế độ chiếu; `js/app.js` — nạp dữ liệu, lập tuần, xem trước / xuất Word, đồng bộ Drive (cung cấp `window.KHApp` cho các tab khác).
- `js/cloud.js` — Firebase Auth (Google) + Google Drive REST + Firestore; `js/firebase-config.js` sinh khi deploy (mẫu: `js/firebase-config.example.js`).
- `firebase.json`, `firestore.rules`, `.github/workflows/` — Hosting, quy tắc Firestore, CI (`ci.yml`) và deploy (`deploy.yml`).
- `js/builder.js` — ghép file .docx (xử lý OOXML, chép ảnh/biểu đồ, chuẩn hoá cỡ chữ, giãn dòng, bề rộng bảng theo biểu mẫu).
- `js/plan.js` — logic tuần: ngày tháng, đọc tên file giáo án, gợi ý lịch.
- `js/auto.js` — đọc thời khóa biểu + kế hoạch giáo dục, lập lịch báo giảng và chọn giáo án của tuần.
- `data/lich.js` — ngày bắt đầu tuần 1 và tên chương Toán dùng chung.
- `data/mac-dinh/` — thời khóa biểu và kế hoạch giáo dục mặc định.
- `data/files.js`, `data/giaoan/`, `data/template.docx` — giáo án và biểu mẫu có sẵn.
- `vendor/docx-preview.min.js` — xem trước file Word (Apache-2.0).
- `vendor/jszip.min.js` — [JSZip](https://stuk.github.io/jszip/) (MIT).
- `tests/` — chạy thử bằng Node:

```
npm ci
npm run check                  # cú pháp JS, JSON, đường dẫn trong trang
npm test                       # all-weeks + auto-test (CI chạy hai lệnh này)
node tests/auto-test.js        # so với lịch tuần 14, 15 đã soạn tay
node tests/all-weeks.js        # dựng thử file của cả 35 tuần
node tests/ui-smoke.js 15 ra.docx
```

## Lưu ý
- Chỉ đọc được giáo án **.docx** (file .doc cũ cần lưu sang .docx).
- Biểu mẫu phải giữ các mục: “Ngày soạn”, “*MÔN TOÁN”, “CHƯƠNG …”, “BÀI …”, “HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP”, “TIẾT 1 …”, “MÔN CÔNG NGHỆ”, dòng `=====` (builder lấy các đoạn này làm mẫu định dạng).
- Tên file giáo án không cần ghi “Tuần …” (tuần đổi theo năm). HĐTN và Công nghệ cần có “Tiết …”.
