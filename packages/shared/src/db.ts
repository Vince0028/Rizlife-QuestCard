import { PrismaClient } from "@prisma/client";
import { createSupabasePrismaClient, refreshRemoteContext } from "./supabase-adapter";

const globalForPrisma = globalThis as unknown as {
  rizlifePrismaV6: PrismaClient | undefined;
};

function createClient(): PrismaClient {
  if (process.env.DATABASE_URL?.trim()) {
    return new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
  }
  return createSupabasePrismaClient() as unknown as PrismaClient;
}

export const prisma: PrismaClient =
  globalForPrisma.rizlifePrismaV6 ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.rizlifePrismaV6 = prisma;
}

/**
 * Forces a fresh pull from Supabase when using the PostgREST adapter (e.g. when
 * a student explicitly refreshes or opens their Quest Card after a teacher edit
 * on a separate portal process). No-op when talking directly to Postgres via DATABASE_URL.
 */
export async function refreshDatabaseSnapshot(): Promise<void> {
  if (process.env.DATABASE_URL?.trim()) return;
  await refreshRemoteContext(true);
}
