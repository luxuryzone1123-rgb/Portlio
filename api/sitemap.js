/**
 * api/sitemap.js — Portlio
 * -----------------------------------------------------------------------
 * Serves GET /sitemap.xml (routed here via vercel.json's rewrite) with a
 * sitemap built fresh from whatever is actually in Firestore right now:
 * the landing page, the templates gallery, and one <url> entry per
 * published portfolio that has real content. There's no separate "build
 * step" or stored sitemap file to fall out of sync — a portfolio that's
 * created, deleted, or edited shows up (or disappears) the next time this
 * endpoint is requested, subject only to the short edge cache below.
 *
 * WHY THIS NEEDS FIREBASE ADMIN (unlike api/portfolio-meta.js and
 * api/og-image.js):
 * Those two endpoints fetch ONE document by its exact ID, which Firestore's
 * rules already allow anyone to do (`allow get: if true` — see the rules
 * comment in firebase-config.js) since a published portfolio is meant to
 * be an open, shareable link. A sitemap instead needs to LIST every
 * document in the `portfolios` collection to discover which IDs exist at
 * all, and the same rules intentionally restrict `list` to a signed-in
 * user querying their own documents (`allow list: if request.auth != null
 * && request.auth.uid == resource.data.userId`) — anonymous, unrestricted
 * listing was never opened up, on purpose, since that would let anyone
 * enumerate every user's portfolio IDs (and whatever fields came back)
 * with no auth at all. Opening it up just for this feature would be a
 * real privacy regression, so instead this endpoint authenticates as an
 * admin (server-side only, via a Firebase service account credential that
 * never reaches the browser) to read the collection, and only ever emits
 * a portfolio's `id`, name/title (to decide if it's worth indexing), and
 * `updatedAt` — never any of the owner's other stored data.
 *
 * REQUIRED CONFIGURATION (see the deployment note in the chat response):
 * a FIREBASE_SERVICE_ACCOUNT_KEY environment variable in the Vercel
 * project, containing the full JSON of a Firebase service account key.
 * Until that's set, this endpoint still returns a valid sitemap — just
 * without the dynamic portfolio URLs — instead of erroring.
 */

var admin;
try {
  admin = require('firebase-admin');
} catch (e) {
  admin = null;
}

var COLLECTION = 'portfolios';
var MAX_DOCS = 20000; // sitemap protocol's own cap is 50,000 URLs per file

function escapeXml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function getAdminApp() {
  if (!admin) return null;
  if (admin.apps && admin.apps.length) return admin.apps[0];

  var raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) return null;

  var serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
  } catch (e) {
    console.error('[Portlio] FIREBASE_SERVICE_ACCOUNT_KEY is not valid JSON:', e.message);
    return null;
  }

  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

// Mirrors output.html's own "is there anything worth showing" check, so a
// portfolio only gets a sitemap entry once it actually has content — an
// abandoned, still-blank draft (published but never filled in) doesn't
// get indexed with nothing for a search engine to show.
function hasContent(state) {
  var p = (state && state.personal) || {};
  var a = (state && state.about) || {};
  return !!(p.fullName || p.title || a.aboutMe ||
    (state.experience && state.experience.length) ||
    (state.education && state.education.length) ||
    (state.skills && state.skills.length) ||
    (state.projects && state.projects.length));
}

// Forward-compatible: Portlio has no public/private toggle on a portfolio
// today (publish() always creates a shareable public page — see
// firebase-db.js), but if one is added later, checking for it here means
// this sitemap starts respecting it immediately with no further changes.
function isExplicitlyPrivate(data) {
  return data.isPublic === false || data.unlisted === true || data.visibility === 'private';
}

async function fetchPortfolioUrls(origin) {
  var app = getAdminApp();
  if (!app) return { urls: [], usedAdmin: false };

  var db = admin.firestore(app);
  var snapshot = await db.collection(COLLECTION).limit(MAX_DOCS).get();

  var urls = [];
  snapshot.forEach(function (doc) {
    var data = doc.data() || {};
    if (isExplicitlyPrivate(data)) return;

    var state = data.state || {};
    if (!hasContent(state)) return;

    var lastmod = null;
    if (data.updatedAt && typeof data.updatedAt.toDate === 'function') {
      lastmod = data.updatedAt.toDate().toISOString().slice(0, 10);
    }

    urls.push({
      loc: origin + '/output.html?id=' + encodeURIComponent(doc.id),
      lastmod: lastmod,
      changefreq: 'weekly',
      priority: '0.6'
    });
  });

  return { urls: urls, usedAdmin: true };
}

function renderSitemap(origin, portfolioUrls) {
  var staticEntries = [
    { loc: origin + '/', changefreq: 'weekly', priority: '1.0' },
    { loc: origin + '/templates.html', changefreq: 'weekly', priority: '0.7' }
  ];

  var all = staticEntries.concat(portfolioUrls);

  var body = all.map(function (u) {
    return '  <url>\n' +
      '    <loc>' + escapeXml(u.loc) + '</loc>\n' +
      (u.lastmod ? '    <lastmod>' + escapeXml(u.lastmod) + '</lastmod>\n' : '') +
      '    <changefreq>' + u.changefreq + '</changefreq>\n' +
      '    <priority>' + u.priority + '</priority>\n' +
      '  </url>';
  }).join('\n');

  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    body + '\n' +
    '</urlset>\n';
}

module.exports = async function handler(req, res) {
  var host = req.headers.host || 'portlio.app';
  var origin = 'https://' + host;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');

  var portfolioUrls = [];
  try {
    var result = await fetchPortfolioUrls(origin);
    portfolioUrls = result.urls;
    if (!result.usedAdmin) {
      console.warn('[Portlio] sitemap: FIREBASE_SERVICE_ACCOUNT_KEY not configured — serving static pages only.');
    }
  } catch (err) {
    console.error('[Portlio] sitemap: failed to list portfolios, serving static pages only:', err);
  }

  res.statusCode = 200;
  res.end(renderSitemap(origin, portfolioUrls));
};
