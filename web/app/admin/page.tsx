"use client";
import {FishSpeciesLookup} from './fish-species-lookup';
import {RecipeZipImport} from './recipe-zip-import';
import {RecipeProcedureEditor, NutritionEditor, type Procedure} from './recipe-procedure-editor';
import { DiseaseManager } from './disease-manager';
import { FishContentEditor, emptyGuidance, type Guidance } from './fish-content-editor';
import { useCallback, useEffect, useState, useRef, type FormEvent } from "react";
import {
  Fish,
  LayoutDashboard,
  Users,
  BookOpen,
  Boxes,
  History,
  MessageSquare,
  LogOut,
  Menu,
  ArrowUpRight,
  Plus,
  RefreshCw,
  ChevronRight,
  Upload,
  CheckCircle2,
  ShieldCheck,
  Waves,
  X,
  Search,
  WifiOff,
} from "lucide-react";
import { bundledImages, fishSchema, recipeSchema } from "@fish2dish/contracts";
import type {
  Catalog,
  Fish as FishRecord,
  Recipe,
  ModelManifest,
} from "@fish2dish/contracts";

type User = {
  id: string;
  name: string;
  email: string;
  disabled: boolean;
  role: string;
  createdAt: string;
};
type Model = {
  id: string;
  version: string;
  status: string;
  manifest: ModelManifest;
  validation: unknown;
  bytes: number;
};
type CatalogRelease = { id: string; revision: number; created_at: string };
type Release = {
  id: string;
  sequence: number;
  catalog_id: string;
  model_id: string | null;
};
type Audit = {
  id: string;
  action: string;
  target: string;
  actor_name: string;
  created_at: string;
};
type Feedback = {
  id: string;
  body: { message: string; fishId: string };
  status: string;
};
type Overview = {
  users: number;
  fish: number;
  recipes: number;
  active: { sequence: number; modelVersion: string | null } | null;
};
const tabs = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Fish catalog", icon: Fish },
  { name: "Recipes", icon: BookOpen },
  { name: "Fish Diseases", icon: ShieldCheck },
  { name: "Models & releases", icon: Boxes },
  { name: "Users", icon: Users },
  { name: "Feedback", icon: MessageSquare },
  { name: "Activity", icon: History },
];
function mediaUrl(image: string) {
  return image.startsWith('media/') ? `/api/v1/${image}` : `/api/v1/media/bundled?image=${encodeURIComponent(image)}`;
}
async function api<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers: {
      ...(!(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({
    message: "API unavailable. Start the admin and MySQL services.",
  }));
  if (!response.ok) throw new Error(body.message || "Request failed");
  return body;
}
const titleFor: Record<string, string> = {
  Overview: "A good catch starts here.",
  "Fish catalog": "Know your local catch.",
  Recipes: "From fresh fish to good food.",
  "Fish Diseases": "Manage offline fish health references.",
  "Models & releases": "Better recognition, safely delivered.",
  Users: "Your Fish2Dish community.",
  Feedback: "Listen. Review. Improve.",
  Activity: "A clear record of every change.",
};

export default function Admin() {
  const [user, setUser] = useState<User | null>(null),
    [checking, setChecking] = useState(true),
    [tab, setTab] = useState("Overview"),
    [drawer, setDrawer] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [overview, setOverview] = useState<Overview | null>(null),
    [users, setUsers] = useState<User[]>([]),
    [models, setModels] = useState<Model[]>([]),
    [catalogs, setCatalogs] = useState<CatalogRelease[]>([]),
    [releases, setReleases] = useState<Release[]>([]),
    [audit, setAudit] = useState<Audit[]>([]),
    [feedback, setFeedback] = useState<Feedback[]>([]);
  const [editor, setEditor] = useState<{
    kind: "fish" | "recipe";
    item?: FishRecord | Recipe;
  } | null>(null);
  const [selectedCatalog, setSelectedCatalog] = useState(""),
    [selectedModel, setSelectedModel] = useState(""),
    [reviewed, setReviewed] = useState(false);
  const load = useCallback(async () => {
    const data = await Promise.all([
      api<Catalog>("/admin/catalog"),
      api<Overview>("/admin/overview"),
      api<User[]>("/admin/users"),
      api<Model[]>("/admin/models"),
      api<CatalogRelease[]>("/admin/catalog/releases"),
      api<Release[]>("/admin/releases"),
      api<Audit[]>("/admin/audit"),
      api<Feedback[]>("/admin/feedback"),
    ]);
    setCatalog(data[0]);
    setOverview(data[1]);
    setUsers(data[2]);
    setModels(data[3]);
    setCatalogs(data[4]);
    setReleases(data[5]);
    setAudit(data[6]);
    setFeedback(data[7]);
  }, []);
  useEffect(() => {
    api<User>("/me")
      .then((u) => {
        if (u.role !== "admin")
          throw new Error("Use an administrator account.");
        setUser(u);
        return load();
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [load]);
  async function act(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await load();
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await api<{ user: User }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: f.get("email"),
          password: f.get("password"),
        }),
      });
      if (result.user.role !== "admin") {
        await api("/auth/logout", { method: "POST" });
        throw new Error("Use an administrator account.");
      }
      setUser(result.user);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const filtered = <T extends { name: string }>(items: T[]) => {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(item => {
      const row = item as Record<string, unknown>;
      const values = ['name', 'id', 'localName', 'scientificName', 'category', 'difficulty', 'ingredients', 'fishIds'].map(key => row[key]);
      if (Array.isArray(row.fishIds)) {
        for (const id of row.fishIds) {
          const fish = catalog?.fish.find(fish => fish.id === id);
          if (fish) values.push(fish.name, fish.localName, fish.scientificName);
        }
      }
      const text = values.flat().filter(value => typeof value === 'string').join(' ').toLocaleLowerCase();
      return terms.every(term => text.includes(term));
    });
  };
  if (checking)
    return (
      <main className="login">
        <div className="brand">
          <Fish /> Fish<span>2</span>Dish
        </div>
        <p>Opening your workspace…</p>
      </main>
    );
  if (!user)
    return (
      <main className="login">
        <div className="login-shell">
          <section className="login-story">
            <div className="brand">
              <Fish size={36} />
              Fish<span>2</span>Dish
            </div>
            <span className="eyebrow">THE KITCHEN BEHIND THE APP</span>
            <h1>
              Local catch.
              <br />
              Thoughtful cooking.
              <br />
              <em>All connected.</em>
            </h1>
            <p>
              Manage the fish, recipes and model updates that make every offline
              experience better.
            </p>
            <Waves size={160} strokeWidth={0.7} />
          </section>
          <form onSubmit={login} className="login-form">
            <span className="tag">
              <ShieldCheck size={15} /> ADMIN WORKSPACE
            </span>
            <h2>Welcome back</h2>
            <p className="muted">Sign in to manage Fish2Dish.</p>
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                placeholder="admin@fish2dish.local"
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                minLength={12}
                required
              />
            </label>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button disabled={busy} className="btn primary">
              {busy ? "Signing in…" : "Sign in"}
              <ArrowUpRight size={17} />
            </button>
            <p className="fine">
              Your account is created through the server seed command. Contact
              your project administrator for access.
            </p>
          </form>
        </div>
      </main>
    );
  return (
    <div className="workspace">
      <aside className={drawer ? "sidebar open" : "sidebar"}>
        <div className="brand">
          <Fish size={30} /> Fish<span>2</span>Dish
        </div>
        <p className="sidebar-caption">ADMIN WORKSPACE</p>
        <nav>
          {tabs.map((t) => (
            <button
              key={t.name}
              className={tab === t.name ? "nav-item active" : "nav-item"}
              onClick={() => {
                setTab(t.name);
                setQuery('');
                setQuery("");
                setDrawer(false);
              }}
            >
              <t.icon size={19} />
              {t.name}
              {tab === t.name && <ChevronRight size={15} className="ml-auto" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-note">
          <WifiOff size={21} />
          <strong>Made for offline.</strong>
          <p>Publish here. Sync when connected. Keep cooking anywhere.</p>
        </div>
        <button
          className="nav-item logout"
          onClick={async () => {
            setError("");
            try {
              await api("/auth/logout", { method: "POST" });
              setUser(null);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          <LogOut size={18} />
          Sign out
        </button>
      </aside>
      {drawer && (
        <button
          aria-label="Close menu"
          className="scrim"
          onClick={() => setDrawer(false)}
        />
      )}
      <div className="main">
        <header className="topbar">
          <div className="flex items-center gap-3">
            <button
              className="icon-button mobile-menu"
              aria-label="Open menu"
              onClick={() => setDrawer(true)}
            >
              <Menu />
            </button>
            <span className="breadcrumb">
              Workspace <span>/</span> <b>{tab}</b>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="environment">Development</span>
            <div className="avatar">{user.name[0]}</div>
            <span className="user-name">{user.name}</span>
          </div>
        </header>
        <main className="content">
          <div className="page-heading">
            <div>
              <span className="eyebrow">FISH2DISH / {tab.toUpperCase()}</span>
              <h1>{titleFor[tab]}</h1>
              <p className="muted">
                {tab === "Overview"
                  ? "A little care here goes a long way at the table."
                  : "Manage your content with the offline app in mind."}
              </p>
            </div>
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => act(load, "Workspace refreshed")}
            >
              <RefreshCw size={16} />
              Refresh
            </button>
          </div>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="notice" role="status">
              <CheckCircle2 size={17} />
              {notice}
            </div>
          )}
          {tab === "Overview" && (
            <>
              <section className="hero">
                <div>
                  <span className="hero-label">
                    <span className="status-dot" /> OFFLINE FIRST. ALWAYS.
                  </span>
                  <h2>
                    Fresh updates.
                    <br />
                    Ready for the next catch.
                  </h2>
                  <p>
                    Your app carries its knowledge with it.
                    <br />
                    Keep the catalog and model releases in good shape.
                  </p>
                  <button
                    className="btn light"
                    onClick={() => setTab("Models & releases")}
                  >
                    Manage releases
                    <ArrowUpRight size={17} />
                  </button>
                </div>
                <div className="hero-art">
                  <Fish size={160} strokeWidth={1} />
                  <Waves size={230} strokeWidth={0.8} />
                  <span>IDENTIFY · DISCOVER · COOK</span>
                </div>
              </section>
              <div className="stats">
                {[
                  {
                    label: "Registered users",
                    value: overview?.users || 0,
                    icon: Users,
                    note: "Online account records",
                  },
                  {
                    label: "Fish in catalog",
                    value: overview?.fish || 0,
                    icon: Fish,
                    note: "Draft species entries",
                  },
                  {
                    label: "Recipes",
                    value: overview?.recipes || 0,
                    icon: BookOpen,
                    note: "Ready to review and publish",
                  },
                  {
                    label: "Active release",
                    value: overview?.active
                      ? `#${overview.active.sequence}`
                      : "—",
                    icon: Boxes,
                    note: overview?.active?.modelVersion
                      ? `Model ${overview.active.modelVersion}`
                      : "No trained model published",
                  },
                ].map((s) => (
                  <article className="stat" key={s.label}>
                    <div className="stat-title">
                      {s.label}
                      <s.icon size={19} />
                    </div>
                    <strong>{s.value}</strong>
                    <span>{s.note}</span>
                  </article>
                ))}
              </div>
              <div className="overview-grid">
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>In the recipe collection</h2>
                      <p className="muted">
                        Everyday dishes for the local catch.
                      </p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => setTab("Recipes")}
                    >
                      View all <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <div className="recipe-preview">
                    {catalog?.recipes.slice(0, 2).map((r) => (
                      <article key={r.id}>
                        <img
                          src={mediaUrl(r.image)}
                          alt={`${r.name} serving illustration`}
                        />
                        <div>
                          <span className="eyebrow">{r.category}</span>
                          <h3>{r.name}</h3>
                          <p>
                            {r.minutes} min <span>·</span> {r.servings} servings
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
                <section className="panel checklist">
                  <span className="tag">BEFORE YOU PUBLISH</span>
                  <h2>A quick quality check</h2>
                  {[
                    "Review species names and recipe details",
                    "Validate model labels and tensor contract",
                    "Review held-out evaluation evidence",
                    "Keep a known-good release for rollback",
                  ].map((s, i) => (
                    <p key={s}>
                      <span>{i + 1}</span>
                      {s}
                    </p>
                  ))}
                  <button
                    className="text-button"
                    onClick={() => setTab("Models & releases")}
                  >
                    Open releases <ChevronRight size={16} />
                  </button>
                </section>
              </div>
            </>
          )}
          {(tab === "Fish catalog" || tab === "Recipes") && (
            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>
                    {tab}{" "}
                    <span className="count">
                      {tab === "Fish catalog"
                        ? catalog?.fish.length
                        : catalog?.recipes.length}
                    </span>
                  </h2>
                  <p className="muted">
                    Use Save &amp; enable app sync, then press Sync now on the phone.
                  </p>
                </div>
                <button disabled={busy} className="btn secondary" onClick={() => act(() => api('/admin/catalog/publish-current', {method: 'POST', body: '{}'}), 'Catalog published. Press Sync now on the phone.')}>
                  Publish saved changes for app sync
                </button>
                <button
                  className="btn primary"
                  onClick={() =>
                    setEditor({
                      kind: tab === "Fish catalog" ? "fish" : "recipe",
                    })
                  }
                >
                  <Plus size={16} />
                  Add {tab === "Fish catalog" ? "fish" : "recipe"}
                </button>
              </div>
              <label className="search">
                <Search size={18} />
                <input
                  type="search"
                  aria-label={`Search ${tab.toLowerCase()}`}
                  placeholder={`Search ${tab.toLowerCase()}…`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <p role="status" className="fine">{(tab === 'Fish catalog' ? filtered(catalog?.fish || []).length : filtered(catalog?.recipes || []).length)} matching {tab === 'Fish catalog' ? 'fish' : 'recipes'}</p>
              {(tab === 'Fish catalog' ? filtered(catalog?.fish || []).length : filtered(catalog?.recipes || []).length) === 0 && <Empty text="No matches. Try another name, fish species or ingredient." />}
              <div className="catalog-grid">
                {tab === "Fish catalog"
                  ? filtered(catalog?.fish || []).map((f) => (
                      <article className="catalog-card fish-card" key={f.id}>
                        <img src={mediaUrl(f.image)} alt={f.localName} />
                        <div>
                          <span className="eyebrow">{f.localName}</span>
                          <h3>{f.name}</h3>
                          <p>
                            <em>{f.scientificName}</em>
                          </p>
                          <p className="muted">{f.description}</p>
                          <div className="card-footer">
                            <span className="badge">
                              {f.classifierSupported
                                ? "Reviewed class"
                                : "Catalog only"}
                            </span>
                            <button
                              className="text-button"
                              onClick={() =>
                                setEditor({ kind: "fish", item: f })
                              }
                            >
                              Edit <ChevronRight size={15} />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))
                  : filtered(catalog?.recipes || []).map((r) => (
                      <article className="catalog-card" key={r.id}>
                        <img
                          src={mediaUrl(r.image)}
                          alt={`${r.name} serving illustration`}
                        />
                        <div>
                          <span className="eyebrow">{r.category}</span>
                          <h3>{r.name}</h3>
                          <p>
                            {r.minutes} minutes · {r.servings} servings ·{" "}
                            {r.difficulty}
                          </p>
                          <p className="muted">
                            {r.ingredients.length} ingredients ·{" "}
                            {r.steps.length} steps
                          </p>
                          <div className="card-footer">
                            <span className="badge">
                              {r.fishIds.join(", ")}
                            </span>
                            <button
                              className="text-button"
                              onClick={() =>
                                setEditor({ kind: "recipe", item: r })
                              }
                            >
                              Edit <ChevronRight size={15} />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
              </div>
            </section>
          )}
          {tab === 'Fish Diseases' && <DiseaseManager entries={catalog?.diseases ?? []} reload={load} />}
          {tab === "Models & releases" && (
            <>
              <div className="release-grid">
                <section className="panel">
                  <span className="tag">01 / UPLOAD</span>
                  <h2>A new model, kept in draft</h2>
                  <p className="muted">
                    Upload the TFLite file and manifest exported by model-side.
                    Validation does not measure fish accuracy.
                  </p>
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      void act(async () => {
                        const f = new FormData(form);
                        const manifest = f.get("manifestFile") as File;
                        const body = new FormData();
                        body.set("model", f.get("model") as File);
                        body.set("manifest", await manifest.text());
                        await api("/admin/models", { method: "POST", body });
                        form.reset();
                      }, "Model uploaded as draft");
                    }}
                  >
                    <label>
                      TFLite model
                      <input
                        name="model"
                        type="file"
                        accept=".tflite"
                        required
                      />
                    </label>
                    <label>
                      Manifest JSON
                      <input
                        name="manifestFile"
                        type="file"
                        accept=".json"
                        required
                      />
                    </label>
                    <button disabled={busy} className="btn primary">
                      <Upload size={16} />
                      Upload draft
                    </button>
                  </form>
                </section>
                <section className="panel">
                  <span className="tag">02 / PUBLISH</span>
                  <h2>Build a compatible release</h2>
                  <p className="muted">
                    Snapshot the draft catalog, then publish it with a validated
                    model or as a catalog-only development release.
                  </p>
                  <button
                    disabled={busy}
                    className="btn secondary"
                    onClick={() =>
                      act(
                        () =>
                          api("/admin/catalog/releases", { method: "POST" }),
                        "Catalog snapshot created",
                      )
                    }
                  >
                    Create catalog snapshot
                  </button>
                  <form
                    className="stack mt-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(
                        () =>
                          api(`/admin/releases/${selectedCatalog}/publish`, {
                            method: "POST",
                            body: JSON.stringify({
                              modelId: selectedModel || null,
                              reviewedEvaluation: reviewed,
                            }),
                          }),
                        "Release published",
                      );
                    }}
                  >
                    <label>
                      Catalog snapshot
                      <select
                        required
                        value={selectedCatalog}
                        onChange={(e) => setSelectedCatalog(e.target.value)}
                      >
                        <option value="">Choose a revision</option>
                        {catalogs.map((c) => (
                          <option value={c.id} key={c.id}>
                            Revision {c.revision}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Model
                      <select
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                      >
                        <option value="">
                          No model — development catalog only
                        </option>
                        {models
                          .filter((m) => m.status === "validated")
                          .map((m) => (
                            <option value={m.id} key={m.id}>
                              {m.version}
                            </option>
                          ))}
                      </select>
                    </label>
                    {selectedModel && (
                      <label className="check-label">
                        <input
                          type="checkbox"
                          checked={reviewed}
                          onChange={(e) => setReviewed(e.target.checked)}
                          required
                        />
                        I reviewed the model evaluation report and limitations.
                      </label>
                    )}
                    <button disabled={busy} className="btn primary">
                      Publish release
                      <ArrowUpRight size={16} />
                    </button>
                  </form>
                </section>
              </div>
              <section className="panel mt-6">
                <h2>Model artifacts</h2>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Version</th>
                        <th>Supported labels</th>
                        <th>Size</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {models.map((m) => (
                        <tr key={m.id}>
                          <td>
                            <strong>{m.version}</strong>
                          </td>
                          <td>
                            {m.manifest.labels.join(", ")}
                            <details className="mt-2">
                              <summary className="text-button">
                                Evaluation evidence
                              </summary>
                              <p className="fine">
                                Reported test accuracy:{" "}
                                {(
                                  m.manifest.evaluation.testAccuracy * 100
                                ).toFixed(1)}
                                %<br />
                                Macro F1:{" "}
                                {m.manifest.evaluation.macroF1.toFixed(
                                  3,
                                )} · {m.manifest.evaluation.testCount} test
                                images
                                <br />
                                Unsupported false accepts:{" "}
                                {(
                                  m.manifest.evaluation
                                    .negativeFalseAcceptRate * 100
                                ).toFixed(1)}
                                % of {m.manifest.evaluation.negativeCount}
                                <br />
                                {m.manifest.evaluation.classes
                                  .map(
                                    (c) =>
                                      `${c.id}: recall ${(c.recall * 100).toFixed(1)}% (${c.support} test images)`,
                                  )
                                  .join(" · ")}
                                <br />
                                Reported evidence requires human review; tensor
                                validation does not certify accuracy.
                              </p>
                            </details>
                          </td>
                          <td>{(m.bytes / 1048576).toFixed(1)} MB</td>
                          <td>
                            <span className="badge">{m.status}</span>
                          </td>
                          <td>
                            <button
                              disabled={busy || m.status === "validated"}
                              className="text-button"
                              onClick={() =>
                                act(
                                  () =>
                                    api(`/admin/models/${m.id}/validate`, {
                                      method: "POST",
                                    }),
                                  "Tensor contract validated; review evaluation before publishing",
                                )
                              }
                            >
                              Validate
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!models.length && (
                    <Empty text="No model uploaded yet. Train and evaluate a real model before the first identification release." />
                  )}
                </div>
                <h2 className="mt-6">Release history</h2>
                {releases.map((r) => (
                  <div className="activity-row" key={r.id}>
                    <Boxes size={18} />
                    <div>
                      <strong>Release #{r.sequence}</strong>
                      <p className="fine">
                        {r.model_id ? "Catalog + model" : "Catalog only"}
                      </p>
                    </div>
                    <button
                      disabled={busy}
                      className="text-button ml-auto"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Publish a new release pointing to release #${r.sequence}?`,
                          )
                        )
                          void act(
                            () =>
                              api(`/admin/releases/${r.id}/rollback`, {
                                method: "POST",
                              }),
                            "Rollback release published",
                          );
                      }}
                    >
                      Restore this release
                    </button>
                  </div>
                ))}
              </section>
            </>
          )}
          {tab === "Users" && (
            <section className="panel">
              <h2>Registered accounts</h2>
              <p className="muted">
                Offline guests appear here after their pending registration
                reaches the server.
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Registered</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <strong>{u.name}</strong>
                        </td>
                        <td>{u.email}</td>
                        <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                        <td>
                          <span className="badge">
                            {u.disabled ? "Disabled" : "Active"}
                          </span>
                        </td>
                        <td>
                          <button
                            disabled={busy}
                            className="text-button"
                            onClick={() =>
                              act(
                                () =>
                                  api(`/admin/users/${u.id}`, {
                                    method: "PATCH",
                                    body: JSON.stringify({
                                      disabled: !u.disabled,
                                    }),
                                  }),
                                "Account status updated",
                              )
                            }
                          >
                            {u.disabled ? "Enable" : "Disable"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!users.length && (
                  <Empty text="No registered users yet. The offline app does not require an account." />
                )}
              </div>
            </section>
          )}
          {tab === "Feedback" && (
            <section className="panel">
              <h2>Identification feedback</h2>
              {feedback.map((f) => (
                <div className="activity-row" key={f.id}>
                  <MessageSquare />
                  <div>
                    <strong>{f.body.fishId}</strong>
                    <p>{f.body.message}</p>
                  </div>
                  <select
                    aria-label="Feedback review status"
                    value={f.status}
                    onChange={(e) =>
                      act(
                        () =>
                          api(`/admin/feedback/${f.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ status: e.target.value }),
                          }),
                        "Feedback updated",
                      )
                    }
                  >
                    <option>new</option>
                    <option>reviewed</option>
                    <option>resolved</option>
                  </select>
                </div>
              ))}
              {!feedback.length && (
                <Empty text="No reports to review. Feedback will arrive when a signed-in device syncs." />
              )}
            </section>
          )}
          {tab === "Activity" && (
            <section className="panel">
              <h2>Workspace activity</h2>
              {audit.map((a) => (
                <div key={a.id} className="activity-row">
                  <History size={19} />
                  <div>
                    <strong>{a.action.replaceAll(".", " / ")}</strong>
                    <p className="fine">
                      {a.actor_name} · {a.target}
                    </p>
                  </div>
                  <time className="fine ml-auto">
                    {new Date(a.created_at).toLocaleString()}
                  </time>
                </div>
              ))}
              {!audit.length && (
                <Empty text="Your catalog edits and release actions will be recorded here." />
              )}
            </section>
          )}
          <footer className="footer">
            Fish2Dish{" "}
            <span>Identify fish. Discover recipes. Cook with confidence.</span>
          </footer>
        </main>
      </div>
      {editor && (
        <Editor
          editor={editor}
          fish={catalog?.fish || []}
          recipes={catalog?.recipes || []}
          close={() => setEditor(null)}
          save={async (item, publishForSync) => {
            setBusy(true);
            setError("");
            try {
              const health = await api<{catalogContentVersion?: number}>('/health');
              if ((health.catalogContentVersion ?? 0) < 2) throw new Error('Backend is outdated: this API cannot retain all fish fields and images. Deploy the updated admin/backend together, then save this form again. Your form remains open.');
              const saved = await api(
                `/admin/${editor.kind === "fish" ? "fish" : "recipes"}`,
                { method: "POST", body: JSON.stringify(item) },
              );
              const schema = editor.kind === 'fish' ? fishSchema : recipeSchema;
              if (JSON.stringify(schema.parse(saved)) !== JSON.stringify(schema.parse(item))) throw new Error('Backend did not retain every submitted field. Update the backend before publishing; your form remains open.');
              if (publishForSync) {
                try { await api('/admin/catalog/publish-current', {method: 'POST', body: '{}'}); }
                catch (error) { throw new Error(`Draft saved, but publication failed: ${(error as Error).message}`); }
              }
              await load();
              setEditor(null);
              setNotice(
                publishForSync ? 'Saved and published. Press Sync now on the phone.' : 'Draft saved only. Publish saved changes before syncing the phone.',
              );
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
          busy={busy}
          error={error}
        />
      )}
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <Fish size={30} />
      <p>{text}</p>
    </div>
  );
}
function Editor({
  editor,
  fish,
  recipes,
  close,
  save,
  busy,
  error,
}: {
  editor: { kind: "fish" | "recipe"; item?: FishRecord | Recipe };
  fish: FishRecord[];
  recipes: Recipe[];
  close: () => void;
  save: (item: unknown, publishForSync: boolean) => Promise<void>;
  busy: boolean;
  error: string;
}) {
  const existingRecipe = editor.kind === 'recipe' ? editor.item as Recipe | undefined : undefined;
  const recipeForm = useRef<HTMLFormElement>(null);
  function applyImportedRecipe(recipe: Recipe) {
    const form = recipeForm.current;
    if (!form) return;
    for (const [name, value] of Object.entries({id: recipe.id, name:recipe.name, source:recipe.source, category:recipe.category, difficulty:recipe.difficulty, minutes:String(recipe.minutes), servings:String(recipe.servings), ingredients:recipe.ingredients.join('\n')})) {
      const field = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
      if (field) field.value = value;
    }
    (form.elements.namedItem('imageIsIllustrative') as HTMLInputElement).checked = recipe.imageIsIllustrative !== false;
    setImage(recipe.image);
    setSelectedFish(recipe.fishIds);
    setProcedure(recipe.steps.map((text,index) => ({text,image:recipe.stepImages?.[index] ?? null,source:recipe.stepImageSources?.[index] ?? ''})));
    setNutrition(recipe.nutrition);
  }
  const [procedure, setProcedure] = useState<Procedure[]>((existingRecipe?.steps ?? ['']).map((text,index)=>({text,image:existingRecipe?.stepImages?.[index] ?? null,source:existingRecipe?.stepImageSources?.[index] ?? ''})));
  const [selectedFish,setSelectedFish] = useState<string[]>(existingRecipe?.fishIds ?? []);
  const [nutrition,setNutrition] = useState<Recipe['nutrition']>(existingRecipe?.nutrition);
  const existingFish = editor.kind === 'fish' ? editor.item as FishRecord | undefined : undefined;
  const [guidance, setGuidance] = useState<Guidance>(existingFish?.guidance ?? emptyGuidance);
  const [recommendations, setRecommendations] = useState<string[]>(existingFish?.recipeRecommendations ?? recipes.filter(recipe => existingFish && recipe.fishIds.includes(existingFish.id)).map(recipe => recipe.id));
  const [image, setImage] = useState(editor.item?.image || (editor.kind === 'fish' ? bundledImages[2] : 'assets/new-assets/hd/grilled-hd.png'));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  async function uploadPicture(file?: File) {
    if (!file) return;
    setUploading(true); setUploadError('');
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Choose a picture smaller than 2 MiB.');
      const imageBase64 = await new Promise<string>((resolve,reject)=>{
        const reader = new FileReader(); reader.onload=()=>resolve(String(reader.result).split(',')[1]); reader.onerror=()=>reject(new Error('Picture could not be read'));reader.readAsDataURL(file);
      });
      const uploaded = await api<{image:string}>('/admin/media',{method:'POST',body:JSON.stringify({imageBase64})});
      setImage(uploaded.image);
    } catch(e) { setUploadError((e as Error).message); }
    finally { setUploading(false); }
  }
  const item = editor.item;
  const isFish = editor.kind === "fish";
  const r = item as Recipe | undefined;
  const f = item as FishRecord | undefined;
  return (
    <div className="modal-backdrop">
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="editor-title"
      >
        <div className="section-heading">
          <h2 id="editor-title">
            {item ? "Edit" : "Add"} {editor.kind}
          </h2>
          <button
            aria-label="Close editor"
            disabled={uploading || busy}
            className="icon-button"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <form
          ref={recipeForm}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const common = {
              id: String(data.get("id")),
              name: String(data.get("name")),
              source: String(data.get("source")),
              image,
            };
            void save(
              isFish
                ? {
                    ...common,
                    localName: data.get("localName"),
                    scientificName: data.get("scientificName"),
                    description: data.get("description"),
                    habitat: data.get("habitat"),
                    classifierSupported: f?.classifierSupported ?? false,
                    ...Object.fromEntries(['family', 'classification', 'origin', 'size', 'weight'].map(key => [key, String(data.get(key) || '').trim() || undefined])),
                    guidance: {...guidance, sources: guidance.sources.map(value => value.trim()).filter(Boolean)},
                    recipeRecommendations: recommendations,
                  }
                : {
                    ...common,
                    fishIds: selectedFish,
                    category: data.get("category"),
                    minutes: Number(data.get("minutes")),
                    servings: Number(data.get("servings")),
                    difficulty: data.get("difficulty"),
                    imageIsIllustrative: data.get('imageIsIllustrative') === 'on',
                    ingredients: String(data.get("ingredients"))
                      .split("\n")
                      .filter(Boolean),
                    steps: procedure.map(step=>step.text),
                    stepImages: procedure.map(step=>step.image),
                    stepImageSources: procedure.map(step=>step.source),
                    nutrition,
                  },
              (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'draft',
            );
          }}
        >
          {!isFish && <RecipeZipImport fishIds={fish.map(row=>row.id)} editingId={existingRecipe?.id} currentImage={image} disabled={busy || uploading} busyChanged={setUploading} imported={applyImportedRecipe}/>}
          <fieldset disabled={busy || uploading} style={{display:'contents'}}>
          <div className="catalog-picture-editor">
            <img src={mediaUrl(image)} alt="Catalog picture preview" style={{width:'100%',height:200,objectFit:'contain',background:'#eef8fa'}} />
            <label>Shared picture
              <select value={image} onChange={e=>setImage(e.target.value)} disabled={uploading}>
                {!bundledImages.includes(image as typeof bundledImages[number]) && <option value={image}>Uploaded picture</option>}
                {bundledImages.map(path=><option key={path} value={path}>{path.split('/').at(-1)}</option>)}
              </select>
            </label>
            <label>Upload JPEG, PNG or WebP (up to 2 MiB / 4 megapixels)
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={e=>{void uploadPicture(e.target.files?.[0]);e.target.value='';}} />
            </label>
            <p className="fine">{uploading ? 'Uploading picture?' : 'This same picture is included in the published app catalog. Add photographer/license credit in source notes.'}</p>
            {uploadError && <p className="error" role="alert">{uploadError}</p>}
          </div>
          <label>
            Stable ID
            <input
              name="id"
              defaultValue={item?.id}
              pattern="[a-z0-9][a-z0-9-]*"
              required
              readOnly={!!item}
              autoFocus={!item}
            />
          </label>
          <label>
            Name
            <input name="name" defaultValue={item?.name} required />
          </label>
          {isFish ? (
            <>
              <label>
                Local name
                <input name="localName" defaultValue={f?.localName} required />
              </label>
              <label>
                Scientific name
                <input
                  name="scientificName"
                  defaultValue={f?.scientificName}
                  required
                />
              </label>
              <label>
                Description
                <textarea
                  name="description"
                  defaultValue={f?.description}
                  required
                />
              </label>
              <label>
                Habitat
                <input name="habitat" defaultValue={f?.habitat} required />
              </label>
              <div className="form-grid">
                {(['family', 'classification', 'origin', 'size', 'weight'] as const).map(key => <label key={key}>{({family: 'Family', classification: 'Water type / classification', origin: 'Origin', size: 'Typical size', weight: 'Typical weight'})[key]}<input name={key} maxLength={300} defaultValue={f?.[key]} /></label>)}
              </div>
              <FishContentEditor fish={f} recipes={recipes} guidance={guidance} onGuidance={setGuidance} recommendations={recommendations} onRecommendations={setRecommendations} />
            </>
          ) : (
            <>
              <label className="recipe-choice"><input type="checkbox" name="imageIsIllustrative" defaultChecked={r?.imageIsIllustrative !== false} />Image is illustrative (leave checked unless the photo shows this exact fish dish).</label>
              <FishSpeciesLookup fish={fish} selected={selectedFish} change={setSelectedFish}/>
              <div className="form-grid">
                <label>
                  Category
                  <select name="category" defaultValue={r?.category}>
                    {["Grilled", "Soup", "Fried", "Stewed"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Difficulty
                  <select name="difficulty" defaultValue={r?.difficulty}>
                    {["Easy", "Medium", "Hard"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Minutes
                  <input
                    type="number"
                    name="minutes"
                    min={1}
                    defaultValue={r?.minutes || 30}
                    required
                  />
                </label>
                <label>
                  Servings
                  <input
                    type="number"
                    name="servings"
                    min={1}
                    defaultValue={r?.servings || 2}
                    required
                  />
                </label>
              </div>
              <label>
                Ingredients · one per line
                <textarea
                  name="ingredients"
                  rows={5}
                  defaultValue={r?.ingredients.join("\n")}
                  required
                />
              </label>
              <RecipeProcedureEditor steps={procedure} change={setProcedure} busyChanged={setUploading}/>
              <NutritionEditor value={nutrition} change={setNutrition}/>
            </>
          )}
          <label>
            Source / review notes
            <input name="source" defaultValue={item?.source} required />
          </label>
          <p className="fine">
            Save a draft, create a catalog snapshot, then publish. The app downloads and verifies uploaded pictures before activating that release. Recipe artwork is illustrative; review its match to the dish.
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button disabled={busy || uploading || (!isFish && selectedFish.length === 0)} className="btn primary" type="submit" name="intent" value="publish">
            {busy ? 'Saving...' : 'Save & enable app sync'}
          </button>
          <button disabled={busy || uploading || (!isFish && selectedFish.length === 0)} className="btn secondary" type="submit" name="intent" value="draft">Save draft only</button>
          </fieldset>
        </form>
      </section>
    </div>
  );
}
