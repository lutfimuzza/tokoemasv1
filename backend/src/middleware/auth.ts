import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { HttpError } from "../utils/http";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  roleCode: string;
  branchId: string | null;
  branchName: string | null;
  permissions: string[]; // daftar route path menu yang boleh diakses
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const signToken = (u: AuthUser) =>
  jwt.sign(u, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return next(new HttpError(401, "Token tidak ditemukan"));
  try {
    req.user = jwt.verify(h.slice(7), env.JWT_SECRET) as AuthUser;
    next();
  } catch {
    next(new HttpError(401, "Token tidak valid atau kedaluwarsa"));
  }
}
