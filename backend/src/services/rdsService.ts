/**
 * RDS MySQL data access service.
 *
 * Provides CRUD operations for the `contacts` table using the `mysql2` driver.
 * All queries use parameterized inputs — no string interpolation.
 *
 * Credentials are loaded from the RDS_SECRET environment variable (JSON string)
 * and the RDS_ENDPOINT environment variable.
 */

import mysql from "mysql2/promise";
import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ContactRow {
  contact_id: string;
  cognito_sub: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  s3_image_key: string;
  created_at: Date;
  updated_at: Date;
}

export interface CreateContactData {
  cognitoSub: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  s3ImageKey: string;
}

export interface UpdateContactData {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
  s3ImageKey?: string;
}

// ---------------------------------------------------------------------------
// Connection pool (lazy-initialized singleton)
// ---------------------------------------------------------------------------

let pool: mysql.Pool | null = null;

async function getCredentials(): Promise<{ username: string; password: string }> {
  // Try env var first (set directly in ECS task definition)
  const secretJson = process.env.RDS_SECRET;
  if (secretJson) {
    return JSON.parse(secretJson) as { username: string; password: string };
  }

  // Fall back to Secrets Manager
  const secretArn = process.env.RDS_SECRET_ARN;
  if (!secretArn) throw new Error("Neither RDS_SECRET nor RDS_SECRET_ARN is set");

  const client = new SecretsManagerClient({});
  const response = await client.send(new GetSecretValueCommand({ SecretId: secretArn }));
  return JSON.parse(response.SecretString!) as { username: string; password: string };
}

async function getPool(): Promise<mysql.Pool> {
  if (pool) return pool;

  const endpoint = process.env.RDS_ENDPOINT;
  if (!endpoint) throw new Error("RDS_ENDPOINT environment variable is not set");

  const credentials = await getCredentials();

  pool = mysql.createPool({
    host: endpoint,
    port: 3306,
    user: credentials.username,
    password: credentials.password,
    database: "contacts",
    ssl: { rejectUnauthorized: false },
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  });

  return pool;
}

// ---------------------------------------------------------------------------
// CRUD operations
// ---------------------------------------------------------------------------

export async function createContact(data: CreateContactData): Promise<string> {
  const db = await getPool();
  const id = require("crypto").randomUUID();

  await db.execute(
    `INSERT INTO contacts
       (contact_id, cognito_sub, first_name, last_name, email, phone, s3_image_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [id, data.cognitoSub, data.firstName, data.lastName, data.email, data.phone ?? null, data.s3ImageKey]
  );

  return id;
}

export async function getContact(contactId: string): Promise<ContactRow | null> {
  const db = await getPool();
  const [rows] = await db.execute<mysql.RowDataPacket[]>(
    `SELECT contact_id, cognito_sub, first_name, last_name, email, phone,
            s3_image_key, created_at, updated_at
     FROM contacts WHERE contact_id = ?`,
    [contactId]
  );
  return (rows[0] as ContactRow) ?? null;
}

export async function updateContact(contactId: string, data: UpdateContactData): Promise<void> {
  const db = await getPool();
  const setClauses: string[] = ["updated_at = NOW()"];
  const values: (string | null)[] = [];

  if (data.firstName !== undefined) { setClauses.push("first_name = ?"); values.push(data.firstName); }
  if (data.lastName !== undefined)  { setClauses.push("last_name = ?");  values.push(data.lastName); }
  if (data.email !== undefined)     { setClauses.push("email = ?");      values.push(data.email); }
  if (data.phone !== undefined)     { setClauses.push("phone = ?");      values.push(data.phone ?? null); }
  if (data.s3ImageKey !== undefined){ setClauses.push("s3_image_key = ?"); values.push(data.s3ImageKey); }

  values.push(contactId);
  await db.execute(`UPDATE contacts SET ${setClauses.join(", ")} WHERE contact_id = ?`, values);
}

export async function deleteContact(contactId: string): Promise<number> {
  const db = await getPool();
  const [result] = await db.execute(
    `DELETE FROM contacts WHERE contact_id = ?`, [contactId]
  ) as [mysql.ResultSetHeader, mysql.FieldPacket[]];
  return result.affectedRows;
}

export async function getContactBySub(cognitoSub: string): Promise<ContactRow | null> {
  const db = await getPool();
  const [rows] = await db.execute<mysql.RowDataPacket[]>(
    `SELECT contact_id, cognito_sub, first_name, last_name, email, phone,
            s3_image_key, created_at, updated_at
     FROM contacts WHERE cognito_sub = ?`,
    [cognitoSub]
  );
  return (rows[0] as ContactRow) ?? null;
}

export async function listContacts(): Promise<Pick<ContactRow, 'contact_id' | 'first_name' | 'last_name' | 's3_image_key' | 'cognito_sub'>[]> {
  const db = await getPool();
  const [rows] = await db.execute<mysql.RowDataPacket[]>(
    `SELECT contact_id, first_name, last_name, s3_image_key, cognito_sub
     FROM contacts ORDER BY first_name, last_name`
  );
  return rows as Pick<ContactRow, 'contact_id' | 'first_name' | 'last_name' | 's3_image_key' | 'cognito_sub'>[];
}
