"use strict";

/**
 * Windows-only dev preload for Next.js 16.5.3.
 *
 * Next.js's built-in renameSyncWithRetry() retries 101 times synchronously with
 * 0ms delay, exhausting retries before Windows Defender / file watchers release
 * handles on newly written `.next/dev/server/*.js` manifests.
 *
 * This wrapper applies ONLY to paths inside `.next\dev\` during `next dev`
 * and adds short Atomics.wait backoff retries on EPERM/EACCES/EBUSY.
 */
if (process.platform === "win32") {
  const fs = require("node:fs");
  const path = require("node:path");
  const origRenameSync = fs.renameSync.bind(fs);
  const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
  const NEXT_DEV_SEGMENT = `${path.sep}.next${path.sep}dev${path.sep}`;
  const MAX_WAIT_MS = 3000;

  function isNextDevPath(target) {
    if (typeof target !== "string") return false;
    return target.includes(NEXT_DEV_SEGMENT) || target.includes("/.next/dev/");
  }

  function isTransientLockError(err) {
    return Boolean(
      err && (err.code === "EPERM" || err.code === "EACCES" || err.code === "EBUSY"),
    );
  }

  fs.renameSync = function patchedRenameSync(oldPath, newPath) {
    if (!isNextDevPath(String(oldPath)) && !isNextDevPath(String(newPath))) {
      return origRenameSync(oldPath, newPath);
    }

    const start = Date.now();
    let delayMs = 10;

    while (true) {
      try {
        return origRenameSync(oldPath, newPath);
      } catch (err) {
        const elapsed = Date.now() - start;
        if (!isTransientLockError(err) || elapsed >= MAX_WAIT_MS) {
          throw err;
        }
        Atomics.wait(sleepBuf, 0, 0, Math.min(delayMs, MAX_WAIT_MS - elapsed));
        delayMs = Math.min(delayMs * 2, 100);
      }
    }
  };
}

