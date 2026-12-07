import fs from "fs";
import path from "path";
import { createApp } from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";

function resolveFrontendDir() {
  const candidates = [
    path.resolve(__dirname, "../../frontend-app"),
    path.resolve(process.cwd(), "frontend-app"),
    path.resolve(__dirname, "../../../frontend"),
    path.resolve(process.cwd(), "../frontend"),
    path.resolve(process.cwd(), "frontend"),
  ];
  return candidates.find((d) => fs.existsSync(path.join(d, ".next"))) ?? candidates[0];
}

async function start() {
  let nextHandler: any;

  if (process.env.SERVE_FRONTEND === "true") {
    const frontendDir = resolveFrontendDir();
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const next = require(path.join(frontendDir, "node_modules/next"));
      const nextApp = next({ dev: false, dir: frontendDir });
      await nextApp.prepare();
      nextHandler = nextApp.getRequestHandler();
      console.log("Frontend Next.js siap dilayani dari Express:", frontendDir);
    } catch (err) {
      console.error("Gagal memuat Frontend Next.js dari", frontendDir, err);
    }
  }

  const app = createApp(nextHandler);
  const server = app.listen(env.PORT, () => console.log(`Server berjalan di http://localhost:${env.PORT}`));

  const shutdown = async () => {
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err) => {
  console.error("Gagal menjalankan server:", err);
  process.exit(1);
});
