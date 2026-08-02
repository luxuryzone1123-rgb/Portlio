/**
 * api/portfolio-meta.js — Portlio
 * -----------------------------------------------------------------------
 * output.html is a client-rendered page: it fetches a portfolio's data
 * from Firestore in the browser and fills in the title/description/image
 * with JavaScript (see updateSEO() in output.html). That works great for
 * real visitors and for Googlebot, which does run JavaScript — but most
 * link-preview crawlers (Facebook, LinkedIn, Slack, WhatsApp, Twitter/X,
 * Discord, Telegram, iMessage) fetch the raw HTML and never run scripts,
 * so they would only ever see the generic fallback tags baked into the
 * file, never the individual person's name/title/photo.
 *
 * This function is the fix: a tiny server-side endpoint that fetches the
 * same portfolio document straight from Firestore's public REST API (the
 * project's security rules already allow anonymous reads by exact ID —
 * see the comment in firebase-config.js) and returns a small, real HTML
 * page with that portfolio's actual title, description, image, and a
 * JSON-LD Person block already baked into the markup, plus a redirect to
 * the real output.html?id=... for anyone who isn't a bot.
 *
 * It only runs when vercel.json's rewrite routes a known crawler
 * user-agent to this file — ordinary visitors always get output.html
 * directly and never touch this endpoint. It requires no extra secrets
 * or dependencies (just the public apiKey already shipped in
 * firebase-config.js), so it only works when this project is deployed to
 * Vercel (or another host that runs serverless/edge functions). If it's
 * deployed to Firebase Hosting alone (no functions), crawlers simply fall
 * back to the static tags in output.html — nothing breaks either way.
 */

// Firebase Project ID / API Key now come from firebase-config.js (the
// single source of truth) instead of being duplicated in this file.
var firebaseConfig = require('../firebase-config.js');
var FIREBASE_PROJECT_ID = firebaseConfig.projectId;
var FIREBASE_API_KEY = firebaseConfig.apiKey;
var COLLECTION = 'portfolios';

// escapeHtml/isHttpUrl now come from api/_lib/shared-utils.js (the single
// source of truth) instead of being duplicated in this file — same
// implementation api/og-image.js also uses.
var sharedUtils = require('./_lib/shared-utils.js');
var escapeHtml = sharedUtils.escapeHtml;
var isHttpUrl = sharedUtils.isHttpUrl;

// Joins ["React", "JavaScript", "Node.js"] into "React, JavaScript and
// Node.js" — mirrors the same helper in output.html's updateSEO() so
// crawlers (this file) and browsers (output.html) render identical copy.
function joinWithAnd(list) {
  if (list.length === 1) return list[0];
  if (list.length === 2) return list[0] + ' and ' + list[1];
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}

// Builds the meta description from the owner's own saved fields (name,
// title, skills) rather than reusing the free-text bio verbatim, so every
// portfolio gets a predictable, unique description even without a bio.
function buildSeoDescription(name, role, skills, bio) {
  var topSkills = (skills || []).map(function (s) { return (s || '').trim(); })
    .filter(Boolean).slice(0, 3);

  if (name && role && topSkills.length) {
    return 'Professional portfolio of ' + name + ', a ' + role + ' skilled in ' + joinWithAnd(topSkills) + ' and modern web technologies.';
  }
  if (name && role) {
    return 'Professional portfolio of ' + name + ', a ' + role + ' with expertise in building modern web solutions.';
  }
  if (name && topSkills.length) {
    return 'Professional portfolio of ' + name + ', skilled in ' + joinWithAnd(topSkills) + '.';
  }
  if (bio) return bio;
  if (role) return role + ' portfolio, built with Portlio.';
  return 'A live portfolio built with Portlio.';
}

// Minimal Firestore REST -> plain JS value decoder. Only handles the
// value types Portlio actually stores (strings, numbers, booleans,
// timestamps, maps, arrays) — see firebase-db.js's `publish()`.
function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return parseInt(v.integerValue, 10);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return decodeMap((v.mapValue && v.mapValue.fields) || {});
  if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(decodeValue);
  return null;
}

function decodeMap(fields) {
  var out = {};
  Object.keys(fields || {}).forEach(function (key) {
    out[key] = decodeValue(fields[key]);
  });
  return out;
}

async function fetchPortfolio(id) {
  var url = 'https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID +
    '/databases/(default)/documents/' + COLLECTION + '/' + encodeURIComponent(id) +
    '?key=' + FIREBASE_API_KEY;

  var res = await fetch(url);
  if (res.status === 404) return { ok: false, notFound: true };
  if (!res.ok) return { ok: false, error: 'status ' + res.status };

  var doc = await res.json();
  var decoded = decodeMap(doc.fields || {});
  return { ok: true, state: decoded.state || {}, theme: decoded.theme || 'dev' };
}

function renderHtml(opts) {
  var title = escapeHtml(opts.title);
  var description = escapeHtml(opts.description);
  var image = escapeHtml(opts.image);
  var url = escapeHtml(opts.url);
  var redirectUrl = escapeHtml(opts.redirectUrl);

  var jsonLd = opts.jsonLd ? JSON.stringify(opts.jsonLd) : '';

  return '<!DOCTYPE html>\n' +
    '<html lang="en">\n<head>\n' +
    '<meta charset="UTF-8" />\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n' +
    '<title>' + title + '</title>\n' +
    '<meta name="description" content="' + description + '" />\n' +
    '<meta name="robots" content="' + (opts.indexable ? 'index, follow' : 'noindex, follow') + '" />\n' +
    '<link rel="canonical" href="' + url + '" />\n' +
    '<link rel="icon" type="image/x-icon" href="/assets/images/favicon.ico" />\n' +
    '<link rel="apple-touch-icon" sizes="180x180" href="/assets/images/apple-touch-icon.png" />\n' +
    '<meta property="og:type" content="profile" />\n' +
    '<meta property="og:url" content="' + url + '" />\n' +
    '<meta property="og:site_name" content="Portlio" />\n' +
    '<meta property="og:title" content="' + title + '" />\n' +
    '<meta property="og:description" content="' + description + '" />\n' +
    '<meta property="og:image" content="' + image + '" />\n' +
    '<meta property="og:image:width" content="1200" />\n' +
    '<meta property="og:image:height" content="630" />\n' +
    '<meta name="twitter:card" content="summary_large_image" />\n' +
    '<meta name="twitter:title" content="' + title + '" />\n' +
    '<meta name="twitter:description" content="' + description + '" />\n' +
    '<meta name="twitter:image" content="' + image + '" />\n' +
    (jsonLd ? '<script type="application/ld+json">' + jsonLd + '</script>\n' : '') +
    '<meta http-equiv="refresh" content="0; url=' + redirectUrl + '" />\n' +
    '</head>\n<body>\n' +
    '<p>' + title + ' — <a href="' + redirectUrl + '">view portfolio</a></p>\n' +
    '<script>location.replace(' + JSON.stringify(opts.redirectUrl) + ');</script>\n' +
    '</body>\n</html>\n';
}

module.exports = async function handler(req, res) {
  var id = (req.query && req.query.id) || '';
  var host = req.headers.host || 'portlio.app';
  var origin = 'https://' + host;
  var redirectUrl = origin + '/output.html' + (id ? '?id=' + encodeURIComponent(id) : '');
  var defaultImage = origin + '/assets/images/og-image.png';

  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');

  if (!id) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(renderHtml({
      title: 'Portfolio | Portlio',
      description: 'A live portfolio built with Portlio.',
      image: defaultImage,
      url: redirectUrl,
      redirectUrl: redirectUrl,
      indexable: false
    }));
    return;
  }

  var result;
  try {
    result = await fetchPortfolio(id);
  } catch (e) {
    result = { ok: false, error: String(e) };
  }

  if (!result.ok) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(renderHtml({
      title: 'Portfolio | Portlio',
      description: 'A live portfolio built with Portlio.',
      image: defaultImage,
      url: redirectUrl,
      redirectUrl: redirectUrl,
      indexable: false
    }));
    return;
  }

  var p = (result.state && result.state.personal) || {};
  var a = (result.state && result.state.about) || {};
  var social = (result.state && result.state.social) || {};
  var skills = (result.state && result.state.skills) || [];
  var name = (p.fullName || '').trim();
  var role = (p.title || '').trim();

  var title = name ? (role ? name + ' | ' + role + ' Portfolio' : name + ' | Portfolio') : 'Portfolio | Portlio';
  var description = buildSeoDescription(name, role, skills, (a.shortBio || a.aboutMe || '').trim()).slice(0, 160);
  var image = origin + '/api/og-image?id=' + encodeURIComponent(id);

  var sameAs = Object.keys(social).map(function (k) { return social[k]; }).filter(isHttpUrl);
  // Same fallback as output.html's updateSEO(): prefer a real hosted
  // photo, otherwise use the composed OG image so the schema always has
  // a valid, publicly fetchable image.
  var schemaImage = isHttpUrl(p.photoUrl) ? p.photoUrl : image;
  var knowsAbout = (skills || []).map(function (s) { return (s || '').trim(); })
    .filter(Boolean).slice(0, 20);
  var jsonLd = name ? {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: name,
    jobTitle: role || undefined,
    description: description || undefined,
    image: schemaImage || undefined,
    url: redirectUrl,
    sameAs: sameAs.length ? sameAs : undefined,
    knowsAbout: knowsAbout.length ? knowsAbout : undefined
  } : null;
  if (jsonLd) {
    Object.keys(jsonLd).forEach(function (k) { if (jsonLd[k] === undefined) delete jsonLd[k]; });
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(renderHtml({
    title: title,
    description: description,
    image: image,
    url: redirectUrl,
    redirectUrl: redirectUrl,
    indexable: !!name,
    jsonLd: jsonLd
  }));
};
