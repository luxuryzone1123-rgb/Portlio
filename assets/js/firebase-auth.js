/**
 * Portlio — Firebase Authentication layer
 * -----------------------------------------------------------------------
 * Loaded as a PLAIN (non-module) script, in this order, on every page that
 * needs auth (login/signup/forgot/reset password, builder.html, and any
 * page that shows a logged-in user menu):
 *
 *   <script src="firebase-config.js"></script>
 *   <script src="https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js"></script>
 *   <script src="https://www.gstatic.com/firebasejs/10.12.5/firebase-auth-compat.js"></script>
 *   <script src="assets/js/firebase-auth.js"></script>
 *
 * It uses the same COMPAT SDK approach as firebase-db.js (plain <script>
 * tags, not ES modules) for the same reason: modules break on file://
 * pages and some corporate proxies, compat <script> tags never do.
 *
 * SETUP (one-time, in the Firebase console for the project already
 * configured in firebase-config.js):
 *   1. Build > Authentication > Get started.
 *   2. Sign-in method tab > enable "Email/Password".
 *   3. Sign-in method tab > enable "Google" (pick a support email).
 *   4. Authentication > Settings > Authorized domains — add whatever
 *      domain this is deployed to (localhost is already allowed).
 * Nothing else needs to change — this file talks only to Firebase Auth,
 * never to Firestore, so it cannot affect existing portfolio publishing.
 *
 * Exposes a single global, window.PortlioAuth:
 *
 *   PortlioAuth.ready                    -> boolean, true once Firebase Auth is initialized
 *   PortlioAuth.initError                -> string | null
 *   PortlioAuth.onChange(cb)             -> subscribe to auth state changes, returns unsubscribe fn
 *   PortlioAuth.currentUser()            -> firebase User | null
 *   PortlioAuth.signUp({name,email,password})        -> Promise<{ok, user, error}>
 *   PortlioAuth.logIn({email,password,remember})     -> Promise<{ok, user, error}>
 *   PortlioAuth.logOut()                             -> Promise<{ok, error}>
 *   PortlioAuth.sendReset(email)                     -> Promise<{ok, error}>
 *   PortlioAuth.verifyResetCode(code)                -> Promise<{ok, email, error}>
 *   PortlioAuth.confirmReset(code, newPassword)      -> Promise<{ok, error}>
 *   PortlioAuth.signInWithGoogle()                   -> Promise<{ok, user, error}>
 *   PortlioAuth.requireAuth(loginPage)                -> redirects to loginPage if signed out;
 *                                                        resolves with the user once signed in
 *
 * This is the ONLY place Firebase Authentication is talked to directly.
 */
(function () {
  'use strict';

  var initError = null;
  var auth = null;

  function logError(label, err) {
    console.error('[Portlio/Auth] ' + label, err);
  }

  try {
    if (typeof firebase === 'undefined' || typeof firebase.initializeApp !== 'function') {
      initError = 'The Firebase SDK did not load. Make sure firebase-app-compat.js loads ' +
        'before assets/js/firebase-auth.js.';
      logError('Firebase SDK not found on window.firebase', initError);
    } else if (typeof firebase.auth !== 'function') {
      initError = 'The Firebase App SDK loaded, but the Auth SDK did not. Make sure the ' +
        'firebase-auth-compat.js <script> tag is present before assets/js/firebase-auth.js.';
      logError('firebase.auth is not a function', initError);
    } else {
      var config = window.PORTLIO_FIREBASE_CONFIG;
      if (!config || !config.apiKey || /^YOUR_/.test(String(config.apiKey))) {
        initError = 'firebase-config.js is missing a real apiKey — see the setup steps at ' +
          'the top of that file.';
        logError('Incomplete firebaseConfig', config);
      } else {
        var app = firebase.apps && firebase.apps.length ? firebase.apps[0] : firebase.initializeApp(config);
        auth = firebase.auth(app);
      }
    }
  } catch (e) {
    initError = 'Firebase Auth failed to initialize: ' + ((e && e.message) || String(e));
    logError('firebase.auth() threw', e);
  }

  /* ------------------------------------------------------------------
     Friendly error messages — Firebase's raw auth/* codes are not
     something a real person should ever see.
     ------------------------------------------------------------------ */
  function friendlyError(err) {
    var code = err && err.code;
    switch (code) {
      case 'auth/invalid-email': return 'That email address doesn\u2019t look right.';
      case 'auth/user-disabled': return 'This account has been disabled.';
      case 'auth/user-not-found': return 'We couldn\u2019t find an account with that email.';
      case 'auth/wrong-password': return 'That password is incorrect.';
      case 'auth/invalid-credential': return 'That email or password is incorrect.';
      case 'auth/invalid-login-credentials': return 'That email or password is incorrect.';
      case 'auth/email-already-in-use': return 'An account with that email already exists — try logging in instead.';
      case 'auth/weak-password': return 'Please choose a stronger password (at least 8 characters).';
      case 'auth/too-many-requests': return 'Too many attempts. Please wait a moment and try again.';
      case 'auth/network-request-failed': return 'Network error — please check your connection and try again.';
      case 'auth/popup-closed-by-user': return 'Sign-in was cancelled.';
      case 'auth/cancelled-popup-request': return 'Sign-in was cancelled.';
      case 'auth/popup-blocked': return 'Your browser blocked the sign-in popup. Please allow popups and try again.';
      case 'auth/expired-action-code': return 'This password reset link has expired. Please request a new one.';
      case 'auth/invalid-action-code': return 'This password reset link is invalid or has already been used.';
      case 'auth/requires-recent-login': return 'Please log in again to continue.';
      case 'auth/operation-not-supported-in-this-environment': return 'Google sign-in isn\u2019t supported in this environment (this can happen when the page is opened as a local file, inside an embedded preview, or with browser storage/cookies disabled). Please open this site over http:// or https:// with cookies/storage enabled, or use email/password instead.';
      case 'auth/unauthorized-domain': return 'This domain isn\u2019t authorized for Google sign-in yet. Add it under Firebase Console \u2192 Authentication \u2192 Settings \u2192 Authorized domains.';
      case 'auth/web-storage-unsupported': return 'Your browser has web storage (cookies/localStorage) disabled or blocked, which Google sign-in requires. Please enable it and try again.';
      default: return (err && err.message) ? err.message.replace(/^Firebase:\s*/, '').replace(/\s*\(auth\/[^)]+\)\.?$/, '.') : 'Something went wrong. Please try again.';
    }
  }

  function notReady() {
    return { ok: false, error: initError || 'Authentication is not available right now.' };
  }

  /* ------------------------------------------------------------------
     Auth actions
     ------------------------------------------------------------------ */
  function signUp(opts) {
    if (!auth) return Promise.resolve(notReady());
    var name = (opts.name || '').trim();
    var email = (opts.email || '').trim();
    var password = opts.password || '';

    return auth.createUserWithEmailAndPassword(email, password)
      .then(function (cred) {
        return cred.user.updateProfile({ displayName: name })
          .catch(function () { /* non-fatal */ })
          .then(function () {
            cred.user.sendEmailVerification().catch(function () { /* non-fatal, best-effort */ });
            return { ok: true, user: cred.user };
          });
      })
      .catch(function (err) {
        logError('signUp failed', err);
        return { ok: false, error: friendlyError(err), code: err && err.code };
      });
  }

  function logIn(opts) {
    if (!auth) return Promise.resolve(notReady());
    var email = (opts.email || '').trim();
    var password = opts.password || '';
    var persistence = opts.remember
      ? firebase.auth.Auth.Persistence.LOCAL
      : firebase.auth.Auth.Persistence.SESSION;

    return auth.setPersistence(persistence)
      .catch(function () { /* non-fatal — falls back to default persistence */ })
      .then(function () {
        return auth.signInWithEmailAndPassword(email, password).then(function (cred) {
          return { ok: true, user: cred.user };
        });
      })
      .catch(function (err) {
        logError('logIn failed', err);
        return { ok: false, error: friendlyError(err), code: err && err.code };
      });
  }

  function logOut() {
    if (!auth) return Promise.resolve(notReady());
    return auth.signOut().then(function () {
      return { ok: true };
    }).catch(function (err) {
      logError('logOut failed', err);
      return { ok: false, error: friendlyError(err) };
    });
  }

  function sendReset(email) {
    if (!auth) return Promise.resolve(notReady());
    var actionCodeSettings = undefined;
    try {
      var base = window.location.origin + window.location.pathname.replace(/[^/]+$/, '');
      if (/^https?:\/\//i.test(base)) actionCodeSettings = { url: base + 'login.html' };
    } catch (e) { /* ignore — fall back to default */ }

    return auth.sendPasswordResetEmail((email || '').trim(), actionCodeSettings)
      .then(function () { return { ok: true }; })
      .catch(function (err) {
        logError('sendReset failed', err);
        // Don't reveal whether an account exists — but user-not-found is the
        // one case we still show success for, to avoid leaking account existence.
        if (err && err.code === 'auth/user-not-found') return { ok: true };
        return { ok: false, error: friendlyError(err) };
      });
  }

  function verifyResetCode(code) {
    if (!auth) return Promise.resolve(notReady());
    return auth.verifyPasswordResetCode(code)
      .then(function (email) { return { ok: true, email: email }; })
      .catch(function (err) {
        logError('verifyResetCode failed', err);
        return { ok: false, error: friendlyError(err) };
      });
  }

  function confirmReset(code, newPassword) {
    if (!auth) return Promise.resolve(notReady());
    return auth.confirmPasswordReset(code, newPassword)
      .then(function () { return { ok: true }; })
      .catch(function (err) {
        logError('confirmReset failed', err);
        return { ok: false, error: friendlyError(err) };
      });
  }

  /* ------------------------------------------------------------------
     Google sign-in needs a real http/https origin plus working web
     storage (cookies/localStorage) — that's what the popup/redirect OAuth
     flow uses to hand the signed-in credential back to this page. Detect
     that up front instead of letting Firebase throw its raw
     "operation-not-supported-in-this-environment" error.
     ------------------------------------------------------------------ */
  function environmentSupportsGoogleSignIn() {
    var protocol = window.location.protocol;
    if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'chrome-extension:') {
      return false;
    }
    try {
      var testKey = '__portlio_storage_test__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
    } catch (e) {
      return false;
    }
    return true;
  }

  // Codes where signInWithPopup itself is the problem (blocked, unsupported,
  // or third-party storage partitioned) rather than the user's Google
  // account/credentials — safe to silently retry via a full-page redirect.
  var POPUP_FALLBACK_CODES = {
    'auth/operation-not-supported-in-this-environment': true,
    'auth/popup-blocked': true,
    'auth/web-storage-unsupported': true
  };

  function signInWithGoogle() {
    if (!auth) return Promise.resolve(notReady());

    if (!environmentSupportsGoogleSignIn()) {
      var envErr = { code: 'auth/operation-not-supported-in-this-environment' };
      logError('signInWithGoogle unavailable in this environment', window.location.href);
      return Promise.resolve({ ok: false, error: friendlyError(envErr), code: envErr.code });
    }

    var provider = new firebase.auth.GoogleAuthProvider();
    return auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL)
      .catch(function () {})
      .then(function () {
        return auth.signInWithPopup(provider).then(function (cred) {
          return { ok: true, user: cred.user };
        });
      })
      .catch(function (err) {
        var code = err && err.code;
        if (POPUP_FALLBACK_CODES[code]) {
          // Popup couldn't run (blocked, or storage/embedding restrictions on
          // an otherwise valid http(s) origin) — fall back to a full-page
          // redirect flow. PortlioAuth.onChange()/requireAuth() on the page
          // we return to will pick up the signed-in user automatically.
          logError('signInWithGoogle popup failed, falling back to redirect', err);
          return auth.signInWithRedirect(provider).then(function () {
            // Browser is navigating away; nothing left to resolve here.
            return { ok: true, pending: true };
          });
        }
        logError('signInWithGoogle failed', err);
        return { ok: false, error: friendlyError(err), code: code };
      });
  }

  function onChange(cb) {
    if (!auth) {
      // Still call back once with null so guarded pages don't hang forever.
      setTimeout(function () { cb(null); }, 0);
      return function () {};
    }
    return auth.onAuthStateChanged(cb);
  }

  function currentUser() {
    return auth ? auth.currentUser : null;
  }

  /* ------------------------------------------------------------------
     Route guard — call on any protected page, as early as possible.
     Resolves with the user once confirmed signed in; otherwise redirects
     to the login page (preserving where the visitor was headed).
     ------------------------------------------------------------------ */
  function requireAuth(loginPage) {
    loginPage = loginPage || 'login.html';
    return new Promise(function (resolve) {
      if (!auth) {
        window.location.replace(loginPage);
        return;
      }
      var unsubscribe = auth.onAuthStateChanged(function (user) {
        unsubscribe();
        if (!user) {
          var here = window.location.pathname.split('/').pop() + window.location.search;
          window.location.replace(loginPage + '?redirect=' + encodeURIComponent(here));
          return;
        }
        resolve(user);
      });
    });
  }

  window.PortlioAuth = {
    ready: !!auth,
    initError: initError,
    onChange: onChange,
    currentUser: currentUser,
    signUp: signUp,
    logIn: logIn,
    logOut: logOut,
    sendReset: sendReset,
    verifyResetCode: verifyResetCode,
    confirmReset: confirmReset,
    signInWithGoogle: signInWithGoogle,
    requireAuth: requireAuth
  };

  if (initError) {
    logError('PortlioAuth initialized with an error \u2014 sign-in/sign-up will fail until this is fixed', initError);
  }

  // If signInWithGoogle fell back to a full-page redirect, this resolves the
  // pending sign-in once the browser lands back here. Success is already
  // handled by onAuthStateChanged (see onChange()/requireAuth() below,
  // which existing pages use to redirect once a user is present) — this
  // just makes sure a failed redirect logs a helpful error instead of
  // failing silently.
  if (auth) {
    auth.getRedirectResult().catch(function (err) {
      logError('Google redirect sign-in failed', err);
    });
  }

  // Pages set window.PORTLIO_AUTH_REQUIRED = true (inline, before this
  // script tag) to be auto-guarded without any extra page-specific code.
  if (window.PORTLIO_AUTH_REQUIRED) {
    requireAuth(window.PORTLIO_LOGIN_PAGE || 'login.html');
  }

  window.dispatchEvent(new CustomEvent('portlio-auth-ready'));
})();
