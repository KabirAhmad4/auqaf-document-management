import { PrismaClient, Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ?? new PrismaClient({ log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export type Tx = Prisma.TransactionClient;
export type RlsRole = "SUPER_ADMIN" | "DIRECTOR" | "UPLOADER" | "SYSTEM";

/**
 * Runs `fn` in a transaction with the PostgreSQL RLS context set.
 * All protected tables are filtered by the database according to this context.
 */
export async function withRls<T>(ctx: { userId: string | null; role: RlsRole }, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${ctx.userId ?? ""}, true), set_config('app.role', ${ctx.role}, true)`;
      return fn(tx);
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

/** Authentication internals only: login, session validation, password reset. */
export function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withRls({ userId: null, role: "SYSTEM" }, fn);
}
