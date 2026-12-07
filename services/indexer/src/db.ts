import { Pool } from "pg";
import { config } from "./config";

if (!config.databaseUrl) throw new Error("DATABASE_URL is required");
export const db = new Pool({ connectionString: config.databaseUrl, max: 10, ssl: Bun.env.PGSSL === "disable" ? false : { rejectUnauthorized: true } });
