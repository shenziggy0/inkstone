// Image upload through a user-configured local uploader (PicGo, PicList or a
// custom command). Everything runs as a child process on this machine; no
// built-in network client is involved. The uploaded URL is read from the last
// http(s) URL printed to stdout (or stderr) by the uploader.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);

/** Last http(s) URL in an uploader's console output, without trailing punctuation. */
function extractUploadedURL(output) {
  const urls = String(output ?? '').match(/https?:\/\/[^\s"'<>]+/g);
  if (!urls?.length) return null;
  return urls[urls.length - 1].replace(/[),.;]+$/, '');
}

function shellQuote(value, platform = process.platform) {
  const text = String(value);
  if (platform === 'win32') return `"${text.replace(/"/g, '""')}"`;
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/** Resolve the uploader settings into one executable + argument list. */
function uploadInvocation(config, file, platform = process.platform) {
  const uploader = config?.imageUploader || 'none';
  if (uploader === 'none') throw new Error('请先在偏好设置中选择图片上传服务。');
  if (uploader === 'picgo' || uploader === 'piclist') {
    const executable = String(config.picgoPath || '').trim() || (uploader === 'picgo' ? 'picgo' : 'piclist');
    if (platform === 'win32' && !/\.(?:exe|com)$/i.test(executable)) {
      const line = `${shellQuote(executable, 'win32')} upload ${shellQuote(file, 'win32')}`;
      return { command: 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], windowsVerbatimArguments: true };
    }
    return { command: executable, args: ['upload', file] };
  }
  if (uploader === 'custom') {
    const template = String(config.imageUploadCommand || '').trim();
    if (!template) throw new Error('请先在偏好设置中填写自定义上传命令。');
    const quoted = shellQuote(file, platform);
    const line = /\{file\}/.test(template) ? template.replaceAll('{file}', quoted) : `${template} ${quoted}`;
    if (platform === 'win32') return { command: 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], windowsVerbatimArguments: true };
    return { command: '/bin/sh', args: ['-c', line] };
  }
  throw new Error('不支持的图片上传服务。');
}

async function uploadImageFile(config, file, { timeout = 60000, runCommand = run } = {}) {
  const { command, args, windowsVerbatimArguments } = uploadInvocation(config, file);
  let stdout, stderr;
  try {
    const options = { timeout, maxBuffer: 4 * 1024 * 1024 };
    if (windowsVerbatimArguments === true) options.windowsVerbatimArguments = true;
    ({ stdout, stderr } = await runCommand(command, args, options));
  } catch (error) {
    const detail = String(error?.stderr || error?.message || '').trim().slice(0, 400);
    throw new Error(`图片上传失败：${detail || '上传命令未能完成'}`);
  }
  const url = extractUploadedURL(stdout) || extractUploadedURL(stderr);
  if (!url) throw new Error('无法从上传命令输出中获取图片地址。');
  return url;
}

/** Upload several references sequentially; one failure never blocks the rest. */
async function uploadImages(config, refs, resolveFile) {
  const map = {};
  const failures = [];
  for (const ref of refs) {
    try {
      const file = await resolveFile(ref);
      map[ref] = await uploadImageFile(config, file);
    } catch (error) {
      failures.push({ ref, message: error.message || '图片上传失败。' });
    }
  }
  return { map, failures };
}

module.exports = { extractUploadedURL, shellQuote, uploadInvocation, uploadImageFile, uploadImages };
