import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import argon2 from "argon2";
import { z } from "zod";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  bundledImages,
  catalogSchema,
  fishSchema,
  diseaseSchema,
  recipeSchema,
  credentialsSchema,
  registrationSchema,
  modelSchema,
  type Catalog,
} from "@fish2dish/contracts";
import { transaction, type Database } from "./db.js";
import { normalizeAvatar } from './avatar.js';
import { freezeCatalogImages } from './catalog-images.js';

type User = {
  id: string;
  name: string;
  email: string;
  role: string;
  disabled: boolean;
  revision: number;
  created_at: Date;
  password_hash: string;
};
type AuthRequest = Request & { user?: User };
class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const safeUser = (u: User) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  disabled: u.disabled,
  revision: u.revision,
  createdAt: u.created_at,
});
const uuid = z.uuid();
const run = promisify(execFile);
export function createApp(
  db: Database,
  options: {
    storage: string;
    origin: string;
    production?: boolean;
    trustProxy?: boolean | number;
    allowedOrigins?: string[];
    validateModel?: (path: string, manifest: unknown) => Promise<unknown>;
  },
) {
  const app = express();
  const root = resolve(options.storage);
  const base = "/api/v1";
  app.disable("x-powered-by");
  app.set("trust proxy", options.trustProxy ?? false);
  app.use(helmet());
  app.use(express.json({ limit: "3mb" }));
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    const requestOrigin = req.headers.origin;
    const originAllowed = !requestOrigin || requestOrigin === options.origin ||
      (options.allowedOrigins || []).includes(requestOrigin);
    if (requestOrigin && originAllowed) {
      res.set('Access-Control-Allow-Origin', requestOrigin);
      res.vary('Origin');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-None-Match');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, OPTIONS');
      res.set('Access-Control-Expose-Headers', 'ETag');
    }
    if (req.method === 'OPTIONS') {
      if (!originAllowed) return next(new ApiError(403, 'ORIGIN_DENIED', 'Origin not allowed'));
      res.status(204).end(); return;
    }
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers.origin &&
      !originAllowed
    )
      return next(
        new ApiError(403, "ORIGIN_DENIED", "Cross-origin mutation denied"),
      );
    next();
  });
  const audit = async (
    c: Pick<Database, "query">,
    actor: string,
    action: string,
    target: string,
  ) => {
    await c.query("INSERT INTO audit(id,actor,action,target) VALUES(?,?,?,?)", [
      randomUUID(),
      actor,
      action,
      target,
    ]);
  };
  const authenticate = async (
    req: AuthRequest,
    _res: Response,
    next: NextFunction,
  ) => {
    try {
      const raw =
        req.headers.authorization?.replace(/^Bearer /, "") ||
        req.headers.cookie
          ?.split(";")
          .map((v) => v.trim())
          .find((v) => v.startsWith("f2d_session="))
          ?.substring("f2d_session=".length);
      if (!raw) throw new ApiError(401, "AUTH_REQUIRED", "Sign in required");
      const result = await db.query(
        "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=FALSE",
        [digest(raw), new Date()],
      );
      if (!result.rowCount)
        throw new ApiError(
          401,
          "SESSION_EXPIRED",
          "Session expired or account disabled",
        );
      req.user = result.rows[0] as User;
      next();
    } catch (e) {
      next(e);
    }
  };
  const requireAdmin = (
    req: AuthRequest,
    _res: Response,
    next: NextFunction,
  ) =>
    req.user?.role === "admin"
      ? next()
      : next(
          new ApiError(403, "ADMIN_REQUIRED", "Administrator access required"),
        );
  const session = async (res: Response, user: User) => {
    const token = randomBytes(32).toString("hex");
    await db.query("INSERT INTO sessions VALUES(?,?,?)", [
      digest(token),
      user.id,
      new Date(Date.now() + 7 * 86400000),
    ]);
    res.cookie("f2d_session", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: !!options.production,
      path: "/",
      maxAge: 7 * 86400000,
    });
    return { token, user: safeUser(user) };
  };
  const limit = rateLimit({
    windowMs: 15 * 60000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
  const page = (req: Request) => ({
    limit: Math.min(100, Math.max(1, Number(req.query.limit) || 30)),
    offset: Math.max(0, Number(req.query.offset) || 0),
  });
  app.get(`${base}/health`, async (_req, res) => {
    await db.query("SELECT 1");
    res.json({ ok: true, schemaVersion: 1, catalogContentVersion: 2 });
  });
  app.post(`${base}/auth/register`, limit, async (req, res) => {
    const body = registrationSchema.parse(req.body);
    const requestHash = digest(
      JSON.stringify({ name: body.name, email: body.email }),
    );
    const user = await transaction(db, async (c) => {
      const existing = await c.query(
        "SELECT r.request_hash,u.* FROM registration_receipts r JOIN users u ON u.id=r.user_id WHERE r.operation_id=?",
        [body.operationId],
      );
      if (existing.rowCount) {
        const u = existing.rows[0];
        if (
          u.request_hash !== requestHash ||
          !(await argon2.verify(u.password_hash, body.password)) ||
          u.disabled
        )
          throw new ApiError(
            409,
            "OPERATION_CONFLICT",
            "Registration retry does not match",
          );
        return u as User;
      }
      if (
        (await c.query("SELECT id FROM users WHERE email=?", [body.email]))
          .rowCount
      )
        throw new ApiError(
          409,
          "EMAIL_EXISTS",
          "Email already exists. Sign in or change email.",
        );
      const hash = await argon2.hash(body.password, { type: argon2.argon2id });
      const id = randomUUID();
      await c.query(
        "INSERT INTO users(id,name,email,password_hash) VALUES(?,?,?,?)",
        [id, body.name, body.email, hash],
      );
      const result = await c.query("SELECT * FROM users WHERE id=?", [id]);
      await c.query("INSERT INTO registration_receipts VALUES(?,?,?)", [
        body.operationId,
        requestHash,
        result.rows[0].id,
      ]);
      return result.rows[0] as User;
    });
    res.status(201).json(await session(res, user));
  });
  app.post(`${base}/auth/login`, limit, async (req, res) => {
    const b = credentialsSchema.parse(req.body);
    const u = (await db.query("SELECT * FROM users WHERE email=?", [b.email]))
      .rows[0];
    if (!u || !(await argon2.verify(u.password_hash, b.password)) || u.disabled)
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid credentials or disabled account",
      );
    res.json(await session(res, u as User));
  });
  app.post(
    `${base}/auth/refresh`,
    authenticate,
    async (req: AuthRequest, res) => res.json(await session(res, req.user!)),
  );
  app.post(
    `${base}/auth/logout`,
    authenticate,
    async (req: AuthRequest, res) => {
      await db.query("DELETE FROM sessions WHERE user_id=?", [req.user!.id]);
      res.clearCookie("f2d_session", { path: "/" }).json({ ok: true });
    },
  );
  app.get(`${base}/me`, authenticate, (req: AuthRequest, res) =>
    res.json(safeUser(req.user!)),
  );
  app.get(`${base}/me/avatar`, authenticate, async (req: AuthRequest, res) => {
    const avatar = (await db.query('SELECT * FROM user_avatars WHERE user_id=?', [req.user!.id])).rows[0];
    if (!avatar) throw new ApiError(404, 'AVATAR_NOT_FOUND', 'No profile picture saved.');
    const etag = `"${avatar.sha256}"`;
    res.set('ETag', etag);
    if (req.headers['if-none-match'] === etag) { res.status(304).end(); return; }
    res.type('image/jpeg').send(avatar.body);
  });
  app.put(`${base}/me/avatar`, authenticate, async (req: AuthRequest, res) => {
    const input = z.object({imageBase64: z.string().min(4).max(700000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)}).parse(req.body);
    const decoded = Buffer.from(input.imageBase64, 'base64');
    if (decoded.length === 0 || decoded.length > 512 * 1024)
      throw new ApiError(400, 'AVATAR_TOO_LARGE', 'Choose a profile picture smaller than 512 KB.');
    let bytes: Buffer;
    try { bytes = await normalizeAvatar(decoded, root); }
    catch { throw new ApiError(400, 'INVALID_AVATAR', 'Choose a valid JPEG, PNG or WebP image.'); }
    const sha = digest(bytes);
    await db.query(`INSERT INTO user_avatars(user_id,mime,body,sha256) VALUES(?,'image/jpeg',?,?)
      ON DUPLICATE KEY UPDATE revision=revision+IF(sha256<>?,1,0),body=?,sha256=?,updated_at=CURRENT_TIMESTAMP(3)`,
      [req.user!.id,bytes,sha,sha,bytes,sha]);
    const saved = (await db.query('SELECT sha256,revision FROM user_avatars WHERE user_id=?', [req.user!.id])).rows[0];
    res.json({...saved, mime:'image/jpeg', bytes:bytes.length});
  });
  app.patch(`${base}/me`, authenticate, async (req: AuthRequest, res) => {
    const b = z
      .object({
        name: z.string().trim().min(2).max(100),
        revision: z.number().int().positive(),
      })
      .parse(req.body);
    const user = await transaction(db, async (c) => {
      const changed = await c.query(
        "UPDATE users SET name=?,revision=revision+1 WHERE id=? AND revision=?",
        [b.name, req.user!.id, b.revision],
      );
      if (!changed.rowCount)
        throw new ApiError(
          409,
          "REVISION_CONFLICT",
          "Profile changed on the server. Reload before saving.",
        );
      return (await c.query("SELECT * FROM users WHERE id=?", [req.user!.id]))
        .rows[0] as User;
    });
    res.json(safeUser(user));
  });
  const releaseQuery =
    "SELECT r.*,c.body,c.sha256 AS catalog_sha256,c.revision AS catalog_revision,m.manifest,m.sha256 AS model_sha256,m.bytes AS model_bytes FROM releases r JOIN catalogs c ON c.id=r.catalog_id LEFT JOIN models m ON m.id=r.model_id";
  app.get(`${base}/sync/manifest`, async (_req, res) => {
    const row = (
      await db.query(
        `${releaseQuery} JOIN active_release a ON a.release_id=r.id WHERE a.id=1`,
      )
    ).rows[0];
    if (!row) return res.json({ schemaVersion: 1, release: null });
    res.json({
      schemaVersion: 1,
      release: {
        id: row.id,
        sequence: row.sequence,
        catalog: {
          id: row.catalog_id,
          revision: row.catalog_revision,
          sha256: digest(JSON.stringify(row.body)),
          url: `${base}/catalog/releases/${row.catalog_id}`,
        },
        model: row.model_id
          ? {
              ...row.manifest,
              id: row.model_id,
              sha256: row.model_sha256,
              bytes: row.model_bytes,
              url: `${base}/artifacts/${row.model_id}`,
            }
          : null,
      },
    });
  });
  app.get(`${base}/catalog/releases/:id`, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const row = (
      await db.query(
        "SELECT c.* FROM catalogs c JOIN releases r ON r.catalog_id=c.id WHERE c.id=? LIMIT 1",
        [id],
      )
    ).rows[0];
    if (!row)
      throw new ApiError(404, "NOT_FOUND", "Published catalog not found");
    res.type("json").send(JSON.stringify(row.body));
  });
  app.get(`${base}/artifacts/:id`, async (req, res) => {
    const row = (
      await db.query(
        "SELECT m.* FROM models m JOIN releases r ON r.model_id=m.id WHERE m.id=? LIMIT 1",
        [uuid.parse(req.params.id)],
      )
    ).rows[0];
    if (!row) throw new ApiError(404, "NOT_FOUND", "Published model not found");
    res.set("Cache-Control", "public,max-age=31536000,immutable");
    res.sendFile(resolve(root, row.file_name));
  });
  // Same catalog reference serves the exact same bundled bytes to admin and mobile.
  app.get(`${base}/media/bundled`, async (req, res) => {
    const image = String(req.query.image || '');
    if (!(bundledImages as readonly string[]).includes(image))
      throw new ApiError(404, 'NOT_FOUND', 'Bundled media not found');
    res.set('Cache-Control', 'no-cache');
    res.sendFile(resolve(fileURLToPath(new URL('../../../app-side/', import.meta.url)), image));
  });
  app.get(`${base}/media/:name`, async (req: AuthRequest, res) => {
    const name = String(req.params.name);
    if (['fish.svg', 'dish.svg'].includes(name)) {
      res.sendFile(resolve(fileURLToPath(new URL('../../../app-side/assets/images/', import.meta.url)), name)); return;
    }
    if (!/^[a-f0-9]{64}\.jpg$/.test(name))
      throw new ApiError(404, 'NOT_FOUND', 'Media not found');
    const image = `media/${name}`;
    // Draft media stays private; published snapshot images remain downloadable for rollback.
    const published = (await db.query(`SELECT c.id FROM catalogs c JOIN releases r ON r.catalog_id=c.id
      WHERE JSON_SEARCH(c.body, 'one', ?, NULL, '$.fish[*].image', '$.recipes[*].image', '$.diseases[*].image', '$.recipes[*].stepImages[*]') IS NOT NULL LIMIT 1`, [image])).rowCount > 0;
    if (!published) {
      const token = req.headers.authorization?.replace(/^Bearer /, '') || req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith('f2d_session='))?.substring('f2d_session='.length);
      const user = token ? (await db.query(`SELECT u.role,u.disabled FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP(3)`, [digest(token)])).rows[0] : null;
      if (!user || user.disabled || user.role !== 'admin') throw new ApiError(404, 'NOT_FOUND', 'Published media not found');
    }
    const row = (await db.query('SELECT body FROM catalog_media WHERE sha256=?', [name.slice(0,64)])).rows[0];
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Media not found');
    res.set('Cache-Control', published ? 'public,max-age=31536000,immutable' : 'no-store');
    res.type('image/jpeg').send(row.body);
  });
  app.post(`${base}/feedback`, authenticate, async (req: AuthRequest, res) => {
    const b = z
      .object({
        id: uuid,
        fishId: z.string().max(80),
        modelVersion: z.string().max(80),
        message: z.string().trim().min(1).max(2000),
      })
      .parse(req.body);
    const existing = (
      await db.query("SELECT * FROM feedback WHERE id=?", [b.id])
    ).rows[0];
    if (
      existing &&
      (existing.user_id !== req.user!.id ||
        Object.entries(b).some(([key, value]) => existing.body[key] !== value))
    )
      throw new ApiError(
        409,
        "OPERATION_CONFLICT",
        "Feedback operation differs",
      );
    await db.query(
      "INSERT INTO feedback(id,user_id,body) VALUES(?,?,?) ON DUPLICATE KEY UPDATE id=id",
      [b.id, req.user!.id, b],
    );
    res.json({ ok: true });
  });
  app.use(`${base}/admin`, authenticate, requireAdmin);
  app.get(`${base}/admin/overview`, async (_req, res) => {
    const users = (
      await db.query("SELECT count(*) AS n FROM users WHERE role='user'")
    ).rows[0];
    const draft = (await db.query("SELECT body FROM draft_catalog WHERE id=1"))
      .rows[0]?.body;
    const active = (
      await db.query(
        `${releaseQuery} JOIN active_release a ON a.release_id=r.id`,
      )
    ).rows[0];
    res.json({
      users: Number(users.n),
      fish: draft?.fish.length || 0,
      recipes: draft?.recipes.length || 0,
      active: active
        ? {
            id: active.id,
            sequence: active.sequence,
            modelVersion: active.manifest?.version || null,
          }
        : null,
    });
  });
  app.get(`${base}/admin/users`, async (req, res) => {
    const p = page(req);
    const rows = await db.query(
      "SELECT * FROM users WHERE role='user' ORDER BY created_at DESC LIMIT ? OFFSET ?",
      [p.limit, p.offset],
    );
    res.json((rows.rows as User[]).map(safeUser));
  });
  app.get(`${base}/admin/users/:id`, async (req, res) => {
    const row = (
      await db.query("SELECT * FROM users WHERE id=? AND role='user'", [
        uuid.parse(req.params.id),
      ])
    ).rows[0];
    if (!row) throw new ApiError(404, "NOT_FOUND", "User not found");
    res.json(safeUser(row as User));
  });
  app.patch(`${base}/admin/users/:id`, async (req: AuthRequest, res) => {
    const b = z.object({ disabled: z.boolean() }).parse(req.body);
    await transaction(db, async (c) => {
      const changed = await c.query(
        "UPDATE users SET disabled=?,revision=revision+1 WHERE id=? AND role='user'",
        [b.disabled, uuid.parse(req.params.id)],
      );
      if (!changed.rowCount)
        throw new ApiError(404, "NOT_FOUND", "User not found");
      if (b.disabled)
        await c.query("DELETE FROM sessions WHERE user_id=?", [req.params.id]);
      await audit(
        c,
        req.user!.id,
        b.disabled ? "user.disabled" : "user.enabled",
        String(req.params.id),
      );
    });
    res.json({ ok: true });
  });
  app.post(`${base}/admin/media`, express.json({limit:'3mb'}), async (req: AuthRequest, res) => {
    const imageBase64 = z.string().min(4).max(2800000).regex(/^[A-Za-z0-9+/]+={0,2}$/).parse(req.body.imageBase64);
    const decoded = Buffer.from(imageBase64, 'base64');
    if (decoded.length > 2 * 1024 * 1024) throw new ApiError(400, 'MEDIA_TOO_LARGE', 'Choose an image smaller than 2 MiB');
    let bytes: Buffer;
    try { bytes = await normalizeAvatar(decoded, root, 1600); }
    catch { throw new ApiError(400, 'INVALID_MEDIA', 'Choose a valid JPEG, PNG or WebP image (at most 4 megapixels)'); }
    const sha = digest(bytes);
    await db.query(`INSERT IGNORE INTO catalog_media(sha256,mime,body,bytes) VALUES(?,'image/jpeg',?,?)`, [sha,bytes,bytes.length]);
    res.status(201).json({image:`media/${sha}.jpg`,sha256:sha,bytes:bytes.length,mime:'image/jpeg',url:`${base}/media/${sha}.jpg`});
  });
  app.get(`${base}/admin/catalog`, async (_req, res) =>
    res.json(
      (await db.query("SELECT body FROM draft_catalog WHERE id=1")).rows[0]
        ?.body,
    ),
  );
  for (const [collection, schema] of [
    ["fish", fishSchema],
    ["recipes", recipeSchema],
    ["diseases", diseaseSchema],
  ] as const) {
    app.get(`${base}/admin/${collection}`, async (req, res) => {
      const body = (await db.query("SELECT body FROM draft_catalog WHERE id=1"))
        .rows[0].body as Catalog;
      const p = page(req);
      res.json((body[collection] ?? []).slice(p.offset, p.offset + p.limit));
    });
    const save = async (req: AuthRequest, res: Response) => {
      const item = schema.parse(req.body);
      if (item.image.startsWith('media/') && !(await db.query('SELECT sha256 FROM catalog_media WHERE sha256=?', [item.image.slice(6,70)])).rowCount)
        throw new ApiError(400,'MEDIA_NOT_FOUND','Upload the picture before saving');
      if (req.params.id && req.params.id !== item.id)
        throw new ApiError(409, "ID_IMMUTABLE", "Path and body IDs must match");
      await transaction(db, async (c) => {
        const body = (
          await c.query("SELECT body FROM draft_catalog WHERE id=1 FOR UPDATE")
        ).rows[0].body as Catalog;
        const next = {
          ...body,
          [collection]: [
            ...(body[collection] ?? []).filter((v) => v.id !== item.id),
            item,
          ],
        };
        catalogSchema.parse(next);
        await c.query("UPDATE draft_catalog SET body=? WHERE id=1", [next]);
        await audit(c, req.user!.id, `${collection}.saved`, item.id);
      });
      res.json(item);
    };
    app.post(`${base}/admin/${collection}`, save);
    app.patch(`${base}/admin/${collection}/:id`, save);
  }
  async function snapshot(actor: string) {
    const body = catalogSchema.parse(
      (await db.query("SELECT body FROM draft_catalog WHERE id=1")).rows[0]
        .body,
    );
    await freezeCatalogImages(body,
      async image => normalizeAvatar(await readFile(resolve(fileURLToPath(new URL('../../../app-side/', import.meta.url)), image)), root, 1600),
      async (sha, bytes) => { await db.query("INSERT IGNORE INTO catalog_media(sha256,mime,body,bytes) VALUES(?,'image/jpeg',?,?)", [sha, bytes, bytes.length]); });
    const references = [...new Set([...body.fish,...body.recipes,...(body.diseases ?? [])].map(item=>item.image).concat(body.recipes.flatMap(recipe => (recipe.stepImages ?? []).filter((image): image is string => image != null))).filter(image=>image.startsWith('media/')))];
    body.media = [];
    for (const image of references) {
      const media = (await db.query('SELECT sha256,bytes,mime FROM catalog_media WHERE sha256=?',[image.slice(6,70)])).rows[0];
      if (!media) throw new ApiError(400,'MEDIA_NOT_FOUND','A referenced picture is missing');
      body.media.push({sha256:media.sha256 as string,bytes:Number(media.bytes),mime:'image/jpeg',image,url:`${base}/${image}`});
    }
    catalogSchema.parse(body);
    const row = await transaction(db, async (c) => {
      const id = randomUUID();
      await c.query("INSERT INTO catalogs(id,body,sha256) VALUES(?,?,?)", [
        id,
        body,
        digest(JSON.stringify(body)),
      ]);
      const r = (await c.query("SELECT * FROM catalogs WHERE id=?", [id]))
        .rows[0];
      await audit(c, actor, "catalog.snapshot", r.id);
      return r;
    });
    return row;
  }
  app.post(`${base}/admin/catalog/releases`, async (req: AuthRequest, res) => {
    res.status(201).json(await snapshot(req.user!.id));
  });
  app.get(`${base}/admin/catalog/releases`, async (_req, res) =>
    res.json(
      (
        await db.query(
          "SELECT id,revision,created_at FROM catalogs ORDER BY revision DESC LIMIT 100",
        )
      ).rows,
    ),
  );
  app.get(`${base}/admin/releases`, async (_req, res) =>
    res.json(
      (
        await db.query(
          "SELECT * FROM releases ORDER BY sequence DESC LIMIT 100",
        )
      ).rows,
    ),
  );
  async function publish(
    catalogId: string,
    modelId: string | null,
    actor: string,
  ) {
    return transaction(db, async (c) => {
      const cat = (
        await c.query("SELECT body FROM catalogs WHERE id=?", [catalogId])
      ).rows[0];
      if (!cat)
        throw new ApiError(404, "NOT_FOUND", "Catalog release not found");
      if (modelId) {
        const m = (await c.query("SELECT * FROM models WHERE id=?", [modelId]))
          .rows[0];
        if (!m || m.status !== "validated")
          throw new ApiError(
            409,
            "MODEL_NOT_VALIDATED",
            "Model must pass validation",
          );
        if (
          m.manifest.labels.some(
            (id: string) =>
              !cat.body.fish.some((f: { id: string }) => f.id === id),
          )
        )
          throw new ApiError(
            409,
            "INCOMPATIBLE_LABELS",
            "Model labels not covered by catalog",
          );
      }
      const id = randomUUID();
      await c.query(
        "INSERT INTO releases(id,catalog_id,model_id,actor) VALUES(?,?,?,?)",
        [id, catalogId, modelId, actor],
      );
      const row = (await c.query("SELECT * FROM releases WHERE id=?", [id]))
        .rows[0];
      await c.query(
        "INSERT INTO active_release VALUES(1,?) ON DUPLICATE KEY UPDATE release_id=?",
        [row.id, row.id],
      );
      await audit(c, actor, "release.published", row.id);
      return row;
    });
  }
  app.post(`${base}/admin/catalog/publish-current`, async (req: AuthRequest, res) => {
    const current = (await db.query('SELECT r.model_id FROM active_release a JOIN releases r ON r.id=a.release_id WHERE a.id=1')).rows[0];
    const catalog = await snapshot(req.user!.id);
    res.status(201).json(await publish(catalog.id as string, current?.model_id as string | null ?? null, req.user!.id));
  });
  app.post(
    `${base}/admin/releases/:id/publish`,
    async (req: AuthRequest, res) => {
      const b = z
        .object({
          modelId: uuid.nullable(),
          reviewedEvaluation: z.boolean().default(false),
        })
        .parse(req.body);
      if (b.modelId && !b.reviewedEvaluation)
        throw new ApiError(
          409,
          "EVALUATION_REVIEW_REQUIRED",
          "Review held-out evaluation evidence before publishing",
        );
      res.json(
        await publish(uuid.parse(req.params.id), b.modelId, req.user!.id),
      );
    },
  );
  app.post(
    `${base}/admin/releases/:id/rollback`,
    async (req: AuthRequest, res) => {
      const r = (
        await db.query("SELECT * FROM releases WHERE id=?", [
          uuid.parse(req.params.id),
        ])
      ).rows[0];
      if (!r) throw new ApiError(404, "NOT_FOUND", "Release not found");
      res.json(await publish(r.catalog_id, r.model_id, req.user!.id));
    },
  );
  app.get(`${base}/admin/models`, async (_req, res) =>
    res.json(
      (
        await db.query(
          "SELECT * FROM models ORDER BY created_at DESC LIMIT 100",
        )
      ).rows,
    ),
  );
  app.get(`${base}/admin/models/:id`, async (req, res) => {
    const row = (
      await db.query("SELECT * FROM models WHERE id=?", [
        uuid.parse(req.params.id),
      ])
    ).rows[0];
    if (!row) throw new ApiError(404, "NOT_FOUND", "Model not found");
    res.json(row);
  });
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 30 * 1024 * 1024,
      files: 1,
      fields: 1,
      fieldSize: 32000,
    },
  });
  app.post(
    `${base}/admin/models`,
    upload.single("model"),
    async (req: AuthRequest, res) => {
      const manifest = modelSchema.parse(JSON.parse(req.body.manifest || "{}"));
      if (!req.file || req.file.buffer.subarray(4, 8).toString() !== "TFL3")
        throw new ApiError(400, "INVALID_MODEL", "TFLite artifact required");
      await mkdir(root, { recursive: true });
      const id = randomUUID();
      const file = `${id}.tflite`;
      await writeFile(resolve(root, file), req.file.buffer, { flag: "wx" });
      try {
        await db.query(
          "INSERT INTO models(id,version,manifest,file_name,sha256,bytes,status) VALUES(?,?,?,?,?,?,?)",
          [
            id,
            manifest.version,
            manifest,
            file,
            digest(req.file.buffer),
            req.file.size,
            "draft",
          ],
        );
      } catch (e) {
        await unlink(resolve(root, file));
        throw e;
      }
      await audit(db, req.user!.id, "model.uploaded", id);
      res.status(201).json({ id, status: "draft" });
    },
  );
  app.post(
    `${base}/admin/models/:id/validate`,
    async (req: AuthRequest, res) => {
      const row = (
        await db.query("SELECT * FROM models WHERE id=?", [
          uuid.parse(req.params.id),
        ])
      ).rows[0];
      if (!row) throw new ApiError(404, "NOT_FOUND", "Model not found");
      const path = resolve(root, row.file_name);
      let validation: unknown;
      try {
        if (options.validateModel)
          validation = await options.validateModel(path, row.manifest);
        else {
          const manifestPath = resolve(root, `${row.id}.json`);
          await writeFile(manifestPath, JSON.stringify(row.manifest));
          const result = await run(
            process.env.MODEL_PYTHON || "python",
            [
              fileURLToPath(
                new URL("../../../model-side/validate.py", import.meta.url),
              ),
              path,
              "--manifest",
              manifestPath,
            ],
            { timeout: 60000, maxBuffer: 64000, windowsHide: true },
          );
          validation = JSON.parse(result.stdout);
        }
      } catch {
        await db.query("UPDATE models SET status=?,validation=? WHERE id=?", [
          "failed",
          {
            error:
              "Validation failed. Check Python environment, manifest and artifact.",
          },
          row.id,
        ]);
        throw new ApiError(
          422,
          "MODEL_VALIDATION_FAILED",
          "Validation failed. Configure MODEL_PYTHON and inspect artifact contract.",
        );
      }
      // Tensor validation is separate from a human review of held-out evaluation evidence.
      await db.query("UPDATE models SET status=?,validation=? WHERE id=?", [
        "validated",
        validation,
        row.id,
      ]);
      await audit(db, req.user!.id, "model.validated", row.id);
      res.json({ ok: true, validation });
    },
  );
  app.get(`${base}/admin/feedback`, async (req, res) => {
    const p = page(req);
    res.json(
      (
        await db.query(
          "SELECT * FROM feedback ORDER BY created_at DESC LIMIT ? OFFSET ?",
          [p.limit, p.offset],
        )
      ).rows,
    );
  });
  app.patch(`${base}/admin/feedback/:id`, async (req: AuthRequest, res) => {
    const b = z
      .object({ status: z.enum(["new", "reviewed", "resolved"]) })
      .parse(req.body);
    await db.query("UPDATE feedback SET status=? WHERE id=?", [
      b.status,
      uuid.parse(req.params.id),
    ]);
    await audit(db, req.user!.id, "feedback.reviewed", String(req.params.id));
    res.json({ ok: true });
  });
  app.get(`${base}/admin/audit`, async (req, res) => {
    const p = page(req);
    res.json(
      (
        await db.query(
          "SELECT a.*,u.name AS actor_name FROM audit a JOIN users u ON u.id=a.actor ORDER BY a.created_at DESC LIMIT ? OFFSET ?",
          [p.limit, p.offset],
        )
      ).rows,
    );
  });
  app.use((_req, _res, next) =>
    next(new ApiError(404, "NOT_FOUND", "Endpoint not found")),
  );
  app.use(
    (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const requestId = randomUUID();
      if (error instanceof ApiError)
        return res
          .status(error.status)
          .json({ code: error.code, message: error.message, requestId });
      if (error instanceof z.ZodError)
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
          requestId,
        });
      if (error instanceof SyntaxError || error instanceof multer.MulterError)
        return res.status(400).json({
          code: "INVALID_REQUEST",
          message: "Invalid JSON or upload size/fields",
          requestId,
        });
      if ((error as { code?: string })?.code === "ER_DUP_ENTRY")
        return res.status(409).json({
          code: "DUPLICATE",
          message:
            "Record already exists. Retry the original operation or use a new version.",
          requestId,
        });
      console.error("Request failed", requestId, (error as Error)?.name);
      res.status(500).json({
        code: "SERVER_ERROR",
        message: "Unable to complete request",
        requestId,
      });
    },
  );
  return app;
}
