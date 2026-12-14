# Lake Library

A walk-through library that explains data catalogs. The catalog is a fussy librarian, tables are books, data files are loose pages, and a temporary storage credential is a stamped pass. One switch flips every label between the story and real names, so beginners and engineers look at the same picture.

- **Floor plan**: six rooms in reading order. Each starts with one plain sentence, then the librarian's quip, with a legend that maps story words to real ones.
- **1. The stacks**: guess how many files in an orders folder belong to the table, then ask the librarian. The folder holds six; the current edition lists four. The others are an old edition kept for time travel and a write that crashed before it committed.
- **2. Front desk**, two scenes over one painted room:
  - *Reading a table*: Spark asks for `sales.orders`, the librarian finds its card (the current metadata pointer), checks Spark may borrow it, and stamps a 15-minute pass (vended credentials). Spark then reads the files itself.
  - *Two writers at once*: Flink and Spark both commit on edition 42. Flink's lands as 43; Spark's gets a 409 and its retry lands as 44. The pointer only moves on an accepted commit.
  - "Show the real request" shows the Iceberg REST call for each step. "See all steps" lists the whole flow.
- **3. Reading room**: Spark, Trino, and DuckDB ask for orders in three dialects (their real configs in Real names), send the same `loadTable` request, get the same metadata file, and read the same six data files. Nothing is copied.
- **4. The vault**: Spark's pass opens the orders shelf but not salaries (credentials scoped to one table's folder); DuckDB has no grant, so it gets no pass at all (403); the pass expires after 15 minutes; and a sneak with old bucket keys walks past the desk, because catalog rules only stop people who ask the catalog.
- **5. The annex**: a branch is a second bookmark. Create `audit`, write refund fixes to it while readers keep seeing `main`, check the totals, publish with `fast_forward`, and pin a tag. The last step explains why the fast-forward is refused if `main` moved in the meantime.
- **6. Map room**: Apache Polaris and Unity Catalog side by side (project home, what each catalogs, APIs, namespaces, access control, hosted versions), where each fits, the Spark config for each, and other catalogs you'll meet. Checked against each project's documentation in December 2026.

Your Story / Real names choice and the rooms you've visited (the library card) stay in the browser.

It's a static site with no build step and no dependencies:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Deploy to Vercel as its own project with `lake-library/` as the root directory, like the other playgrounds.

## Code

- `src/catalog.js`: a tiny catalog: compare-and-swap commits, grants and scoped expiring passes, and branches as pointers with fast-forward. Every scene is drawn from what it does
- `src/data.js`: every room, scene step, label, and Map room fact, each as a `[story, real]` pair
- `src/plan.js`: the floor plan
- `src/stepper.js`: the step-by-step scene shared by the Front desk, Reading room, Vault, and Annex
- `src/desk.js`, `src/reading.js`, `src/vault.js`, `src/annex.js`, `src/stacks.js`, `src/maproom.js`: one file per room
- `src/app.js` (routing, the switch, the library card), `src/ui.js` (shared state), `src/styles.css`
- `assets/`: the painted front desk and vault, the counter, the librarian, and the patrons (WebP)
- `tests/content.test.mjs`: the catalog model, that every scene follows it, and that every label has both versions. Run with `node --test lake-library/tests/`
