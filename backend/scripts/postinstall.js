const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: "inherit" });

const backendDir = path.resolve(__dirname, "..");
run("npx prisma generate", backendDir);
run("npx tsc", backendDir);

if (process.env.SERVE_FRONTEND === "true") {
  const frontendDir = path.resolve(backendDir, "../frontend");
  console.log("==> Building frontend for single-app deployment...");
  run("npm install --legacy-peer-deps", frontendDir);
  run("npm run build", frontendDir);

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
