/* Cấu hình giáo viên được vào + thông số tuần. Thời khóa biểu và kế hoạch giáo dục được đọc tự động từ file .docx (data/mac-dinh hoặc file người dùng tải lên). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KH_LICH = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return {
  "giaoVienDuocPhep": [
    {
      "ten": "Ngô Thị Vân", "truong": "THCS Lơ Ku", "to": "Tổ Tự Nhiên",
      "tenNgan": "Vân",
      "mon": ["Toán", "HĐTNHN", "Công nghệ"],
      "chuNhiem": "7A",
      "dungCu": "Tivi",
      "chuongToan": { "V": "CHƯƠNG V: THU THẬP VÀ BIỂU DIỄN DỮ LIỆU" },
      "tienDo": { "Toán": { "tuan": 14, "tiet": 27 } },
      "them": [ { "thu": 4, "buoi": "chieu", "mon": "SH Đội", "lop": "7A", "tiet": "" } ]
    }
  ],
  "mauTuan": { "gocTuan1": "2026-09-07" }
  };
});
