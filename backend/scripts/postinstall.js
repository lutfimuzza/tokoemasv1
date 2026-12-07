const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const runNode = (scriptPath, args, cwd) =>
  execFileSync(process.execPath, [scriptPath, ...args], { cwd, stdio: "inherit" });

function resolveNpmCli() {
  const candidates = [
    process.env.npm_execpath,
    path.resolve(path.dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js"),
    path.resolve(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

const backendDir = path.resolve(__dirname, "..");
runNode(path.join(backendDir, "node_modules/prisma/build/index.js"), ["generate"], backendDir);
runNode(path.join(backendDir, "node_modules/typescript/bin/tsc"), [], backendDir);

if (process.env.SERVE_FRONTEND === "true") {
  const frontendDir = path.resolve(backendDir, "../frontend");
  if (!fs.existsSync(path.join(frontendDir, "package.json"))) {
    const parentDir = path.resolve(backendDir, "..");
    const siblings = fs.existsSync(parentDir) ? fs.readdirSync(parentDir) : [];
    console.warn("==> Folder frontend tidak ditemukan di:", frontendDir, "Isi parent:", siblings);
  } else {
    console.log("==> Building frontend for single-app deployment...");

    const npmCli = resolveNpmCli();
    if (!npmCli) {
      throw new Error("npm-cli.js tidak ditemukan untuk menginstal dependensi frontend.");
    }
    runNode(npmCli, ["install", "--legacy-peer-deps"], frontendDir);
    runNode(path.join(frontendDir, "node_modules/next/dist/bin/next"), ["build"], frontendDir);

    // Salin hasil build frontend ke dalam backend/frontend-app agar ikut ter-publish oleh Hostinger
    const targetDir = path.join(backendDir, "frontend-app");
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.mkdirSync(targetDir, { recursive: true });

    for (const name of [".next", "node_modules"]) {
      const src = path.join(frontendDir, name);
      if (fs.existsSync(src)) fs.renameSync(src, path.join(targetDir, name));
    }
    for (const name of ["public", "package.json", "next.config.ts", "tsconfig.json"]) {
      const src = path.join(frontendDir, name);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(targetDir, name), { recursive: true });
    }
    console.log("==> Frontend siap di:", targetDir);
  }
}
