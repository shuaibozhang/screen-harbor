import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFile, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

const destination = process.env.SCREENHARBOR_SHARED_INSTALLER;
const installLocally = process.env.SCREENHARBOR_INSTALL_AFTER_PACKAGE === "1";
if (destination || installLocally) {
  const { productName, version } = JSON.parse(await readFile("src-tauri/tauri.conf.json", "utf8"));
  const source = path.join(
    process.env.CARGO_TARGET_DIR || "target", "release", "bundle", "nsis",
    `${productName}_${version}_x64-setup.exe`,
  );
  if (destination) {
    const temporary = `${destination}.${randomUUID()}.tmp`;
    try {
      await copyFile(source, temporary);
      await rename(temporary, destination);
      console.log(`安装包已更新：${destination}`);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  if (installLocally) {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", "scripts/install-local-build.ps1", "-Installer", path.resolve(source), "-Version", version],
      { stdio: "inherit", windowsHide: true });
  }
}
