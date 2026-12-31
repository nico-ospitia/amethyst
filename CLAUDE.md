# Amethyst

Offline-first PWA to log gym workouts, used one-handed on an iPhone between sets: sets, routines, records, progress, how the body is recovering, a text for Strava, an image or video to share, an account that keeps a copy of everything and, if turned on, Friends. Preact + @preact/signals, TypeScript, Vite, IndexedDB; no backend but one Supabase project. Live at https://nico-ospitia.github.io/amethyst/

## Gastar menos

Reglas del dueño:

- Lee solo los archivos que el cambio necesita; no recorras todo el repositorio. Este archivo basta para empezar: busca el sitio con `grep` y lee esas líneas. Nunca enteros: `README.md` (one bullet per feature), `app.css` (6,700 lines), `es.ts`, `tests/e2e.cjs`, `tools/curation/*`. Nunca imprimas `public/data/*.json`: una sola línea cada uno, de hasta 836 KB.
- No lances agentes ni subagentes revisores salvo que él lo pida.
- Antes de subir corre `npm test` y `npm run build`. Las pruebas e2e solo para lo que cambiaste (un tema, no claro y oscuro), y capturas solo si el cambio es visual.
- Respuestas cortas y en español: qué cambió y si se publicó; también lo que no se comprobó o queda pendiente.
- Al terminar cada cambio, anota aquí, en el mismo commit, cualquier decisión nueva; corrige lo que dejó de ser cierto y quita de *Pending* lo hecho. Que siga así de corto.
- Cada cambio va completo (app, Supabase y lo que haga falta) y directo a `main`.

## Publishing

- Pushing to `main` publishes the app: `.github/workflows/pages.yml` runs every unit test, builds and deploys to GitHub Pages, and publishes nothing if one fails. Work goes straight to `main`, one commit per idea, with no pull requests unless asked.
- After a push, check that it finished (about a minute): `gh run list -R nico-ospitia/amethyst -w pages.yml -L 1`. The site itself is blocked from the cloud container. Phones then offer *Update*.
- Code, comments, commit messages and the README's main text are in English. When a feature changes, update its bullet in README.md, and the Spanish section if it's mentioned there.
- The repo is public: no personal data, no keys. The Supabase publishable key in `src/lib/cloud-config.ts` is meant to be public; the secret and `service_role` keys must never appear anywhere.

## Tests

The cloud environment `amethyst` comes with the dependencies and Playwright; anywhere else, `npm ci` first.

```bash
npm test                    # every unit test (14 s)
npm run build               # type check and production build in dist/
```

Both before each push. While working, `npx vitest run --changed` runs only the tests of what isn't committed yet.

End to end, on an emulated phone and the build, only what the change touches:

```bash
mkdir -p /tmp/site && ln -sfn "$PWD/dist" /tmp/site/amethyst
python3 -m http.server 4173 --bind 127.0.0.1 -d /tmp/site >/dev/null 2>&1 &
node tests/e2e.cjs > /tmp/e2e.txt 2>&1; tail -3 /tmp/e2e.txt              # workout, navigation, sheets, settings (3 min)
node tests/e2e-account.cjs > /tmp/acc.txt 2>&1; tail -3 /tmp/acc.txt      # the account and its copies (1 min)
node tests/e2e-friends.cjs > /tmp/pals.txt 2>&1; tail -3 /tmp/pals.txt    # Friends
```

After a visual change, `SHOTS=<folder>` on the first one saves a picture of each screen: look only at the ones that changed. One theme is enough; `SCHEME=dark` runs it in dark.

The whole server is inside the tests (`tests/account-server.cjs`: the SQL on a real Postgres, and the Edge Function's code). **The real project is in use, with people's only copies**: on it, only accounts made for the test, deleted afterwards.

## Where things are

Most files open with a comment that says what they do.

- `src/app.tsx`, `src/lib/router.ts`: the pages and their addresses (`#/…`). `src/screens/`: one file per page; `session.tsx` is the workout in progress, `exercise.tsx` the library and each exercise's page.
- `src/components/`: shared UI. `ui.tsx` (top bar, dialogs, menus, toasts, toggles), `sheet.tsx`, `tabbar.tsx`, `exercise-ui.tsx` (rows, search, picker), `charts.tsx`, `crystal.tsx` (the crystals of the app). Of Home: `home-body.tsx` (the body), `start.tsx` (the sheet to start a workout). Of the first run: `stones.tsx` (its geode), `ruler.tsx`, `small-body.tsx` (the avatar beside the rulers), `sky.tsx` (the constellations). `resting-body.tsx`: the body of *Body status*, with its lines. `plates.tsx`: the sheet of plates in a workout. `ex-history.tsx`: the history of an exercise, on its page. `history-filters.tsx`: the pills that filter *History*.
- `src/styles/app.css`: all styles; the design tokens are its first 115 lines.
- `src/lib/`: logic without UI, covered by `tests/*.test.ts`.
  - Data: `types.ts` (the model: a session has entries, one per exercise, with their sets), `state.ts` (all app data as signals, and every write to IndexedDB, `db.ts`), `backup.ts` (what goes in a copy, and what a phone takes from one), `supabase.ts` (the only place that calls the server).
  - Account: `account.ts` (what's asked of it), `enter.ts` (getting in and out, and what that does to the data on the phone), `cloud.ts` (its copies), `secret.ts`. `screens/enter.tsx` is the screen it's asked for on, `components/account.tsx` its card in Settings, `components/fields.tsx` the fields of every form, with their rules.
  - First run: `first-run.ts` (what's asked, in what order, and what each answer sets), `zodiac.ts` (the signs, and the age, kept as a birthday), `install.ts`. Its pages are `screens/first.tsx`.
  - Workouts: `workout.ts`, `stats.ts` (records, volume, each set against the last time), `ridge.ts` (the days of an exercise as a mountain range), `pairs.ts` (one or two dumbbells), `rest.ts`, `plates.ts`, `tags.ts`, `history-filter.ts` (what each past workout says and is found by).
  - Routines: `templates.ts` (the library: its 45 routines and how they're made), `plan.ts` (my copy of one, goals, and how long a routine takes, what it works, what it needs and its level). `components/library.tsx`: both lists, mine and the library's, wherever they are. Pages: `screens/templates.tsx` (the library, from an empty workout), `screens/routine-preview.tsx` (one before doing it).
  - Replacing an exercise: `replace.ts` (what's suggested, and what happens to its sets), `components/replace.tsx`.
  - Exercises: `exercises.ts` (library and search). Ids: Strava's names in capitals, `f:` open database, `a:` added by us, `c:` the person's own.
  - 3D body: `body3d.ts`, `body-fat.ts` (the parts that get fat), `body-gl.ts`, `components/body3d.tsx`. Its looks: `avatar.ts`, `hair.ts`, `outfit.ts`, `components/avatar-editor.tsx`. Recovery and suggested exercises: `body-state.ts`. What the lines of its page say, and where: `callouts.ts`, `body-pick.ts`.
  - Exercises done by the 3D body: `moves.ts`, `pose.ts`, `gear.ts`, `reel.ts`, `tempo.ts`, `stills.ts` (the still pictures: of an exercise, and of the body after a workout), `components/move3d.tsx`.
  - Summary: `strava.ts` (text for Strava's importer), `strava-description.ts` (text for people), `equivalents.ts` (the volume, compared), `share-card.ts`, `share-bg.ts`, `share-video.ts`.
  - Friends: `friends.ts`, `friend-data.ts` (builds what is shared, checks what comes from others). Reactions: `acts.ts` (how the avatar acts out each one), `mimic.ts` (its face and the things around it), `stickers.ts` (draws each one once and plays it), `components/sticker.tsx`. Profile photo: `photo.ts`, `components/photo.tsx`, `components/face.tsx` (a photo, or the avatar's head). Who trained with whom, and copying a friend's workout: `components/together.tsx`; all their avatars in one 3D scene: `team.ts`, `components/team.tsx`.
- `public/data/` and `public/img/ex/` are generated: change `tools/curation/` or `tools/*.py`, not the output.
  - `python3 tools/build_exercises.py`: names and search words (`es_strava.tsv`, `es_extra.tsv`, `aliases.tsv`), closest Strava exercise (`fedb_map.txt`), added exercises (`own.tsv`), steps with their pages (`instructions.txt`) and in Spanish (`steps_es.tsv`), what each needs besides its equipment (`needs.txt`), muscles (`tools/muscles.py`), equipment (in the script).
  - `python3 tools/build_poses.py`: the 3D exercises (`poses.txt`; its header explains the format).
- `python3 tools/build_fat.py`: how the 3D body gets fat (`public/data/fat.bin`), from MakeHuman's package on PyPI.
- `python3 tools/build_dots.py`: the font of the password's dots, and their size. Without it iPhones draw them twice as big, with a character Geist doesn't have.

## Supabase

One project, `amethyst` (`hqbixzagwbttxqropqgr`), for the backup and Friends. Never touch the account's other projects.

- Every table is in the `private` schema, which the API doesn't expose, with RLS on and no policies. The only way in is the `security definer` functions in `public`, for `anon` only (the advisors warn about both: it's on purpose). Each call carries the phone's secret, and only its SHA-256 is stored.
- **Accounts**, `supabase/accounts.sql`; functions `amethyst_account_me`, `_rename`, `_close`, `_bring` and `amethyst_copy_save`, `_list`, `_get`. The emails and passwords are in Supabase Auth, and only the Edge Function `amethyst-account` sees them; its `amethyst_admin_*` functions are for `service_role` only.
  - `accounts` (id, username, created_at): `id` is the one in `auth.users`; deleting it there takes everything of theirs.
  - `account_phones` (secret_hash, account, created_at): the phones that are in, up to 20. Logging out deletes one; a new password, all the others.
  - `account_copies` (id, account, created_at, workouts, last_workout, bytes, format, data, old_id): `data` is the whole copy. Each account keeps the newest 30 and one per month, in 4 MB. With 150 MB in all, only three each and no new accounts; with 200 MB nothing is saved.
  - `account_codes` (the code for whoever forgot the password: one hour, five tries) and `account_tries` (what was tried in the last day, to stop whoever tries too much).
- **Edge Function**, `supabase/functions/amethyst-account/`: `door.ts` says what it does with each request, `rules.ts` what a username, an email and a password have to be (the app reads it too), `letter.ts` the email, `index.ts` the rest. To publish it, `deploy_edge_function` with the four files, `index.ts` as the entrypoint and `verify_jwt: false`. Its secrets, which the owner puts in the dashboard: `MAIL_USER` and `MAIL_PASSWORD` (a Gmail and its app password), and `MAIL_HOST` if it isn't Gmail. Mail goes out on port 465: the usual ones are closed.
- **Backup from before accounts**, `supabase/cloud-backup.sql` (`backup_owner`, `backups`, functions `amethyst_backup_*`): the phone that has its key takes a copy of it to its account. It stays as it is.
- **Friends**, `supabase/friends.sql`; functions `amethyst_friends_join`, `_state`, `_edit`, `_share`, `_ask`, `_accept`, `_remove`, `_feed`, `_react`, `_reactions`, `_photo`, `_photos`, `_tag`, `_untag`, `_tags`, `_leave`:
  - `friend_people` (id, secret_hash, code, name, look, sharing, board, created_at, account): `look` is the avatar, `board` records, streak and this week. Without `account`, somebody who hasn't updated the app: they go on with their own secret, and their `code` still works.
  - `friend_links` (asker, asked, since, created_at): one row per pair; only a request while `since` is null.
  - `friend_workouts` (person, workout, start, data): the newest 150 per person.
  - `friend_reactions` (person, workout, who, kind, at): one per friend and workout; `kind` is any word of 2 to 12 letters; the ones the app knows are in `friend-data.ts`.
  - `friend_photos` (person, photo, v, at): one small JPEG per person who put one. Only their friends see it, and those they asked. A phone says which it has (`v`) and gets only the others.
  - `friend_tags` (person, workout, who, off, at): the friends who were at a workout. `_tag` sends them all, for every workout shared, and replaces what there was. `off`: they took themselves off; it stays until the owner's phone has taken them off too.
  - Who's in it hangs from the account, and is found by the username. Turning sharing off deletes what was shared; leaving deletes the person. So that the backup always has space, people and workouts stop at 200 MB, photos at 40, reactions at 20 and tags at 10.
- **Changes only add**: never touch the backup's tables, nor delete data. Apply them with the Supabase connector (`apply_migration`) and add the same SQL to its file. New functions in `public` can be called by everyone by default: revoke, then grant to `anon`.

## Rules the code relies on

- **Texts**: every text shown goes through `tr('English text')`, or `msg()` in a table, with its Spanish in `src/lib/es.ts`. Pass literals, never built strings. A test fails on missing and on leftover translations.
- **Units**: weights are stored in kg, distances in metres, body measurements in cm, durations in seconds. Convert only to show or read input (`units.ts`). An exercise of a workout can be logged in the other unit (`unit`, read with `loggedIn`): only its card there shows it, everything else is in the person's.
- **Two dumbbells**: compare and add up loads (`asLoad`, `loadFactor`), not the weight as typed.
- **Warm-ups** add to volume and reps, but don't count as sets, records or muscle work (`isWorking`).
- **Dates**: `localStamp()` for dates in files and inputs; `toISOString()` is in UTC and gives the wrong day in the evening. Weeks start on Monday (`WEEK_START`).
- **Saving**: change data through the functions in `state.ts`. They also mark it for the cloud backup, except the settings in `VOLATILE_SETTINGS`.
- **Logging in** merges the account's newest copy into the phone's data and must never lose logged sets: what's on the phone is never replaced.
- **Old data**: saved workouts, settings and copies from earlier versions must keep loading, so new fields are optional with a default.
- **Rests**: an exercise of a routine or a workout can have its own (`rest`, in seconds); without one, as in Settings, and with the timer off there's none. In a superset, 0 means straight on to the next exercise: `fixRests` keeps the rest after the last one when they move.
- **Copies**: a friend's workout being changed before it's saved is a session with `copy` and no `end`. It isn't the workout in progress (`isLive`) and counts for nothing: whatever looks at sessions without an `end` must leave it out.
- **Sharing**: nothing goes to Friends unless the person turned it on, and never weight, measurements, notes or tags (who was there does). Only a workout's owner sees who reacted to it. Data from other people is untrusted: read it only through the readers in `friend-data.ts`.
- **Scrolling**: the document never scrolls. Each page does, inside `main.screen`: use `page.ts`, not `window.scrollY`. What floats over a page goes outside that frame (`FloatBar`, `Sheet`). Otherwise iPhones leave the bars and sheets in the middle of the screen. The price: tapping the clock may not go to the top. In the installed app the document has to be as tall as the screen and free to scroll (the `standalone` rule at the top of `app.css`; `page.ts` puts it back): if not, iOS leaves a strip as tall as the clock's bar under the tabs. Only a real iPhone shows it.
- **Whose data it is**: until an account's newest copy has come to the phone (`behind`), nothing is saved over it. Getting into another account asks what happens to the data that was there (`whose`), and until it's said nothing goes up. Logging out empties the phone, but only once everything is saved.
- **Offline**: everything but getting into the account, its copies and Friends works without a connection. No CDNs or remote fonts.
- **iPhone limits**: a page can only make it vibrate with a tap on a native switch (`components/tick.tsx`), so not when a rest ends. A web app can't write to Photos: *Share* opens the phone's menu with only the picture, without text, so that it offers *Save Image*.

## Design and content decisions

- **Style**: Purple Liquid Glass, after Apple's guidelines (also liked: Opal, Uber, ARQ), nothing that looks made by an AI. Glass only on controls that float over content, solid cards underneath, one violet hero per screen, Geist type, the tokens in `app.css` (light and dark through `light-dark()`). One column, 44px touch targets.
- **Colour**: the owner's choice, the amethyst of Siberia: a deep violet lit from above (`--hero`), with glints of red and blue only at its edges, where there's no text. The logo is still the one from before.
- **Short screens**: as few words as possible (the owner keeps taking explanations out); one that's needed goes behind the (i) next to its title (`InfoHeading`, or `info` in a `Toggle`). Prefer a good default to another option, and don't offer the same setting in two places.
- **Movement**: 150 to 350 ms, `transform` and `opacity`, nothing holds up the next tap; `prefers-reduced-motion` keeps only the fades.
- **First run** (the owner's choice, "Geoda con avatar"): one question per page over a geode, and a crystal comes out with each answer. The small avatar is only beside height, weight and age, where it has something to say. How long they've trained and the days a week bring more or fewer small crystals. The sign is there because the owner likes jokes in the app, so nothing says that it's one: it only shows again under the healthy ranges ("Sun in Taurus") and in Settings. The page to put the app on the Home Screen comes second because an iPhone keeps the installed app's data apart. The answers stay in the phone until the last page, and none of them goes to Friends.
- **What the answers do**: the goal is the `/4` next to the week's workouts on Home (it's asked only then: the owner doesn't want it in Settings); the level and the equipment, what the library of routines opens on; the age, the body fat ranges (Gallagher et al., 2000, from the age of 20; without an age, the ACE chart as before).
- **Account**: nobody uses the app without one, but it never gets in the way of training: on a new phone it's the last question; on the others it's asked for when the app opens or comes back, not with a workout in progress, without a connection or while the server is down (*Continue without it for now*). Anybody can make one. The username is unique, 3 to 20 letters without accents, numbers and single `.` `-` `_`, starting with a letter; the name in Friends, 2 to 30 letters with accents, numbers and spaces; the password, 8 or more with letters and numbers. Whoever forgets it gets an 8-digit code by email, never a link. A wrong password shakes its dots, not its box, as on a locked iPhone. The copies aren't encrypted (the owner's decision) and Settings says so. A copy goes up after each change and each time the app has been open for a minute (the owner's rule), that one with the workout in progress; with nothing new, it only sees that the last one is still there. Logging in brings what the phone doesn't have and keeps what it does, and it's the only way to bring anything: the older copies stay on the server, but the app doesn't offer them. What was there from before accounts goes to the account by itself.
- **Avatar**: a 3D man (by default) or woman, chosen at the first run and in *Settings → Your body*, with 3 outfits (shorts, thong, bodysuit), 17 hairstyles and any colour for the skin, the hair and the outfit. The same one everywhere: Home, end of a workout, Progress, sharing, Friends and the exercises without a photo. Its head is the button to Settings.
- **Profile photo**: optional, in place of that head on the button and in Friends only; the body stays the avatar's. It's a 256 px JPEG under 40 KB in the settings (so in the backups), cut in the app; it's put, changed or removed in the circle next to the name in Settings.
- **The body exaggerates on purpose**: trained muscles huge, the rest thin, the head small. In the body status, recovering muscles are red and swollen, and a week without training thins them, or fattens them on who has a BMI of 25 or more (`isFat`): each muscle on its own, so who never trains the abs has only a belly. When the body fat says that the extra weight is muscle, as Progress does, and without a weight or a height, they thin. It's always on; friends never see it.
- **Photos**: 937 of the 1,283 exercises have two, start and end, that take turns every second; tapping one or holding its row shows them big. `t.webp` (200 px) is for lists, `0.webp` and `1.webp` (800 px) for that and the exercise's page.
- **No photo** (346): the person's avatar does the exercise in 3D, from start to end and back, with a normal build and no muscles lit. In lists, a still picture, never WebGL per row. Exercises with photos keep them.
- **Nothing invented**: what we add about an exercise (how it moves, equipment, steps) comes from published pages, linked in the app and told in our own words (Runna's tutorials first: Strava's names are the same). Without a page, the app says so. The steps of the other 930 are the Free Exercise DB's. The drawing and the text say the same. From the cloud container only Runna's and LiftTrack's sites open; the others, through web search.
- **Reactions**: 14, exaggerated gym jokes, with the owner's exact texts in both languages; the avatar of whoever reacts acts each one out, an adult with a head only somewhat bigger. In `horse` one arm is huge and it only flexes: nothing sexual. A new one is a line in `REACTIONS`, its act in `acts.ts` and an emoji for where there's no WebGL. The first five were emojis and are still in the database: they show as the most alike (`BEFORE`), so never drop those words. After changing an act, raise `VERSION` in `stickers.ts`.
- **Training together**: friends are tagged on a workout, apart from its free tags. Whoever is tagged gets a card on Home and in Friends (inside the app: there are no phone notifications) and copies the workout with the friend's numbers, already ticked, to change them; it's published only when they save it. If they logged their own at that time, the card offers to tag the friend there instead. The friends of whoever trained see the tagged by name and avatar, never by photo, and not at all if they aren't sharing.
- **"Trained together"**: the special reaction of a workout with friends tagged. Everybody's avatar (up to 7) arm in arm in one 3D scene, laughing, jumping and showing off, with that workout's muscles on all of them and whoever's workout it is in the middle. It's in the summary, in the picture and the video to share (which end on the same pose) and in a friend's workout. In the picture only avatars and names go, never photos.
- **Home** (the owner's choice): one screen that doesn't scroll, with a greeting by name, this week's card, the body as it is today, without a word, and *Start workout*, always in sight: on a short screen or with a friend's card on top, the body stands behind it. A tap on the body opens *Body status*: the same body goes there, and a line to each part that's recovering says for how long (the owner likes those lines: they stay out). The button asks: from scratch or a routine, and then mine or the library. Never what to train nor the day's name.
- **Library of routines**: 3 places (home, basic gear, gym) × 5 focuses × 3 levels = 45, all different. A routine is called by its muscles: the owner doesn't want training split in push, pull, legs. It's in *Exercises → Routines*, under mine, and opens on the place and the level of the person. They follow studies on training: the big exercises first, about 10 weekly sets per muscle in two or three sessions and never over 12 in one, more sets, load and rest in each level, supersets only in the third. `tests/templates.test.ts` checks it all, the equipment of each place too: run it after changing one. They never change: using one makes a copy (`from` says which), and the same copy is used again while it's as it came. From an empty workout, the copy fills it.
- **A routine before doing it**: tapping one, mine or of the library, shows how long it takes, its muscles, what it needs, its level and its exercises; from there it's started, changed or copied. In the sheet to start, mine start at once. What it needs is as little as will do (`gearFor`); at home, things of the house. The level of mine is the library's while half of its exercises are still there; otherwise, an estimate that gets 40 of the 45 right.
- **Replacing an exercise**: a button on its card, in a workout and in the routine editor. It suggests what works the same muscles in the same proportion: up to 5 with the same equipment and up to 6 with other (2 of each kind), the ones the person does and the usual ones first; never a stretch or a run for a lift, nor one for experts in place of one that isn't. The sets stay as they are, values and ticks too; if the new one is measured another way, only what still means something, and never the weight. With some sets done, it asks: they stay in the old one, or they go too.
- **No links to sources in what we add** (the owner's rule): the library doesn't say where it comes from; its pages are in a comment in `templates.ts`. The links in *How to do it*, from before, stay: the owner decided so.
- **Humour**: BMI and body fat levels only have joke names, the joke measurements look serious (others for women), and each workout's volume is compared with something absurd, a different one each time, whose weight is true.
- **Language**: a new phone starts in its own and picks it without questions. In Settings, English is what's encouraged, to practise it: going to Spanish asks first, coming back congratulates. The steps of the exercises follow it too. Their Spanish was written for the app: Latin American, "tú", in metres and kilos, shorter than the original and without its mistakes (breathing the wrong way round). It hangs on the English text: when a step changes, translate it again or the build stops. The text for Strava is always in English, with Strava's exact names.
- **A past workout's exercises**: a folded card each (photo, name, sets, volume) that opens into a table; its photo and its name go to the exercise's page instead. The columns line up from card to card, so one that isn't used stays blank. The arrow of each working set is against the one in its place the time before: the weight decides, and the reps when it's the same (`againstLast`); drop sets only against drop sets. A friend's workout has the same cards, without arrows or effort.
- **History** (the owner's choice: the original, with much less text): a card per workout with its name, day, volume (or minutes, without weights), tags, a trophy if it had a record and the body as that workout alone left it, from behind when the work was there; no exercises, sets or sentences. That body is never red: what was trained is huge and the rest thin, as in the summary. The volume is as small as the rest. On top, a pill for each thing it's filtered by. The last 120 bodies are kept on the phone and drawn again when needed.
- **The history of an exercise** (the owner's choice, "Cordillera"): a mountain range, each day a crystal as tall as its best (`worthOf` picks a measure that all of the days have), golden tips for the records, and the sets of the day picked under it. No crystal ever reaches the words. What the numbers mean is in the (i) of the chart above.
- **Summary**: the texts for Strava go last, after the exercises: the description, open, and the text for its importer, folded; a switch in Settings, on by default, takes both away. To share, one colour is picked and the crystal background comes out of it; the size (9:16 or 4:5) is in Settings. Where the browser has *Share*, it's the only button; the download is for the others.
- **Plates** aren't a tab: they open from the card of an exercise with a bar, for the set to do, and what's changed there changes in it. The heading of the weights, *KG*, changes that exercise to pounds; the converter is in the plates (the owner wants it kept).

Don't bring back: a save button next to *Share* · a strip behind the phone's status bar · "Last workout" on Home · a week-start setting · "From your workouts" in Plates · the Strava badge in exercise lists (it stays on the exercise's page and in the workout) · a notes option in the Strava text · a warm-ups option for the Strava text (they always go in it) · switches for how the muscles are doing and for the ones left alone, the workouts a week and the tags in Settings (tags are edited in *History*) · the "Drag to turn" hint · a man/woman switch next to the body · the serious names next to the joke ones · messages between the exercises of a superset · backup keys, backup files, the sets as CSV, restoring a copy by hand, downloading all the photos, the weekly reminder to back up and *Delete all data* (now *Log out* and *Delete my account*) · friend codes · what accounts are, what the username is for and what gets saved, on the screens to get in · what each level is and how often to train, in the library · the card about the body and the routines on Home.

## Pending (31 Dec 2026)

- Tested only on emulated phones; the owner hasn't said how it goes on the iPhone: the strip under the tabs is gone, bars and sheets stay in place, *Share* offers *Save Image*, ticking a set is felt, the 3D exercises, the reactions and everybody's avatars together move smoothly, a profile photo from the camera comes in upright, the phone offers to save the password, its dots are small and shake when it's wrong, the first run's rulers follow the finger and the keyboard doesn't cover what's typed.
- Fifteen designs wait for the owner's choice, on a private page: five Homes, five changes to the avatar's looks that can be added up, and five History tabs. None is in the app. The ten logos wait too.
- For later, by the owner's decision: two phones in use at once. Each one's copy is of what it has: what's logged on the other comes only when logging in.
- Explained to the owner, who hasn't said to build them: a link by email that verifies the address, without which everything works the same, and *Continue with Google*. The link goes first: without it, whoever had registered somebody else's address would share an account with them once they come in with Google. The code for a forgotten password stays.
- Idea without a decision: a notification when a friend trains or tags you. Today Friends counts the new reactions when the app opens.
- `CALF_BIASED_HAMSTRING_SCOOP` is the only exercise without a source.
