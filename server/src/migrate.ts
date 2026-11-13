import { readFile } from "node:fs/promises";
import type { Database } from "./db.js";

export async function migrate(db: Database) {
  for (const file of ['001_initial.sql', '002_profile_photos.sql', '003_catalog_media.sql']) {
  const sql = await readFile(
    new URL(`../migrations/${file}`, import.meta.url),
    "utf8",
  );
  // Controlled DDL: no routines or semicolons inside literals.
  for (const statement of sql
    .split(";")
    .map((value) => value.trim())
    .filter(Boolean))
    await db.query(statement);
  }
}
