export const config = {
  port: Number(Bun.env.INDEXER_PORT ?? Bun.env.PORT ?? 8787),
  databaseUrl: Bun.env.DATABASE_URL,
  programId: Bun.env.PERCSMARKET_PROGRAM_ID ?? "",
  webhookSecret: Bun.env.HELIUS_WEBHOOK_SECRET ?? "",
};
