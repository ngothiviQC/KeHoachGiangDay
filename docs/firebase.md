# Triển khai lên Firebase (gói Spark, miễn phí) + Google Drive

Trang dùng:

| Thành phần | Dùng cho |
|---|---|
| **Firebase Hosting** | Phục vụ trang web (thay GitHub Pages) |
| **Firebase Authentication** (Google) | Đăng nhập bằng tài khoản Google, xin quyền `drive.file` |
| **Firestore** (`asia-southeast1`) | Hồ sơ giáo viên (`users/{uid}`) và slide, video, ghi chú của từng bài (`users/{uid}/lessons`) |
| **Google Drive** của giáo viên | Giáo án, thời khóa biểu, kế hoạch giáo dục, slide, file kế hoạch tuần, trong thư mục `KeHoachGiangDay/` |

Không dùng Cloud Storage nên **không cần bật gói Blaze**.

## 1. Tạo project (làm một lần)

1. Vào [console.firebase.google.com](https://console.firebase.google.com) → **Add project** (ví dụ `kehoachgiangday`). Không cần Google Analytics.
2. **Build → Firestore Database → Create database**: chọn vị trí `asia-southeast1`, chế độ *production*. Quy tắc do CI deploy từ `firestore.rules`.
3. **Build → Authentication → Get started → Sign-in method → Google → Enable**. Chọn email hỗ trợ.
4. **Project settings → General → Your apps → Web (`</>`)**: đăng ký app web (không cần bật Hosting ở bước này). Lấy cấu hình bằng nút *Config* hoặc lệnh `firebase apps:sdkconfig WEB --project <project-id>`.
5. **Build → Hosting → Get started**: chỉ cần bấm qua các bước, deploy do CI làm.

## 2. Bật Google Drive API và màn hình xin quyền

Làm trên [console.cloud.google.com](https://console.cloud.google.com), chọn **đúng project** của Firebase (cùng Project ID):

1. **APIs & Services → Library → Google Drive API → Enable**.
2. **APIs & Services → OAuth consent screen** (giao diện mới: *Google Auth Platform*):
   - **Branding**: tên ứng dụng (ví dụ “Kế hoạch giảng dạy”), email hỗ trợ, email liên hệ. *Authorized domains*: `<project-id>.web.app` và `<project-id>.firebaseapp.com` (thêm tên miền riêng nếu có). **Không tải logo lên** (có logo phải xác minh thương hiệu).
   - **Data Access → Add or remove scopes**: thêm `.../auth/drive.file`. Đây là quyền không nhạy cảm nên **không phải nộp xét duyệt**.
   - Thêm cả `.../auth/drive` (quyền Drive đầy đủ). Trang xin quyền này lúc đăng nhập để tự nhận giáo án, slide… kéo tay vào Drive. Đây là quyền **hạn chế**: app chưa xác minh thì người dùng thấy cảnh báo “ứng dụng chưa được xác minh” (Nâng cao → Đi tới trang), và ở chế độ Testing chỉ **Test users** đăng nhập được. Người không tick ô quyền này vẫn dùng được trang như trước, chỉ không có tự nhận file kéo tay.
   - **Audience**: User type **External** → **Publish app** để chuyển từ *Testing* sang **In production**. Nếu để *Testing* thì khoảng 7 ngày người dùng phải đồng ý lại một lần.

Người dùng chỉ thấy cửa sổ “Cho phép KeHoachGiangDay xem và quản lý các file Drive mà ứng dụng mở hoặc tạo” ở lần đăng nhập đầu. Mã truy cập Drive dùng được khoảng 1 giờ; hết hạn thì trang hiện nút **Kết nối Google Drive** để xin lại (một lần bấm).

## 3. Service account cho GitHub Actions

1. Google Cloud Console → **IAM & Admin → Service Accounts → Create service account** (ví dụ `github-deploy`).
2. Cấp các vai trò: **Firebase Hosting Admin**, **Firebase Rules Admin**, **Service Usage Consumer** (hoặc gọn hơn: **Firebase Admin**).
3. Mở service account → **Keys → Add key → JSON**. Tải file về, **không commit** file này.

## 4. GitHub Secrets

Repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Giá trị |
|---|---|
| `FIREBASE_API_KEY` | `apiKey` trong cấu hình web |
| `FIREBASE_AUTH_DOMAIN` | `authDomain` (ví dụ `<project-id>.firebaseapp.com`) |
| `FIREBASE_PROJECT_ID` | `projectId` |
| `FIREBASE_STORAGE_BUCKET` | `storageBucket` (có thể để trống nếu không có) |
| `FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `FIREBASE_APP_ID` | `appId` |
| `FIREBASE_SERVICE_ACCOUNT` | Toàn bộ nội dung file JSON ở bước 3 |

Cấu hình web (apiKey…) không phải bí mật, nhưng để trong Secrets cho giống ToanCungEm và để repo không gắn cứng vào một project.

## 5. Quy trình làm việc

- Tách nhánh → mở Pull Request vào `main` → workflow **CI** (`.github/workflows/ci.yml`) chạy `npm run check` (cú pháp, JSON, đường dẫn) và `npm test` (dựng thử kế hoạch cả 35 tuần).
- Merge vào `main` → workflow **Deploy Firebase** (`.github/workflows/deploy.yml`) kiểm tra lại, sinh `js/firebase-config.js` từ Secrets, rồi `firebase deploy --only hosting,firestore:rules`.
- Nên bật *Require status checks* cho check `ci`: **Settings → Branches → Branch protection rule** cho `main`.

## 6. Chạy trên máy

```
npm ci
cp js/firebase-config.example.js js/firebase-config.js   # điền cấu hình web (file đã gitignore)
npx firebase-tools@15 serve --only hosting --project <project-id>   # http://localhost:5000
```

`localhost` có sẵn trong *Authorized domains* của Firebase Authentication. Không có `js/firebase-config.js` thì trang vẫn chạy như trước, chỉ ẩn phần đăng nhập.

## Dữ liệu lưu ở đâu

- **Google Drive** của người đăng nhập, thư mục `KeHoachGiangDay/`:
  - `giaoan/` giáo án `.docx`
  - `nguon/` thời khóa biểu và kế hoạch giáo dục (phân biệt bằng `appProperties.kind`: `tkb` / `ppct`)
  - `slide/` slide tải lên từ Thư viện bài dạy
  - `kehoach/` file kế hoạch tuần đã xuất (`KHGH Tuần N.docx`)
- **IndexedDB** của trình duyệt: bản sao để mở nhanh và dùng khi mất mạng. Đăng nhập trên máy khác (iPad) thì trang tự tải từ Drive về.
- **Firestore**: chỉ thông tin nhỏ (tên giáo viên trong thời khóa biểu, id thư mục Drive, link slide/video, ghi chú).

File tải lên thì tính vào dung lượng Drive của người tải. Thư mục được chia sẻ cho người khác vẫn như vậy: người tải lên là chủ file và chịu dung lượng.

## Google Picker (nút “lấy từ Google Drive”)

Giáo án kéo thẳng vào Drive thì trang không đọc được (quyền `drive.file`), giáo viên phải chọn chúng qua Google Picker. Cần làm một lần:

1. Google Cloud Console → **APIs & Services → Library** → tìm **Google Picker API** → **Enable**.
2. **APIs & Services → Credentials** → mở **Browser key (auto created by Firebase)** → mục **API restrictions** → thêm **Google Picker API** vào danh sách (giữ nguyên các API đã có) → **Save**. Đợi vài phút.

Trang dùng `apiKey` làm developer key và `messagingSenderId` (số project) làm App ID của Picker, không cần thêm secret.
