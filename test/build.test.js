const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { makeTempDir, cleanupTempDirs } = require('../test-helpers/temp.js');
const ihEARP = require('../lib/ih-earp.js');

const tempDirs = [];

afterEach(() => cleanupTempDirs(tempDirs));

function write(root, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(dir, path.join(entry.parentPath ?? entry.path, entry.name))
        .split(path.sep)
        .join('/')
    )
    .sort();
}

describe('options and validation', () => {
  it('throws when htmlFiles option is missing or empty', () => {
    assert.throws(() => ihEARP(), /htmlFiles/);
    assert.throws(() => ihEARP({}), /htmlFiles/);
    assert.throws(() => ihEARP({ htmlFiles: [] }), /htmlFiles/);
  });

  it('fails the build when an htmlFiles entry is missing and writes nothing', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="a.png">',
      'assets/a.png': 'png'
    });

    await assert.rejects(
      () =>
        esbuild.build({
          absWorkingDir: root,
          entryPoints: ['src/main.js'],
          outdir: 'dist',
          logLevel: 'silent',
          plugins: [
            ihEARP({
              htmlFiles: ['src/index.html', 'src/missing.html'],
              assetPaths: ['assets'],
              verbose: false
            })
          ]
        }),
      (err) => err && Array.isArray(err.errors) && err.errors.length > 0
    );

    assert.deepEqual(listFiles(path.join(root, 'dist')), []);
  });

  it('writes nothing when esbuild build itself fails', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'const x = ;',
      'src/index.html': '<img src="a.png">',
      'assets/a.png': 'png'
    });

    await assert.rejects(() =>
      esbuild.build({
        absWorkingDir: root,
        entryPoints: ['src/main.js'],
        outdir: 'dist',
        logLevel: 'silent',
        plugins: [
          ihEARP({
            htmlFiles: ['src/index.html'],
            assetPaths: ['assets'],
            verbose: false
          })
        ]
      })
    );

    assert.deepEqual(listFiles(path.join(root, 'dist')), []);
  });

  it('fails the build and writes nothing when neither outdir nor outfile is set', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="a.png">',
      'assets/a.png': 'png'
    });

    await assert.rejects(
      () =>
        esbuild.build({
          absWorkingDir: root,
          entryPoints: ['src/main.js'],
          write: false,
          logLevel: 'silent',
          plugins: [
            ihEARP({
              htmlFiles: ['src/index.html'],
              assetPaths: ['assets'],
              verbose: false
            })
          ]
        }),
      (err) =>
        err &&
        Array.isArray(err.errors) &&
        err.errors.some((e) => e.text.includes('outdir or outfile is required'))
    );

    assert.equal(fs.existsSync(path.join(root, 'index.html')), false);
    assert.equal(fs.existsSync(path.join(root, 'a.png')), false);
  });
});

describe('HTML common root and paths', () => {
  it('uses common directory of htmlFiles as output root regardless of outbase and JS layout', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'entries/app/main.js': 'console.log(1);',
      'pages/index.html': '<img src="logo.png">',
      'pages/sub/about.html': '<img src="../logo.png"><img src="icon.png">',
      'pages/sub/icon.png': 'icon',
      'assets/logo.png': 'logo'
    });

    await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['entries/app/main.js'],
      outbase: 'entries',
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['pages/index.html', 'pages/sub/about.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'app/main.js',
      'index.html',
      'logo.png',
      'sub/about.html',
      'sub/icon.png'
    ]);
  });

  it('resolves relative paths against process.cwd() when absWorkingDir is omitted', () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="a.png">',
      'assets/a.png': 'a'
    });

    const esbuildPath = JSON.stringify(require.resolve('esbuild'));
    const pluginPath = JSON.stringify(
      path.resolve(__dirname, '../lib/ih-earp.js')
    );
    const script = `
      const esbuild = require(${esbuildPath});
      const ihEARP = require(${pluginPath});
      esbuild.build({
        entryPoints: ['src/main.js'],
        outdir: 'dist',
        logLevel: 'silent',
        plugins: [ihEARP({ htmlFiles: ['src/index.html'], assetPaths: ['assets'], verbose: false })]
      }).catch((err) => { console.error(err); process.exit(1); });
    `;
    execFileSync(process.execPath, ['-e', script], { cwd: root });

    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'a.png',
      'index.html',
      'main.js'
    ]);
  });
});

describe('output protection, maps, and logging', () => {
  it('never overwrites esbuild own outputs', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log("bundled");',
      'src/index.html': '<script src="main.js"></script><img src="a.png">',
      'assets/main.js': 'console.log("stale");',
      'assets/a.png': 'a'
    });

    await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      bundle: true,
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    const mainOut = fs.readFileSync(path.join(root, 'dist/main.js'), 'utf8');
    assert.ok(mainOut.includes('bundled'));
    assert.ok(!mainOut.includes('stale'));
    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'a.png',
      'index.html',
      'main.js'
    ]);
  });

  it('copies .map files for configured mapExtensions and logs missing map/ref once', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html':
        '<link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css"><img src="missing.png">',
      'src/en/index.html':
        '<link rel="stylesheet" href="../b.css"><img src="../missing.png">',
      'assets/a.css': 'body{}',
      'assets/a.css.map': '{"version":3}',
      'assets/b.css': 'p{}'
    });

    const logs = [];
    const warnings = [];
    const { log, warn } = console;
    console.log = (line) => logs.push(String(line));
    console.warn = (line) => warnings.push(String(line));
    try {
      await esbuild.build({
        absWorkingDir: root,
        entryPoints: ['src/main.js'],
        outdir: 'dist',
        logLevel: 'silent',
        plugins: [
          ihEARP({
            htmlFiles: ['src/index.html', 'src/en/index.html'],
            assetPaths: ['assets'],
            verbose: true
          })
        ]
      });
    } finally {
      console.log = log;
      console.warn = warn;
    }

    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'a.css',
      'a.css.map',
      'b.css',
      'en/index.html',
      'index.html',
      'main.js'
    ]);
    assert.equal(
      logs.filter((l) => l.includes('no map file') && l.includes('b.css.map'))
        .length,
      1
    );
    assert.equal(
      warnings.filter(
        (w) => w.includes('referenced file') && w.includes('missing.png')
      ).length,
      1
    );
  });

  it('does not warn "not found" for esbuild-generated entry outputs', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<script src="main.js"></script>'
    });

    const warnings = [];
    const { log, warn } = console;
    console.log = () => {};
    console.warn = (line) => warnings.push(String(line));
    try {
      await esbuild.build({
        absWorkingDir: root,
        entryPoints: ['src/main.js'],
        outdir: 'dist',
        logLevel: 'silent',
        plugins: [
          ihEARP({
            htmlFiles: ['src/index.html'],
            verbose: true
          })
        ]
      });
    } finally {
      console.log = log;
      console.warn = warn;
    }

    assert.equal(warnings.length, 0);
  });

  it(
    'warns and continues when a referenced asset cannot be read',
    { skip: process.platform === 'win32' },
    async () => {
      const root = makeTempDir(tempDirs);
      write(root, {
        'src/main.js': 'console.log(1);',
        'src/index.html': '<img src="secret.png"><img src="ok.png">',
        'assets/secret.png': 'x',
        'assets/ok.png': 'ok'
      });
      const secretPath = path.join(root, 'assets/secret.png');
      fs.chmodSync(secretPath, 0o000);

      const warnings = [];
      const { warn } = console;
      console.warn = (line) => warnings.push(String(line));
      try {
        await esbuild.build({
          absWorkingDir: root,
          entryPoints: ['src/main.js'],
          outdir: 'dist',
          logLevel: 'silent',
          plugins: [
            ihEARP({
              htmlFiles: ['src/index.html'],
              assetPaths: ['assets'],
              verbose: false
            })
          ]
        });
      } finally {
        console.warn = warn;
        fs.chmodSync(secretPath, 0o644);
      }

      assert.deepEqual(listFiles(path.join(root, 'dist')), [
        'index.html',
        'main.js',
        'ok.png'
      ]);
      assert.ok(warnings.some((w) => w.includes('failed to copy')));
    }
  );

  it(
    'handles literal "?" in filenames on POSIX',
    { skip: process.platform === 'win32' },
    async () => {
      const root = makeTempDir(tempDirs);
      write(root, {
        'src/main.js': 'console.log(1);',
        'src/index.html': '<img src="a.png?v=1">',
        'assets/a.png': 'a'
      });

      await esbuild.build({
        absWorkingDir: root,
        entryPoints: ['src/main.js'],
        outdir: 'dist',
        logLevel: 'silent',
        plugins: [
          ihEARP({
            htmlFiles: ['src/index.html'],
            assetPaths: ['assets'],
            verbose: false
          })
        ]
      });

      assert.deepEqual(listFiles(path.join(root, 'dist')), [
        'a.png',
        'index.html',
        'main.js'
      ]);
    }
  );
});

describe('esbuild modes: write: false, outfile, multiple entryPoints', () => {
  it('supports write: false by appending to result.outputFiles without writing to disk', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log("hi");',
      'src/index.html': '<script src="main.js"></script><img src="a.png">',
      'assets/a.png': 'PNGDATA',
      'assets/main.js': 'stale'
    });

    const result = await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      write: false,
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    assert.equal(fs.existsSync(path.join(root, 'dist')), false);
    const outMap = new Map(
      result.outputFiles.map((f) => [
        path
          .relative(path.join(root, 'dist'), f.path)
          .split(path.sep)
          .join('/'),
        f.text
      ])
    );
    assert.deepEqual(Array.from(outMap.keys()).sort(), [
      'a.png',
      'index.html',
      'main.js'
    ]);
    assert.equal(outMap.get('a.png'), 'PNGDATA');
    assert.ok(outMap.get('main.js').includes('hi'));
  });

  it('supports outfile by placing HTML and assets in path.dirname(outfile)', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log("bundle");',
      'src/index.html': '<script src="bundle.js"></script><img src="a.png">',
      'assets/a.png': 'a',
      'assets/bundle.js': 'stale'
    });

    await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outfile: 'dist/bundle.js',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'a.png',
      'bundle.js',
      'index.html'
    ]);
    assert.ok(
      fs
        .readFileSync(path.join(root, 'dist/bundle.js'), 'utf8')
        .includes('bundle')
    );
  });

  it('supports multiple entry points without duplicate scans or overwriting outputs', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/a.js': 'console.log("a");',
      'src/b.js': 'console.log("b");',
      'src/index.html':
        '<script src="a.js"></script><script src="b.js"></script><img src="logo.png">',
      'assets/logo.png': 'logo'
    });

    await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/a.js', 'src/b.js'],
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'a.js',
      'b.js',
      'index.html',
      'logo.png'
    ]);
  });

  it('produces no warnings with logLevel warning and does not pollute metafile', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log("ok");',
      'src/index.html': '<img src="a.png">',
      'assets/a.png': 'a'
    });

    const result = await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      bundle: true,
      logLevel: 'warning',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    assert.equal(result.warnings.length, 0);
    const metaOutputs = Object.keys(result.metafile.outputs);
    assert.equal(
      metaOutputs.some((k) => k.includes('ih-earp')),
      false
    );
    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'a.png',
      'index.html',
      'main.js'
    ]);
  });

  it('preserves user inject list alongside virtual watch module', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/polyfill.js': 'globalThis.__POLYFILL__ = true;',
      'src/main.js': 'console.log(globalThis.__POLYFILL__);',
      'src/index.html': '<img src="a.png">',
      'assets/a.png': 'a'
    });

    await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      bundle: true,
      inject: ['src/polyfill.js'],
      logLevel: 'warning',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    const mainOut = fs.readFileSync(path.join(root, 'dist/main.js'), 'utf8');
    assert.ok(mainOut.includes('__POLYFILL__'));
    assert.deepEqual(listFiles(path.join(root, 'dist')), [
      'a.png',
      'index.html',
      'main.js'
    ]);
  });

  it('works with CSS-only entry point and with minified iife/cjs formats', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/style.css': 'body { color: red; }',
      'src/main.js': 'console.log(1);',
      'src/index.html':
        '<link rel="stylesheet" href="style.css"><img src="a.png">',
      'assets/a.png': 'a'
    });

    await esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/style.css'],
      outdir: 'dist-css',
      bundle: true,
      minify: true,
      logLevel: 'warning',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });
    assert.deepEqual(listFiles(path.join(root, 'dist-css')), [
      'a.png',
      'index.html',
      'style.css'
    ]);

    for (const format of ['iife', 'cjs']) {
      await esbuild.build({
        absWorkingDir: root,
        entryPoints: ['src/main.js'],
        outdir: `dist-${format}`,
        bundle: true,
        minify: true,
        format,
        logLevel: 'warning',
        plugins: [
          ihEARP({
            htmlFiles: ['src/index.html'],
            assetPaths: ['assets'],
            verbose: false
          })
        ]
      });
      assert.deepEqual(listFiles(path.join(root, `dist-${format}`)), [
        'a.png',
        'index.html',
        'main.js',
        'style.css'
      ]);
    }
  });

  it('produces byte-identical esbuild outputs with and without ihEARP (dynamic import, splitting, sourcemap, inject)', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/polyfill.js': 'export const poly = 1;',
      'src/lazy.js': 'export const lazyValue = 42;',
      'src/shared.js': 'export const sharedValue = "ok";',
      'src/main.js':
        'import { sharedValue } from "./shared.js";\nexport async function run() { const m = await import("./lazy.js"); return sharedValue + m.lazyValue; }\n',
      'src/index.html': '<img src="a.png">',
      'assets/a.png': 'a'
    });

    const baseOpts = {
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      bundle: true,
      splitting: true,
      format: 'esm',
      sourcemap: true,
      inject: ['src/polyfill.js'],
      logLevel: 'warning'
    };

    await esbuild.build({ ...baseOpts, outdir: 'dist-plain' });
    await esbuild.build({
      ...baseOpts,
      outdir: 'dist-earp',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['assets'],
          verbose: false
        })
      ]
    });

    const plainFiles = listFiles(path.join(root, 'dist-plain'));
    const earpFiles = listFiles(path.join(root, 'dist-earp')).filter(
      (name) => name !== 'index.html' && name !== 'a.png'
    );
    assert.deepEqual(earpFiles, plainFiles);

    for (const file of plainFiles) {
      const plainBuf = fs.readFileSync(path.join(root, 'dist-plain', file));
      const earpBuf = fs.readFileSync(path.join(root, 'dist-earp', file));
      assert.ok(
        plainBuf.equals(earpBuf),
        `Expected byte-identical output for ${file}`
      );
    }
  });

  it('succeeds alongside make-all-packages-external plugin in both plugin orders', async () => {
    const makeAllPackagesExternal = {
      name: 'make-all-packages-external',
      setup(build) {
        const filter = /^[^./]|^\.[^./]|^\.\.[^/]/;
        build.onResolve({ filter }, (args) => ({
          path: args.path,
          external: true
        }));
      }
    };

    for (const order of ['earp-first', 'external-first']) {
      const root = makeTempDir(tempDirs);
      write(root, {
        'src/main.js': 'import pkg from "some-external-pkg"; console.log(pkg);',
        'src/index.html': '<img src="a.png">',
        'assets/a.png': 'a'
      });

      const earp = ihEARP({
        htmlFiles: ['src/index.html'],
        assetPaths: ['assets'],
        verbose: false
      });
      const plugins =
        order === 'earp-first'
          ? [earp, makeAllPackagesExternal]
          : [makeAllPackagesExternal, earp];

      const result = await esbuild.build({
        absWorkingDir: root,
        entryPoints: ['src/main.js'],
        outdir: 'dist',
        bundle: true,
        logLevel: 'warning',
        plugins
      });

      assert.equal(result.warnings.length, 0);
      assert.deepEqual(listFiles(path.join(root, 'dist')), [
        'a.png',
        'index.html',
        'main.js'
      ]);
      assert.ok(
        fs
          .readFileSync(path.join(root, 'dist/main.js'), 'utf8')
          .includes('some-external-pkg')
      );
    }
  });
});

describe('package entry points (CJS and ESM)', () => {
  it('supports CommonJS default and named export', () => {
    const cjs = require('../lib/ih-earp.js');
    assert.equal(typeof cjs, 'function');
    assert.equal(cjs.ihEARP, cjs);
  });

  it('supports ESM default and named export', async () => {
    const esm = await import(
      pathToFileURL(path.resolve(__dirname, '../lib/ih-earp.mjs')).href
    );
    assert.equal(typeof esm.default, 'function');
    assert.equal(esm.ihEARP, esm.default);
  });
});
