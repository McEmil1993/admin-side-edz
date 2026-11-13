import { resolve } from "node:path";
import { database } from "./db.js";
import { createApp } from "./app.js";
const db = database();
const app = createApp(db, {
  storage: resolve("storage"),
  origin: process.env.WEB_ORIGIN || "http://localhost:3000",
  production: process.env.NODE_ENV === "production",
  trustProxy: process.env.TRUST_PROXY === "1" ? 1 : false,
});
const server = app.listen(Number(process.env.PORT || 4000), "0.0.0.0", () =>
  console.log("Fish2Dish API ready"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(() => {
      void db.end();
    }),
  );
