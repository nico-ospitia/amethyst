# Amethyst

A workout log for your phone that works without internet. Log sets live, keep routines, see your progress, and finish each workout with a text that Strava's strength log can import.

- **Live logging**: weight × reps, bodyweight, time, distance and assisted sets; warm-up / drop / failure sets; RPE. A workout in progress is saved on every change and reopens by itself if the app is closed.
- **Supersets** of two or more exercises: "Add as superset" when picking several exercises, or the "Superset with next" link between exercises; after each set the app points to the next exercise of the superset.
- **Photo preview**: tap an exercise photo, or press and hold a row, to see the full-resolution start and end photos alternating every second.
- **Notes**: a note per exercise (tempo, grip, seat height…) and per set (drop-set weights, paused reps…), with quick phrases. Last time's note shows up in the next workout. Routines can carry notes and rep targets. Notes appear in history, on each exercise's page and in the CSV export, and you can add them to the Strava text if you want.
- **"Last time" built in**: every set shows what you did last time. Tap ✓ on an empty set to repeat it.
- **Records**: estimated 1RM (Epley), heaviest weight, best set volume, most reps, longest time/distance. A banner appears the moment you beat one.
- **Routines**: start a saved workout with one tap. It fills in last time's sets.
- **Plate calculator** (Plates tab): type a weight and see which plates go on each side of the bar, drawn to scale. If your gym's plates can't make that exact weight, it offers the closest weights you can load. *Count a loaded bar* adds up a bar that's already loaded. Set your bar, the plates your gym has and collars, in kg or lb. In a workout, an exercise's menu → *Plate calculator* opens it with that set's weight.
- **Tags**, Letterboxd style: tag workouts with whoever you trained with ("Personal trainer", a friend's name), the place or anything else. Create tags as you type, give routines default tags, filter History by one or more tags (any or all of them) and see time, sets and volume for those workouts. Rename, merge or delete tags from History → Tags or Settings.
- **1,282 exercises**: all 656 exercises from Strava's list, plus 626 more from the Free Exercise DB, 937 of them with photos. Every exercise has an English and a Spanish name. Search finds both languages and common gym words ("jalón", "lagartijas", "pesa rusa", "rdl"). Filter by muscle, equipment, movement, type, "in Strava" and "with photo".
- **Strava text**: uses Strava's exact exercise names. An exercise Strava doesn't have is exported as the closest Strava exercise, and the summary lists those substitutions.
- **Progress**: workouts and volume per week, sets per muscle, a training calendar, records, most-trained exercises, body weight, body fat and measurements.
- **Private**: no account and no server. Data lives in the browser's storage (IndexedDB) on your phone. Back it up from Settings as a JSON file, which you can also restore. You can export sets as CSV.

## Install on your phone

1. Open the site (GitHub Pages URL) on your phone.
2. **iPhone (Safari):** Share → *Add to Home Screen*. **Android (Chrome):** menu → *Install app*.
3. Open it from the home screen icon. After the first visit it works offline. To have every exercise photo offline, use *Settings → Download all exercise photos* (~30 MB).

### Cómo usarla (español)

Instálala desde el navegador del celular (Safari: Compartir → *Agregar a inicio*; Chrome: menú → *Instalar app*). Al terminar un entrenamiento toca **Copy** en "Text for Strava". Luego, en la app de Strava, abre tu actividad de fuerza, añade ejercicios con **Import → Text** y pega el texto. Haz respaldos desde *Settings → Save backup file*, porque los datos se guardan solo en tu celular.

## Develop

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (search, Strava text, records, units)
npm run build      # production build in dist/ (PWA with service worker)
```

End-to-end test on an emulated phone (needs Playwright and the built app served under a sub-path):

```bash
BASE=http://127.0.0.1:4173/amethyst/ SHOTS=/tmp/shots node tests/e2e.cjs
```

### Exercise data

`public/data/exercises.json`, `public/data/instructions.json` and `public/img/ex/` are generated and committed. To rebuild them:

```bash
python3 tools/build_exercises.py                         # merge sources + curation → public/data
python3 tools/build_images.py /path/to/free-exercise-db  # photos → WebP
```

- `tools/sources/strava_exercises.json`: Strava's supported strength exercises (ids by group), from the "Supported Exercises" list in Strava's upload docs, as collected in [secunit404/activsync](https://github.com/secunit404/activsync) (MIT). Display names are derived from the ids, e.g. `BARBELL_BENCH_PRESS` → "Barbell Bench Press".
- `tools/sources/free-exercise-db/`: [yuhonas/free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense, public domain), the source of the extra exercises, photos and instructions.
- `tools/curation/fedb_map.txt`: hand-made decisions on which open-database exercise is the same as a Strava exercise (merged) and which Strava exercise is closest (used in the Strava text).
- `tools/curation/es_*.tsv`: Spanish names and Spanish search aliases. `aliases.tsv`: extra English aliases.

## Deploy (GitHub Pages)

Pushing to `main` runs `.github/workflows/pages.yml`, which tests, builds and publishes `dist/`. In the repository go to **Settings → Pages → Source: GitHub Actions** once. The build uses relative paths, so it works at `https://<user>.github.io/<repo>/`.
