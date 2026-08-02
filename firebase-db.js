/**
 * Portlio — Firestore data-access layer
 * -----------------------------------------------------------------------
 * Loaded as a PLAIN (non-module) script by both builder.html and
 * output.html, in this exact order:
 *
 *   <script src="firebase-config.js"></script>
 *   <script src="https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js"></script>
 *   <script src="https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore-compat.js"></script>
 *   <script src="firebase-db.js"></script>
 *
 * We deliberately use the Firebase COMPAT SDK (global `firebase` object)
 * loaded via ordinary <script src> tags rather than the modular SDK via
 * `<script type="module">` + `import`. Module scripts are subject to
 * strict CORS rules that fail outright when a page is opened directly
 * from disk (file://) instead of a web server — which this project's
 * README explicitly supports ("just open index.html in a browser") — and
 * can also be blocked by some corporate proxies/firewalls. When that
 * happens the whole module throws before it finishes, so nothing after
 * the `import` lines ever runs — not even `window.PortlioDB = {...}` —
 * which is exactly what produced "the publishing service failed to
 * load" with no further detail. Classic <script> tags don't have this
 * restriction, so this file now always finishes executing and always
 * defines window.PortlioDB, with a specific, real error message when
 * something's wrong.
 *
 * Exposes a single global, window.PortlioDB, with:
 *
 *   PortlioDB.ready                              -> boolean, true once Firestore is initialized
 *   PortlioDB.initError                          -> string | null, human-readable init problem
 *   PortlioDB.publish({state,theme,ownerId,ownerEmail}) -> Promise<{ ok, id, error }>
 *   PortlioDB.load(id)                           -> Promise<{ ok, data, notFound, error }>
 *   PortlioDB.listByUser(uid)                    -> Promise<{ ok, items, error }>
 *   PortlioDB.deletePortfolio(id, uid)           -> Promise<{ ok, error, notFound, forbidden }>
 *   PortlioDB.incrementStat(id, field)           -> Promise<{ ok, error }> — field is one of
 *                                                    'views' | 'messages' | 'shares'
 *   PortlioDB.verifyConnection()                 -> Promise<{ ok, error }>
 *
 * USER-SCOPED DATA
 * Every portfolio document is stamped with a `userId` field (the Firebase
 * Auth UID of whoever published it, passed in as `ownerId`) and an
 * `ownerEmail` field (that same user's Firebase Auth account email,
 * passed in as `ownerEmail`). `userId` separates one signed-in user's
 * portfolios from another's; `ownerEmail` is the address the public
 * Contact Form (output.html) sends messages to via EmailJS, independent
 * of whatever the owner typed into their portfolio's own "Personal Info"
 * email field.
 *   - publish() requires an ownerId and stores it as `userId` on the doc;
 *     ownerEmail is stored as-is (may be '' if the account has no email,
 *     e.g. a phone-auth-only account).
 *   - listByUser(uid) queries only documents where userId == uid, so the
 *     Dashboard only ever fetches the signed-in user's own portfolios.
 *   - load(id) (used by the public output.html share link) intentionally
 *     stays open to anyone with the exact doc ID, since published
 *     portfolios are meant to be shareable public pages.
 *   - deletePortfolio(id, uid) re-fetches the document first and refuses
 *     to delete unless its stored `userId` matches the given uid (this
 *     is a defense-in-depth client-side check; the Firestore security
 *     rules below are the real enforcement and must also restrict
 *     `delete` to the owner — see firebase-config.js).
 *
 * ANALYTICS (views / messages / shares)
 * Every portfolio document also carries three counters, initialized to 0
 * at publish time: `views`, `messages`, `shares`. They live directly on
 * the same document (no separate collection) to keep reads cheap — the
 * Dashboard already fetches these documents via listByUser(), so their
 * counters come along for free with no extra query.
 *   - incrementStat(id, field) bumps exactly one counter by exactly 1
 *     using Firestore's atomic FieldValue.increment(1), so concurrent
 *     visitors incrementing `views` at the same moment can never clobber
 *     each other's write (unlike a read-then-write update).
 *   - Called from output.html: on a unique portfolio view, on a
 *     successful Contact Form send, and on a successful "Copy Link".
 *   - `field` is checked against a fixed allow-list before any Firestore
 *     call is made, so a caller typo can never accidentally write to an
 *     arbitrary field.
 *   - The Firestore rules (see firebase-config.js) restrict `update` to
 *     ONLY these three counters (plus `updatedAt`), and only by +1 at a
 *     time — visitors never need to be signed in to bump them, but they
 *     can't touch any other field or jump a counter by more than 1 per
 *     write.
 *   - AUDIT FIX (Critical Bug #2 — direct Firestore REST API abuse): the
 *     rule above stops a single write from touching the wrong field or
 *     jumping by more than 1, but can't stop a script from calling the
 *     public REST API directly, bypassing this file, and simply looping
 *     that call. incrementStat() now supports two additional, fully
 *     opt-in layers on top of the existing rule — see the OPTION A /
 *     OPTION B comments in firebase-config.js for setup:
 *       (A) Firebase App Check (PORTLIO_APPCHECK_SITE_KEY) — Firestore
 *           itself rejects requests with no valid attestation token.
 *       (B) A server-mediated endpoint (PORTLIO_ANALYTICS_ENDPOINT +
 *           api/track-stat.js) that incrementStat() sends the write to
 *           instead of Firestore, enforcing real per-caller rate limits.
 *     Both default to disabled, so out of the box incrementStat() behaves
 *     exactly as before — this is additive hardening, not a behavior
 *     change, and nothing in output.html had to change to support either.
 *
 * This is the ONLY place Firebase is talked to directly.
 */
(function () {
  'use strict';

  var COLLECTION = 'portfolios';
  var MAX_DOC_BYTES = 900000; // safety margin under Firestore's 1,048,576 byte limit
  var REQUIRED_CONFIG_KEYS = ['apiKey', 'authDomain', 'projectId', 'appId'];

  var db = null;
  var initError = null;

  /* ------------------------------------------------------------------
     Diagnostics — every failure path logs the real underlying error (or
     a specific description of what's missing) to the console, per the
     "display the real Firebase error in the console" requirement.
     ------------------------------------------------------------------ */
  function logError(label, err) {
    console.error('[Portlio/Firebase] ' + label, err);
  }

  function missingConfigKeys(config) {
    if (!config || typeof config !== 'object') return REQUIRED_CONFIG_KEYS.slice();
    return REQUIRED_CONFIG_KEYS.filter(function (key) {
      var value = config[key];
      return !value || /^YOUR_/.test(String(value));
    });
  }

  function describeFirestoreError(err) {
    var code = err && err.code;
    var message = (err && err.message) || String(err);
    if (code === 'permission-denied') {
      return 'Firestore rejected this request (permission-denied). Your Firestore ' +
        'security rules don\u2019t currently allow it \u2014 open Firestore Database > Rules ' +
        'in the Firebase console and use the rules from the comment at the top of ' +
        'firebase-config.js. Real error: ' + message;
    }
    if (code === 'unavailable' || code === 'network-request-failed') {
      return 'Could not reach Firestore (network unavailable). Check your internet ' +
        'connection and try again. Real error: ' + message;
    }
    if (code === 'not-found') {
      return 'The Firestore database for this project doesn\u2019t exist yet. In the ' +
        'Firebase console, go to Build > Firestore Database and click "Create ' +
        'database". Real error: ' + message;
    }
    return message;
  }

  /* ------------------------------------------------------------------
     App Check (Critical Bug #2 audit fix, Option A — see the OPTION A
     comment in firebase-config.js for full setup steps).
     Anonymous visitors on output.html need to keep writing views /
     messages / shares with no sign-in, so Firestore's security rules
     alone can only restrict WHICH fields get written, never HOW MANY
     TIMES a script calls the public REST API directly. App Check adds a
     second, independent gate in front of Firestore itself: once a real
     site key is configured AND enforcement is turned on in the Firebase
     console, every request — including a raw REST/curl call that never
     touches this file at all — must carry a valid attestation token, or
     Firestore rejects it before rules even run.
     Deliberately opt-in and fully backward-compatible: with
     PORTLIO_APPCHECK_SITE_KEY left empty (the default), this function
     returns immediately and nothing about existing behavior changes —
     same as before this fix. The SDK script is only ever fetched if a
     real key is present, exactly like analytics.js only loads gtag.js
     once a real GA4 ID is set.
     ------------------------------------------------------------------ */
  function activateAppCheckIfConfigured(app) {
    var siteKey = window.PORTLIO_APPCHECK_SITE_KEY;
    if (!siteKey || typeof siteKey !== 'string') return;

    function activate() {
      try {
        firebase.appCheck(app).activate(siteKey, /* isTokenAutoRefreshEnabled */ true);
      } catch (e) {
        logError('App Check activate() failed (non-fatal — Firestore falls back to no token)', e);
      }
    }

    if (firebase.appCheck) {
      activate();
      return;
    }

    var script = document.createElement('script');
    script.src = 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app-check-compat.js';
    script.onload = activate;
    script.onerror = function () {
      logError('Failed to load firebase-app-check-compat.js (non-fatal — analytics still work, just unprotected by App Check)', null);
    };
    document.head.appendChild(script);
  }

  /* ------------------------------------------------------------------
     Initialization — every branch is wrapped so this file ALWAYS
     finishes and ALWAYS defines window.PortlioDB, even when something
     is wrong. That's the actual fix for "publishing service failed to
     load": previously a failure here could abort the script entirely.
     ------------------------------------------------------------------ */
  try {
    if (typeof firebase === 'undefined' || typeof firebase.initializeApp !== 'function') {
      initError = 'The Firebase SDK did not load. Check your internet connection, ' +
        'and make sure these two <script> tags are present and load successfully ' +
        'BEFORE firebase-db.js in this page\u2019s <head>: ' +
        'firebase-app-compat.js and firebase-firestore-compat.js.';
      logError('Firebase SDK not found on window.firebase', initError);
    } else if (typeof firebase.firestore !== 'function') {
      initError = 'The Firebase App SDK loaded, but the Firestore SDK did not. ' +
        'Make sure the firebase-firestore-compat.js <script> tag is present, ' +
        'right after firebase-app-compat.js.';
      logError('firebase.firestore is not a function', initError);
    } else {
      var config = window.PORTLIO_FIREBASE_CONFIG;
      var missing = missingConfigKeys(config);
      if (missing.length) {
        initError = 'firebase-config.js is missing real values for: ' + missing.join(', ') +
          '. Open firebase-config.js (in the project root) and replace the ' +
          'placeholder "YOUR_..." values with your Firebase project\u2019s web app ' +
          'config \u2014 see the setup steps in the comment at the top of that file.';
        logError('Incomplete firebaseConfig', { missing: missing, config: config });
      } else {
        var app = firebase.apps && firebase.apps.length ? firebase.apps[0] : firebase.initializeApp(config);
        db = firebase.firestore(app);
        activateAppCheckIfConfigured(app);
        try {
          // Some mobile carrier networks and corporate proxies block the
          // streaming (WebChannel) connection Firestore uses by default,
          // which otherwise shows up as the page hanging on mobile with no
          // error at all. This makes the SDK detect that case and
          // transparently fall back to plain HTTP long-polling instead.
          db.settings({ experimentalAutoDetectLongPolling: true, merge: true });
        } catch (settingsErr) {
          logError('db.settings() failed (non-fatal, continuing with defaults)', settingsErr);
        }
        try {
          // Turns on Firestore's local IndexedDB cache. On a repeat visit
          // this lets listByUser()'s query resolve from the on-device
          // cache almost instantly (then quietly reconcile with the
          // server), which is what actually moves the needle on
          // *perceived* Dashboard load time — no query/schema change
          // needed. Safe to no-op: enablePersistence() rejects (and is
          // caught here, non-fatally) in a second open tab or in browsers
          // without IndexedDB support, in which case Firestore just falls
          // back to its normal network-only behavior.
          db.enablePersistence({ synchronizeTabs: true }).catch(function (persistErr) {
            logError('db.enablePersistence() unavailable (non-fatal, continuing without offline cache)', persistErr);
          });
        } catch (persistErr) {
          logError('db.enablePersistence() threw (non-fatal, continuing without offline cache)', persistErr);
        }
      }
    }
  } catch (e) {
    initError = 'Firebase failed to initialize: ' + ((e && e.message) || String(e));
    logError('initializeApp/firestore() threw', e);
  }

  function byteSize(value) {
    try {
      return new Blob([value]).size;
    } catch (e) {
      return value.length; // rough fallback if Blob is unavailable
    }
  }

  // Bounds how long we'll wait on a Firestore request. Some mobile carrier
  // networks and captive/corporate proxies silently drop the connection
  // instead of returning an error, which — without this — would otherwise
  // leave the page stuck on "Loading portfolio…" forever (indistinguishable
  // from the page never having opened at all). 15s comfortably covers slow
  // mobile connections while still guaranteeing the user sees *something*.
  var REQUEST_TIMEOUT_MS = 15000;

  function withTimeout(promise, label) {
    var timeoutId;
    var timeout = new Promise(function (resolve) {
      timeoutId = setTimeout(function () {
        logError(label + ' timed out after ' + REQUEST_TIMEOUT_MS + 'ms (slow or blocked network)', null);
        resolve({
          ok: false,
          error: 'The connection to Firestore timed out. This can happen on a slow or restrictive mobile network — please check your connection and try again.'
        });
      }, REQUEST_TIMEOUT_MS);
    });
    return Promise.race([promise, timeout]).then(function (result) {
      clearTimeout(timeoutId);
      return result;
    });
  }

  /* ------------------------------------------------------------------
     Connection check — confirms Firestore is actually reachable (and
     that security rules allow the request) before we attempt to
     publish, so failures are reported clearly instead of surfacing as
     a raw write error.
     ------------------------------------------------------------------ */
  function verifyConnection() {
    if (!db) {
      return Promise.resolve({ ok: false, error: initError || 'Firebase is not available.' });
    }
    return withTimeout(
      db.collection(COLLECTION).doc('portify_connection_check').get()
        .then(function () {
          return { ok: true };
        })
        .catch(function (err) {
          logError('Connection check failed', err);
          return { ok: false, error: describeFirestoreError(err) };
        }),
      'Connection check'
    );
  }

  function publish(payload) {
    if (!db) {
      return Promise.resolve({ ok: false, error: initError || 'Firebase is not available.' });
    }

    var ownerId = payload.ownerId;
    if (!ownerId) {
      return Promise.resolve({
        ok: false,
        error: 'You must be signed in to publish a portfolio.'
      });
    }

    var json;
    try {
      json = JSON.stringify({ state: payload.state, theme: payload.theme });
    } catch (e) {
      logError('Payload failed to serialize', e);
      return Promise.resolve({ ok: false, error: 'Portfolio data could not be serialized.' });
    }

    if (byteSize(json) > MAX_DOC_BYTES) {
      return Promise.resolve({
        ok: false,
        error: 'This portfolio is too large to publish, usually because of an uploaded profile photo. Try a smaller image or use an image URL instead of a file upload.'
      });
    }

    return verifyConnection().then(function (check) {
      if (!check.ok) return check;

      return withTimeout(
        db.collection(COLLECTION).add({
          state: payload.state,
          theme: payload.theme,
          userId: ownerId,
          // The publishing user's own Firebase Auth account email, stamped
          // at publish time (see builder.html's PortlioDB.publish call).
          // This — not the free-text "Personal Info > Email" the owner
          // types into their portfolio content — is the authoritative
          // address the Contact Form's EmailJS "to_email" uses (see
          // output.html), so messages always reach the real account
          // holder even if the on-page contact email is left blank,
          // mistyped, or set to something else on purpose.
          ownerEmail: payload.ownerEmail || '',
          // Analytics counters — see the ANALYTICS comment at the top of
          // this file. Always start at 0; only ever changed afterwards
          // via incrementStat()'s atomic +1 writes, never overwritten
          // wholesale (publish() never touches an existing document).
          views: 0,
          messages: 0,
          shares: 0,
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }).then(function (ref) {
          return { ok: true, id: ref.id };
        }).catch(function (err) {
          logError('Publish (add) failed', err);
          return { ok: false, error: describeFirestoreError(err) };
        }),
        'Publish'
      );
    });
  }

  function load(id) {
    if (!db) {
      return Promise.resolve({ ok: false, error: initError || 'Firebase is not available.' });
    }
    if (!id) {
      return Promise.resolve({ ok: false, error: 'No portfolio ID was provided.' });
    }

    return withTimeout(
      db.collection(COLLECTION).doc(id).get().then(function (snap) {
        if (!snap.exists) {
          return { ok: false, notFound: true };
        }
        return { ok: true, data: snap.data() };
      }).catch(function (err) {
        logError('Load failed', err);
        return { ok: false, error: describeFirestoreError(err) };
      }),
      'Load'
    );
  }

  /* ------------------------------------------------------------------
     listByUser — fetches only the portfolios owned by a given Firebase
     Auth UID (query filters on the `userId` field stamped by publish()
     above). Used by dashboard.html so each signed-in user only ever sees
     their own portfolios, never anyone else's.
     ------------------------------------------------------------------ */
  function listByUser(uid) {
    if (!db) {
      return Promise.resolve({ ok: false, error: initError || 'Firebase is not available.' });
    }
    if (!uid) {
      return Promise.resolve({ ok: false, error: 'No signed-in user was provided.' });
    }

    return withTimeout(
      db.collection(COLLECTION)
        .where('userId', '==', uid)
        .get()
        .then(function (snap) {
          var items = [];
          snap.forEach(function (doc) {
            items.push({ id: doc.id, data: doc.data() });
          });
          // Sorted client-side (newest first) rather than via a Firestore
          // .orderBy(), which would otherwise require a composite index
          // (userId ==, updatedAt desc) to be manually created in the
          // Firebase console before this query would work.
          items.sort(function (a, b) {
            var aTime = a.data.updatedAt && a.data.updatedAt.toMillis ? a.data.updatedAt.toMillis() : 0;
            var bTime = b.data.updatedAt && b.data.updatedAt.toMillis ? b.data.updatedAt.toMillis() : 0;
            return bTime - aTime;
          });
          return { ok: true, items: items };
        })
        .catch(function (err) {
          logError('listByUser failed', err);
          return { ok: false, error: describeFirestoreError(err) };
        }),
      'List portfolios'
    );
  }

  /* ------------------------------------------------------------------
     deletePortfolio — permanently removes one portfolio document, but
     only if it actually belongs to the given uid. The document is
     re-fetched first (rather than trusting the caller's local copy) and
     its `userId` is checked against uid before the delete call is ever
     made, so one user can never delete another user's portfolio even if
     something on the page passed the wrong id. The Firestore security
     rules (see firebase-config.js) must also allow `delete` only for the
     owner — this check is a second layer, not a replacement for that.
     ------------------------------------------------------------------ */
  function deletePortfolio(id, uid) {
    if (!db) {
      return Promise.resolve({ ok: false, error: initError || 'Firebase is not available.' });
    }
    if (!id) {
      return Promise.resolve({ ok: false, error: 'No portfolio ID was provided.' });
    }
    if (!uid) {
      return Promise.resolve({ ok: false, error: 'You must be signed in to delete a portfolio.' });
    }

    var docRef = db.collection(COLLECTION).doc(id);

    return withTimeout(
      docRef.get().then(function (snap) {
        if (!snap.exists) {
          return { ok: false, notFound: true, error: 'This portfolio no longer exists.' };
        }
        var data = snap.data() || {};
        if (data.userId !== uid) {
          logError('deletePortfolio blocked — uid does not own this document', { id: id, uid: uid });
          return { ok: false, forbidden: true, error: 'You can only delete your own portfolios.' };
        }
        return docRef.delete().then(function () {
          return { ok: true };
        });
      }).catch(function (err) {
        logError('Delete failed', err);
        return { ok: false, error: describeFirestoreError(err) };
      }),
      'Delete portfolio'
    );
  }

  /* ------------------------------------------------------------------
     incrementStat — atomically bumps exactly one analytics counter by
     exactly 1 on a portfolio document. Used for view/message/share
     tracking (see output.html). Deliberately its own small function
     rather than a generic "update any field" method:
       - `field` is checked against a fixed allow-list, so nothing but
         these three counters can ever be written this way.
       - Uses FieldValue.increment(1), which is atomic on Firestore's
         server — safe even when many visitors trigger it at once,
         unlike a client-side read-modify-write.
       - Never signed-in-only: visitors on the public output.html page
         are never authenticated, so this must be — and, per the
         Firestore rules in firebase-config.js, is — allowed for anyone,
         while still being restricted to +1 on just these fields.
       - Failures are returned, not thrown, and are meant to be treated
         as non-fatal by callers (a missed view/message/share count
         should never block the actual user-facing action it followed).
     ------------------------------------------------------------------ */
  var STAT_FIELDS = ['views', 'messages', 'shares'];

  // Critical Bug #2 audit fix, Option B — see the OPTION B comment in
  // firebase-config.js. When PORTLIO_ANALYTICS_ENDPOINT is set (after
  // deploying api/track-stat.js), every increment is sent there instead
  // of straight to Firestore, so a real server can enforce per-caller
  // rate limits that a security rule structurally cannot. Left empty
  // (the default), this is skipped entirely and incrementStat() behaves
  // exactly as it did before this fix — no other code path changes, and
  // output.html's three call sites (trackUniqueView, the contact form
  // success handler, and trackShare) need zero changes either way.
  function incrementStatViaServer(endpoint, id, field) {
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: id, field: field })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok || body.ok === false) {
          return { ok: false, error: (body && body.error) || ('Analytics endpoint returned ' + res.status) };
        }
        return { ok: true };
      });
    }).catch(function (err) {
      logError('incrementStat(' + field + ') via ' + endpoint + ' failed', err);
      return { ok: false, error: (err && err.message) || String(err) };
    });
  }

  function incrementStat(id, field) {
    if (!id) {
      return Promise.resolve({ ok: false, error: 'No portfolio ID was provided.' });
    }
    if (STAT_FIELDS.indexOf(field) === -1) {
      return Promise.resolve({ ok: false, error: 'Unknown analytics field: ' + field });
    }

    var endpoint = window.PORTLIO_ANALYTICS_ENDPOINT;
    if (endpoint && typeof endpoint === 'string' && typeof fetch === 'function') {
      return incrementStatViaServer(endpoint, id, field);
    }

    if (!db) {
      return Promise.resolve({ ok: false, error: initError || 'Firebase is not available.' });
    }

    var update = {};
    update[field] = firebase.firestore.FieldValue.increment(1);

    return withTimeout(
      db.collection(COLLECTION).doc(id).update(update).then(function () {
        return { ok: true };
      }).catch(function (err) {
        logError('incrementStat(' + field + ') failed', err);
        return { ok: false, error: describeFirestoreError(err) };
      }),
      'Increment ' + field
    );
  }

  window.PortlioDB = {
    ready: !!db,
    initError: initError,
    verifyConnection: verifyConnection,
    publish: publish,
    load: load,
    listByUser: listByUser,
    deletePortfolio: deletePortfolio,
    incrementStat: incrementStat
  };

  if (initError) {
    logError('PortlioDB initialized with an error \u2014 publishing/loading will fail until this is fixed', initError);
  }

  window.dispatchEvent(new CustomEvent('portlio-db-ready'));
})();
