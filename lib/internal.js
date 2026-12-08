const path = require('path');
const { forEachTag, decodeEntities } = require('./html-tags.js');

const META_IMAGES = ['og:image', 'twitter:image'];
// Finds double quoted references anywhere in the text, so also in comments,
// inline scripts and attribute values, where the reader sees no tags.
const QUOTED_REFERENCE = /(?:src|href)\s*=\s*"([^"]+)"/g;
// URLs with a scheme (http:, data:, mailto:, ...) or protocol relative ones.
const EXTERNAL_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
// Stands for the host of the page when URLs are resolved.
const PAGE_HOST = 'http://ihearp.invalid';

/**
 * ENG: Helper function to parse string or array options.
 * HUN: Segédfüggvény az opciók (string vagy tömb) normalizálására.
 */
function parseOption(option, defaultValue = []) {
  if (Array.isArray(option)) {
    return option;
  } else if (typeof option === 'string' && option.trim() !== '') {
    return [option.trim()];
  }
  return defaultValue;
}

/**
 * ENG: Returns the URLs of a srcset value. A URL may contain commas, so the
 *      value cannot simply be split at them.
 * HUN: Visszaadja egy srcset érték URL-jeit. Az URL is tartalmazhat vesszőt,
 *      ezért az érték nem vágható szét egyszerűen a vesszőknél.
 */
function parseSrcset(value) {
  const urls = [];
  const candidate = /[\s,]*(\S+)/y;
  let match;
  while ((match = candidate.exec(value)) !== null) {
    let end = match[1].length;
    while (match[1][end - 1] === ',') {
      end--;
    }
    const url = match[1].slice(0, end);
    urls.push(url);
    if (url === match[1]) {
      // Skip the descriptor (e.g. "2x") up to the next candidate.
      const comma = value.indexOf(',', candidate.lastIndex);
      candidate.lastIndex = comma === -1 ? value.length : comma + 1;
    }
  }
  return urls;
}

/**
 * ENG: Collects the asset references of an HTML document.
 * HUN: Összegyűjti egy HTML dokumentum asset hivatkozásait.
 */
function findReferences(html) {
  const references = new Set();
  let baseHref;
  const addImageMeta = (attributes) => {
    if (
      attributes.content &&
      META_IMAGES.includes(attributes.property ?? attributes.name)
    ) {
      references.add(attributes.content.trim());
    }
  };
  forEachTag(html, (tag, attributes) => {
    if (tag === 'base') {
      // Only the first <base href> counts.
      baseHref ??= attributes.href?.trim();
      return;
    }
    for (const [name, value] of Object.entries(attributes)) {
      if (name.endsWith('srcset')) {
        for (const url of parseSrcset(value)) {
          references.add(url);
        }
      } else if (/(?:src|href|poster)$/.test(name)) {
        references.add(value.trim());
      }
    }
    if (tag === 'meta') {
      addImageMeta(attributes);
    }
  });
  for (const [, value] of html.matchAll(QUOTED_REFERENCE)) {
    references.add(decodeEntities(value).trim());
  }
  // Image meta tags in the same places: every "<" may start one. Each part is
  // read once, and no regular expression has to remember the whole of it.
  for (const part of html.split('<')) {
    if (part.includes(':image')) {
      forEachTag(`<${part}`, (name, attributes) => addImageMeta(attributes));
    }
  }
  return { references: Array.from(references).sort(), baseHref };
}

/**
 * ENG: Removes the query string and the fragment, then decodes the URL.
 * HUN: Levágja a query stringet és a fragmentet, majd dekódolja az URL-t.
 */
function toFilePath(reference) {
  const pathname = reference.split(/[?#]/, 1)[0];
  // Decoded part by part: an encoded "/" or "\\" does not separate
  // directories, such a part stays as it is written.
  return pathname
    .split('/')
    .map((part) => {
      try {
        const decoded = decodeURIComponent(part);
        return /[/\\]/.test(decoded) ? part : decoded;
      } catch {
        return part;
      }
    })
    .join('/');
}

/**
 * ENG: Returns the directory in the output that relative references of a page
 *      point to. A relative <base href> is followed like the browser does. A
 *      server absolute one ("/app/" or a full URL) counts as the output
 *      directory, as nothing in the HTML tells where that directory is served.
 * HUN: Visszaadja az output azon könyvtárát, amelyre egy oldal relatív
 *      hivatkozásai mutatnak. A relatív <base href> értéket a böngészőhöz
 *      hasonlóan követi. A szerver-abszolút ("/app/" vagy teljes URL) az
 *      output mappának számít, mert a HTML-ből nem derül ki, hogy az a mappa
 *      milyen címen érhető el.
 */
function baseDir(htmlFile, baseHref) {
  const pageDir = path.posix.dirname(htmlFile);
  if (!baseHref) {
    return pageDir;
  }
  if (baseHref.startsWith('/') || EXTERNAL_URL.test(baseHref)) {
    return '.';
  }
  const basePath = toFilePath(baseHref);
  // "dir/", "." and ".." are directories, in "dir/page" the last part is a
  // file name.
  const isDirectory = /(?:^|\/)(?:\.\.?)?$/.test(basePath);
  return path.posix.join(
    pageDir,
    isDirectory ? basePath : path.posix.dirname(basePath)
  );
}

/**
 * ENG: If the URL of a reference is below base (publicPath), returns the rest
 *      of it: the place of the file in the output directory. Otherwise null.
 * HUN: Ha egy hivatkozás URL-je a base (publicPath) alatt van, visszaadja a
 *      maradékát: a fájl helyét az output mappában. Egyébként null.
 */
function belowPublicPath(reference, baseHref, publicPath) {
  // Only a server absolute publicPath tells where the output is served.
  const isAbsolute = (url) => /^(?:\/|https?:\/\/)/i.test(url);
  if (typeof publicPath !== 'string' || !isAbsolute(publicPath)) {
    return null;
  }
  const base = baseHref && isAbsolute(baseHref) ? baseHref : null;
  if (!base && !isAbsolute(reference)) {
    return null;
  }
  try {
    let url = new URL(reference, new URL(base ?? '/', PAGE_HOST)).href;
    let root = new URL(publicPath.replace(/\/?$/, '/'), PAGE_HOST).href;
    if (publicPath.startsWith('//')) {
      // Both protocols match a protocol relative publicPath.
      url = url.replace(/^https?:/, '');
      root = root.replace(/^https?:/, '');
    }
    return url.startsWith(root) ? url.slice(root.length) : null;
  } catch {
    return null;
  }
}

/**
 * ENG: Returns the file name of a referenced path, relative to the output
 *      directory. It starts with "../" if it points above it, which is valid
 *      when the published directory is a parent of the output directory.
 * HUN: Visszaadja a hivatkozott útvonal fájlnevét az output mappához képest.
 *      "../" kezdetű, ha az output mappa fölé mutat, ami érvényes, ha a
 *      publikált mappa az output mappa valamelyik szülője.
 */
function toAssetName(filePath, pageBaseDir) {
  const relative = filePath.replace(/\\/g, '/');
  // A root relative path ignores the directory of the page.
  return path.posix.join(
    relative.startsWith('/') ? '.' : pageBaseDir,
    `./${relative}`
  );
}

/**
 * ENG: Maps the file names which the assets are written to, by their lower
 *      case form: "main.js?v=1" is written as "main.js".
 * HUN: Az assetek kiírt fájlneveit adja vissza a kisbetűs alakjuk szerint: a
 *      "main.js?v=1" asset "main.js" néven íródik ki.
 */
function fileNames(assetNames) {
  return new Map(
    assetNames.map((assetName) => {
      const file = assetName.split(/[?#]/, 1)[0];
      return [file.toLowerCase(), file];
    })
  );
}

module.exports = {
  // Files above this size are copied as streams, without loading them.
  LARGE_FILE: 100 * 1024 * 1024,
  EXTERNAL_URL,
  parseOption,
  parseSrcset,
  findReferences,
  toFilePath,
  baseDir,
  belowPublicPath,
  toAssetName,
  fileNames
};
