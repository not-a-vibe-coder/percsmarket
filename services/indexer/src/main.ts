import { db } from "./db";
import { config } from "./config";
import { ingestEvent } from "./events";
import { createApp } from "./app";

const app = createApp({
  db,
  ingest: (event) => ingestEvent(event, config.programId),
  webhookSecret: config.webhookSecret,
  keeperQueueToken: Bun.env.KEEPER_QUEUE_TOKEN,
  corsOrigins: Bun.env.CORS_ORIGIN?.split(","),
});

export default { port: config.port, fetch: app.fetch };
