// Copyright (c) 2026 inebhedj

/**
 *
 * INEBHEDJ - Esbuild Assets Replicator Plugin (ihEARP)
 *
 * @fileoverview
 * ENG: Esbuild plugin for copying HTML files and assets referenced in them.
 *       This plugin scans the specified HTML files, extracts asset references
 *       (from src, href, srcset, poster, meta tags, and quoted src/href),
 *       and copies both the HTML files and the referenced files from specified
 *       directories (assetPaths) or next to the HTML file into the output
 *       directory. Files can be excluded via exceptHTML (for HTML files) and
 *       exceptAssets (for asset references). Additionally, if the asset file's
 *       extension is listed in mapExtensions, a corresponding .map file will
 *       also be copied.
 *
 * HUN: Esbuild bővítmény HTML fájlok és a bennük hivatkozott eszközök másolására.
 *       A bővítmény végigkeresi a megadott HTML fájlokat, összegyűjti a bennük
 *       szereplő asset referenciákat (src, href, srcset, poster, meta tag,
 *       idézőjeles src/href), majd a HTML fájlokat és a megadott assetPaths
 *       könyvtárakból vagy a HTML fájl mellől a hivatkozott fájlokat átmásolja
 *       az output mappába. Az exceptHTML tömbben megadott HTML fájlokat, illetve
 *       az exceptAssets tömbben szereplő asseteket kihagyja. Amennyiben egy
 *       fájl kiterjesztése szerepel a mapExtensions listában, a hozzá tartozó
 *       .map fájl is átmásolásra kerül.
 *
 * @param {Object} options - Plugin konfigurációs objektum.
 * @param {string|string[]} options.htmlFiles - ENG: Array of HTML file paths to process (required).
 *                                              HUN: A feldolgozandó HTML fájlok elérési útjaiból álló tömb (kötelező).
 * @param {string|string[]} [options.assetPaths] - ENG: Array of directory/directories where the asset files are searched.
 *                                                 HUN: Könyvtárak tömbje, ahol az eszközök kereshetők.
 * @param {string|string[]} [options.exceptHTML] - ENG: Array of HTML file paths (relative) to be excluded.
 *                                                 HUN: Azoknak a HTML fájloknak az elérési útjaiból álló tömb, melyek kizárásra kerülnek.
 * @param {string|string[]} [options.exceptAssets] - ENG: Array of asset references to be omitted from processing.
 *                                                   HUN: A feldolgozásból kihagyandó asset hivatkozások tömbje.
 * @param {string|string[]} [options.mapExtensions=['.css', '.js']] - ENG: Array of file extensions for which associated .map files are copied. (default: ['.css', '.js'])
 *                                                                   HUN: Fájlkiterjesztések tömbje, melyekhez a .map fájlokat is átmásolja. (alapértelmezés: ['.css', '.js'])
 * @param {boolean} [options.verbose=true] - ENG: Enables verbose logging output.
 *                                           HUN: Bekapcsolja a részletes logolást.
 *
 * @example
 * // const esbuild = require('esbuild');
 * // const ihEARP = require('@inebhedj/ih-earp');
 * // esbuild.build({
 * //   entryPoints: ['src/main.js'],
 * //   outdir: 'dist',
 * //   /* other esbuild options * /
 * //   plugins: [
 * //     ihEARP({
 * //       htmlFiles: ['src/index.html'],
 * //       assetPaths: ['./src/assets'],
 * //       exceptHTML: ['ignore-this.html'],
 * //       exceptAssets: ['ignore-this.png'],
 * //       mapExtensions: ['.css', '.js'],
 * //       verbose: true
 * //     })
 * //     /* other plugins * /
 * //   ]
 * // });
 */

const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const internal = require('./internal.js');
const {
  EXTERNAL_URL,
  parseOption,
  findReferences,
  toFilePath,
  baseDir,
  belowPublicPath,
  toAssetName
} = internal;

// ANSI escape sequences for colors
const COLOR_GREEN = '\x1b[32m';
const COLOR_RESET = '\x1b[0m';

const PLUGIN_NAME = 'ihEARP';

function isBlockedSensitiveFile(filePath) {
  const base = path.basename(filePath).toLowerCase();
  return (
    base === '.env' ||
    base.startsWith('.env.') ||
    base.endsWith('.pem') ||
    base.endsWith('.crt')
  );
}

/**
 * ENG: Returns a slash-separated path relative to baseDirPath.
 * HUN: Visszaadja a baseDirPath-hoz képest relatív, /-szeparált útvonalat.
 */
function toPosixRelative(baseDirPath, targetPath) {
  return path.relative(baseDirPath, targetPath).split(path.sep).join('/');
}

/**
 * ENG: Computes the deepest common directory of a list of directory paths.
 * HUN: Meghatározza a könyvtárak közös szülőkönyvtárát.
 */
function commonDir(dirs) {
  if (dirs.length === 0) {
    return null;
  }
  const splitDirs = dirs.map((d) => path.resolve(d).split(path.sep));
  const first = splitDirs[0];
  let len = first.length;
  for (let i = 1; i < splitDirs.length; i++) {
    const cur = splitDirs[i];
    len = Math.min(len, cur.length);
    for (let j = 0; j < len; j++) {
      if (cur[j] !== first[j]) {
        len = j;
        break;
      }
    }
  }
  if (len === 0) {
    return null;
  }
  const prefix = first.slice(0, len).join(path.sep);
  if (prefix === '') {
    return path.sep;
  }
  if (path.sep === '\\' && /^[A-Za-z]:$/.test(prefix)) {
    return `${prefix}\\`;
  }
  return prefix;
}

function statKey(stat) {
  return `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`;
}

function normalizePosixOption(value) {
  return path.posix.normalize(value.replace(/\\/g, '/')).replace(/^\.\//, '');
}

/**
 * ENG: Searches for an existing file across searchPaths.
 * HUN: Megkeres egy létező fájlt a keresési utakban.
 */
async function findExistingAssetPath(assetPath, searchPaths, watchFiles) {
  for (const basePath of searchPaths) {
    const potentialPath = path.resolve(basePath, assetPath);
    watchFiles.add(potentialPath);
    try {
      if ((await fs.promises.stat(potentialPath)).isFile()) {
        return potentialPath;
      }
    } catch {
      // File does not exist at this search path.
    }
  }
  return null;
}

/**
 * ENG: Finds the source file of a reference. Returns its path and the output
 *      file name, or null.
 * HUN: Megkeresi egy hivatkozás forrásfájlját. Visszaadja az útvonalát és az
 *      output fájlnevet, vagy null-t.
 */
async function findReference(
  candidates,
  pageBaseDir,
  searchPaths,
  otherSources = [],
  watchFiles
) {
  for (const candidate of candidates) {
    const name = toAssetName(candidate, pageBaseDir);
    const lookups = [name, candidate, ...otherSources];
    for (const lookup of new Set(lookups.map((l) => l.replace(/^\/+/, '')))) {
      const srcPath = await findExistingAssetPath(
        lookup,
        searchPaths,
        watchFiles
      );
      if (srcPath !== null) {
        return { name, srcPath };
      }
    }
  }
  return null;
}

async function readFullChunk(fh, buf, position) {
  let total = 0;
  while (total < buf.length) {
    const { bytesRead } = await fh.read(
      buf,
      total,
      buf.length - total,
      position + total
    );
    if (bytesRead === 0) {
      break;
    }
    total += bytesRead;
  }
  return total;
}

async function filesHaveSameContent(pathA, pathB) {
  let fhA = null;
  let fhB = null;
  try {
    [fhA, fhB] = await Promise.all([
      fs.promises.open(pathA, 'r'),
      fs.promises.open(pathB, 'r')
    ]);
    const bufA = Buffer.allocUnsafe(65536);
    const bufB = Buffer.allocUnsafe(65536);
    let pos = 0;
    for (;;) {
      const [lenA, lenB] = await Promise.all([
        readFullChunk(fhA, bufA, pos),
        readFullChunk(fhB, bufB, pos)
      ]);
      if (lenA !== lenB) {
        return false;
      }
      if (lenA === 0) {
        return true;
      }
      if (!bufA.subarray(0, lenA).equals(bufB.subarray(0, lenB))) {
        return false;
      }
      pos += lenA;
    }
  } catch {
    return false;
  } finally {
    await Promise.all([fhA?.close(), fhB?.close()]);
  }
}

/**
 * ENG: Writes a file to destPath, skipping if unchanged.
 * HUN: Kiír egy fájlt a destPath helyre, kihagyva, ha változatlan.
 */
async function writeFileIfChanged(destPath, { srcPath, content }) {
  if (content === null) {
    const source = await fs.promises.stat(srcPath);
    let current = null;
    try {
      current = await fs.promises.stat(destPath);
    } catch {
      current = null;
    }
    if (
      path.resolve(srcPath) === destPath ||
      (current?.size === source.size &&
        current.mtime >= source.mtime &&
        (await filesHaveSameContent(srcPath, destPath)))
    ) {
      return false;
    }
  } else {
    try {
      const current = await fs.promises.readFile(destPath);
      if (content.equals(current)) {
        return false;
      }
    } catch {
      // Destination does not exist yet.
    }
  }

  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  if (content === null) {
    await pipeline(
      fs.createReadStream(srcPath),
      fs.createWriteStream(destPath)
    );
  } else {
    await fs.promises.writeFile(destPath, content);
  }
  return true;
}

/**
 * ENG: Creates the ihEARP esbuild plugin.
 * HUN: Létrehozza az ihEARP esbuild plugint.
 */
function ihEARP(options = {}) {
  const htmlFilesOption = parseOption(options?.htmlFiles);
  if (htmlFilesOption.length === 0) {
    throw new Error(`${PLUGIN_NAME}: htmlFiles option is required`);
  }
  const assetPathsOption = parseOption(options?.assetPaths);
  const exceptHTML = new Set(
    parseOption(options?.exceptHTML).map(normalizePosixOption)
  );
  const exceptAssets = parseOption(options?.exceptAssets);
  const mapExtensions = parseOption(options?.mapExtensions, ['.css', '.js']);
  const verbose = options?.verbose === false ? false : true;

  function warnError(label, error, targetPath = null) {
    const suffix = targetPath
      ? ` ${COLOR_GREEN}${targetPath}${COLOR_RESET}`
      : '';
    console.warn(
      `${PLUGIN_NAME} - [WARNING] ${label}${suffix}: ${error.message}`
    );
  }

  function warnSensitiveSkipped(warned, srcPath) {
    if (warned.has(srcPath)) {
      return;
    }
    warned.add(srcPath);
    console.warn(
      `${PLUGIN_NAME} - [WARNING] skipped sensitive file ${COLOR_GREEN}${srcPath}${COLOR_RESET}`
    );
  }

  function logCopiedFile(srcPath, destPath, size) {
    if (verbose) {
      console.log(
        `${PLUGIN_NAME} - [OK] copied file: ${COLOR_GREEN}${srcPath}${COLOR_RESET} -> ${COLOR_GREEN}${destPath}${COLOR_RESET} (${(size / 1024).toFixed(1)} KiB)`
      );
    }
  }

  function buildTargets(reference, baseHref, pageBaseDir, publicPath) {
    const filePath = toFilePath(reference);
    const rest = belowPublicPath(reference, baseHref, publicPath);
    const publicFile = rest === null ? null : toFilePath(rest);
    if (
      [reference, filePath, publicFile].some((value) =>
        exceptAssets.includes(value)
      )
    ) {
      return { filePath, wanted: [] };
    }

    const targets = [];
    if (!EXTERNAL_URL.test(reference)) {
      const candidates = /[?#]/.test(reference)
        ? [filePath]
        : [filePath, reference];
      targets.push({ candidates, dir: pageBaseDir, otherSources: [] });
    }
    if (publicFile !== null) {
      targets.push({
        candidates: [publicFile],
        dir: '.',
        otherSources: [filePath]
      });
    }

    const wanted = targets.filter((target) =>
      target.candidates.some((value) => path.posix.extname(value))
    );
    return { filePath, wanted };
  }

  async function findMapAssetPath(name, srcPath, searchPaths, watchFiles) {
    if (!mapExtensions.some((ext) => name.endsWith(ext))) {
      return null;
    }
    const mapName = `${name}.map`;
    const mapSrcPath =
      (srcPath
        ? await findExistingAssetPath(
            `${path.basename(srcPath)}.map`,
            [path.dirname(srcPath)],
            watchFiles
          )
        : null) ??
      (await findExistingAssetPath(mapName, searchPaths, watchFiles));
    return { mapName, mapSrcPath };
  }

  return {
    name: 'ih-earp',

    setup(build) {
      const workingDir = build.initialOptions.absWorkingDir || process.cwd();
      const publicPath = build.initialOptions.publicPath;
      const isWriteFalse = build.initialOptions.write === false;
      build.initialOptions.metafile = true;

      const outDir = build.initialOptions.outdir
        ? path.resolve(workingDir, build.initialOptions.outdir)
        : build.initialOptions.outfile
          ? path.dirname(path.resolve(workingDir, build.initialOptions.outfile))
          : null;

      const resolvedAssetPaths = assetPathsOption.map((p) =>
        path.resolve(workingDir, p)
      );
      const resolvedHtmlFiles = Array.from(
        new Set(htmlFilesOption.map((f) => path.resolve(workingDir, f)))
      );
      const htmlRoot = commonDir(resolvedHtmlFiles.map((f) => path.dirname(f)));

      // State across rebuilds in watch/serve mode.
      const prevAssetState = new Map();
      const prevHtmlState = new Map();
      const failedOutputs = new Set();
      let scanPromise = null;
      let watchAdded = false;

      async function scanBuild() {
        const watchFiles = new Set(resolvedHtmlFiles);
        const errors = [];

        if (!outDir) {
          errors.push({
            text: `${PLUGIN_NAME}: outdir or outfile is required`
          });
          return {
            errors,
            pages: [],
            copies: [],
            missingMaps: [],
            missingRefs: [],
            sensitiveWarnings: [],
            watchFiles: Array.from(watchFiles)
          };
        }

        if (!htmlRoot) {
          errors.push({
            text: `${PLUGIN_NAME}: htmlFiles must share a common root directory`
          });
          return {
            errors,
            pages: [],
            copies: [],
            missingMaps: [],
            missingRefs: [],
            sensitiveWarnings: [],
            watchFiles: Array.from(watchFiles)
          };
        }

        const pages = [];
        for (const absHtmlPath of resolvedHtmlFiles) {
          const relHtml = toPosixRelative(htmlRoot, absHtmlPath);
          const workingRelHtml = toPosixRelative(workingDir, absHtmlPath);
          let buffer;
          try {
            const stat = await fs.promises.stat(absHtmlPath);
            if (!stat.isFile()) {
              errors.push({
                text: `${PLUGIN_NAME}: HTML file is not a file: ${absHtmlPath}`
              });
              continue;
            }
            buffer = await fs.promises.readFile(absHtmlPath);
          } catch (error) {
            errors.push({
              text: `${PLUGIN_NAME}: failed to read HTML file ${absHtmlPath}: ${error.message}`
            });
            continue;
          }

          if (
            exceptHTML.has(normalizePosixOption(relHtml)) ||
            exceptHTML.has(normalizePosixOption(workingRelHtml))
          ) {
            continue;
          }

          pages.push({
            absHtmlPath,
            relHtml,
            buffer,
            html: buffer.toString('utf8')
          });
        }

        pages.sort((a, b) => a.relHtml.localeCompare(b.relHtml));

        const added = new Set();
        const checkedMaps = new Set();
        const warnedMissing = new Set();
        const warnedSensitive = new Set();
        const copies = [];
        const missingMaps = [];
        const missingRefs = [];
        const sensitiveWarnings = [];

        const addCopy = async (name, srcPath) => {
          if (isBlockedSensitiveFile(srcPath) || isBlockedSensitiveFile(name)) {
            if (!warnedSensitive.has(srcPath)) {
              warnedSensitive.add(srcPath);
              sensitiveWarnings.push(srcPath);
            }
            return;
          }
          watchFiles.add(srcPath);
          if (added.has(name)) {
            return;
          }
          try {
            const stat = await fs.promises.stat(srcPath);
            added.add(name);
            copies.push({
              name,
              srcPath,
              stat,
              large: stat.size > internal.LARGE_FILE
            });
          } catch (error) {
            warnError('failed to copy', error, srcPath);
          }
        };

        for (const page of pages) {
          const searchPaths = [
            ...resolvedAssetPaths,
            path.dirname(page.absHtmlPath)
          ];
          const { references, baseHref } = findReferences(page.html);
          const pageBaseDir = baseDir(page.relHtml, baseHref);

          for (const reference of references) {
            const { filePath, wanted } = buildTargets(
              reference,
              baseHref,
              pageBaseDir,
              publicPath
            );

            let found = false;
            for (const target of wanted) {
              const match = await findReference(
                target.candidates,
                target.dir,
                searchPaths,
                target.otherSources,
                watchFiles
              );
              if (match !== null) {
                found = true;
                await addCopy(match.name, match.srcPath);
                const map = await findMapAssetPath(
                  match.name,
                  match.srcPath,
                  searchPaths,
                  watchFiles
                );
                if (map) {
                  if (map.mapSrcPath !== null) {
                    await addCopy(map.mapName, map.mapSrcPath);
                  } else if (!checkedMaps.has(map.mapName)) {
                    checkedMaps.add(map.mapName);
                    missingMaps.push({ mapName: map.mapName, searchPaths });
                  }
                }
              }
            }

            if (!found && wanted.length > 0) {
              const key = toAssetName(wanted[0].candidates[0], wanted[0].dir);
              if (!warnedMissing.has(key)) {
                warnedMissing.add(key);
                missingRefs.push({ filePath, wanted, searchPaths });
              }
            }
          }
        }

        return {
          errors,
          pages,
          copies,
          missingMaps,
          missingRefs,
          sensitiveWarnings,
          watchFiles: Array.from(watchFiles)
        };
      }

      function getScan() {
        if (!scanPromise) {
          scanPromise = scanBuild();
        }
        return scanPromise;
      }

      build.onStart(async () => {
        const scan = await getScan();
        if (scan.errors.length > 0) {
          return { errors: scan.errors };
        }
      });

      build.onLoad({ filter: /.*/ }, async () => {
        if (watchAdded) {
          return;
        }
        watchAdded = true;
        return { watchFiles: (await getScan()).watchFiles };
      });

      build.onEnd(async (result) => {
        const activeScanPromise = scanPromise;
        scanPromise = null;
        watchAdded = false;

        if (!outDir || (result.errors && result.errors.length > 0)) {
          return;
        }

        const scan = await (activeScanPromise ?? scanBuild());
        if (scan.errors.length > 0) {
          return;
        }

        // Collect esbuild's own outputs so we never overwrite them.
        const esbuildOutputs = new Set();
        if (Array.isArray(result.outputFiles)) {
          for (const file of result.outputFiles) {
            esbuildOutputs.add(path.resolve(file.path).toLowerCase());
          }
        } else if (result.metafile?.outputs) {
          for (const outKey of Object.keys(result.metafile.outputs)) {
            esbuildOutputs.add(path.resolve(workingDir, outKey).toLowerCase());
          }
        }

        const showBanner = verbose && scan.pages.length > 0;
        if (showBanner) {
          console.log(`--------- ${PLUGIN_NAME} ---------`);
          console.log(`${PLUGIN_NAME} - [INFO] FILE COPY PROCESSING STARTED`);
        }

        const warnedSensitive = new Set();
        for (const srcPath of scan.sensitiveWarnings) {
          warnSensitiveSkipped(warnedSensitive, srcPath);
        }

        // 1. Copy / emit HTML files.
        for (const page of scan.pages) {
          const destPath = path.resolve(outDir, page.relHtml);
          if (esbuildOutputs.has(destPath.toLowerCase())) {
            continue;
          }

          if (isWriteFalse && Array.isArray(result.outputFiles)) {
            result.outputFiles.push({
              path: destPath,
              contents: new Uint8Array(page.buffer),
              hash: '',
              get text() {
                return Buffer.from(this.contents).toString('utf8');
              }
            });
            logCopiedFile(page.absHtmlPath, destPath, page.buffer.length);
            continue;
          }

          const prev = prevHtmlState.get(destPath);
          if (
            !failedOutputs.has(destPath) &&
            prev &&
            prev.equals(page.buffer) &&
            fs.existsSync(destPath)
          ) {
            continue;
          }

          try {
            const written = await writeFileIfChanged(destPath, {
              srcPath: page.absHtmlPath,
              content: page.buffer
            });
            failedOutputs.delete(destPath);
            prevHtmlState.set(destPath, page.buffer);
            if (written) {
              logCopiedFile(page.absHtmlPath, destPath, page.buffer.length);
            }
          } catch (error) {
            failedOutputs.add(destPath);
            warnError('failed to copy', error, page.absHtmlPath);
          }
        }

        // 2. Copy / emit referenced asset files.
        for (const copy of scan.copies) {
          const destPath = path.resolve(outDir, copy.name);
          if (esbuildOutputs.has(destPath.toLowerCase())) {
            continue;
          }

          if (isWriteFalse && Array.isArray(result.outputFiles)) {
            try {
              const content = await fs.promises.readFile(copy.srcPath);
              result.outputFiles.push({
                path: destPath,
                contents: new Uint8Array(content),
                hash: '',
                get text() {
                  return Buffer.from(this.contents).toString('utf8');
                }
              });
              logCopiedFile(copy.srcPath, destPath, content.length);
            } catch (error) {
              warnError('failed to copy', error, copy.srcPath);
            }
            continue;
          }

          const currentStatKey = statKey(copy.stat);
          const prev = prevAssetState.get(destPath);
          if (
            !failedOutputs.has(destPath) &&
            prev &&
            prev.srcPath === copy.srcPath &&
            prev.statKey === currentStatKey &&
            fs.existsSync(destPath)
          ) {
            continue;
          }

          try {
            const content = copy.large
              ? null
              : await fs.promises.readFile(copy.srcPath);
            const written = await writeFileIfChanged(destPath, {
              srcPath: copy.srcPath,
              content
            });
            failedOutputs.delete(destPath);
            prevAssetState.set(destPath, {
              srcPath: copy.srcPath,
              statKey: currentStatKey
            });
            if (written) {
              logCopiedFile(
                copy.srcPath,
                destPath,
                content?.length ?? copy.stat.size
              );
            }
          } catch (error) {
            failedOutputs.add(destPath);
            warnError('failed to copy', error, copy.srcPath);
          }
        }

        if (verbose) {
          for (const { mapName, searchPaths } of scan.missingMaps) {
            const mapDest = path.resolve(outDir, mapName);
            if (!esbuildOutputs.has(mapDest.toLowerCase())) {
              console.log(
                `${PLUGIN_NAME} - [INFO] no map file ${COLOR_GREEN}${mapName}${COLOR_RESET} found in ${searchPaths.join(', ')}`
              );
            }
          }
          for (const { filePath, wanted, searchPaths } of scan.missingRefs) {
            const generated = wanted.some(({ candidates, dir }) =>
              candidates.some((candidate) =>
                esbuildOutputs.has(
                  path
                    .resolve(outDir, toAssetName(candidate, dir))
                    .toLowerCase()
                )
              )
            );
            if (!generated) {
              console.warn(
                `${PLUGIN_NAME} - [WARNING] referenced file ${COLOR_GREEN}${filePath}${COLOR_RESET} not found in ${searchPaths.join(', ')}`
              );
            }
          }
        }

        if (showBanner) {
          console.log('--------------------------');
        }
      });
    }
  };
}

ihEARP.ihEARP = ihEARP;

module.exports = ihEARP;
