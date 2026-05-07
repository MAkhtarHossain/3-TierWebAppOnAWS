/**
 * Database schema migration script for MySQL.
 * Reads credentials from RDS_SECRET (JSON) and RDS_ENDPOINT env vars.
 * Exit codes: 0 = success, 1 = failure.
 */

import fs from "fs";
import path from "path";
import mysql from "mysql2/promise";

async function getCredentials(): Promise<{ username: string; password: string }> {
  const secretJson = process.env.RDS_SECRET;
  if (!secretJson) throw new Error("RDS_SECRET environment variable is not set");
  return JSON.parse(secretJson) as { username: string; password: string };
}

async function migrate(): Promise<void> {
  const endpoint = process.env.RDS_ENDPOINT;
  if (!endpoint) throw new Error("RDS_ENDPOINT environment variable is not set");

  const credentials = await getCredentials();
  const schemaPath = path.join(__dirname, "schema.sql");

  console.log(`Reading schema from: ${schemaPath}`);
  const schemaSql = fs.readFileSync(schemaPath, "utf-8");

  console.log("Connecting to RDS MySQL...");
  const connection = await mysql.createConnection({
    host: endpoint,
    port: 3306,
    user: credentials.username,
    password: credentials.password,
    database: "contacts",
    ssl: { rejectUnauthorized: false },
  });

  try {
    console.log("Executing schema migration...");
    await connection.execute(schemaSql);
    console.log("Migration completed successfully.");
  } finally {
    await connection.end();
  }
}

migrate()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(`Migration failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
