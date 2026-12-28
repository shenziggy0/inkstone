// Decides whether an inserted image should be uploaded automatically.
// Mirrors Typora's Image preferences:
//   - imageInsertAction === 'upload' + applyLocalImages / applyOnlineImages
//   - autoUploadYaml lets leading YAML front matter opt in per document:
//       typora-copy-images-to: upload        (or ipic)
//       typora-upload-image: true
//       typora-image-uploader: picgo|piclist|custom
const { frontMatterScalar } = require('./front-matter.mjs');

const UPLOADERS = ['none', 'picgo', 'piclist', 'custom'];

/**
 * @param {{ preferences: object, content?: string, local?: boolean }} options
 * @returns {{ upload: boolean, reason?: string, config?: object }}
 */
function autoUploadPolicy({ preferences = {}, content = '', local = true } = {}) {
  const yamlEnabled = preferences.autoUploadYaml === true;
  const copyTo = yamlEnabled ? frontMatterScalar(content, 'typora-copy-images-to') : null;
  const uploadFlag = yamlEnabled ? frontMatterScalar(content, 'typora-upload-image') : null;
  const yamlUpload = yamlEnabled && (copyTo === 'upload' || copyTo === 'ipic' || uploadFlag === 'true');
  const action = yamlUpload ? 'upload' : (preferences.imageInsertAction || 'assets');
  if (action !== 'upload') return { upload: false, reason: 'action' };
  if (local ? preferences.applyLocalImages !== true : preferences.applyOnlineImages !== true) {
    return { upload: false, reason: 'scope' };
  }
  const config = { ...preferences };
  const yamlUploader = yamlEnabled ? frontMatterScalar(content, 'typora-image-uploader') : null;
  if (yamlUploader && UPLOADERS.includes(yamlUploader) && yamlUploader !== 'none') config.imageUploader = yamlUploader;
  if (!config.imageUploader || config.imageUploader === 'none') return { upload: false, reason: 'uploader' };
  return { upload: true, config };
}

module.exports = { autoUploadPolicy, UPLOADERS };
