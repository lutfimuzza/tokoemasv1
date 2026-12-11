import express from "express";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env";
import { UPLOAD_ROOT } from "./middleware/upload";
import { authenticate } from "./middleware/auth";
import { auditInterceptor } from "./middleware/auditInterceptor";
import { errorHandler, notFound } from "./middleware/error";
import { authRouter } from "./modules/auth.routes";
import { settingsRouter } from "./modules/settings.routes";
import { masterRouter } from "./modules/master.routes";
import { customersRouter } from "./modules/customers.routes";
import { itemsRouter } from "./modules/items.routes";
import { inventoryRouter } from "./modules/inventory.routes";
import { posRouter } from "./modules/pos.routes";
import { reportsRouter } from "./modules/reports.routes";
import { adminRouter } from "./modules/admin.routes";
import { cmsRouter } from "./modules/cms.routes";
import { servicesRouter } from "./modules/services.routes";
import { financeRouter } from "./modules/finance.routes";

const isExpressRoute = (p: string) =>
  p === "/api/health" ||
  p === "/api/auth/login" ||
  p === "/api/auth/logout" ||
  p === "/api/auth/me" ||
  /^\/api\/(settings|master|customers|items|inventory|pos|reports|admin|cms|services|finance)(\/|$)/.test(p) ||
  p.startsWith("/uploads/");

export function createApp(nextHandler?: (req: express.Request, res: express.Response) => unknown) {
  const app = express();

  app.set("trust proxy", true);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: nextHandler ? false : undefined,
    })
  );
  // maxAge: browser menyimpan hasil preflight (OPTIONS) sehingga tidak ada request OPTIONS ganda di tiap panggilan API
  app.use(cors({ origin: env.CORS_ORIGIN.split(","), credentials: true, maxAge: 86400 }));
  // Kompres respons JSON API (gzip) agar daftar besar lebih cepat sampai; Next.js sudah mengompres sendiri.
  app.use("/api", compression());
  // Log request hanya untuk API/error; hindari log aset statis agar tidak membebani disk/console
  app.use(
    morgan(process.env.NODE_ENV === "production" ? "tiny" : "dev", {
      skip: (req, res) => !req.originalUrl.startsWith("/api") && res.statusCode < 400,
    })
  );

  // Jika mode single-app aktif, serahkan semua route non-API Express (termasuk NextAuth & halaman Next.js) sebelum express.json().
  if (nextHandler) {
    app.use((req, res, next) => {
      if (isExpressRoute(req.path)) return next();
      return nextHandler(req, res);
    });
  }

  app.use(express.json({ limit: "2mb" }));
  app.use("/uploads", express.static(UPLOAD_ROOT, { maxAge: "7d" }));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  app.use("/api/auth", authRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/cms", cmsRouter);

  // Route terproteksi: semua mutasi otomatis dicatat audit log.
  app.use("/api/master", authenticate, auditInterceptor, masterRouter);
  app.use("/api/customers", authenticate, auditInterceptor, customersRouter);
  app.use("/api/items", authenticate, auditInterceptor, itemsRouter);
  app.use("/api/inventory", authenticate, auditInterceptor, inventoryRouter);
  app.use("/api/pos", authenticate, auditInterceptor, posRouter);
  app.use("/api/services", authenticate, auditInterceptor, servicesRouter);
  app.use("/api/finance", authenticate, auditInterceptor, financeRouter);
  app.use("/api/reports", authenticate, reportsRouter);
  app.use("/api/admin", authenticate, auditInterceptor, adminRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
