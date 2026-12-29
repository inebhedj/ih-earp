// scripts/demo-app/cli.js
import fs3 from "node:fs";
import path3 from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

// scripts/demo-app/static-server.js
import fs from "node:fs";
import http from "node:http";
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
var COMMON_MIME_TYPES = {
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8"
};

// scripts/demo-app/static-server.js
function resolveRequestFile(root, requestUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl, "http://localhost").pathname);
  } catch {
    return null;
  }
  const base = path.resolve(root);
  let file = path.resolve(base, `.${pathname}`);
  if (file !== base && !file.startsWith(base + path.sep)) return null;
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}
function serveDirectory(root, port) {
  const server = http.createServer((request, response) => {
    const file = resolveRequestFile(root, request.url ?? "/");
    const notFound = path.join(root, "404.html");
    const target = file ?? (fs.existsSync(notFound) ? notFound : null);
    if (!target) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }
    response.writeHead(file ? 200 : 404, {
      "Content-Type": COMMON_MIME_TYPES[path.extname(target).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(target).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

// scripts/demo-app/runtime-source.js
import fs2 from "node:fs";
import path2 from "node:path";

// scripts/product-manifest.js
var MANIFEST_FILE = "package.json";
function cleanPath(value) {
  return value.split("/").filter((part) => part !== "" && part !== ".").join("/");
}
function packageJsonPathProblem(value) {
  if (typeof value !== "string" || value.trim().length === 0) return "must be a non-empty string";
  if (value.includes("\0")) return "must not contain a null character";
  if (value.includes("\\")) return 'must use "/" and not contain a backslash';
  if (value.startsWith("/") || /^[A-Za-z]:/.test(value)) {
    return "must be relative to the product folder, not an absolute path or a drive";
  }
  if (value.split("/").includes("..")) return 'must not contain a ".." element';
  if (cleanPath(value).split("/").pop() !== MANIFEST_FILE)
    return `must end with "${MANIFEST_FILE}"`;
  return null;
}
function resolveManifest(packageJsonPath, exists) {
  const named = packageJsonPath === void 0 ? void 0 : cleanPath(packageJsonPath);
  if (named !== void 0 && exists(named)) return { file: named, fellBack: false };
  return { file: exists(MANIFEST_FILE) ? MANIFEST_FILE : null, fellBack: named !== void 0 };
}

// scripts/demo-app/runtime-source.js
function demoManifestFile(root) {
  const meta = JSON.parse(fs2.readFileSync(path2.join(root, "ih-doc", "meta.json"), "utf8"));
  if (meta.packageJsonPath !== void 0) {
    const problem = packageJsonPathProblem(meta.packageJsonPath);
    if (problem) throw new Error(`ih-doc/meta.json packageJsonPath ${problem}`);
  }
  const { file } = resolveManifest(
    meta.packageJsonPath,
    (name) => fs2.existsSync(path2.join(root, name))
  );
  if (file === null)
    throw new Error(`${root} is not a product repository: package.json is missing`);
  return file;
}

// scripts/demo-app/cli.js
var MARKER_FILE = ".ih-demo-doc";
var DEFAULT_PORT = 39907;
var USAGE = `Usage: node ih-doc/tools/demo/demo.mjs --out <folder> [--watch] [--serve [--port <number>]] [--root <folder>]

Builds the demo-doc site of the product: the pages the portal shows for it, from the files in ih-doc/.

  --out <folder>   where the site is written; a new or empty folder, or one this tool wrote earlier
  --watch          build again when a file in ih-doc/ or package.json changes
  --serve          serve the site on this computer (http://127.0.0.1:${DEFAULT_PORT}/); reload the browser by hand
  --port <number>  the port of --serve
  --root <folder>  the product repository (default: the folder that holds ih-doc/ with this tool)

The site is for development, review and testing. It must be served from the root of a domain
(or with --serve); it is not a site to publish.`;
function parseArgs(argv) {
  const args = { watch: false, serve: false, port: DEFAULT_PORT, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === void 0 || next.startsWith("--")) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === "--out") args.out = value();
    else if (arg === "--root") args.root = value();
    else if (arg === "--port") {
      const port = Number(value());
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("--port must be a number from 1 to 65535");
      }
      args.port = port;
    } else if (arg === "--watch") args.watch = true;
    else if (arg === "--serve") args.serve = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else throw new Error(`Unknown argument ${arg}`);
  }
  return args;
}
var isInside = (parent, child) => {
  const relative = path3.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path3.isAbsolute(relative);
};
function outputFolderProblem(root, out) {
  const resolvedRoot = path3.resolve(root);
  const resolvedOut = path3.resolve(out);
  if (resolvedOut === resolvedRoot || isInside(resolvedOut, resolvedRoot)) {
    return "the output folder must not be the product repository or a folder that holds it";
  }
  const docDir = path3.join(resolvedRoot, "ih-doc");
  if (resolvedOut === docDir || isInside(docDir, resolvedOut)) {
    return "the output folder must not be ih-doc/ or inside it";
  }
  if (!fs3.existsSync(resolvedOut)) return null;
  if (!fs3.statSync(resolvedOut).isDirectory()) return "the output path is a file";
  const entries = fs3.readdirSync(resolvedOut);
  if (entries.length > 0 && !entries.includes(MARKER_FILE)) {
    return `the output folder is not empty and was not written by this tool (it has no ${MARKER_FILE} file)`;
  }
  return null;
}
function changeNeedsBuild(root, out, changed) {
  const file = path3.resolve(changed);
  if (file === path3.resolve(out) || isInside(path3.resolve(out), file)) return false;
  if (isInside(path3.join(path3.resolve(root), "ih-doc", "tools"), file)) return false;
  return true;
}
function createRunQueue(job) {
  let running = null;
  let again;
  const run = async () => {
    do {
      again = false;
      await job();
    } while (again);
  };
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = run().finally(() => {
      running = null;
    });
    return running;
  };
}
function prepareOutputFolder(out) {
  fs3.mkdirSync(out, { recursive: true });
  for (const entry of fs3.readdirSync(out)) {
    if (entry !== MARKER_FILE) fs3.rmSync(path3.join(out, entry), { recursive: true });
  }
  fs3.writeFileSync(
    path3.join(out, MARKER_FILE),
    "Written by the demo app of the portal. Safe to empty.\n"
  );
}
function renderInWorker({ root, out, appDir }) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./render-worker.mjs", import.meta.url), {
      workerData: { root, out, appDir }
    });
    worker.once("message", (message) => {
      if (message.ok) resolve(message);
      else reject(new Error(message.error));
    });
    worker.once("error", (error) => reject(new Error(error.message || String(error))));
  });
}
async function build({ root, out }) {
  const started = Date.now();
  prepareOutputFolder(out);
  const { pages } = await renderInWorker({
    root,
    out,
    appDir: path3.dirname(fileURLToPath(import.meta.url))
  });
  console.log(`Built ${pages} files into ${out} in ${Date.now() - started} ms`);
}
function watchProduct({ root, out, manifest }, onChange) {
  let timer = null;
  const changed = (directory) => (_event, name) => {
    if (!changeNeedsBuild(root, out, path3.join(directory, name ?? ""))) return;
    clearTimeout(timer);
    timer = setTimeout(onChange, 100);
  };
  const docDir = path3.join(root, "ih-doc");
  fs3.watch(docDir, { recursive: true }, changed(docDir));
  for (const directory of /* @__PURE__ */ new Set([root, path3.dirname(path3.join(root, manifest))])) {
    fs3.watch(directory, (event, name) => {
      if (name === "package.json") changed(directory)(event, name);
    });
  }
}
async function main(argv, here = path3.dirname(fileURLToPath(import.meta.url))) {
  const args = parseArgs(argv);
  if (args.help || !args.out) {
    console.log(USAGE);
    return args.help ? 0 : 1;
  }
  const root = path3.resolve(args.root ?? path3.join(here, "..", "..", ".."));
  const out = path3.resolve(args.out);
  if (!fs3.existsSync(path3.join(root, "ih-doc", "meta.json"))) {
    throw new Error(`${root} is not a product repository: ih-doc/meta.json is missing`);
  }
  const manifest = demoManifestFile(root);
  const problem = outputFolderProblem(root, out);
  if (problem) throw new Error(problem);
  const rebuild = createRunQueue(async () => {
    try {
      await build({ root, out });
    } catch (error) {
      if (!args.watch) throw error;
      console.error(error instanceof Error ? error.message : String(error));
    }
  });
  await rebuild();
  if (args.serve) {
    await serveDirectory(out, args.port);
    console.log(`Serving ${out} at http://127.0.0.1:${args.port}/`);
  }
  if (args.watch) {
    watchProduct({ root, out, manifest }, rebuild);
    console.log("Watching ih-doc/ and package.json. Stop with Ctrl+C.");
  }
  return args.watch || args.serve ? null : 0;
}

// scripts/demo-app/main.js
main(process.argv.slice(2)).then(
  (code) => {
    if (code !== null) process.exitCode = code;
  },
  (error) => {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
);
