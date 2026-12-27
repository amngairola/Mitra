import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(scriptDir, "..");

// Clean up any orphaned atomic temp manifests left behind by prior interrupted dev runs.
const devServerDir = path.join(webDir, ".next", "dev", "server");
if (fs.existsSync(devServerDir)) {
  try {
    for (const entry of fs.readdirSync(devServerDir)) {
      if (entry.includes(".tmp.")) {
        fs.rmSync(path.join(devServerDir, entry), { force: true });
      }
    }
  } catch {
    // Non-fatal; Next.js handles stale temp files on its own.
  }
}

const env = { ...process.env };
if (process.platform === "win32") {
  // Forward slashes prevent NODE_OPTIONS quote parser from stripping Windows backslashes.
  const preloadPath = path.join(scriptDir, "dev-win-fs.cjs").replace(/\\/g, "/");
  const flag = `--require "${preloadPath}"`;
  env.NODE_OPTIONS = env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ${flag}` : flag;
}

const nextBin = require.resolve("next/dist/bin/next", { paths: [webDir] });
const args = [nextBin, "dev", "--port", "3000", ...process.argv.slice(2)];

const child = spawn(process.execPath, args, {
  cwd: webDir,
  env,
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal);
    }
  });
}

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
