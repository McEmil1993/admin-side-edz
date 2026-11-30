import { readFile } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import argon2 from "argon2";
import { database, transaction } from "./db.js";
import { catalogSchema } from "@fish2dish/contracts";
import { migrate } from "./migrate.js";
const db = database();
try {
  await migrate(db);
  if (process.argv[2] === "seed") {
    const password = process.env.ADMIN_PASSWORD;
    if (!password || password.length < 12)
      throw new Error(
        "ADMIN_PASSWORD must be unique and at least 12 characters.",
      );
    const body = catalogSchema.parse(
      JSON.parse(
        await readFile(
          new URL(
            "../../../app-side/assets/data/catalog.json",
            import.meta.url,
          ),
          "utf8",
        ),
      ),
    );
    const hashed = await argon2.hash(password, { type: argon2.argon2id });
    await transaction(db, async (c) => {
      await c.query(
        "INSERT INTO users(id,name,email,password_hash,role) VALUES(?,'Administrator',?,?,'admin') ON DUPLICATE KEY UPDATE id=id",
        [
          randomUUID(),
          (process.env.ADMIN_EMAIL || "admin@fish2dish.local").toLowerCase(),
          hashed,
        ],
      );
      await c.query(
        "INSERT INTO draft_catalog(id,body) VALUES(1,?) ON DUPLICATE KEY UPDATE id=id",
        [body],
      );
      const draft = (await c.query('SELECT body FROM draft_catalog WHERE id=1 FOR UPDATE')).rows[0].body;
      if (draft.diseases === undefined) {
        await c.query('UPDATE draft_catalog SET body=? WHERE id=1', [{...draft, diseases: body.diseases ?? []}]);
      }
      if (!(await c.query("SELECT id FROM catalogs LIMIT 1")).rowCount)
        await c.query("INSERT INTO catalogs(id,body,sha256) VALUES(?,?,?)", [
          randomUUID(),
          body,
          createHash("sha256").update(JSON.stringify(body)).digest("hex"),
        ]);
    });
    console.log(
      "Seed complete. Existing credentials were not overwritten. Publish the initial catalog in Admin.",
    );
  } else console.log("Migrations complete.");
} finally {
  await db.end();
}
