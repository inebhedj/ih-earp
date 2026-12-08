const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function makeTempDir(tempDirs = null, prefix = 'ihearp-') {
  const dir = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  );
  if (tempDirs) {
    tempDirs.push(dir);
  }
  return dir;
}

async function cleanupTempDirs(tempDirs) {
  while (tempDirs.length) {
    await fs.promises.rm(tempDirs.pop(), {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50
    });
  }
}

module.exports = { makeTempDir, cleanupTempDirs };
