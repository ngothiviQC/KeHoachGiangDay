// cloud.js - Firebase (gói Spark, miễn phí) + Google Drive của giáo viên.
//
//  • Firebase Authentication: đăng nhập bằng Google, xin thêm quyền drive.file
//    (trang chỉ thấy file nó tự tạo trên Drive; không đọc được phần còn lại của Drive).
//  • Google Drive: giáo án, thời khóa biểu, kế hoạch giáo dục, slide, file kế hoạch tuần
//    nằm trong thư mục "KeHoachGiangDay/" trên Drive của người đăng nhập (tính vào dung lượng của họ).
//  • Firestore: hồ sơ (users/{uid}) và thông tin thêm của từng bài dạy (users/{uid}/lessons/{id}: slide, video).
//
// Thiếu js/firebase-config.js (chạy trên máy, GitHub Pages) → các chức năng đám mây ẩn đi, trang vẫn chạy như cũ.
// Module ES: gắn API vào window.KHCloud và phát sự kiện 'kh-cloud' trên document mỗi khi trạng thái thay đổi.

const V = '12.6.0';
const SDK = `https://www.gstatic.com/firebasejs/${V}`;
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FULL_SCOPE = 'https://www.googleapis.com/auth/drive';   // đọc được file kéo tay vào Drive; xin ngay lúc đăng nhập để trang tự chuyển (adoptManualFiles)
const FOLDER = 'application/vnd.google-apps.folder';
const APPDIR = 'appdir';  // appProperties.kind của thư mục con do trang tạo (phân biệt với thư mục kéo tay cùng tên)
const ROOT_NAME = 'KeHoachGiangDay';
// Thư mục con trên Drive: giáo án | nguồn (thời khóa biểu, kế hoạch giáo dục) | slide | kế hoạch tuần đã xuất
export const SUB = { giaoan: 'giaoan', nguon: 'nguon', slide: 'slide', kehoach: 'kehoach' };
const TOKEN_KEY = 'kh.driveToken';

let fb = null;            // { auth, fs, a, db, provider }
let conf = null;          // cấu hình web Firebase (apiKey, messagingSenderId = số project, dùng cho Google Picker)
let user = null;          // người dùng Firebase hiện tại
let folders = null;       // { root, giaoan, nguon, slide, kehoach } (id thư mục trên Drive)
let foldersPending = null; // lần ensureFolders đang chạy (dùng chung cho các lời gọi đồng thời)
let state = 'loading';    // 'off' (chưa cấu hình) | 'loading' | 'out' | 'in'

const emit = () => document.dispatchEvent(new CustomEvent('kh-cloud', { detail: status() }));
export const status = () => ({ state, user: user && { uid: user.uid, name: user.displayName || '', email: user.email || '' }, drive: !!token() });

// ------------------------------------------------------------------ khởi động
async function init() {
  let cfg = null;
  try { cfg = (await import('./firebase-config.js')).firebaseConfig; } catch (e) { cfg = null; }
  if (!cfg || !cfg.apiKey) { state = 'off'; emit(); return; }
  conf = cfg;
  const [appM, authM, fsM] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
  ]);
  const app = appM.initializeApp(cfg);
  const a = authM.initializeAuth(app, {
    persistence: [authM.indexedDBLocalPersistence, authM.browserLocalPersistence],
    popupRedirectResolver: authM.browserPopupRedirectResolver,
  });
  const provider = new authM.GoogleAuthProvider();
  provider.addScope(SCOPE); provider.addScope(FULL_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });
  fb = { auth: authM, fs: fsM, a, db: fsM.getFirestore(app), provider };
  authM.onAuthStateChanged(a, (u) => {
    user = u; folders = null; foldersPending = null;
    if (!u) localStorage.removeItem(TOKEN_KEY);
    state = u ? 'in' : 'out'; emit();
  });
}

// ------------------------------------------------------------------ đăng nhập / quyền Drive
function token() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    return t && t.uid === (user && user.uid) && t.exp > Date.now() ? t.token : null;
  } catch (e) { return null; }
}
function keepToken(result) {
  const cred = fb.auth.GoogleAuthProvider.credentialFromResult(result);
  if (!cred || !cred.accessToken) throw new Error('Google không trả về quyền truy cập Drive.');
  // Mã truy cập của Google dùng được ~1 giờ; giữ 55 phút cho an toàn
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ uid: result.user.uid, token: cred.accessToken, exp: Date.now() + 55 * 60e3 }));
}
const authMsg = (e) => (e && e.code === 'auth/popup-blocked' ? 'Trình duyệt chặn cửa sổ đăng nhập. Hãy cho phép cửa sổ bật lên rồi thử lại.'
  : e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') ? 'Bạn đã đóng cửa sổ đăng nhập.'
  : e && e.code === 'auth/network-request-failed' ? 'Không có kết nối mạng.'
  : 'Không đăng nhập được: ' + ((e && e.message) || e));

/** Đăng nhập Google + xin quyền drive.file (phải gọi từ một lần bấm nút). */
export async function signIn() {
  if (!fb) throw new Error('Chưa cấu hình Firebase.');
  // 'consent' luôn hiện màn hình cấp quyền, để người dùng thấy và tick ô Google Drive
  fb.provider.setCustomParameters({ prompt: 'select_account consent' });
  try { keepToken(await fb.auth.signInWithPopup(fb.a, fb.provider)); } catch (e) { throw new Error(authMsg(e)); }
  emit();
}
/** Xin lại quyền Drive khi mã cũ hết hạn (phải gọi từ một lần bấm nút). */
export async function connectDrive() {
  if (!fb || !fb.a.currentUser) return signIn();
  fb.provider.setCustomParameters({ prompt: 'consent' });
  try { keepToken(await fb.auth.reauthenticateWithPopup(fb.a.currentUser, fb.provider)); } catch (e) { throw new Error(authMsg(e)); }
  emit();
}
export async function signOut() {
  localStorage.removeItem(TOKEN_KEY);
  if (fb) await fb.auth.signOut(fb.a);
}

// ------------------------------------------------------------------ Google Drive (REST)
export class DriveAuthError extends Error {}
async function api(url, opt = {}) {
  const t = token();
  if (!t) throw new DriveAuthError('Cần kết nối lại Google Drive.');
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
  if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); emit(); throw new DriveAuthError('Phiên Google Drive đã hết hạn, cần kết nối lại.'); }
  if (!r.ok) {
    let msg = r.status + '', reason = '';
    try { const j = (await r.json()).error; msg = j.message || msg; reason = (j.errors && j.errors[0] && j.errors[0].reason) || ''; } catch (e) { /* không có nội dung */ }
    // Token không có quyền drive.file (người dùng bỏ tick ô Drive): bỏ token để hiện nút "Kết nối Google Drive"
    if (r.status === 403 && (reason === 'insufficientPermissions' || /insufficient authentication scopes/i.test(msg))) {
      localStorage.removeItem(TOKEN_KEY); emit();
      throw new DriveAuthError('Chưa được cấp quyền Google Drive. Bấm “Kết nối Google Drive” và tick ô Drive ở màn hình cấp quyền.');
    }
    throw new Error('Google Drive báo lỗi: ' + msg);
  }
  return r;
}
const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const FIELDS = 'id,name,mimeType,modifiedTime,size,webViewLink,appProperties';

/** Liệt kê file (không gồm thư mục) trong một thư mục. */
export async function list(folderId) {
  const out = []; let page = '';
  do {
    const u = new URL(DRIVE + '/files');
    u.searchParams.set('q', `'${q(folderId)}' in parents and trashed=false and mimeType!='${FOLDER}'`);
    u.searchParams.set('fields', `nextPageToken,files(${FIELDS})`);
    u.searchParams.set('pageSize', '1000');
    if (page) u.searchParams.set('pageToken', page);
    const j = await (await api(u)).json();
    out.push(...j.files); page = j.nextPageToken || '';
  } while (page);
  return out;
}
/**
 * Liệt kê mọi file trong thư mục và các thư mục con (do trang tạo). Mỗi file có thêm `dir`: đường dẫn thư mục con, ví dụ "TOÁN 8/HKI".
 * Lưu ý quyền drive.file: thư mục / file tạo bằng tay trên drive.google.com KHÔNG hiện ở đây.
 */
export async function listTree(folderId, dir = '') {
  const out = []; let page = '';
  do {
    const u = new URL(DRIVE + '/files');
    u.searchParams.set('q', `'${q(folderId)}' in parents and trashed=false`);
    u.searchParams.set('fields', `nextPageToken,files(${FIELDS})`);
    u.searchParams.set('pageSize', '1000');
    if (page) u.searchParams.set('pageToken', page);
    const j = await (await api(u)).json();
    for (const f of j.files) {
      if (f.mimeType === FOLDER) out.push(...(await listTree(f.id, (dir ? dir + '/' : '') + f.name.normalize('NFC'))));
      else out.push({ ...f, dir });
    }
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
const subCache = new Map();
/** Thư mục con theo đường dẫn "A/B" bên trong parent (tạo nếu chưa có). */
async function subFolder(parent, path) {
  let id = parent; let key = parent;
  for (const seg of path.split('/').map((x) => x.trim()).filter(Boolean)) {
    key += '/' + seg;
    if (!subCache.has(key)) subCache.set(key, (await findFolder(seg, id)) || (await makeFolder(seg, id)));
    id = subCache.get(key);
  }
  return id;
}
async function findFolder(name, parent) {
  const u = new URL(DRIVE + '/files');
  u.searchParams.set('q', `name='${q(name)}' and mimeType='${FOLDER}' and '${q(parent)}' in parents and trashed=false`);
  u.searchParams.set('fields', 'files(id,appProperties)');
  const j = await (await api(u)).json();
  const mine = j.files.find((x) => x.appProperties && x.appProperties.kind === APPDIR); // trùng tên với thư mục kéo tay: dùng thư mục của trang
  return (mine || j.files[0] || {}).id || null;
}
async function makeFolder(name, parent) {
  const r = await api(DRIVE + '/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent], appProperties: { kind: APPDIR } }),
  });
  return (await r.json()).id;
}
/** Thư mục KeHoachGiangDay/ và các thư mục con (tạo nếu chưa có); id lưu trong Firestore để dùng trên máy khác. */
export function ensureFolders() {
  if (folders) return Promise.resolve(folders);
  // Các lần gọi đồng thời dùng chung một lần tạo, để không tạo trùng thư mục KeHoachGiangDay trên Drive
  if (!foldersPending) foldersPending = createFolders().finally(() => { foldersPending = null; });
  return foldersPending;
}
async function createFolders() {
  const prof = await getProfile();
  if (prof.drive && prof.drive.root) {
    // kiểm tra thư mục còn (chưa bị xoá)
    try {
      const j = await (await api(`${DRIVE}/files/${prof.drive.root}?fields=id,trashed`)).json();
      if (!j.trashed && Object.keys(SUB).every((k) => prof.drive[k])) { folders = prof.drive; return folders; }
    } catch (e) { if (e instanceof DriveAuthError) throw e; }
  }
  const root = (await findFolder(ROOT_NAME, 'root')) || (await makeFolder(ROOT_NAME, 'root'));
  const f = { root };
  for (const k of Object.keys(SUB)) f[k] = (await findFolder(SUB[k], root)) || (await makeFolder(SUB[k], root));
  await saveProfile({ drive: f });
  folders = f; return f;
}
/** Tải nội dung file về (ArrayBuffer). */
export async function download(id) {
  return (await api(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`)).arrayBuffer();
}
/**
 * Tải file lên thư mục `sub`. Trùng tên trong thư mục → ghi đè (giữ nguyên id, Drive lưu phiên bản cũ).
 * props: appProperties (ví dụ { kind: 'tkb' }). dir: thư mục con bên trong `sub` ("TOÁN 8" hoặc "TOÁN 8/HKI"), tạo nếu chưa có.
 */
export async function upload(sub, name, data, mime, props, dir) {
  const f = await ensureFolders();
  const parent = dir ? await subFolder(f[sub], dir) : f[sub];
  const u = new URL(DRIVE + '/files');
  u.searchParams.set('q', `name='${q(name)}' and '${q(parent)}' in parents and trashed=false`);
  u.searchParams.set('fields', 'files(id)');
  const old = (await (await api(u)).json()).files[0];
  const meta = old ? { appProperties: props || {} } : { name, parents: [parent], appProperties: props || {} };
  const body = new FormData();
  body.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  body.append('file', new Blob([data], { type: mime || 'application/octet-stream' }));
  const url = old ? `${UPLOAD}/files/${old.id}?uploadType=multipart&fields=${FIELDS}` : `${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`;
  return (await api(url, { method: old ? 'PATCH' : 'POST', body })).json();
}
/** Chuyển file vào Thùng rác của Drive (khôi phục được trong 30 ngày). */
export async function trash(id) {
  await api(`${DRIVE}/files/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
  });
}
export const folderLink = async () => 'https://drive.google.com/drive/folders/' + (await ensureFolders()).root;

// ------------------------------------------------------------------ Firestore
const need = () => { if (!fb || !user) throw new Error('Chưa đăng nhập.'); };
export async function getProfile() {
  need();
  const s = await fb.fs.getDoc(fb.fs.doc(fb.db, 'users', user.uid));
  return s.exists() ? s.data() : {};
}
export async function saveProfile(patch) {
  need();
  await fb.fs.setDoc(fb.fs.doc(fb.db, 'users', user.uid), { ...patch, updatedAt: fb.fs.serverTimestamp() }, { merge: true });
}
/** Mã bài dạy từ tên file giáo án (Firestore không nhận "/" trong id). */
export const lessonId = (name) => encodeURIComponent(String(name).normalize('NFC')).replace(/\./g, '%2E').slice(0, 1400);
export async function listLessons() {
  need();
  const snap = await fb.fs.getDocs(fb.fs.collection(fb.db, 'users', user.uid, 'lessons'));
  const m = new Map(); snap.forEach((d) => m.set(d.id, d.data())); return m;
}
export async function saveLesson(name, patch) {
  need();
  await fb.fs.setDoc(fb.fs.doc(fb.db, 'users', user.uid, 'lessons', lessonId(name)),
    { name: String(name).normalize('NFC'), ...patch, updatedAt: fb.fs.serverTimestamp() }, { merge: true });
}

// ------------------------------------------------------------------ chẩn đoán (nút “Gửi cấu trúc Drive”)
const META_SCOPE = 'https://www.googleapis.com/auth/drive.metadata.readonly';
/**
 * Cây thư mục KeHoachGiangDay trên Drive, kể cả thư mục / file tạo bằng tay (drive.file không thấy được những thứ đó).
 * Xin quyền chỉ đọc tên file (drive.metadata.readonly) MỘT LẦN cho lần bấm này; mã truy cập không được lưu lại.
 * Trả về [{ path, folder, size, mine, id }].
 */
export async function scanDriveTree(limit = 5000) {
  if (!fb || !fb.a.currentUser) throw new Error('Chưa đăng nhập.');
  const p = new fb.auth.GoogleAuthProvider(); p.addScope(META_SCOPE); p.setCustomParameters({ prompt: 'consent' });
  let t;
  try { t = fb.auth.GoogleAuthProvider.credentialFromResult(await fb.auth.reauthenticateWithPopup(fb.a.currentUser, p)).accessToken; } catch (e) { throw new Error(authMsg(e)); }
  const get = async (qs) => {
    const out = []; let page = '';
    do {
      const u = new URL(DRIVE + '/files');
      u.searchParams.set('q', qs); u.searchParams.set('pageSize', '1000');
      u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,size,ownedByMe)');
      if (page) u.searchParams.set('pageToken', page);
      const r = await fetch(u, { headers: { Authorization: 'Bearer ' + t } });
      if (!r.ok) throw new Error('Google Drive báo lỗi ' + r.status + ' khi đọc cấu trúc (có thể chưa tick ô quyền xem tên file).');
      const j = await r.json(); out.push(...j.files); page = j.nextPageToken || '';
    } while (page);
    return out;
  };
  const out = [];
  const walk = async (f, path, depth) => {
    if (out.length >= limit) return;
    const folder = f.mimeType === FOLDER;
    out.push({ path, folder, size: +f.size || 0, mine: !!f.ownedByMe, id: f.id });
    if (!folder || depth > 6) return;
    for (const c of (await get(`'${q(f.id)}' in parents and trashed=false`)).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))) await walk(c, path + '/' + c.name.normalize('NFC'), depth + 1);
  };
  const roots = await get(`name='${ROOT_NAME}' and mimeType='${FOLDER}' and trashed=false`);
  for (const r of roots) await walk(r, ROOT_NAME + (roots.length > 1 ? ' [' + r.id.slice(-6) + ']' : ''), 0);
  if (!roots.length) for (const f of await get(`'root' in parents and mimeType='${FOLDER}' and trashed=false`)) out.push({ path: '(gốc My Drive)/' + f.name, folder: true, size: 0, mine: !!f.ownedByMe, id: f.id });
  return out;
}
/** Ghi báo cáo chẩn đoán vào Firestore: users/{uid}/debug/drive (ghi đè lần trước). */
export async function saveDebug(text, n) {
  need();
  await fb.fs.setDoc(fb.fs.doc(fb.db, 'users', user.uid, 'debug', 'drive'),
    { text: String(text).slice(0, 900000), n: n || 0, ua: navigator.userAgent.slice(0, 300), at: fb.fs.serverTimestamp() });
}

// ------------------------------------------------------------------ Google Picker (lấy file có sẵn trên Drive)
// Quyền drive.file chỉ thấy file trang tạo ra; file giáo viên kéo tay vào Drive phải được CHỌN qua Google Picker thì trang mới đọc được.
// Chọn một thư mục chỉ cho quyền với chính thư mục đó (không gồm file bên trong), nên phải mở từng thư mục và chọn hết (Ctrl+A).
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
let pickerReady = null;
function loadPicker() {
  if (!pickerReady) {
    pickerReady = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'https://apis.google.com/js/api.js';
      s.onload = () => window.gapi.load('picker', { callback: res, onerror: () => rej(new Error('Không tải được Google Picker.')) });
      s.onerror = () => rej(new Error('Không tải được Google Picker (kiểm tra mạng).'));
      document.head.appendChild(s);
    }).catch((e) => { pickerReady = null; throw e; });
  }
  return pickerReady;
}
/**
 * Mở Google Picker ở thư mục parentId, chọn nhiều (file .docx và thư mục). Trả về [{id, name, mimeType}] hoặc null nếu bấm Huỷ.
 */
export async function pick(parentId, title) {
  const t = token(); if (!t) throw new DriveAuthError('Cần kết nối lại Google Drive.');
  await loadPicker();
  const g = window.google.picker;
  const view = new g.DocsView(g.ViewId.DOCS).setParent(parentId).setIncludeFolders(true).setSelectFolderEnabled(true)
    .setMimeTypes(DOCX + ',' + FOLDER).setMode(g.DocsViewMode.LIST);
  return new Promise((res) => {
    new g.PickerBuilder().setOAuthToken(t).setDeveloperKey(conf.apiKey).setAppId(conf.messagingSenderId)
      .setOrigin(location.protocol + '//' + location.host).setLocale('vi').setTitle(title || 'Chọn giáo án')
      .enableFeature(g.Feature.MULTISELECT_ENABLED).addView(view)
      .setCallback((d) => {
        if (d.action === g.Action.PICKED) res((d.docs || []).map((x) => ({ id: x.id, name: x.name, mimeType: x.mimeType })));
        else if (d.action === g.Action.CANCEL) res(null);
      }).build().setVisible(true);
  });
}
/** Các mục trang đang thấy được ngay trong một thư mục (file và thư mục con). */
export async function children(folderId) {
  const out = []; let page = '';
  do {
    const u = new URL(DRIVE + '/files');
    u.searchParams.set('q', `'${q(folderId)}' in parents and trashed=false`);
    u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType)'); u.searchParams.set('pageSize', '1000');
    if (page) u.searchParams.set('pageToken', page);
    const j = await (await api(u)).json(); out.push(...j.files); page = j.nextPageToken || '';
  } while (page);
  return out;
}
export const isFolder = (x) => x.mimeType === FOLDER;

// ------------------------------------------------------------------ chuyển file kéo tay vào trang (dùng được trên iPad, không cần Picker)
const fullCache = new Map();
/** Mã truy cập này có quyền Drive đầy đủ không (người dùng có thể bỏ tick ở màn hình cấp quyền). */
async function hasFullAccess(t) {
  if (!fullCache.has(t)) {
    fullCache.set(t, fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(t))
      .then((r) => r.json()).then((j) => String(j.scope || '').split(' ').includes(FULL_SCOPE)).catch(() => false));
  }
  return fullCache.get(t);
}
const isDocx = (n) => /\.docx$/i.test(n) && !/^~\$/.test(n);
const SLIDE_MIME = /^application\/(vnd\.openxmlformats-officedocument\.presentationml\.presentation|vnd\.ms-powerpoint|pdf|vnd\.oasis\.opendocument\.presentation|vnd\.google-apps\.presentation)$/;
const isSlide = (x) => SLIDE_MIME.test(x.mimeType || '') || /\.(pptx?|ppsx|odp|pdf)$/i.test(x.name);
/** Chuẩn hoá tên để so khớp slide với giáo án: bỏ đuôi file, dấu, hoa/thường, ký tự lạ. */
const norm = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const kindOfSource = (n) => {
  const s = n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
  if (/phu\s*luc\s*(iii|3)\b/.test(s)) return 'ppct';
  if (/thoi[\s_-]*khoa[\s_-]*bieu|\btkb\b/.test(s)) return 'tkb';
  return '';
};
/**
 * Giáo án / thời khóa biểu / Phụ lục III kéo tay vào KeHoachGiangDay trên Drive: trang (quyền drive.file) không đọc được.
 * Xin quyền Drive đầy đủ MỘT LẦN (mã không lưu lại), sao chép thành file do trang tạo, giữ thư mục con
 * (giaoan/TOÁN 6/… → thư mục “TOÁN 6” của trang), rồi tuỳ chọn chuyển bản gốc vào Thùng rác (khôi phục được 30 ngày).
 * Chạy lại an toàn: file trùng tên đã có trong thư mục đích thì bỏ qua.
 * progress(msg). Trả về { copied, skipped, trashed, failed:[tên], oldDoc:[tên .doc] }.
 */
export async function adoptManualFiles(progress, trashOriginals, silent) {
  if (!fb || !fb.a.currentUser) throw new Error('Chưa đăng nhập.');
  const f = await ensureFolders();
  // Đã đăng nhập với quyền Drive đầy đủ thì dùng luôn mã đó (tự động, không hiện cửa sổ); không thì (nút bấm tay) xin quyền một lần
  let t = token();
  if (!(t && await hasFullAccess(t))) {
    if (silent) return null;
    const p = new fb.auth.GoogleAuthProvider(); p.addScope(FULL_SCOPE); p.setCustomParameters({ prompt: 'consent' });
    try { t = fb.auth.GoogleAuthProvider.credentialFromResult(await fb.auth.reauthenticateWithPopup(fb.a.currentUser, p)).accessToken; } catch (e) { throw new Error(authMsg(e)); }
  }
  const call = async (url, opt = {}) => {
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
    if (!r.ok) {
      let m = r.status + ''; try { m = (await r.json()).error.message || m; } catch (e) { /* */ }
      throw new Error('Google Drive báo lỗi: ' + m + (r.status === 403 ? ' — bấm lại nút và tick ô quyền Google Drive ở màn hình cấp quyền.' : ''));
    }
    return r;
  };
  const kids = async (parent) => {
    const out = []; let page = '';
    do {
      const u = new URL(DRIVE + '/files');
      u.searchParams.set('q', `'${q(parent)}' in parents and trashed=false`); u.searchParams.set('pageSize', '1000');
      u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,ownedByMe,appProperties)');
      if (page) u.searchParams.set('pageToken', page);
      const j = await (await call(u)).json(); out.push(...j.files); page = j.nextPageToken || '';
    } while (page);
    return out;
  };
  const visible = new Set((await listTree(f.root)).map((x) => x.id));      // file trang đã đọc được: bỏ qua
  const appRoots = new Set(Object.values(f));
  // thư mục đích (của trang) theo đường dẫn, và tên file đã có trong đó
  const dest = new Map(); const names = new Map();
  const destFor = async (dir) => {
    if (dest.has(dir)) return dest.get(dir);
    let id = f.giaoan;
    for (const seg of dir.split('/').filter(Boolean)) {
      const ex = (await kids(id)).find((x) => x.mimeType === FOLDER && x.name.normalize('NFC') === seg && x.appProperties && x.appProperties.kind === APPDIR);
      id = ex ? ex.id : (await (await call(DRIVE + '/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: seg, mimeType: FOLDER, parents: [id], appProperties: { kind: APPDIR } }) })).json()).id;
    }
    dest.set(dir, id); return id;
  };
  const namesIn = (id) => { if (!names.has(id)) names.set(id, kids(id).then((l) => new Set(l.filter((x) => x.mimeType !== FOLDER).map((x) => x.name.normalize('NFC'))))); return names.get(id); };

  // 1) gom việc: giaoan (giữ thư mục con) + thời khóa biểu / Phụ lục III ở nguon, kehoach
  const jobs = []; const manualDirs = []; const oldDoc = []; let skipped = 0;
  const walk = async (folderId, dir, area) => {
    for (const x of await kids(folderId)) {
      const name = x.name.normalize('NFC');
      if (x.mimeType === FOLDER) {
        if (x.appProperties && x.appProperties.kind === APPDIR) continue;          // thư mục của trang
        manualDirs.push(x.id); await walk(x.id, dir ? dir + '/' + name : name, area); continue;
      }
      if (visible.has(x.id) || !x.ownedByMe) { skipped++; continue; }
      if (/\.doc$/i.test(name)) { oldDoc.push(name); continue; }
      if (!isDocx(name)) continue;
      if (area === 'giaoan') jobs.push({ x, name, dir, kind: 'giaoan' });
      else { const k = kindOfSource(name); if (k) jobs.push({ x, name, dir: '', kind: k, nguon: true }); }
    }
  };
  progress('Đang xem các thư mục trên Drive…');
  await walk(f.giaoan, '', 'giaoan');
  await walk(f.nguon, '', 'nguon');
  await walk(f.kehoach, '', 'kehoach');

  // 2) sao chép (4 file cùng lúc)
  let copied = 0; let done = 0; const failed = []; const moved = [];
  const work = jobs.slice();
  const one = async (j) => {
    try {
      const parent = j.nguon ? f.nguon : await destFor(j.dir);
      const have = await namesIn(parent);
      if (have.has(j.name)) { skipped++; if (j.x.ownedByMe) moved.push(j.x.id); return; }   // đã chuyển lần trước
      have.add(j.name);
      await call(`${DRIVE}/files/${encodeURIComponent(j.x.id)}/copy?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: j.name, parents: [parent], appProperties: { kind: j.kind } }) });
      copied++; if (j.x.ownedByMe) moved.push(j.x.id);
    } catch (e) { console.error(e); failed.push(j.name); }
    progress('Đang chuyển giáo án ' + (++done) + '/' + jobs.length + '…');
  };
  for (const j of jobs.filter((j) => j.dir)) await destFor(j.dir);    // tạo thư mục đích trước, tránh tạo trùng khi chạy song song
  await Promise.all([0, 1, 2, 3].map(async () => { while (work.length) await one(work.shift()); }));

  // 3) bản gốc → Thùng rác; thư mục kéo tay trống thì cũng vào Thùng rác
  let trashed = 0;
  if (trashOriginals) {
    for (const id of moved) {
      try { await call(`${DRIVE}/files/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); trashed++; } catch (e) { console.error(e); }
      progress('Đang dọn bản gốc ' + trashed + '/' + moved.length + '…');
    }
    for (const id of manualDirs.reverse()) {                            // thư mục sâu trước
      if (appRoots.has(id)) continue;
      try { if (!(await kids(id)).length) { await call(`${DRIVE}/files/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); } } catch (e) { console.error(e); }
    }
  }
  return { copied, skipped, trashed, failed, oldDoc };
}

/**
 * Đồng bộ slide với Drive, KHÔNG sao chép: đọc trực tiếp thư mục slide (của trang, và thư mục “slide” tạo tay trong KeHoachGiangDay
 * hoặc ở My Drive), rồi gắn link vào bài dạy có cùng tên giáo án. Bài đã có slide thì giữ nguyên.
 * Cần quyền Drive đầy đủ (xin lúc đăng nhập); chưa có thì trả về null. t: mã truy cập đã có (tuỳ chọn).
 * Trả về { total, linked, unmatched:[tên slide] }.
 */
export async function syncSlides(progress, t) {
  if (!fb || !fb.a.currentUser) return null;
  t = t || token();
  if (!(t && await hasFullAccess(t))) return null;
  const f = await ensureFolders();
  const kids = async (parent) => {
    const out = []; let page = '';
    do {
      const u = new URL(DRIVE + '/files');
      u.searchParams.set('q', `'${q(parent)}' in parents and trashed=false`); u.searchParams.set('pageSize', '1000');
      u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,webViewLink,appProperties)');
      if (page) u.searchParams.set('pageToken', page);
      const r = await fetch(u, { headers: { Authorization: 'Bearer ' + t } });
      if (!r.ok) throw new Error('Google Drive báo lỗi ' + r.status + ' khi đọc thư mục slide.');
      const j = await r.json(); out.push(...j.files); page = j.nextPageToken || '';
    } while (page);
    return out;
  };
  const isSlideDir = (x) => x.mimeType === FOLDER && norm(x.name) === 'slide';
  const roots = new Set([f.slide]);                                    // thư mục của trang + thư mục “slide” tạo tay
  for (const x of (await kids(f.root)).concat(await kids('root'))) if (isSlideDir(x)) roots.add(x.id);
  const slides = []; const seen = new Set();
  const walk = async (id, dir, depth) => {
    for (const x of await kids(id)) {
      if (x.mimeType === FOLDER) { if (depth < 6) await walk(x.id, (dir ? dir + '/' : '') + x.name.normalize('NFC'), depth + 1); continue; }
      if (isSlide(x) && !seen.has(x.id)) { seen.add(x.id); slides.push({ ...x, dir }); }
    }
  };
  progress('Đang đọc thư mục slide trên Drive…');
  for (const id of roots) await walk(id, '', 0);
  const [ga, have] = await Promise.all([listTree(f.giaoan), listLessons()]);
  const { links, unmatched } = matchSlides(slides, ga, have);
  let linked = 0;
  for (const { key, slide: s } of links) {
    progress('Đang gắn slide vào bài dạy ' + (linked + 1) + '/' + links.length + '…');
    await saveLesson(key, { slideUrl: s.webViewLink || 'https://drive.google.com/file/d/' + s.id + '/view', slideFileId: s.id });
    linked++;
  }
  return { total: slides.length, linked, unmatched };
}
/**
 * Hàm thuần (không gọi mạng, dễ kiểm thử): ghép slide với giáo án theo tên.
 * slides, giaoan: [{ name, dir, id, mimeType, webViewLink }] như listTree trả về; have: Map lessonId -> dữ liệu bài (slideUrl…).
 * Trả về { links: [{ key: “TOÁN 8/Bài 1.docx”, slide }], unmatched: [tên slide] }.
 */
export function matchSlides(slides, giaoan, have) {
  const lessons = giaoan.filter((x) => isDocx(x.name)).map((x) => {
    const n = x.name.normalize('NFC'); return { key: (x.dir ? x.dir + '/' : '') + n, title: norm(n), dir: norm(x.dir || '') };
  });
  const links = []; const unmatched = []; const used = new Set();
  for (const s of slides) {
    if (!isSlide(s)) continue;
    const t = norm(s.name); const d = norm(s.dir || '');
    let c = lessons.filter((l) => l.title === t);
    if (c.length > 1 && d) c = c.filter((l) => l.dir === d || l.dir.endsWith(' ' + d) || d.endsWith(' ' + l.dir));
    if (c.length !== 1) { unmatched.push((s.dir ? s.dir + '/' : '') + s.name.normalize('NFC')); continue; }
    const cur = have.get(lessonId(c[0].key));
    if ((cur && cur.slideUrl) || used.has(c[0].key)) continue;     // đã có slide: giữ nguyên
    used.add(c[0].key); links.push({ key: c[0].key, slide: s });
  }
  return { links, unmatched };
}

const api_ = { status, signIn, signOut, connectDrive, ensureFolders, list, listTree, download, upload, trash, folderLink, getProfile, saveProfile, listLessons, saveLesson, lessonId, scanDriveTree, saveDebug, pick, children, isFolder, adoptManualFiles, syncSlides, matchSlides, DriveAuthError, SUB };
window.KHCloud = api_;
init().catch((e) => { console.error(e); state = 'off'; emit(); });
