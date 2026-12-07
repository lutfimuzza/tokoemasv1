import express from "express";
import cors from "cors";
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

export const app = express();

app.set("trust proxy", true);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.CORS_ORIGIN.split(","), credentials: true }));
app.use(morgan("dev"));
app.use(express.json({ limit: "2mb" }));
app.use("/uploads", express.static(UPLOAD_ROOT, { maxAge: "7d" }));

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.use("/api/auth", authRouter);
app.use("/api/settings", settingsRouter);

// Route terproteksi: semua mutasi otomatis dicatat audit log.
app.use("/api/master", authenticate, auditInterceptor, masterRouter);
app.use("/api/customers", authenticate, auditInterceptor, customersRouter);
app.use("/api/items", authenticate, auditInterceptor, itemsRouter);
app.use("/api/inventory", authenticate, auditInterceptor, inventoryRouter);
app.use("/api/pos", authenticate, auditInterceptor, posRouter);
app.use("/api/reports", authenticate, reportsRouter);
app.use("/api/admin", authenticate, auditInterceptor, adminRouter);

app.use(notFound);
app.use(errorHandler);
