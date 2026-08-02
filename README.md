# Portify

Turn a simple form into a polished, responsive portfolio site — no code required.

## Running the project

No build step, no dependencies. Just open `index.html` in a browser, or serve the folder with any static server:

```bash
npx serve .
# or
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.

## One-time setup: connect Firebase

Publishing a portfolio (the "Generate Live Portfolio" button) stores it in
Firebase Firestore so the link works for anyone, on any device. Before that
works you need to point Portify at your own Firebase project:

1. Open `firebase-config.js` and follow the instructions in the comment at
   the top (create a Firebase project, enable Firestore, register a web app,
   copy in the config values, and set the suggested Firestore security
   rules).
2. That's it — `builder.html` and `output.html` both pick up the config
   automatically. No other files need to change.

Until this is done, clicking "Generate Live Portfolio" shows a clear error
toast rather than failing silently.

## Deploying so links actually work on other devices (Android / iPhone)

**Publishing to Firestore and *hosting the pages themselves* are two
different things.** Once Firestore is connected, "Generate Live Portfolio"
correctly saves the data anywhere in the world — but the URL it opens
(`output.html?id=...`) is still just a path on whatever computer/server
served `builder.html` to you. If you generated that link while opening the
project from your own machine — via `file:///Users/you/Portify/builder.html`,
or a local dev server like `http://localhost:8080/...` — that address only
exists on your machine. A phone (or any other device) has no way to reach
`file://` paths on someone else's computer, and can't resolve `localhost` to
anything but itself, so the "page" it's trying to open genuinely doesn't
exist from its point of view. That's the actual cause of "doesn't open on
mobile" — not a code bug, HTTPS misconfiguration, or CORS block, and no
amount of client-side code can fix it: the files need to be served from a
real, publicly reachable HTTPS address.

The good news: since Firestore is already connected to your Firebase
project, you already have everything you need for **Firebase Hosting** —
free HTTPS hosting with zero extra sign-up, and this repo now includes the
config for it (`firebase.json`, `.firebaserc`):

```bash
npm install -g firebase-tools   # one-time
firebase login
cd Portify
firebase deploy --only hosting
```

That prints a URL like `https://portify-68382.web.app` — open **that**
(not `localhost`, not a `file://` path) on your phone, and links generated
from it (`https://portify-68382.web.app/output.html?id=...`) will work on
Android, iPhone, or any other device or browser, since it's a real HTTPS
address on the public internet. Any other static host (Netlify, Vercel,
GitHub Pages, your own server) works too — the only requirement is that
it's a real public URL, not a local file path.

### Making "Copy Link" always copy a real URL

Once you've deployed, open `firebase-config.js` and set:

```js
window.PORTIFY_SITE_URL = "https://portify-68382.web.app";
```

Both **Generate Live Portfolio**'s success message and the **Copy Link**
button on `output.html` build their URL from this value when it's set,
instead of `window.location.href`. That matters because if you ever open
`builder.html` straight from disk again later (double-clicking it on
Windows, for example — a `file:///C:/Users/you/...` address) or from
`localhost`, `window.location.href` isn't a real, shareable address at all
— it's a path that only resolves on your machine. With `PORTIFY_SITE_URL`
set, Copy Link always produces `https://portify-68382.web.app/output.html?id=...`
regardless of how you happened to open the builder that session. If it's
left blank and you're not currently on a real public URL, Copy Link no
longer silently hands back a broken local path — it shows a clear message
explaining exactly what to set and where.

## File structure

```
Portify/
├── index.html        Home / marketing page
├── templates.html     Theme selection gallery
├── builder.html       Form builder + live preview
├── output.html        Generated portfolio (view / print / edit)
├── firebase-config.js  Your Firebase project keys (edit this)
├── firebase-db.js      Firestore publish/load module used by builder + output
├── firebase.json        Firebase Hosting config (for `firebase deploy`)
├── .firebaserc           Points `firebase deploy` at your project ID
├── assets/
│   ├── icons/          (all icons are inline SVG — kept empty for future use)
│   ├── images/         (all imagery is CSS/SVG-drawn or user-uploaded — kept empty)
│   └── fonts/           (fonts load from Google Fonts CDN — kept empty)
└── README.md
```

Each page is intentionally self-contained (styles and script in the page itself)
rather than split into shared `style.css` / `script.js` files. That was already
the project's architecture and every page duplicates only the same small,
audited design-system + utility layer (navbar, toasts, modals, scroll reveal),
so there is no drift risk between pages. Nothing here needed a rebuild — only
integration and bug fixes (see below).

## User flow

1. **Home (`index.html`)** → click "Get Started" / "Build Now" / "Start Building"
2. **Templates (`templates.html`)** → pick "The Dev Look", "The Minimalist", or
   "The Pastel Aesthetic" → theme is saved to `localStorage["selectedTheme"]`
3. **Builder (`builder.html`)** → fill in Personal Info, About, Experience,
   Education, Skills, Projects, Social Links, and a profile photo (URL or file
   upload). Everything autosaves to `localStorage["portifyBuilderData"]` and
   updates the live preview instantly.
4. **Generate Live Portfolio** → validates required fields, uploads the
   portfolio to Firestore, and redirects to `output.html?id=<portfolio id>`
5. **Output (`output.html`)** → reads the `id` from the URL, loads that
   portfolio from Firestore, and renders it in its saved theme. Floating
   action widget: **Print / PDF** (`window.print()`), **Edit Information**
   (back to builder with the builder's own draft data intact), **Copy Link**
   (copies the current `output.html?id=...` URL).
6. Because the link encodes a permanent Firestore document ID, it opens
   correctly on any device, browser, or user — not just the one that
   generated it. Editing or clearing the builder never touches already
   published documents; re-generating creates a new document with a new ID.

## Publishing architecture

Portfolio publishing no longer lives in `localStorage`. `firebase-config.js`
and `firebase-db.js` (new files, loaded by both `builder.html` and
`output.html`) are the only two places that talk to Firebase:

- **`firebase-config.js`** — your Firebase project's public web config.
  Edit this file with your own project's keys (see comments inside it for
  step-by-step setup instructions and recommended Firestore security
  rules). Nothing else needs to change.
- **`firebase-db.js`** — a small Firestore data-access module exposing
  `window.PortifyDB.publish({ state, theme })` and
  `window.PortifyDB.load(id)`. This is the single seam between the app and
  Firebase; swapping backends later means editing only this file.

Flow:
- **Generate Live Portfolio** (`builder.html`) calls `PortifyDB.publish()`,
  which writes a new document to the Firestore `portfolios` collection and
  returns its auto-generated ID. The button is disabled and relabeled
  "Publishing…" for the duration of the upload, and a toast reports success
  or failure (e.g. no network, Firebase not yet configured, or a portfolio
  too large to store — see the size-guard note below).
- **`output.html`** reads `?id=` from its own URL, calls
  `PortifyDB.load(id)`, and renders one of: the portfolio itself, a
  "Loading portfolio…" spinner while the request is in flight, a friendly
  "No portfolio yet" screen if there's no `id` in the URL, a "Portfolio not
  found" screen if the ID doesn't exist, or an error screen for network /
  configuration failures.

### Document size limit

Firestore caps documents at 1 MiB. A profile photo uploaded as a file (base64
data URL) can approach that limit on its own. `PortifyDB.publish()` checks
the serialized payload size before writing and returns a clear error asking
for a smaller image or an image URL instead, rather than letting the
Firestore write fail with a generic error.

### Mobile / restrictive-network hardening

- **Long-polling auto-detection** — some mobile carrier networks and
  corporate proxies block the streaming connection Firestore uses by
  default, which otherwise fails silently. `firebase-db.js` turns on
  `experimentalAutoDetectLongPolling`, so the SDK detects that case and
  transparently falls back to plain HTTP requests instead.
- **15-second request timeout** — every Firestore call (`verifyConnection`,
  `publish`, `load`) is wrapped so that a connection that stalls (rather
  than erroring) surfaces a clear "connection timed out" message within 15
  seconds instead of leaving the page stuck on a loading spinner
  indefinitely — which is what an infinite hang would otherwise look like
  to someone opening the link on the go.

## localStorage contract

Two keys remain, and now cover **only** the builder's own draft/autosave —
never a published portfolio:

- `selectedTheme` — `"dev" | "minimalist" | "pastel" | ...`, written by
  `templates.html`, read/written by `builder.html` as the draft's theme
  selection.
- `portifyBuilderData` — the in-progress portfolio JSON in the builder
  (personal, about, experience, education, skills, projects, social),
  autosaved by `builder.html` as you type.

`output.html` never reads either key. It renders exclusively from the
Firestore document identified by `?id=` in its URL, so clearing or resetting
the builder (which only clears these two keys) can never affect a portfolio
that's already been published.

## What was fixed during integration QA

- **Dead navigation on the home page**: "Get Started", both "Build Now"
  buttons, "View Templates", "Start Building", and "Explore Themes" were plain
  `<button>` elements with no destination. All now link to `templates.html`.
- **Broken cross-page link**: the generated portfolio's footer and the
  "Built with Portify" link pointed at `portify-home.html`, a filename
  that didn't match the actual home page. The home page is now `index.html`
  (the conventional entry point) and every reference to it was updated.
- **Profile image upload**: the builder only had a URL field for the profile
  photo. Added a real file-upload control (with a live round thumbnail
  preview) that reads the chosen image as a base64 data URL and stores it in
  the same `personal.photoUrl` field the URL input uses — so the builder's
  live preview and the generated `output.html` both render it correctly,
  with file-type and 2MB size validation and clear error toasts on failure.
- Verified, end to end: all `getElementById`/`querySelector` targets used by
  the JavaScript exist in the HTML; all HTML tags and CSS braces are
  balanced; all inline `<script>` blocks parse without syntax errors; no
  duplicate DOM ids; localStorage keys are identical and consistently named
  across all three pages; theme IDs (`dev` / `minimalist` / `pastel`) match
  everywhere they're referenced; every button, tab, modal, toast, and
  dropdown has a bound handler.

## Browser support notes

- All localStorage access is wrapped in try/catch so private-mode Safari or
  locked-down browsers degrade gracefully (with a toast) instead of throwing.
- Respects `prefers-reduced-motion`.
- Keyboard-accessible tabs, modals (focus trap + Escape to close), and
  skip-links throughout.

## Deploying to GitHub + Vercel (and why images can vanish after deploy)

Every image reference in this project is already a relative path with no
leading slash and no drive letters (`assets/images/portify-logo.png`, never
`C:\Users\...\assets\images\...` or `/C:/...`), and every filename on disk
is lowercase and matches its reference exactly — verified with a script
that checks every `src="assets/images/..."` / `href="assets/images/..."` /
`srcset="..."` in all four HTML files against the real files in
`assets/images/`. If a logo still disappears after deploying **this**
zip, it's almost always one of the three things below — none of which are
fixable from inside the HTML/CSS, only from how the repo is pushed:

1. **The image files were never actually committed to Git.** This is the
   most common cause of "works locally, missing after deploy" — the files
   exist on your disk, so the site works when you open it locally, but if
   they were never `git add`-ed (e.g. a stray global `.gitignore` on your
   machine with a `*.png` or `assets/` rule, or a GUI Git client that
   silently skipped binary files) they simply don't exist in the repository
   GitHub/Vercel builds from. Check this directly:
   ```bash
   git ls-files assets/images
   ```
   If that prints nothing (or is missing files you expect), run
   `git add assets/images` and commit — `.gitignore` in this project
   deliberately does not exclude anything under `assets/`.

2. **Windows Git corrupting the binary file on commit.** If Git's
   `core.autocrlf` setting treats a PNG as text, it can rewrite bytes
   inside the file when committing or checking out — the file still opens
   fine locally, but arrives broken wherever it's cloned/deployed. Fixed
   here via `.gitattributes`, which forces `*.png`, `*.ico`, `*.jpg`,
   `*.svg`, etc. to always be treated as binary. If you're re-adding files
   to an existing repo that didn't have this file before, remove and
   re-add the images once after pulling this update so Git re-commits them
   cleanly:
   ```bash
   git rm --cached -r assets/images
   git add assets/images
   git commit -m "Re-add images as binary (fix .gitattributes)"
   ```

3. **Case-sensitivity.** Windows/macOS filesystems are case-insensitive by
   default, so `Portify-Logo.png` and `portify-logo.png` are "the same
   file" locally — but GitHub and Vercel's Linux-based storage is
   case-sensitive, so a reference that doesn't match the committed
   filename's exact case 404s in production even though it worked on your
   machine. Everything in this project is lowercase and consistent (see
   above); if you rename or add images later, keep them lowercase and
   double-check the reference matches exactly.

If images are still missing after checking all three, check your Vercel
project's **Settings → General → Root Directory** — it should be blank (or
`.`) so Vercel serves this repo's root as-is, not a subfolder that doesn't
contain `assets/`.

## Migration: cross-device publishing (Firestore)

Published portfolios previously lived only in `localStorage`, so a copied
link only ever worked back on the same browser. That's been replaced with
Firestore-backed publishing (see "Publishing architecture" above) without
touching the Builder UI, layout, styling, or any other existing feature.

Verified during this change:
- `builder.html` and `output.html` inline scripts parse cleanly
  (`node --check`) after the edits, and `firebase-db.js` is valid as an ES
  module.
- Every `getElementById` target referenced by either page's JavaScript
  exists in that page's HTML; no duplicate DOM ids were introduced.
- All HTML tags in both files remain balanced.
- No leftover references to the removed `portifyPublishedData` /
  `portifyPublishedTheme` localStorage keys anywhere in the project.
- Clear Data / Reset Builder only ever touch `portifyBuilderData` /
  `selectedTheme` (the draft), never a Firestore document — so publishing
  the same session twice creates two independent, permanent documents, and
  clearing the builder can't affect a link you've already shared.

**Live end-to-end testing still needs your own Firebase project and an
internet connection** (this build environment has neither), so before
shipping, run through this checklist yourself once `firebase-config.js` is
filled in:

1. Fill in a real portfolio in the Builder.
2. Click **Generate Live Portfolio** — button should show "Publishing…"
   briefly, then redirect to `output.html?id=...`.
3. Click **Copy Link** on the output page and confirm the copied URL
   includes `?id=...`.
4. Open that exact link in a different browser (or a private window, or
   another device on the same network via your dev server's LAN address) —
   the portfolio should load with no dependency on the original browser's
   storage.
5. Go back to the Builder and click **Clear Data**, then **Reset Builder**
   — reopen the published link from step 3 and confirm it still renders
   correctly.
6. Try opening `output.html` with no `id` in the URL, and with a
   made-up `id` — you should see the "No portfolio yet" and "Portfolio not
   found" screens respectively, not a blank page or console error.

## SEO & social sharing

- **Static pages** (`index.html`, `builder.html`, `templates.html`) each
  have their own `<title>`, meta description, Open Graph tags, Twitter
  Card tags, canonical link, favicons, and apple-touch-icon. `index.html`
  also carries JSON-LD (`WebApplication` + `WebSite`).
- **`robots.txt`** allows the marketing pages, disallows `/builder.html`
  (a private workspace) and the bare, id-less `/output.html` (nothing to
  index there), and points to `sitemap.xml`.
- **`sitemap.xml`** only lists the static pages. Individual portfolios
  can't be listed here — Firestore's security rules intentionally block
  `list` queries (anyone can read a portfolio by its exact ID, but no one
  can enumerate every portfolio ever published), which is a privacy
  feature, not an oversight.
- **`output.html`** updates its own title, description, canonical link,
  `robots` tag, Open Graph tags, Twitter Card tags, and a JSON-LD `Person`
  block once a portfolio's real data loads (see `updateSEO()`), using the
  `Name | Title` format (e.g. "Zain Ali | Full Stack Developer") and the
  person's uploaded photo when it's a real URL — a base64 file upload
  that was never hosted anywhere falls back to Portlio's default preview
  image, since crawlers can only fetch actual URLs, not embedded data.
- **`api/portfolio-meta.js`** exists because most link-preview crawlers
  (Facebook, LinkedIn, Slack, WhatsApp, Twitter/X, Discord, Telegram)
  fetch raw HTML and never run JavaScript, so they'd otherwise only ever
  see `output.html`'s generic fallback tags, never a specific portfolio's
  name or photo. This tiny serverless function fetches the same portfolio
  straight from Firestore's REST API and returns real HTML with that
  portfolio's actual metadata baked in. `vercel.json` routes known
  crawler user agents on `/output.html` to it; everyone else still gets
  `output.html` directly, unchanged.
  **This piece only works when deployed to Vercel** (or another host that
  runs serverless functions) — plain static hosting (e.g. Firebase
  Hosting alone) can't run it. That's fine and safe either way: without
  it, crawlers simply fall back to the static tags already in
  `output.html`; nothing breaks.
