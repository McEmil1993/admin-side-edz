import { writeFile } from "node:fs/promises";
import { z } from "zod";
import {
  catalogSchema,
  fishSchema,
  diseaseSchema,
  recipeSchema,
  modelSchema,
  credentialsSchema,
  registrationSchema,
} from "./src/index.js";

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const schemas = Object.fromEntries(
  Object.entries({
    Catalog: catalogSchema,
    Fish: fishSchema,
    Disease: diseaseSchema,
    Recipe: recipeSchema,
    ModelManifest: modelSchema,
    Credentials: credentialsSchema,
    Registration: registrationSchema,
  }).map(([name, schema]) => [name, z.toJSONSchema(schema, { io: "input" })]),
);
schemas.CatalogMediaUpload = z.toJSONSchema(z.object({imageBase64:z.string().min(4).max(2800000)}));
type Route = [string, string, string, string?, string?];
const routes: Route[] = [
  ['get', '/admin/diseases', 'Paginated draft fish disease references'],
  ['post', '/admin/diseases', 'Save fish disease content and image', 'Disease', 'Disease'],
  ['patch', '/admin/diseases/{id}', 'Update fish disease by immutable ID', 'Disease', 'Disease'],
  ['post', '/admin/catalog/publish-current', 'Snapshot saved draft and publish it for manual app sync, retaining the active validated model'],
  ["post", "/admin/media", "Upload catalog JPEG/PNG/WebP; normalize up to 1600px, return immutable image reference", "CatalogMediaUpload"],
  ["get", "/media/bundled", "Shared allowlisted bundled asset; image query parameter"],
  ["get", "/health", "Backend and database reachability"],
  [
    "post",
    "/auth/register",
    "Idempotent registration; retry requires matching identity and password",
    "Registration",
  ],
  ["post", "/auth/login", "Create online session", "Credentials"],
  ["post", "/auth/refresh", "Create renewed session"],
  ["post", "/auth/logout", "Revoke user sessions"],
  ["get", "/me", "Current authenticated profile"],
  ["patch", "/me", "Edit display name with revision check", "ProfileEdit"],
  ["get", "/me/avatar", "Download own private JPEG profile picture; supports If-None-Match"],
  ["put", "/me/avatar", "Save own picture; validates, strips metadata and limits to 512px", "AvatarUpload"],
  [
    "get",
    "/sync/manifest",
    "Active published release; release is null before first publish",
  ],
  [
    "get",
    "/catalog/releases/{id}",
    "Published immutable catalog",
    undefined,
    "Catalog",
  ],
  ["get", "/artifacts/{id}", "Published immutable TFLite model"],
  ["get", "/media/{name}", "Bundled SVG illustration"],
  ["post", "/feedback", "Idempotent signed-in feedback", "Feedback"],
  ["get", "/admin/overview", "Actual account/catalog/release summary"],
  ["get", "/admin/users", "Paginated registered users"],
  ["get", "/admin/users/{id}", "User detail"],
  [
    "patch",
    "/admin/users/{id}",
    "Enable/disable user and revoke sessions",
    "UserStatus",
  ],
  ["get", "/admin/catalog", "Current draft catalog", undefined, "Catalog"],
  ["get", "/admin/fish", "Paginated draft species"],
  ["post", "/admin/fish", "Save full draft fish by stable ID", "Fish", "Fish"],
  [
    "patch",
    "/admin/fish/{id}",
    "Save full draft fish; immutable ID",
    "Fish",
    "Fish",
  ],
  ["get", "/admin/recipes", "Paginated draft recipes"],
  [
    "post",
    "/admin/recipes",
    "Save full draft recipe by stable ID",
    "Recipe",
    "Recipe",
  ],
  [
    "patch",
    "/admin/recipes/{id}",
    "Save full draft recipe; immutable ID",
    "Recipe",
    "Recipe",
  ],
  ["get", "/admin/catalog/releases", "Catalog snapshots, latest 100"],
  [
    "post",
    "/admin/catalog/releases",
    "Create immutable snapshot without activation",
  ],
  ["get", "/admin/releases", "Release history, latest 100"],
  [
    "post",
    "/admin/releases/{id}/publish",
    "Publish pair: path ID is catalog snapshot ID",
    "Publish",
  ],
  [
    "post",
    "/admin/releases/{id}/rollback",
    "New release pointing to historical release: path ID is release ID",
  ],
  [
    "get",
    "/admin/models",
    "Models with validation/evaluation evidence, latest 100",
  ],
  ["get", "/admin/models/{id}", "Model detail"],
  ["post", "/admin/models", "Upload TFLite and JSON manifest as draft"],
  [
    "post",
    "/admin/models/{id}/validate",
    "Bounded Python tensor/smoke validation, not accuracy certification",
  ],
  ["get", "/admin/feedback", "Paginated feedback"],
  ["patch", "/admin/feedback/{id}", "Review feedback", "FeedbackStatus"],
  ["get", "/admin/audit", "Paginated audit records"],
];
const extra = {
  AvatarUpload: z.object({ imageBase64: z.string().min(4).max(700000) }),
  ProfileEdit: z.object({
    name: z.string().min(2).max(100),
    revision: z.number().int().positive(),
  }),
  UserStatus: z.object({ disabled: z.boolean() }),
  Publish: z.object({
    modelId: z.uuid().nullable(),
    reviewedEvaluation: z.boolean().default(false),
  }),
  Feedback: z.object({
    id: z.uuid(),
    fishId: z.string().max(80),
    modelVersion: z.string().max(80),
    message: z.string().min(1).max(2000),
  }),
  FeedbackStatus: z.object({ status: z.enum(["new", "reviewed", "resolved"]) }),
  Error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
  }),
};
Object.assign(
  schemas,
  Object.fromEntries(
    Object.entries(extra).map(([key, value]) => [
      key,
      z.toJSONSchema(value, { io: "input" }),
    ]),
  ),
);
const paths: Record<string, Record<string, unknown>> = {};
const publicPaths = [
  "/health",
  "/auth/register",
  "/auth/login",
  "/sync/manifest",
  "/catalog/releases/{id}",
  "/artifacts/{id}",
  "/media/{name}",
];
for (const [method, path, summary, input, output] of routes) {
  const parameters = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => ({
    name: m[1],
    in: "path",
    required: true,
    schema:
      m[1] === "id" ? { type: "string", format: "uuid" } : { type: "string" },
  }));
  if (
    method === "get" &&
    [
      "/admin/users",
      "/admin/fish",
      "/admin/recipes",
      "/admin/feedback",
      "/admin/audit",
    ].includes(path)
  )
    parameters.push(
      ...(["limit", "offset"].map((name) => ({
        name,
        in: "query",
        required: false,
        schema: {
          type: "integer",
          minimum: name === "limit" ? 1 : 0,
          ...(name === "limit" ? { maximum: 100 } : {}),
        },
      })) as unknown as typeof parameters),
    );
  const responseCode =
    method === "post" &&
    ["/auth/register", "/admin/models", "/admin/catalog/releases", "/admin/media"].includes(
      path,
    )
      ? "201"
      : "200";
  const binary = path === "/artifacts/{id}" || path === "/media/{name}" || path === "/media/bundled" || (path === "/me/avatar" && method === 'get');
  const operation: Record<string, unknown> = {
    summary,
    tags: [
      path.startsWith("/admin")
        ? "Admin"
        : path.startsWith("/auth") || path.startsWith("/me")
          ? "Accounts"
          : "Mobile sync",
    ],
    security: publicPaths.includes(path)
      ? []
      : [{ bearerAuth: [] }, { cookieAuth: [] }],
    parameters,
    responses: {
      [responseCode]: {
        description: "Success",
        content: {
          [binary ? (path === '/me/avatar' ? 'image/jpeg' : "application/octet-stream") : "application/json"]: {
            schema: binary
              ? { type: "string", format: "binary" }
              : output
                ? ref(output)
                : {},
          },
        },
      },
      "400": { description: "Validation error" },
      "401": { description: "Session required or expired" },
      "403": { description: "Role/origin denied" },
      "409": { description: "Conflict or missing release prerequisites" },
      "429": { description: "Rate limited" },
      "500": { description: "Server failure" },
    },
  };
  if (input)
    operation.requestBody = {
      required: true,
      content: { "application/json": { schema: ref(input) } },
    };
  if (path === "/admin/models" && method === "post")
    operation.requestBody = {
      required: true,
      content: {
        "multipart/form-data": {
          schema: {
            type: "object",
            required: ["model", "manifest"],
            properties: {
              model: {
                type: "string",
                format: "binary",
                description: "TFLite artifact, max 30 MiB",
              },
              manifest: {
                type: "string",
                description:
                  "JSON encoded ModelManifest including held-out evaluation evidence",
              },
            },
          },
        },
      },
    };
  (paths[path] ??= {})[method] = operation;
}
await writeFile(
  new URL("./openapi.json", import.meta.url),
  JSON.stringify(
    {
      openapi: "3.1.0",
      info: {
        title: "Fish2Dish API",
        version: "0.1.0",
        description:
          "Starter contracts. No trained model or verified production deployment is implied.",
      },
      servers: [{ url: "/api/v1" }],
      paths,
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer" },
          cookieAuth: { type: "apiKey", in: "cookie", name: "f2d_session" },
        },
        schemas,
      },
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `Generated ${Object.keys(paths).length} OpenAPI paths from runtime schemas.`,
);
