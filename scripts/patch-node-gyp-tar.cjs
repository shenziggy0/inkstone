const fs = require('node:fs');
const path = require('node:path');
const { hash, randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');

const modules = path.join(fs.realpathSync(path.join(__dirname, '..')), 'node_modules');
function localFile(file) {
  const resolved = fs.realpathSync(file);
  if (!resolved.startsWith(modules + path.sep)) {
    throw new Error(`拒绝修改项目 node_modules 以外的依赖：${resolved}`);
  }
  return resolved;
}

function patch() {
  const builder = path.join(modules, 'electron-builder', 'package.json');
  if (!fs.existsSync(builder)) return; // npm ci --omit=dev 不会安装打包工具。
  let from = createRequire(localFile(builder));
  for (const consumer of ['app-builder-lib', '@electron/rebuild']) {
    from = createRequire(localFile(from.resolve(consumer)));
  }
  const gyp = localFile(from.resolve('node-gyp/package.json'));
  const install = localFile(path.join(path.dirname(gyp), 'lib', 'install.js'));
  const tar = localFile(createRequire(install).resolve('tar/package.json'));
  const gypVersion = JSON.parse(fs.readFileSync(gyp, 'utf8')).version;
  const tarVersion = JSON.parse(fs.readFileSync(tar, 'utf8')).version;
  if (gypVersion !== '12.4.0' || tarVersion !== '8.1.0') {
    throw new Error(`请重新验证头文件下载兼容性：预期 node-gyp 12.4.0 / tar 8.1.0，实际 ${gypVersion} / ${tarVersion}`);
  }

  // 仅修改已验证的上游源码。tar 8 需要显式传入流，原有校验和过滤流程仍由 node-gyp 执行。
  const source = fs.readFileSync(install, 'utf8');
  const digest = hash('sha256', source);
  const patchedHash = '5088912079dc07ac47ee0b12caa716aa5909f2d10fcb1c317bf134ca6b0bea5e';
  if (digest === patchedHash) return;
  if (digest !== 'f0a0017fec48692a8eb8922b6eaff8d12f4a4eb1af4e42f23efa3e8797dff2c3') {
    throw new Error(`node-gyp 的 install.js 与已验证版本不符，请检查 ${install}（SHA-256 ${digest}）`);
  }
  const patched = source.replace('              tar.extract({\n                strip: 1,',
    '              async input => tar.extract({\n                input,\n                strip: 1,');
  if (hash('sha256', patched) !== patchedHash) throw new Error('node-gyp 头文件解包补丁校验失败。');

  const temporary = `${install}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, patched, { flag: 'wx', mode: fs.statSync(install).mode });
    fs.renameSync(temporary, install);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

patch();
