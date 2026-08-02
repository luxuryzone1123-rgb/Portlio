/**
 * api/og-image.js — Portlio
 * -----------------------------------------------------------------------
 * Generates a unique, on-brand 1200x630 social preview image for a single
 * published portfolio: GET /api/og-image?id=<portfolioId>
 *
 * This is what og:image / twitter:image point to (see output.html's
 * updateSEO() and api/portfolio-meta.js) instead of the owner's raw
 * profile photo, because the requirement is a composed preview card —
 * name + title + photo + Portlio branding — not just a bare headshot.
 *
 * Rendering uses @vercel/og (Satori + resvg), the same engine behind
 * Vercel's/Next's built-in OG image generation, running here as a plain
 * Node serverless function (no edge runtime, no React/JSX build step
 * required — see h() below, a tiny React.createElement-shaped helper).
 * It needs "@vercel/og" listed in package.json so Vercel installs it.
 *
 * Data comes straight from Firestore's public REST API — same approach
 * and same public project/collection as api/portfolio-meta.js — so the
 * image always reflects the owner's latest saved info with no separate
 * publish/regenerate step. The photo itself may be a data: URI (a local
 * upload that was never hosted anywhere) or a real https URL; either
 * works fine here because the image is composed once, server-side, and
 * then served as a normal PNG at a stable https URL — solving the exact
 * problem noted in output.html about data: URIs not being fetchable by
 * external crawlers.
 */

var { ImageResponse } = require('@vercel/og');

// Firebase Project ID / API Key now come from firebase-config.js (the
// single source of truth) instead of being duplicated in this file.
var firebaseConfig = require('../firebase-config.js');
var FIREBASE_PROJECT_ID = firebaseConfig.projectId;
var FIREBASE_API_KEY = firebaseConfig.apiKey;
var COLLECTION = 'portfolios';

// isHttpUrl/isImageSrc now come from api/_lib/shared-utils.js (the single
// source of truth) instead of being duplicated in this file — same
// implementation api/portfolio-meta.js also uses.
var sharedUtils = require('./_lib/shared-utils.js');
var isHttpUrl = sharedUtils.isHttpUrl;
var isImageSrc = sharedUtils.isImageSrc;

var WIDTH = 1200;
var HEIGHT = 630;

// Minimal React.createElement-shaped element builder — Satori only needs
// { type, props: { style, children, ... } } objects, not an actual React
// runtime or JSX compiler.
function h(type, props) {
  var children = [];
  for (var i = 2; i < arguments.length; i++) children.push(arguments[i]);
  props = props || {};
  return { type: type, props: Object.assign({}, props, { children: children.length <= 1 ? children[0] : children }) };
}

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
  if (!res.ok) return { ok: false };

  var doc = await res.json();
  var decoded = decodeMap(doc.fields || {});
  return { ok: true, state: decoded.state || {} };
}

function initialsFor(name) {
  var parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'P';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function buildAvatar(photoUrl, name) {
  var avatarStyle = {
    display: 'flex', width: 208, height: 208, borderRadius: '50%',
    border: '4px solid rgba(255,255,255,0.55)', overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    background: 'rgba(255,255,255,0.14)'
  };
  if (isImageSrc(photoUrl)) {
    return h('div', { style: avatarStyle },
      h('img', { src: photoUrl, width: 208, height: 208, style: { objectFit: 'cover' } }));
  }
  return h('div', { style: avatarStyle },
    h('div', { style: { display: 'flex', fontSize: 84, fontWeight: 700, color: '#ffffff' } }, initialsFor(name || 'Portfolio')));
}

function renderCard(opts) {
  var name = (opts.name || '').slice(0, 42);
  var role = (opts.role || '').slice(0, 48);
  var logoSrc = opts.origin + '/assets/images/portlio-logo.png';

  var textCol = [
    h('div', {
      style: {
        display: 'flex', fontSize: name ? 68 : 52, fontWeight: 700, color: '#ffffff',
        maxWidth: 760, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
      }
    }, name || 'A Portfolio Built With Portlio')
  ];
  if (role) {
    textCol.push(h('div', {
      style: {
        display: 'flex', fontSize: 34, fontWeight: 500, color: '#5eead4', marginTop: 14,
        maxWidth: 760, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
      }
    }, role));
  }

  var content = h('div', {
    style: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '58px 64px', position: 'relative' }
  },
    h('img', { src: logoSrc, width: 118, height: 96, style: { objectFit: 'contain' } }),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 44, flex: 1 } },
      buildAvatar(opts.photoUrl, name),
      h('div', { style: { display: 'flex', flexDirection: 'column' } }, textCol)
    ),
    h('div', { style: { display: 'flex', flexDirection: 'column' } },
      h('div', { style: { display: 'flex', height: 2, width: '100%', background: 'rgba(255,255,255,0.25)', marginBottom: 22 } }),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 22, color: 'rgba(255,255,255,0.8)' } },
        h('div', { style: { display: 'flex' } }, 'Build your professional portfolio'),
        h('div', { style: { display: 'flex', fontWeight: 600 } }, 'portlio.app')
      )
    )
  );

  return h('div', {
    style: {
      display: 'flex', width: '100%', height: '100%',
      background: 'linear-gradient(135deg, #0f172a 0%, #0d9488 100%)',
      fontFamily: 'sans-serif'
    }
  }, content);
}

module.exports = async function handler(req, res) {
  var id = (req.query && req.query.id) || '';
  var host = req.headers.host || 'portlio.app';
  var origin = 'https://' + host;

  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');

  var name = '', role = '', photoUrl = '';
  try {
    if (id) {
      var result = await fetchPortfolio(id);
      if (result.ok) {
        var p = (result.state && result.state.personal) || {};
        name = (p.fullName || '').trim();
        role = (p.title || '').trim();
        photoUrl = p.photoUrl || '';
      }
    }

    var image = new ImageResponse(renderCard({ name: name, role: role, photoUrl: photoUrl, origin: origin }), {
      width: WIDTH,
      height: HEIGHT
    });
    var buffer = Buffer.from(await image.arrayBuffer());
    res.statusCode = 200;
    res.end(buffer);
  } catch (err) {
    console.error('[Portlio] og-image generation failed:', err);
    try {
      var fallback = new ImageResponse(renderCard({ name: '', role: '', photoUrl: '', origin: origin }), {
        width: WIDTH,
        height: HEIGHT
      });
      var fallbackBuffer = Buffer.from(await fallback.arrayBuffer());
      res.statusCode = 200;
      res.end(fallbackBuffer);
    } catch (err2) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain');
      res.end('OG image generation failed');
    }
  }
};
