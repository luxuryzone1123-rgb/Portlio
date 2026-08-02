/**
 * Portlio — Firebase configuration
 * -----------------------------------------------------------------------
 * This is the ONLY file you need to edit to connect Portlio to your own
 * Firebase project. It is loaded by both builder.html and output.html,
 * before the Firebase SDK <script> tags and firebase-db.js.
 *
 * SETUP STEPS
 *   1. Go to https://console.firebase.google.com and create a project
 *      (or use an existing one).
 *   2. In the left sidebar, click "Build > Firestore Database", then
 *      "Create database". Any region is fine. Start in production mode
 *      (see the security rules below — production mode just means
 *      "locked down by default", which the rules below then open up
 *      exactly as much as this app needs).
 *   3. Click the gear icon (top left) > "Project settings", scroll to
 *      "Your apps", and click the "</>" (Web) icon to register a web app
 *      (you don't need Firebase Hosting for this).
 *   4. Firebase will show you a firebaseConfig object — copy those exact
 *      values into window.PORTLIO_FIREBASE_CONFIG below, replacing every
 *      "YOUR_..." placeholder. All six fields are required; apiKey,
 *      authDomain, projectId, and appId are checked at startup.
 *   5. Set the Firestore security rules (Firestore Database > Rules tab
 *      in the console) — see below. Click "Publish" after pasting them.
 *   6. Reload builder.html / output.html. Open the browser console — if
 *      anything is still wrong, PortlioDB logs the exact problem there
 *      (missing config keys, SDK not loaded, or the real Firestore error).
 *
 * FIRESTORE SECURITY RULES
 * Portlio requires sign-in (Firebase Authentication) before publishing, and
 * every portfolio document is stamped with a `userId` field holding the
 * owner's Auth UID, and an `ownerEmail` field holding that same user's
 * Auth account email (see firebase-db.js). Rules below use `userId` to keep
 * each signed-in user's portfolios private to them, and additionally check
 * `ownerEmail` against the caller's own auth token so no one can publish a
 * portfolio claiming a different email than the one on their own account
 * (this is what the public Contact Form on output.html sends messages to).
 *
 * Every document also carries three analytics counters — `views`,
 * `messages`, `shares` — bumped by anonymous visitors on output.html (see
 * incrementStat() in firebase-db.js). Since visitors are never signed in,
 * these must be writable by anyone, but ONLY these three fields, and only
 * by exactly +1 per write — the rules below use
 * request.resource.data.diff(resource.data).affectedKeys() to guarantee
 * no other field (state, userId, ownerEmail, etc.) can ever be touched by
 * this same path, and a small helper function to guarantee each touched
 * counter only ever goes up by exactly 1.
 *
 * KNOWN LIMITATION — direct Firestore REST API abuse (audit: Critical
 * Bug #2). The "+1 per write, only these three fields" rule below stops
 * a caller from corrupting other data or jumping a counter by more than
 * 1 in a single write, but it CANNOT rate-limit *how many separate
 * writes* a script can fire — a project's apiKey/projectId are not
 * secrets (they identify the project, not authorize access; see
 * https://firebase.google.com/docs/projects/api-keys), so anyone can
 * read them out of this file and call
 * `https://firestore.googleapis.com/.../portfolios/{id}` directly,
 * bypassing output.html and firebase-db.js entirely, and loop that call
 * to inflate views/messages/shares. No Firestore security rule can fix
 * this by itself, because rules only ever see one write at a time with
 * no memory of how many other writes the same caller just made —
 * meaningful rate-limiting requires either (a) Firebase App Check, which
 * rejects requests with no valid attestation token before rules even
 * run, or (b) routing the increment through a server (Vercel/Cloud
 * Function) that can track per-caller request rates. Both are covered
 * below. See firebase-db.js's ANALYTICS comment for how the frontend is
 * already wired to use either one with zero further frontend changes.
 *
 * OPTION A — Firebase App Check (recommended first step; no backend
 * required, works with the rules exactly as they are today):
 *   1. Firebase console > Build > App Check > Register your web app,
 *      using reCAPTCHA v3 (or Enterprise) as the provider, and copy the
 *      site key it gives you.
 *   2. Paste that site key into PORTLIO_APPCHECK_SITE_KEY below.
 *      firebase-db.js will then initialize App Check automatically — see
 *      its ANALYTICS comment. This is a no-op (nothing changes) until
 *      you set this key, so it's safe to deploy as-is.
 *   3. Once you've confirmed real traffic is presenting valid App Check
 *      tokens (Firebase console > App Check shows a "Requests" chart),
 *      flip Firestore Database > App Check > "Enforce" to ON. From then
 *      on Firestore itself — not just these rules — rejects any request
 *      (including raw REST/curl calls) that doesn't carry a valid token,
 *      which a scripted abuser cannot forge without solving the same
 *      attestation challenge a real browser does. This meaningfully
 *      raises the cost of scripted abuse; it does not lower it to zero
 *      (App Check can still be worked around by someone willing to
 *      automate a real browser), which is why Option B is the complete
 *      fix.
 *
 * OPTION B — server-mediated counters (complete fix; see api/track-stat.js
 * and the PORTLIO_ANALYTICS_ENDPOINT note in firebase-db.js/firebase-config.js
 * for the code that's already prepared for this):
 *   Deploy api/track-stat.js (already included), set a
 *   FIREBASE_SERVICE_ACCOUNT_KEY env var on it, and set
 *   PORTLIO_ANALYTICS_ENDPOINT below to '/api/track-stat'. The frontend
 *   then sends every view/message/share increment to that endpoint
 *   instead of writing to Firestore directly — no output.html or UI
 *   change required. The endpoint enforces real per-IP rate limits
 *   server-side (state a security rule can never see) using the Admin
 *   SDK, which bypasses these rules entirely. Once you've moved to this
 *   path, you can — and should — REMOVE the public `allow update` block
 *   below entirely and replace it with `allow update: if false;`, since
 *   nothing but your own server needs to write those fields anymore.
 *   That closes the direct-REST-API hole completely, rather than just
 *   raising its cost the way Option A does.
 *
 * Recommended rules (works for development AND production):
 *   - Anyone can read a single portfolio by its exact ID ("get") — required
 *     for shareable output.html?id=... links to keep working for anyone.
 *   - Only the signed-in owner can list/query their own portfolios (used
 *     by the Dashboard) — one user's documents never appear in another
 *     user's query results.
 *   - Only a signed-in user can create a portfolio, and only with their
 *     own UID as `userId` and their own verified account email (or empty
 *     string) as `ownerEmail` — so no one can publish a portfolio under
 *     someone else's account or route Contact Form messages to an email
 *     address that isn't theirs.
 *   - Only the signed-in owner can delete their own portfolio (used by
 *     the "Delete" button on the Dashboard) — no one can delete anyone
 *     else's document.
 *   - Anyone (signed in or not) can bump `views`, `messages`, or `shares`
 *     by exactly 1 in a single write — and nothing else, ever. All other
 *     edits to an existing document remain fully disabled, same as before.
 *
 *   rules_version = '2';
 *   service cloud.firestore {
 *     match /databases/{database}/documents {
 *       match /portfolios/{portfolioId} {
 *         function oldCount(field) {
 *           return (field in resource.data) ? resource.data[field] : 0;
 *         }
 *         function isPlusOne(field) {
 *           var changedKeys = request.resource.data.diff(resource.data).affectedKeys();
 *           return !changedKeys.hasAny([field]) ||
 *                  request.resource.data[field] == oldCount(field) + 1;
 *         }
 *
 *         allow get: if true;
 *         allow list: if request.auth != null
 *                      && request.auth.uid == resource.data.userId;
 *         allow create: if request.auth != null
 *                        && request.auth.uid == request.resource.data.userId
 *                        && (request.resource.data.ownerEmail == '' ||
 *                            request.resource.data.ownerEmail == request.auth.token.email);
 *         allow delete: if request.auth != null
 *                        && request.auth.uid == resource.data.userId;
 *         allow update: if request.resource.data.diff(resource.data).affectedKeys()
 *                            .hasOnly(['views', 'messages', 'shares'])
 *                        && isPlusOne('views') && isPlusOne('messages') && isPlusOne('shares');
 *       }
 *     }
 *   }
 *
 * HARDENED rules — use these INSTEAD of the block above once you've
 * deployed api/track-stat.js and set PORTLIO_ANALYTICS_ENDPOINT (Option B
 * above). They are identical except the analytics counters are no longer
 * publicly writable at all — only the Admin SDK (server-side, bypasses
 * rules) can touch them, which fully closes the direct-REST-API hole:
 *
 *   rules_version = '2';
 *   service cloud.firestore {
 *     match /databases/{database}/documents {
 *       match /portfolios/{portfolioId} {
 *         allow get: if true;
 *         allow list: if request.auth != null
 *                      && request.auth.uid == resource.data.userId;
 *         allow create: if request.auth != null
 *                        && request.auth.uid == request.resource.data.userId
 *                        && (request.resource.data.ownerEmail == '' ||
 *                            request.resource.data.ownerEmail == request.auth.token.email);
 *         allow delete: if request.auth != null
 *                        && request.auth.uid == resource.data.userId;
 *         allow update: if false; // counters now go through api/track-stat.js only
 *       }
 *     }
 *   }
 *
 * TEMPORARY development-only rules — if you just want to confirm the
 * Firebase connection itself works before worrying about rules, you can
 * temporarily use fully open rules. Do NOT leave a real project on these
 * rules; switch to the recommended rules above before sharing any link:
 *
 *   rules_version = '2';
 *   service cloud.firestore {
 *     match /databases/{database}/documents {
 *       match /{document=**} {
 *         allow read, write: if true;
 *       }
 *     }
 *   }
 *
 * TROUBLESHOOTING "Publishing unavailable" / publish errors
 *   - Open the browser console (F12). PortlioDB logs the real Firebase
 *     error (and, for config problems, exactly which fields are missing).
 *   - "The Firebase SDK did not load" -> check your internet connection
 *     and that this page's <head> loads firebase-app-compat.js and
 *     firebase-firestore-compat.js before firebase-db.js.
 *   - "firebase-config.js is missing real values for: ..." -> you still
 *     have placeholder "YOUR_..." text in the object below.
 *   - "permission-denied" -> your Firestore rules (above) haven't been
 *     published yet, or don't match what's shown here.
 *   - "The Firestore database for this project doesn't exist yet" -> you
 *     registered a web app but never created a Firestore database (step 2).
 */
var PORTLIO_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDO7tODJt_v88EB5NGF-zaVpd6Zep_E0NQ",
  authDomain: "portify-68382.firebaseapp.com",
  projectId: "portify-68382",
  storageBucket: "portify-68382.firebasestorage.app",
  messagingSenderId: "51623597459",
  appId: "1:51623597459:web:03435eca3f82e9bf350466"
};

// Browser usage (builder.html, output.html, firebase-db.js, etc.) keeps
// working exactly as before via this global.
if (typeof window !== "undefined") {
  window.PORTLIO_FIREBASE_CONFIG = PORTLIO_FIREBASE_CONFIG;
}

/**
 * PORTLIO_APPCHECK_SITE_KEY — Option A above. Leave empty (default) and
 * nothing changes: firebase-db.js skips App Check entirely, same as
 * before this fix. Paste a reCAPTCHA v3 site key here (from Firebase
 * console > App Check) to turn it on.
 */
if (typeof window !== "undefined") {
  window.PORTLIO_APPCHECK_SITE_KEY = "";
}

/**
 * PORTLIO_ANALYTICS_ENDPOINT — Option B above. Leave empty (default) and
 * incrementStat() in firebase-db.js writes to Firestore directly, exactly
 * as before this fix — existing views/messages/shares tracking keeps
 * working with zero behavior change. Set this to '/api/track-stat' (after
 * deploying api/track-stat.js and giving it a FIREBASE_SERVICE_ACCOUNT_KEY)
 * to have every counter increment routed through that rate-limited server
 * endpoint instead — no changes needed anywhere else, including output.html.
 */
if (typeof window !== "undefined") {
  window.PORTLIO_ANALYTICS_ENDPOINT = "";
}

// Node/serverless usage (api/portfolio-meta.js, api/og-image.js) — lets
// those files `require('../firebase-config.js')` instead of keeping their
// own duplicate copies of the projectId/apiKey.
if (typeof module !== "undefined" && module.exports) {
  module.exports = PORTLIO_FIREBASE_CONFIG;
}

/**
 * PORTLIO_SITE_URL — the real, public HTTPS address this project is
 * deployed at (see "Deploying so links actually work on other devices" in
 * README.md), e.g. "https://portify-68382.web.app". Leave empty until
 * you've deployed.
 *
 * Why this exists: while you're editing locally — especially by opening
 * builder.html directly from disk on Windows (a file:// address like
 * C:\Users\you\...\builder.html) — window.location only ever points at
 * that local file, never at a real website. Without a known public URL to
 * fall back to, "Generate Live Portfolio" and "Copy Link" would have no
 * choice but to hand back that same local file path, which is exactly
 * what you'd see pasted elsewhere and which only ever opens on your own
 * PC. Setting this once, after deploying, is what makes both of those
 * always produce a real https:// link instead — see firebase-db.js /
 * PortlioSiteUrl below for how it's used.
 */
// This part of the file (PORTLIO_SITE_URL / PortlioSiteUrl) is browser-only
// — it depends on `window.location` and isn't used by the Firebase
// Project ID / API Key fix, so it's left exactly as before, just guarded
// so requiring this file from Node (api/portfolio-meta.js, api/og-image.js)
// doesn't crash with "window is not defined".
if (typeof window !== "undefined") {
  window.PORTLIO_SITE_URL = "";

  window.PortlioSiteUrl = (function () {
    function normalizedBase() {
      var raw = (window.PORTLIO_SITE_URL || "").trim();
      if (!raw) return null;
      if (!/^https?:\/\//i.test(raw)) return null; // must be a real http(s) URL, not a file path or bare domain
      return raw.replace(/\/+$/, "");
    }

    function isPubliclyReachable() {
      var protocol = window.location.protocol;
      if (protocol !== "http:" && protocol !== "https:") return false; // file:, etc.
      var host = window.location.hostname;
      if (!host || host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") return false;
      return true;
    }

    // Builds a real, shareable https://.../output.html?id=... link for a
    // portfolio ID, or null if one can't be built right now (see issue()).
    function build(id) {
      var base = normalizedBase();
      if (base) return base + "/output.html?id=" + encodeURIComponent(id);
      if (isPubliclyReachable()) return window.location.origin + window.location.pathname.replace(/[^/]+$/, "") + "output.html?id=" + encodeURIComponent(id);
      return null;
    }

    // Human-readable explanation for why a public link isn't available, or
    // null if everything's fine.
    function issue() {
      if (normalizedBase() || isPubliclyReachable()) return null;
      return "This page was opened from a local file (" + window.location.protocol + "//" + (window.location.host || "") + "), not a real website, so there's no public link to share yet. Deploy the site (see \u201cDeploying so links actually work on other devices\u201d in README.md), then set PORTLIO_SITE_URL near the top of firebase-config.js to your live URL, e.g. https://portify-68382.web.app.";
    }

    return { build: build, issue: issue, isPubliclyReachable: isPubliclyReachable };
  })();
}
