// Bản giả của js/cloud.js cho Playwright: Drive nằm trong bộ nhớ, dữ liệu lấy từ data/giaoan + data/mac-dinh.
// Mọi lời gọi ghi vào window.__log. `initial` = 'in' (đã đăng nhập từ trước) hoặc 'out' (chưa đăng nhập).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const DRIVE_FILES = fs.readdirSync(path.join(root, 'data', 'giaoan')).filter((n) => /\.docx$/i.test(n));

function makeStub(initial, delayMs = 0, noKind = false) {
  return `
const S = { state: ${JSON.stringify(initial)}, drive: ${initial === 'in' ? 'true' : 'false'} };
window.__log = []; window.__par = 0; window.__maxPar = 0;
const L = (n) => { window.__log.push(n); };
class DriveAuthError extends Error {}
const emit = () => document.dispatchEvent(new CustomEvent('kh-cloud', { detail: status() }));
const status = () => ({ state: S.state, user: S.state === 'in' ? { uid: 'u1', name: 'Giáo viên thử', email: 't@example.test' } : null, drive: S.drive });
const files = ${JSON.stringify(DRIVE_FILES)}.map((name, i) => ({ id: 'd' + i, name, dir: '', modifiedTime: '2026-01-0' + (i % 9 + 1) + 'T00:00:00Z', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
const nguon = [
  { id: 'n0', name: 'thoi-khoa-bieu.docx', url: '/data/mac-dinh/thoi-khoa-bieu.docx', modifiedTime: '2026-01-01T00:00:00Z', appProperties: { kind: 'tkb' } },
  ...['ke-hoach-toan-7', 'ke-hoach-hdtn-7', 'ke-hoach-cong-nghe-6'].map((n, i) => ({ id: 'n' + (i + 1), name: n + '.docx', url: '/data/mac-dinh/' + n + '.docx', modifiedTime: '2026-01-01T00:00:00Z', appProperties: { kind: 'ppct' } })),
];
if (${noKind}) {   // giống Drive thật của người dùng: file nguồn thiếu nhãn appProperties.kind, tên do người dùng đặt
  const ten = ['Thoi_khoa_bieu_2026-2027.docx', 'Phụ lục III - Toán 7.docx', 'Phụ lục III - HĐTN 7.docx', 'Phụ lục III - Công nghệ 6.docx'];
  nguon.forEach((x, i) => { x.name = ten[i]; delete x.appProperties; });
  nguon.push({ id: 'n9', name: 'Format kế hoạch giảng dạy.docx', url: '/data/template.docx', modifiedTime: '2026-01-01T00:00:00Z' });
}
window.KHCloud = {
  status, DriveAuthError, SUB: {},
  signIn: async () => { L('signIn'); S.state = 'in'; S.drive = true; emit(); },
  connectDrive: async () => { L('connectDrive'); S.drive = true; emit(); },
  signOut: async () => { L('signOut'); S.state = 'out'; S.drive = false; emit(); },
  ensureFolders: async () => ({ root: 'r', giaoan: 'g', nguon: 'n', slide: 's', kehoach: 'k' }),
  listTree: async () => { L('listTree'); return files; },
  list: async () => nguon,
  download: async (id) => { L('download'); window.__par++; window.__maxPar = Math.max(window.__maxPar, window.__par); if (${delayMs}) await new Promise((r) => setTimeout(r, ${delayMs})); const f = files.concat(nguon).find((x) => x.id === id); const buf = await (await fetch(f.url || '/data/giaoan/' + encodeURIComponent(f.name))).arrayBuffer(); window.__par--; return buf; },
  upload: async (sub, name) => { L('upload:' + sub); return { id: 'up-' + name, modifiedTime: '2026-02-01T00:00:00Z' }; },
  trash: async (id) => { L('trash:' + id); },
  folderLink: async () => 'https://drive.example.test/folder',
  getProfile: async () => ({ ten: 'Vân' }), saveProfile: async () => {},
  listLessons: async () => new Map(), saveLesson: async () => {}, lessonId: (k) => 'l-' + k,
  scanDriveTree: async () => [{ path: 'KeHoachGiangDay/giaoan', folder: true, mine: true }],
  saveDebug: async () => {}, pick: async () => [], children: async () => [], isFolder: (x) => !!x.folder,
  adoptManualFiles: async () => ({ copied: 0, trashed: 0, failed: [], oldDoc: [] }),
  syncSlides: async () => ({ linked: 0, unmatched: [] }), matchSlides: () => ({ links: [], unmatched: [] }),
};
emit();
`;
}
module.exports = { makeStub, DRIVE_FILES };
