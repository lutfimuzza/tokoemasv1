import { AuditAction, Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";

type Client = Prisma.TransactionClient | typeof prisma;

export interface AuditInput {
  userId?: string | null;
  branchId?: string | null;
  action: AuditAction;
  module: string;
  recordId?: string | null;
  detail?: unknown;
  ip?: string | null;
}

/** Helper manual audit log (bisa dipakai di dalam $transaction dengan meneruskan tx). */
export async function writeAudit(input: AuditInput, client: Client = prisma) {
  try {
    await client.auditLog.create({
      data: {
        userId: input.userId ?? null,
        branchId: input.branchId ?? null,
        action: input.action,
        module: input.module,
        recordId: input.recordId ?? null,
        detail: (input.detail ?? undefined) as Prisma.InputJsonValue | undefined,
        ip: input.ip ?? null,
      },
    });
  } catch (e) {
    console.error("Audit log gagal:", e);
  }
}
