import { Pool } from "pg";
import { config } from "./config";

if (!config.databaseUrl?.trim()) {
  // names only, never values: helps spot a mistyped key on the host
  const similar = Object.keys(Bun.env).filter((k) => /DATA|PG|POSTGRES|URL/i.test(k));
  throw new Error(`DATABASE_URL is required (${config.databaseUrl === undefined ? "not set" : "set but empty"}; similar env names present: ${similar.join(", ") || "none"})`);
}
export const db = new Pool({ connectionString: config.databaseUrl, max: 10, ssl: Bun.env.PGSSL === "disable" ? false : { rejectUnauthorized: true } });
