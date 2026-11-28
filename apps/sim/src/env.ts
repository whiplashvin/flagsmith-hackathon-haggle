import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

// apps/sim/.env, resolved from this file. Values are read, never printed.
dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
  quiet: true,
});

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name} (set it in apps/sim/.env)`);
    process.exit(1);
  }
  return value;
}
