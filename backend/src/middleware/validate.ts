import { NextFunction, Request, Response } from "express";
import { ZodTypeAny } from "zod";
import { HttpError } from "../utils/http";

export const validate =
  (schemas: { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny }) =>
  (req: Request, _res: Response, next: NextFunction) => {
    for (const key of ["body", "query", "params"] as const) {
      const s = schemas[key];
      if (!s) continue;
      const r = s.safeParse(req[key]);
      if (!r.success) return next(new HttpError(422, "Validasi gagal", r.error.flatten()));
      if (key === "query") Object.assign(req.query, r.data);
      else (req as any)[key] = r.data;
    }
    next();
  };
