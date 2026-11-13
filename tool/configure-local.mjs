import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const path = resolve(root, ".env");
const secret = () => randomBytes(24).toString("hex");
if (!existsSync(path))
  writeFileSync(
    path,
    `MYSQL_PASSWORD=${secret()}\nMYSQL_ROOT_PASSWORD=${secret()}\nMYSQL_PORT=3307\nADMIN_HTTP_PORT=4555\nADMIN_EMAIL=admin@fish2dish.local\nADMIN_PASSWORD=${secret()}\n`,
    { mode: 0o600 },
  );
const env = parseEnv(readFileSync(path, "utf8"));
const server = resolve(root, "server/.env");
if (!existsSync(server))
  writeFileSync(
    server,
    `DATABASE_URL=mysql://fish2dish:${encodeURIComponent(env.MYSQL_PASSWORD)}@127.0.0.1:${env.MYSQL_PORT || 3307}/fish2dish\nTEST_DATABASE_URL=mysql://fish2dish:${encodeURIComponent(env.MYSQL_PASSWORD)}@127.0.0.1:${env.MYSQL_PORT || 3307}/fish2dish_test\nWEB_ORIGIN=http://localhost:${env.ADMIN_HTTP_PORT || 4555}\nPORT=4555\nADMIN_EMAIL=${env.ADMIN_EMAIL}\nADMIN_PASSWORD=${env.ADMIN_PASSWORD}\n`,
    { mode: 0o600 },
  );
console.log(
  "Local configuration retained/created. Unique passwords are in ignored admin-side/.env; no secrets printed.",
);
