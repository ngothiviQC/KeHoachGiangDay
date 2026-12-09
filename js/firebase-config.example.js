// Mẫu cấu hình Firebase. Sao chép thành js/firebase-config.js (đã gitignore) và điền giá trị, lấy bằng:
//   firebase apps:sdkconfig WEB --project <project-id>
// Khi deploy, js/firebase-config.js được GitHub Actions sinh từ GitHub Secrets (xem .github/workflows/deploy.yml).
// Không có file này (chạy trên máy, GitHub Pages) → trang vẫn chạy, chỉ ẩn phần đăng nhập Google / Drive.
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};
