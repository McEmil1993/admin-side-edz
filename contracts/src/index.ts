import { z } from "zod";
export const entityId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
export const bundledImages = [
  'assets/client-backgrounds/client-disease-ich.png',
  'assets/client-backgrounds/client-disease-ulcer.png',
  'assets/client-backgrounds/client-disease-fungal.png',
  'assets/client-backgrounds/client-library-disease.png',
  "assets/images/fish.svg",
  "assets/images/dish.svg",
  "assets/new-assets/fish/nile_tilapia_transparent.png",
  "assets/new-assets/fish/bangus_milkfish_transparent.png",
  "assets/new-assets/fish/catfish_transparent.png",
  "assets/new-assets/fish/yellowfin_tuna_transparent.png",
  "assets/new-assets/fish/dalag.jpg",
  "assets/new-assets/fish/karpa.jpg",
  "assets/new-assets/hd/grilled-hd.png",
  "assets/new-assets/hd/fried-hd.png",
  "assets/new-assets/hd/soup-hd.png",
  "assets/new-assets/hd/stew-hd.png"
] as const;
export const imageReference = z.union([z.enum(bundledImages), z.string().regex(/^media\/[a-f0-9]{64}\.jpg$/)]);
const short = z.string().trim().min(1).max(300);
const guidanceCard = z.object({title: short, detail: z.string().trim().min(1).max(3000)});
export const guidanceSchema = z.object({
  benefits: z.array(guidanceCard).max(20),
  precautions: z.array(guidanceCard).max(20),
  precautionsIntro: z.string().trim().max(3000),
  tip: z.string().trim().max(3000),
  contraindications: z.array(guidanceCard.extend({icon: z.enum(['pregnancy', 'gout', 'kidney', 'general'])})).max(20),
  note: z.string().trim().max(3000),
  sources: z.array(z.url().max(1000).refine(value => value.startsWith('https://'), 'Use an HTTPS source URL')).max(30),
  reviewed: z.iso.date().optional(),
});
export const fishSchema = z.object({
  id: entityId,
  name: short,
  localName: short,
  scientificName: short,
  description: z.string().trim().min(1).max(3000),
  habitat: short,
  source: short,
  image: imageReference,
  classifierSupported: z.boolean().default(false),
  family: short.optional(),
  classification: short.optional(),
  origin: short.optional(),
  size: short.optional(),
  weight: short.optional(),
  guidance: guidanceSchema.optional(),
  recipeRecommendations: z.array(entityId).max(60).optional(),
});
export const recipeSchema = z.object({
  id: entityId,
  name: short,
  fishIds: z.array(entityId).min(1),
  category: z.enum(["Grilled", "Soup", "Fried", "Stewed"]),
  minutes: z.number().int().min(1).max(1440),
  servings: z.number().int().min(1).max(100),
  difficulty: z.enum(["Easy", "Medium", "Hard"]),
  ingredients: z.array(short).min(1).max(60),
  steps: z.array(z.string().trim().min(1).max(2000)).min(1).max(50),
  source: short,
  image: imageReference,
  imageIsIllustrative: z.boolean().optional(),
  stepImages: z.array(imageReference.nullable()).max(50).optional(),
  stepImageSources: z.array(z.string().trim().max(1000)).max(50).optional(),
  nutrition: z.object({serving: short, notes: z.string().trim().max(3000), source: z.url().max(1000), values: z.array(z.object({label: short, value: short})).min(1).max(30)}).optional(),
});
export const diseaseSchema = z.object({id: entityId, name: short, category: z.enum(['Parasitic', 'Bacterial', 'Fungal / water mold', 'Viral']), symptoms: z.string().trim().min(1).max(6000), cause: z.string().trim().min(1).max(6000), management: z.string().trim().min(1).max(6000), source: z.url().max(1000).refine(value => value.startsWith('https://')), image: imageReference});
export type Disease = z.infer<typeof diseaseSchema>;
export const catalogSchema = z
  .object({
    schemaVersion: z.literal(1),
    contentRevision: z.number().int().nonnegative().optional(),
    fish: z.array(fishSchema).min(1),
    recipes: z.array(recipeSchema),
    diseases: z.array(diseaseSchema).max(100).optional(),
    media: z.array(z.object({
      image: z.string().regex(/^media\/[a-f0-9]{64}\.jpg$/),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      bytes: z.number().int().min(1).max(2 * 1024 * 1024),
      url: z.string().regex(/^\/api\/v1\/media\/[a-f0-9]{64}\.jpg$/),
      mime: z.literal('image/jpeg'),
    })).max(100).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.media && (new Set(c.media.map(m=>m.image)).size !== c.media.length || c.media.reduce((sum,m)=>sum+m.bytes,0)>60*1024*1024))
      ctx.addIssue({code:'custom',message:'Duplicate media or catalog pictures exceed 60 MiB'});
    for (const group of [c.fish, c.recipes, c.diseases ?? []])
      if (new Set(group.map((v) => v.id)).size !== group.length)
        ctx.addIssue({ code: "custom", message: "Duplicate IDs" });
    for (const r of c.recipes)
      if ((r.stepImages && r.stepImages.length !== r.steps.length) || (r.stepImageSources && r.stepImageSources.length !== r.steps.length))
        ctx.addIssue({code:'custom',message:`Step images and credits must match step count in ${r.id}`});
    for (const r of c.recipes)
      if (r.fishIds.some((id) => !c.fish.some((f) => f.id === id)))
        ctx.addIssue({ code: "custom", message: `Unknown fish in ${r.id}` });
    for (const fish of c.fish) {
      const ids = fish.recipeRecommendations;
      if (ids && (new Set(ids).size !== ids.length || ids.some(id => !c.recipes.some(recipe => recipe.id === id && recipe.fishIds.includes(fish.id)))))
        ctx.addIssue({code: 'custom', message: `Recommendations for ${fish.id} must be unique recipes linked to that fish`});
    }
  });
export const credentialsSchema = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(12).max(128),
});
export const registrationSchema = credentialsSchema.extend({
  name: z.string().trim().min(2).max(100),
  operationId: z.uuid(),
});
export const modelSchema = z
  .object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    labels: z.array(entityId).min(2).max(100),
    inputSize: z.literal(224),
    inputType: z.literal("float32"),
    outputType: z.literal("float32"),
    normalization: z.literal("raw_0_255"),
    resize: z.literal("stretch_bilinear"),
    colorOrder: z.literal("RGB"),
    threshold: z.number().min(0.5).max(0.99),
    minAppBuild: z.literal(1),
    datasetVersion: short,
    evaluation: z.object({
      datasetVersion: short,
      testAccuracy: z.number().min(0).max(1),
      macroF1: z.number().min(0).max(1),
      testCount: z.number().int().positive(),
      negativeCount: z.number().int().positive(),
      negativeFalseAcceptRate: z.number().min(0).max(1),
      threshold: z.number().min(0.5).max(0.99),
      classes: z
        .array(
          z.object({
            id: entityId,
            support: z.number().int().positive(),
            precision: z.number().min(0).max(1),
            recall: z.number().min(0).max(1),
            f1: z.number().min(0).max(1),
          }),
        )
        .min(2),
    }),
  })
  .superRefine((m, ctx) => {
    if (new Set(m.labels).size !== m.labels.length)
      ctx.addIssue({ code: "custom", message: "Duplicate labels" });
    if (
      m.datasetVersion !== m.evaluation.datasetVersion ||
      m.threshold !== m.evaluation.threshold ||
      m.evaluation.classes.length !== m.labels.length ||
      m.labels.some((id) => !m.evaluation.classes.some((c) => c.id === id))
    )
      ctx.addIssue({
        code: "custom",
        message: "Evaluation provenance, threshold or class mapping differs",
      });
  });
export type Catalog = z.infer<typeof catalogSchema>;
export type Fish = z.infer<typeof fishSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
export type ModelManifest = z.infer<typeof modelSchema>;
