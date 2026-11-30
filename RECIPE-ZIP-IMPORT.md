# Recipe ZIP import

In Recipes → Add recipe or Edit recipe, select **Recipe package (.zip)**. The information button beside it shows the format in the editor. Import fills the form; review it and use **Save & enable app sync**, then **Sync now** on the phone. **Save draft only** does not publish changes.

The ZIP can contain files directly or one package folder. Include exactly one `recipe.json` beside its cover and optional step images. Text files (`instructions.txt`, `nutrition.txt`, `README.txt`) may be included. Instructions and ingredients are read from JSON, not parsed from prose. Nested ZIP files are ignored.

```json
{
  "id": "escabeche-tilapia",
  "name": "Sweet-and-Sour Tilapia",
  "fishIds": ["tilapia"],
  "category": "Fried",
  "difficulty": "Medium",
  "minutes": 40,
  "servings": 3,
  "ingredients": ["750 g cleaned tilapia", "Other measured ingredients"],
  "steps": ["First instruction", "Second instruction"],
  "image": "cover.png",
  "stepImages": ["step_1.png", "step_2.png"],
  "stepImageSources": ["Image credit", "Image credit"],
  "imageIsIllustrative": true,
  "source": "Recipe source and review notes"
}
```

Use existing catalog fish IDs. Category: `Grilled`, `Soup`, `Fried`, `Stewed`. Difficulty: `Easy`, `Medium`, `Hard`. Edit imports must match the existing recipe ID. `stepImages` and `stepImageSources`, when provided, follow step order; missing image entries or files become blank step pictures, and extra entries without a matching step are ignored. Missing credits become blank. A missing step picture can also be represented by `null`. Images must be simple local filenames, not URLs or paths. If the exact image is missing, a unique same-stem PNG/JPG/WebP is accepted with a visible message.

Optional structured `nutrition` uses `serving`, `source` (URL), `notes`, and `values` (an array of objects with `label` and `value`). Only enter sourced values applicable to the stated serving. A standalone `nutrition.txt` is shown for review and does not generate nutrition values.

ZIP limit: 64 MiB compressed, 128 MiB expanded, 256 entries, 32 MiB per entry. Pictures must be JPEG/PNG/WebP, at most 4 megapixels. The browser prepares JPG uploads under the existing 2 MiB media limit. Missing or empty images and images that cannot be decoded are skipped with a visible warning. The existing selected cover is retained if the package has no usable cover. A valid recipe.json can be imported even with no pictures. An empty ZIP or empty recipe.json produces an alert. Unsafe paths, invalid recipe data and unknown fish IDs reject the import before the form is changed. All available pictures are decoded before uploads start. A failed upload leaves the form unchanged; retry the package. Uploaded media only enters a published release after the normal save/publish action.

ZIP decoding uses [fflate](https://github.com/101arrowz/fflate).
