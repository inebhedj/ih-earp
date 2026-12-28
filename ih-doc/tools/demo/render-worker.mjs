// <define:__INLINE_SCRIPTS__>
var define_INLINE_SCRIPTS_default = { "document.documentElement.classList.add('js');\n      try {\n        const savedTheme = sessionStorage.getItem('theme');\n        if (savedTheme) {\n          document.documentElement.dataset.theme = savedTheme;\n        }\n      } catch {\n        // Ignore storage access errors\n      }": 'document.documentElement.classList.add("js");try{const e=sessionStorage.getItem("theme");e&&(document.documentElement.dataset.theme=e)}catch{}' };

// scripts/demo-app/render-worker.js
import fs3 from "node:fs";
import path2 from "node:path";
import { pathToFileURL } from "node:url";
import { parentPort, workerData } from "node:worker_threads";

// scripts/product-assets.js
import fs from "node:fs";
import path from "node:path";

// src/config/assets.json
var assets_default = {
  faviconPngPattern: "^favicon-(\\d+)x\\1\\.png$",
  otherAllowedPatterns: [
    "^favicon\\.ico$",
    "^apple-touch-icon\\.png$",
    "^safari-pinned-tab\\.svg$",
    "^site\\.webmanifest$"
  ],
  standardFaviconPngSizes: [16, 32, 48, 64, 180, 192, 512]
};

// scripts/product-assets.js
var FAVICON_PNG_REGEX = new RegExp(assets_default.faviconPngPattern);
var allowedAssetPatterns = [assets_default.faviconPngPattern, ...assets_default.otherAllowedPatterns];
var allowedAssetRegexes = allowedAssetPatterns.map((p) => new RegExp(p));
var standardFaviconPngSizes = assets_default.standardFaviconPngSizes;
function isAllowedPublicAsset(targetPath) {
  if (typeof targetPath !== "string") return false;
  if (targetPath.includes("/") || targetPath.includes("\\")) {
    return false;
  }
  return allowedAssetRegexes.some((regex) => regex.test(targetPath));
}
function collectRuntimeFiles(page, { throwOnError = true, slug = "unknown" } = {}) {
  const files = /* @__PURE__ */ new Set();
  if (!page || typeof page !== "object" || !page.runtime || typeof page.runtime !== "object") {
    return files;
  }
  for (const group of ["scripts", "styles", "publish"]) {
    const list = page.runtime[group];
    if (list === void 0) continue;
    if (!Array.isArray(list)) {
      if (throwOnError) {
        throw new Error(`[product-assets] "${slug}": expected array in runtime.${group}`);
      }
      continue;
    }
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (typeof item !== "string" || item.includes("..") || item.includes("\\") || item.includes("\0") || path.win32.isAbsolute(item) || // mutation-skip: path.posix.isAbsolute(item) is true exactly when item starts with '/', which the next line tests too, so && gives the same answer
      path.posix.isAbsolute(item) || item.startsWith("/")) {
        if (throwOnError) {
          throw new Error(
            `[product-assets] "${slug}": runtime path "${item}" must not traverse outside public/ directory in runtime.${group}[${i}]`
          );
        }
        continue;
      }
      files.add(item);
    }
  }
  return files;
}
var SYSTEM_JUNK_FILES = /* @__PURE__ */ new Set(["thumbs.db", "ehthumbs.db", "desktop.ini"]);
var pageCache = /* @__PURE__ */ new Map();
function readProductPageJson(publicDir, { logger = console, slug = "unknown", throwOnError = false } = {}) {
  if (!publicDir || typeof publicDir !== "string") return null;
  const pagePath = path.join(publicDir, "..", "page.json");
  if (!fs.existsSync(pagePath)) return null;
  let stat;
  try {
    stat = fs.statSync(pagePath);
  } catch {
    return null;
  }
  const cached = pageCache.get(pagePath);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    if (cached.error) {
      if (throwOnError) {
        throw new Error(
          `[product-assets] "${slug}": failed to parse ih-doc/page.json: ${cached.error?.message || cached.error}`,
          { cause: cached.error }
        );
      }
      return null;
    }
    return cached.page;
  }
  try {
    const content = fs.readFileSync(pagePath, "utf8");
    const page = JSON.parse(content);
    const runtimeFiles = collectRuntimeFiles(page, { throwOnError: false, slug });
    pageCache.set(pagePath, { mtimeMs: stat.mtimeMs, page, runtimeFiles });
    return page;
  } catch (err) {
    pageCache.set(pagePath, {
      mtimeMs: stat.mtimeMs,
      page: null,
      runtimeFiles: /* @__PURE__ */ new Set(),
      error: err
    });
    if (throwOnError) {
      throw new Error(
        `[product-assets] "${slug}": failed to parse ih-doc/page.json: ${err?.message || err}`,
        { cause: err }
      );
    }
    logger.warn?.(
      `[product-assets] "${slug}": failed to parse ih-doc/page.json: ${err?.message || err}`
    );
    return null;
  }
}
function getProductRuntimeFiles(publicDir, logger = console) {
  const pagePath = path.join(publicDir, "..", "page.json");
  const cached = pageCache.get(pagePath);
  if (cached) {
    try {
      const stat = fs.statSync(pagePath);
      if (stat.mtimeMs === cached.mtimeMs) {
        return cached.runtimeFiles;
      }
    } catch {
    }
  }
  readProductPageJson(publicDir, { logger });
  return pageCache.get(pagePath)?.runtimeFiles ?? /* @__PURE__ */ new Set();
}
function inspectProductPublicDir(slug, publicDir, logger = console) {
  if (!fs.existsSync(publicDir)) return [];
  const validFiles = [];
  const entries = fs.readdirSync(publicDir);
  const runtimeFiles = getProductRuntimeFiles(publicDir, logger);
  for (const name of entries) {
    if (name.startsWith(".") || SYSTEM_JUNK_FILES.has(name.toLowerCase())) {
      continue;
    }
    const itemPath = path.join(publicDir, name);
    let stat;
    try {
      stat = fs.statSync(itemPath);
    } catch (err) {
      logger.warn?.(
        `Failed to stat "${name}" in ih-doc/public of "${slug}": ${err?.message || err}`
      );
      continue;
    }
    if (stat.isDirectory()) {
      const hasRuntimeChildren = Array.from(runtimeFiles).some((f) => f.startsWith(`${name}/`));
      if (!hasRuntimeChildren) {
        logger.warn?.(
          `Skipping directory "${name}" in ih-doc/public of "${slug}": subdirectories are not supported.`
        );
      }
      continue;
    }
    if (!stat.isFile()) continue;
    if (isAllowedPublicAsset(name)) {
      validFiles.push(name);
    } else if (!runtimeFiles.has(name)) {
      logger.warn?.(`Skipping disallowed asset "${name}" in ih-doc/public of "${slug}"`);
    }
  }
  return validFiles;
}
function copyProductPublicAssets(productDirs, outDir, logger = console) {
  const entries = productDirs instanceof Map ? productDirs.entries() : Object.entries(productDirs);
  let totalCount = 0;
  for (const [slug, publicDir] of entries) {
    const targetDir = path.join(outDir, slug);
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
      logger.warn?.(
        `Skipping unregistered product assets for "${slug}": destination directory does not exist.`
      );
      continue;
    }
    let count = 0;
    const allowedFiles = inspectProductPublicDir(slug, publicDir, logger);
    for (const fileName of allowedFiles) {
      const srcPath = path.join(publicDir, fileName);
      const destPath = path.join(targetDir, fileName);
      if (fs.existsSync(destPath)) {
        logger.warn?.(
          `Skipping asset "${fileName}" for "${slug}": destination file already exists.`
        );
        continue;
      }
      fs.copyFileSync(srcPath, destPath);
      count++;
    }
    const page = readProductPageJson(publicDir, { logger, slug, throwOnError: true });
    if (page && page.runtime) {
      const root = path.resolve(publicDir);
      const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep;
      const runtimeFiles = collectRuntimeFiles(page, { throwOnError: true, slug });
      for (const relPath of runtimeFiles) {
        const srcPath = path.resolve(publicDir, relPath);
        if (!srcPath.startsWith(rootPrefix)) {
          throw new Error(
            `[product-assets] "${slug}": runtime asset "${relPath}" traverses outside ih-doc/public/`
          );
        }
        if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) {
          throw new Error(
            `[product-assets] "${slug}": runtime asset "${relPath}" not found in ih-doc/public/`
          );
        }
        const destPath = path.join(targetDir, relPath);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        if (fs.existsSync(destPath)) {
          if (!allowedFiles.includes(relPath)) {
            logger.warn?.(
              `Skipping runtime asset "${relPath}" for "${slug}": destination file already exists.`
            );
          }
          continue;
        }
        fs.copyFileSync(srcPath, destPath);
        count++;
      }
    }
    totalCount += count;
    logger.info?.(`Copied ${count} product public asset(s) for "${slug}" into dist/${slug}/`);
  }
  return totalCount;
}

// scripts/optimize-html.js
function optimizeHtml(html, minifyScript) {
  const parts = html.split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>)/gi);
  return parts.map((part) => {
    if (/^<script/i.test(part)) {
      return part.replace(/^<script(\s[^>]*)?>([\s\S]*?)<\/script>$/i, (match, attrs, code) => {
        if (attrs && attrs.includes('type="application/ld+json"')) {
          return match;
        }
        const trimmed = code.trim();
        if (!trimmed) return match;
        try {
          return `<script${attrs || ""}>${minifyScript(trimmed).trim()}</script>`;
        } catch {
          return match;
        }
      });
    }
    if (/^<style/i.test(part)) {
      return part;
    }
    return part.replace(/<!--(?!\[if\s)(?!<!>)([\s\S]*?)-->/g, "");
  }).join("");
}

// scripts/demo-app/chunk-loader.js
import fs2 from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
var COMPRESSED_EXTENSION = ".z";
function registerChunkLoader() {
  const compressedFile = (url) => fileURLToPath(url) + COMPRESSED_EXTENSION;
  const isMissingModule = (url) => url.startsWith("file:") && url.endsWith(".mjs") && !fs2.existsSync(fileURLToPath(url)) && fs2.existsSync(compressedFile(url));
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith(".") && context.parentURL) {
        const url = new URL(specifier, context.parentURL).href;
        if (isMissingModule(url)) return { url, format: "module", shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (isMissingModule(url)) {
        const source = zlib.inflateRawSync(fs2.readFileSync(compressedFile(url)));
        return { format: "module", source, shortCircuit: true };
      }
      return nextLoad(url, context);
    }
  });
}

// scripts/demo-app/output.js
function demoOutputPath(pagePath) {
  const relative = pagePath.slice(1);
  if (pagePath.endsWith("/")) return `${relative}index.html`;
  return relative.includes(".") ? relative : `${relative}.html`;
}

// scripts/demo-app/render-worker.js
async function renderDemo({ root, out, appDir }) {
  process.env.IH_DEMO_ROOT = root;
  registerChunkLoader();
  const { listPages, renderPage, productSlug } = await import(pathToFileURL(path2.join(appDir, "server", "entry.mjs")).href);
  const minifyScript = (code) => {
    const minified = define_INLINE_SCRIPTS_default[code];
    if (minified === void 0) throw new Error("unknown inline script");
    return minified;
  };
  fs3.cpSync(path2.join(appDir, "client"), out, { recursive: true });
  const pages = listPages();
  for (const page of pages) {
    const { status, body } = await renderPage(page);
    if (status >= 500) throw new Error(`${page.path} answered with status ${status}`);
    const file = path2.join(out, demoOutputPath(page.path));
    fs3.mkdirSync(path2.dirname(file), { recursive: true });
    const text = page.path.endsWith(".json") ? body : optimizeHtml(body, minifyScript);
    fs3.writeFileSync(file, text);
    if (page.route === "/[product]") fs3.writeFileSync(path2.join(out, "index.html"), text);
  }
  const publicDir = path2.join(root, "ih-doc", "public");
  if (fs3.existsSync(publicDir)) {
    copyProductPublicAssets(/* @__PURE__ */ new Map([[productSlug, publicDir]]), out, console);
  }
  return { pages: pages.length + 1 };
}
try {
  parentPort.postMessage({ ok: true, ...await renderDemo(workerData) });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: error instanceof Error ? error.message : String(error)
  });
}
