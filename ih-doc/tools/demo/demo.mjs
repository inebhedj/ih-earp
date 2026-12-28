// scripts/demo-app/cli.js
import fs2 from "node:fs";
import path2 from "node:path";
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
  const relative = path2.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path2.isAbsolute(relative);
};
function outputFolderProblem(root, out) {
  const resolvedRoot = path2.resolve(root);
  const resolvedOut = path2.resolve(out);
  if (resolvedOut === resolvedRoot || isInside(resolvedOut, resolvedRoot)) {
    return "the output folder must not be the product repository or a folder that holds it";
  }
  const docDir = path2.join(resolvedRoot, "ih-doc");
  if (resolvedOut === docDir || isInside(docDir, resolvedOut)) {
    return "the output folder must not be ih-doc/ or inside it";
  }
  if (!fs2.existsSync(resolvedOut)) return null;
  if (!fs2.statSync(resolvedOut).isDirectory()) return "the output path is a file";
  const entries = fs2.readdirSync(resolvedOut);
  if (entries.length > 0 && !entries.includes(MARKER_FILE)) {
    return `the output folder is not empty and was not written by this tool (it has no ${MARKER_FILE} file)`;
  }
  return null;
}
function changeNeedsBuild(root, out, changed) {
  const file = path2.resolve(changed);
  if (file === path2.resolve(out) || isInside(path2.resolve(out), file)) return false;
  if (isInside(path2.join(path2.resolve(root), "ih-doc", "tools"), file)) return false;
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
  fs2.mkdirSync(out, { recursive: true });
  for (const entry of fs2.readdirSync(out)) {
    if (entry !== MARKER_FILE) fs2.rmSync(path2.join(out, entry), { recursive: true });
  }
  fs2.writeFileSync(
    path2.join(out, MARKER_FILE),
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
    appDir: path2.dirname(fileURLToPath(import.meta.url))
  });
  console.log(`Built ${pages} files into ${out} in ${Date.now() - started} ms`);
}
function watchProduct({ root, out }, onChange) {
  let timer = null;
  const changed = (directory) => (_event, name) => {
    if (!changeNeedsBuild(root, out, path2.join(directory, name ?? ""))) return;
    clearTimeout(timer);
    timer = setTimeout(onChange, 100);
  };
  const docDir = path2.join(root, "ih-doc");
  fs2.watch(docDir, { recursive: true }, changed(docDir));
  fs2.watch(root, (event, name) => {
    if (name === "package.json") changed(root)(event, name);
  });
}
async function main(argv, here = path2.dirname(fileURLToPath(import.meta.url))) {
  const args = parseArgs(argv);
  if (args.help || !args.out) {
    console.log(USAGE);
    return args.help ? 0 : 1;
  }
  const root = path2.resolve(args.root ?? path2.join(here, "..", "..", ".."));
  const out = path2.resolve(args.out);
  if (!fs2.existsSync(path2.join(root, "ih-doc", "meta.json"))) {
    throw new Error(`${root} is not a product repository: ih-doc/meta.json is missing`);
  }
  if (!fs2.existsSync(path2.join(root, "package.json"))) {
    throw new Error(`${root} is not a product repository: package.json is missing`);
  }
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
    watchProduct({ root, out }, rebuild);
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
