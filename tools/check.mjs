// Kiểm tra nhanh trước khi deploy (không cần mạng): cú pháp mọi file JS, JSON hợp lệ,
// các file trang web tham chiếu tới đều tồn tại, và không lỡ commit js/firebase-config.js.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const skip = new Set(['node_modules', '.git', '.firebase', 'vendor']);
const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    if (skip.has(n) || n.startsWith('.') && n !== '.github') continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  }
})(root);

let bad = 0;
const fail = (m) => { console.error('✘ ' + m); bad++; };
for (const f of files.filter((x) => /\.(m?js)$/.test(x))) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { fail(relative(root, f) + ': ' + String(e.stderr).split('\n').slice(0, 5).join(' ')); }
}
for (const f of files.filter((x) => /\.json$/.test(x))) {
  try { JSON.parse(readFileSync(f, 'utf8')); } catch (e) { fail(relative(root, f) + ': JSON lỗi: ' + e.message); }
}
for (const f of files.filter((x) => /\.html$/.test(x) && !x.replaceAll('\\', '/').includes('/tests/'))) {
  const html = readFileSync(f, 'utf8');
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"#:]+?)(?:\?[^"]*)?"/g)) {
    if (ref === './' || ref.startsWith('//')) continue;
    if (!existsSync(join(root, ref))) fail(relative(root, f) + ': thiếu file ' + ref);
  }
}
try {
  const tracked = execFileSync('git', ['ls-files', 'js/firebase-config.js'], { cwd: root }).toString().trim();
  if (tracked) fail('js/firebase-config.js không được commit (sinh từ GitHub Secrets khi deploy).');
} catch (e) { /* không phải git repo */ }
console.log(bad ? bad + ' lỗi' : 'Kiểm tra OK: ' + files.length + ' file');
process.exit(bad ? 1 : 0);
