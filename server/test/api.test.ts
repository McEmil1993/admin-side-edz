import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import argon2 from "argon2";
import request from "supertest";
import { database, transaction } from "../src/db.js";
import { migrate } from "../src/migrate.js";
import { createApp } from "../src/app.js";

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || new URL(testUrl).pathname !== "/fish2dish_test")
  throw new Error(
    "TEST_DATABASE_URL must point to the isolated fish2dish_test MySQL database.",
  );
const db = database(testUrl);
const tables = [
  "user_avatars",
  "catalog_media",
  "audit",
  "feedback",
  "active_release",
  "releases",
  "models",
  "catalogs",
  "draft_catalog",
  "registration_receipts",
  "sessions",
  "users",
];
async function cleanTestDatabase() {
  if (
    (await db.query("SELECT DATABASE() AS name")).rows[0].name !==
    "fish2dish_test"
  )
    throw new Error("Refusing cleanup outside test database");
  for (const table of tables) await db.query("DELETE FROM " + table);
}
let app: ReturnType<typeof createApp>,
  storage: string,
  adminToken: string,
  userToken: string,
  userId: string;
const registration = {
  operationId: randomUUID(),
  name: "Offline Cook",
  email: "cook@example.test",
  password: "a-unique-test-password",
};
before(async () => {
  await migrate(db);
  await cleanTestDatabase();
  storage = await mkdtemp(join(tmpdir(), "fish2dish-api-test-"));
  app = createApp(db, {
    storage,
    origin: "http://localhost:3000",
  });
  await db.query(
    "INSERT INTO users(id,name,email,password_hash,role) VALUES(?,'Admin','admin@example.test',?,'admin')",
    [randomUUID(), await argon2.hash("admin-only-test-password")],
  );
  const seed = JSON.parse(
    await readFile(
      new URL("../../../app-side/assets/data/catalog.json", import.meta.url),
      "utf8",
    ),
  );
  await db.query("INSERT INTO draft_catalog VALUES(1,?)", [seed]);
  adminToken = (
    await request(app).post("/api/v1/auth/login").send({
      email: "admin@example.test",
      password: "admin-only-test-password",
    })
  ).body.token;
});
after(async () => {
  await cleanTestDatabase();
  await db.end();
  if (
    (storage && resolve(storage).startsWith(resolve(tmpdir()) + "\\")) ||
    (storage && resolve(storage).startsWith(resolve(tmpdir()) + "/"))
  )
    await rm(storage, { recursive: true });
});
test("registration retry verifies credentials and creates one account", async () => {
  const first = await request(app)
    .post("/api/v1/auth/register")
    .send(registration)
    .expect(201);
  const second = await request(app)
    .post("/api/v1/auth/register")
    .send(registration)
    .expect(201);
  assert.equal(first.body.user.id, second.body.user.id);
  assert.equal(first.body.user.role, "user");
  assert.equal(first.body.user.password_hash, undefined);
  assert.equal(
    Number(
      (await db.query("SELECT count(*) n FROM users WHERE role='user'")).rows[0]
        .n,
    ),
    1,
  );
  userToken = first.body.token;
  userId = first.body.user.id;
  await request(app)
    .post("/api/v1/auth/register")
    .send({ ...registration, password: "different-password-test" })
    .expect(409);
  await request(app)
    .post("/api/v1/auth/register")
    .send({ ...registration, operationId: randomUUID() })
    .expect(409);
});
test("admin routes require an authorized administrator; cross-origin mutations denied", async () => {
  await request(app).get("/api/v1/admin/users").expect(401);
  await request(app)
    .get("/api/v1/admin/users")
    .auth(userToken, { type: "bearer" })
    .expect(403);
  await request(app)
    .get("/api/v1/admin/users")
    .auth(adminToken, { type: "bearer" })
    .expect(200);
  await request(app)
    .post("/api/v1/auth/login")
    .set("Origin", "https://other.example")
    .send({})
    .expect(403);
});
test("profile edits enforce revisions and protect role", async () => {
  const first = await request(app)
    .patch("/api/v1/me")
    .auth(userToken, { type: "bearer" })
    .send({ name: "Updated Cook", revision: 1, role: "admin" })
    .expect(200);
  assert.equal(first.body.revision, 2);
  assert.equal(first.body.role, "user");
  await request(app)
    .patch("/api/v1/me")
    .auth(userToken, { type: "bearer" })
    .send({ name: "Stale Edit", revision: 1 })
    .expect(409);
});
test("draft edits and snapshots do not activate a mobile release", async () => {
  const draft = await request(app)
    .get("/api/v1/admin/catalog")
    .auth(adminToken, { type: "bearer" })
    .expect(200);
  const fish = { ...draft.body.fish[0], name: "Updated draft fish" };
  await request(app)
    .post("/api/v1/admin/fish")
    .auth(adminToken, { type: "bearer" })
    .send(fish)
    .expect(200);
  const created = await request(app)
    .post("/api/v1/admin/catalog/releases")
    .auth(adminToken, { type: "bearer" })
    .expect(201);
  assert.ok(created.body.id);
  assert.equal((await db.query("SELECT * FROM active_release")).rowCount, 0);
  await request(app)
    .post(`/api/v1/admin/releases/${created.body.id}/publish`)
    .auth(adminToken, { type: "bearer" })
    .send({ modelId: randomUUID(), reviewedEvaluation: false })
    .expect(409);
  assert.equal((await db.query("SELECT * FROM active_release")).rowCount, 0);
});
test("disabling a user revokes existing online sessions", async () => {
  await request(app)
    .patch(`/api/v1/admin/users/${userId}`)
    .auth(adminToken, { type: "bearer" })
    .send({ disabled: true })
    .expect(200);
  await request(app)
    .get("/api/v1/me")
    .auth(userToken, { type: "bearer" })
    .expect(401);
  await request(app)
    .post("/api/v1/auth/login")
    .send({ email: registration.email, password: registration.password })
    .expect(401);
});
test("published catalog bytes match manifest hash; rollback uses a new sequence", async () => {
  const catalog = (
    await request(app)
      .post("/api/v1/admin/catalog/releases")
      .auth(adminToken, { type: "bearer" })
      .expect(201)
  ).body;
  await request(app).get(`/api/v1/catalog/releases/${catalog.id}`).expect(404);
  const release = (
    await request(app)
      .post(`/api/v1/admin/releases/${catalog.id}/publish`)
      .auth(adminToken, { type: "bearer" })
      .send({ modelId: null })
      .expect(200)
  ).body;
  const manifest = (await request(app).get("/api/v1/sync/manifest").expect(200))
    .body;
  assert.equal(manifest.release.id, release.id);
  assert.equal(manifest.release.model, null);
  const response = await request(app)
    .get(manifest.release.catalog.url)
    .expect(200);
  assert.equal(
    createHash("sha256").update(response.text).digest("hex"),
    manifest.release.catalog.sha256,
  );
  const rollback = (
    await request(app)
      .post(`/api/v1/admin/releases/${release.id}/rollback`)
      .auth(adminToken, { type: "bearer" })
      .expect(200)
  ).body;
  assert.ok(rollback.sequence > release.sequence);
  assert.equal(rollback.catalog_id, catalog.id);
});
test("feedback retry is stable across JSON field ordering and detects changed payload", async () => {
  const user = (
    await request(app)
      .post("/api/v1/auth/register")
      .send({
        ...registration,
        email: "feedback@example.test",
        operationId: randomUUID(),
      })
      .expect(201)
  ).body;
  const body = {
    id: randomUUID(),
    fishId: "tilapia",
    modelVersion: "0.1.0",
    message: "The side view appears different.",
  };
  await request(app)
    .post("/api/v1/feedback")
    .auth(user.token, { type: "bearer" })
    .send(body)
    .expect(200);
  const row = (
    await db.query("SELECT body FROM feedback WHERE id=?", [body.id])
  ).rows[0];
  await db.query("UPDATE feedback SET body=? WHERE id=?", [
    {
      message: row.body.message,
      modelVersion: row.body.modelVersion,
      fishId: row.body.fishId,
      id: row.body.id,
    },
    body.id,
  ]);
  await request(app)
    .post("/api/v1/feedback")
    .auth(user.token, { type: "bearer" })
    .send(body)
    .expect(200);
  await request(app)
    .post("/api/v1/feedback")
    .auth(user.token, { type: "bearer" })
    .send({ ...body, message: "Changed payload" })
    .expect(409);
  assert.equal(
    Number(
      (await db.query("SELECT count(*) n FROM feedback WHERE id=?", [body.id]))
        .rows[0].n,
    ),
    1,
  );
});

test("MySQL transactions roll back writes and JSON/boolean values round-trip", async () => {
  const id = randomUUID();
  await assert.rejects(
    transaction(db, async (c) => {
      await c.query(
        "INSERT INTO users(id,name,email,password_hash,disabled) VALUES(?,?,?,?,?)",
        [id, "Rollback", "rollback@example.test", "unused", true],
      );
      throw new Error("intentional rollback");
    }),
    /intentional rollback/,
  );
  assert.equal(
    (await db.query("SELECT id FROM users WHERE id=?", [id])).rowCount,
    0,
  );
  const admin = (await db.query("SELECT * FROM users WHERE role='admin'"))
    .rows[0];
  assert.equal(admin.disabled, false);
  assert.ok(admin.created_at instanceof Date);
  const catalog = (await db.query("SELECT body FROM draft_catalog WHERE id=1"))
    .rows[0].body;
  assert.ok(Array.isArray(catalog.fish));
  assert.equal(catalog.fish.length, 5);
});

test("concurrent profile revisions permit exactly one update", async () => {
  const user = (
    await request(app)
      .post("/api/v1/auth/register")
      .send({
        ...registration,
        email: "revision-race@example.test",
        operationId: randomUUID(),
      })
      .expect(201)
  ).body;
  const responses = await Promise.all(
    ["First Cook", "Second Cook"].map((name) =>
      request(app)
        .patch("/api/v1/me")
        .auth(user.token, { type: "bearer" })
        .send({ name, revision: 1 }),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await db.query("SELECT revision FROM users WHERE id=?", [user.user.id]))
      .rows[0].revision,
    2,
  );
});

test('profile photos persist per authenticated user and reject unsafe uploads', async () => {
  const owner = (await request(app).post('/api/v1/auth/register').send({
    ...registration,email:'photo-owner@example.test',operationId:randomUUID(),
  }).expect(201)).body;
  const other = (await request(app).post('/api/v1/auth/register').send({
    ...registration,email:'photo-other@example.test',operationId:randomUUID(),
  }).expect(201)).body;
  const bytes = await readFile(new URL('./fixtures/avatar.png',import.meta.url));
  const body = {imageBase64:bytes.toString('base64')};
  await request(app).put('/api/v1/me/avatar').send(body).expect(401);
  const saved = (await request(app).put('/api/v1/me/avatar').auth(owner.token,{type:'bearer'}).send(body).expect(200)).body;
  const retried = (await request(app).put('/api/v1/me/avatar').auth(owner.token,{type:'bearer'}).send(body).expect(200)).body;
  assert.equal(retried.revision,saved.revision);
  const picture = await request(app).get('/api/v1/me/avatar').auth(owner.token,{type:'bearer'}).expect(200);
  assert.equal(picture.headers['content-type'],'image/jpeg');
  assert.equal(createHash('sha256').update(picture.body).digest('hex'),saved.sha256);
  await request(app).get('/api/v1/me/avatar').auth(owner.token,{type:'bearer'})
    .set('If-None-Match',`"${saved.sha256}"`).expect(304);
  await request(app).get(`/api/v1/me/avatar?userId=${owner.user.id}`).auth(other.token,{type:'bearer'}).expect(404);
  await request(app).put('/api/v1/me/avatar').auth(owner.token,{type:'bearer'})
    .send({imageBase64:Buffer.from('not an image').toString('base64')}).expect(400);
  await request(app).put('/api/v1/me/avatar').auth(owner.token,{type:'bearer'})
    .send({imageBase64:Buffer.alloc(512*1024+1).toString('base64')}).expect(400);
  const persisted = (await db.query('SELECT body,sha256 FROM user_avatars WHERE user_id=?',[owner.user.id])).rows[0];
  assert.equal(persisted.sha256,saved.sha256);
  assert.ok(Buffer.isBuffer(persisted.body));
});


test('catalog pictures stay private as drafts and publish with immutable downloadable metadata', async () => {
  const bytes = await readFile(new URL('./fixtures/avatar.png',import.meta.url));
  await request(app).post('/api/v1/admin/media').send({imageBase64:bytes.toString('base64')}).expect(401);
  const uploaded = (await request(app).post('/api/v1/admin/media').auth(adminToken,{type:'bearer'})
    .send({imageBase64:bytes.toString('base64')}).expect(201)).body;
  await request(app).get(uploaded.url).expect(404);
  await request(app).get(uploaded.url).auth(userToken,{type:'bearer'}).expect(404);
  await request(app).get(uploaded.url).auth(adminToken,{type:'bearer'}).expect(200);
  const cookieLogin = await request(app).post('/api/v1/auth/login').send({email:'admin@example.test',password:'admin-only-test-password'}).expect(200);
  await request(app).get(uploaded.url).set('Cookie',cookieLogin.headers['set-cookie']).expect(200);
  await request(app).post('/api/v1/admin/media').auth(adminToken,{type:'bearer'})
    .send({imageBase64:Buffer.from('bad picture').toString('base64')}).expect(400);
  const catalog = (await request(app).get('/api/v1/admin/catalog').auth(adminToken,{type:'bearer'})).body;
  const recipe = {...catalog.recipes[0],image:uploaded.image};
  await request(app).post('/api/v1/admin/recipes').auth(adminToken,{type:'bearer'}).send({...recipe,image:`media/${'0'.repeat(64)}.jpg`}).expect(400);
  await request(app).post('/api/v1/admin/recipes').auth(adminToken,{type:'bearer'}).send(recipe).expect(200);
  const snapshot = (await request(app).post('/api/v1/admin/catalog/releases').auth(adminToken,{type:'bearer'}).send({}).expect(201)).body;
  assert.deepEqual(snapshot.body.media.find((m: {image:string}) => m.image === uploaded.image), uploaded);
  assert.ok(snapshot.body.fish.every((f: {image:string}) => f.image.startsWith('media/')));
  await request(app).get(uploaded.url).expect(404);
  await request(app).post(`/api/v1/admin/releases/${snapshot.id}/publish`).auth(adminToken,{type:'bearer'})
    .send({modelId:null}).expect(200);
  const published = await request(app).get(uploaded.url).expect(200);
  assert.equal(createHash('sha256').update(published.body).digest('hex'),uploaded.sha256);
  const released = (await request(app).get(`/api/v1/catalog/releases/${snapshot.id}`).expect(200)).body;
  assert.equal(released.recipes.find((r: {id:string})=>r.id===recipe.id).image,uploaded.image);
  assert.deepEqual(released.media,snapshot.body.media);
  const bundled = await request(app).get('/api/v1/media/bundled').query({image:'assets/new-assets/hd/grilled-hd.png'}).expect(200);
  assert.equal(bundled.headers['content-type'],'image/png');
  await request(app).get('/api/v1/media/bundled').query({image:'../../.env'}).expect(404);
});

test('fish content and ordered recipe previews survive draft save, snapshot and published download', async () => {
  const catalog = (await request(app).get('/api/v1/admin/catalog').auth(adminToken, {type: 'bearer'}).expect(200)).body;
  const fish = catalog.fish.find((item: {id: string}) => item.id === 'bangus');
  fish.recipeRecommendations = catalog.recipes.filter((recipe: {fishIds: string[]}) => recipe.fishIds.includes(fish.id)).slice(0, 3).map((recipe: {id: string}) => recipe.id).reverse();
  fish.guidance.note = 'Admin-reviewed milkfish preparation and dietary note';
  await request(app).post('/api/v1/admin/fish').auth(adminToken, {type: 'bearer'}).send(fish).expect(200);
  await request(app).post('/api/v1/admin/catalog/publish-current').send({}).expect(401);
  const release = (await request(app).post('/api/v1/admin/catalog/publish-current').auth(adminToken, {type: 'bearer'}).send({}).expect(201)).body;
  const published = (await request(app).get(`/api/v1/catalog/releases/${release.catalog_id}`).expect(200)).body;
  const saved = published.fish.find((item: {id: string}) => item.id === fish.id);
  assert.deepEqual(saved.guidance, fish.guidance);
  assert.deepEqual(saved.recipeRecommendations, fish.recipeRecommendations);
});
