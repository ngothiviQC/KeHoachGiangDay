# Tạo lại data/files.js sau khi thêm/xoá giáo án trong data/giaoan:  python tools/gen-files.py
import os, json, unicodedata
names = sorted(unicodedata.normalize("NFC", n) for n in os.listdir("data/giaoan") if n.lower().endswith(".docx"))
open("data/files.js", "w", encoding="utf8").write("/* Danh sách giáo án có sẵn trong data/giaoan (tạo tự động bằng tools/gen-files.py) */\n(function (r, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else r.KH_FILES = f(); })(typeof self !== 'undefined' ? self : this, function () { return " + json.dumps(names, ensure_ascii=False, indent=1) + "; });\n")
print(len(names), "file")
