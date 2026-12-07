const { execSync } = require("child_process");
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
}
