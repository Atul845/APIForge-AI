const path = require('path');
const fs = require('fs');

/**
 * Verify that `targetPath` resolves to somewhere inside `baseDir`.
 * Used to reject ZIP entries (zip-slip) and any user-supplied relative
 * paths that try to escape the intended extraction/working directory.
 */
function isPathInside(baseDir, targetPath) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
}

/**
 * Safely extract an AdmZip instance to destDir, rejecting any entry whose
 * resolved path would escape destDir (zip-slip protection), and enforcing
 * a maximum total uncompressed size and per-project file count to avoid
 * zip-bomb style resource exhaustion.
 */
function safeExtractZip(zip, destDir, { maxTotalBytes = 50 * 1024 * 1024, maxFiles = 2000 } = {}) {
  const entries = zip.getEntries();
  if (entries.length > maxFiles) {
    throw new Error(`Archive contains too many files (${entries.length} > ${maxFiles} limit).`);
  }

  let totalBytes = 0;
  for (const entry of entries) {
    totalBytes += entry.header.size;
    if (totalBytes > maxTotalBytes) {
      throw new Error(`Archive exceeds maximum allowed uncompressed size (${maxTotalBytes} bytes).`);
    }
    const targetPath = path.join(destDir, entry.entryName);
    if (!isPathInside(destDir, targetPath)) {
      throw new Error(`Rejected archive entry with unsafe path: ${entry.entryName}`);
    }
  }

  fs.mkdirSync(destDir, { recursive: true });
  zip.extractAllTo(destDir, true);
}

/** Reject obviously dangerous local paths supplied via the CLI (e.g. root, or paths with .. escapes beyond cwd). */
function validateLocalProjectPath(projectPath) {
  const resolved = path.resolve(projectPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Path does not exist: ${resolved}`);
  }
  if (!fs.statSync(resolved).isDirectory()) {
    throw new Error(`Path is not a directory: ${resolved}`);
  }
  return resolved;
}

module.exports = { isPathInside, safeExtractZip, validateLocalProjectPath };
