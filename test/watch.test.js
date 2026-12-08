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

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, timeoutMs = 5000, intervalMs = 30) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) {
      return true;
    }
    await wait(intervalMs);
  }
  return false;
}

describe('watch mode', () => {
  it('updates output when a referenced asset changes and only copies changed files', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="a.txt"><img src="b.txt">',
      'src/assets/a.txt': 'one',
      'src/assets/b.txt': 'stay'
    });

    const copiedLogs = [];
    const { log } = console;
    console.log = (line) => copiedLogs.push(String(line));

    let builds = 0;
    const ctx = await esbuild.context({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['src/assets'],
          verbose: true
        }),
        {
          name: 'counter',
          setup(build) {
            build.onEnd(() => {
              builds++;
            });
          }
        }
      ]
    });

    try {
      await ctx.watch();
      assert.ok(await waitFor(() => builds >= 1));
      assert.equal(
        fs.readFileSync(path.join(root, 'dist/a.txt'), 'utf8'),
        'one'
      );

      copiedLogs.length = 0;
      const prevBuilds = builds;
      write(root, { 'src/assets/a.txt': 'two' });

      assert.ok(
        await waitFor(
          () =>
            builds > prevBuilds &&
            fs.readFileSync(path.join(root, 'dist/a.txt'), 'utf8') === 'two'
        )
      );

      const okLines = copiedLogs.filter((l) => l.includes('[OK] copied file:'));
      assert.equal(okLines.length, 1);
      assert.ok(okLines[0].includes('a.txt'));
    } finally {
      console.log = log;
      await ctx.dispose();
    }
  });

  it('copies a missing referenced file when it is created later in a new directory', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="late.txt">'
    });

    let builds = 0;
    const ctx = await esbuild.context({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['src/assets'],
          verbose: false
        }),
        {
          name: 'counter',
          setup(build) {
            build.onEnd(() => {
              builds++;
            });
          }
        }
      ]
    });

    try {
      await ctx.watch();
      assert.ok(await waitFor(() => builds >= 1));
      assert.equal(fs.existsSync(path.join(root, 'dist/late.txt')), false);

      write(root, { 'src/assets/late.txt': 'appeared' });
      assert.ok(
        await waitFor(() => fs.existsSync(path.join(root, 'dist/late.txt')))
      );
      assert.equal(
        fs.readFileSync(path.join(root, 'dist/late.txt'), 'utf8'),
        'appeared'
      );
    } finally {
      await ctx.dispose();
    }
  });

  it('copies a newly added reference when the HTML file is edited', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="a.txt">',
      'src/assets/a.txt': 'a',
      'src/assets/b.txt': 'b'
    });

    let builds = 0;
    const ctx = await esbuild.context({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['src/assets'],
          verbose: false
        }),
        {
          name: 'counter',
          setup(build) {
            build.onEnd(() => {
              builds++;
            });
          }
        }
      ]
    });

    try {
      await ctx.watch();
      assert.ok(await waitFor(() => builds >= 1));
      assert.equal(fs.existsSync(path.join(root, 'dist/b.txt')), false);

      write(root, {
        'src/index.html': '<img src="a.txt"><img src="b.txt">'
      });
      assert.ok(
        await waitFor(() => fs.existsSync(path.join(root, 'dist/b.txt')))
      );
      assert.equal(fs.readFileSync(path.join(root, 'dist/b.txt'), 'utf8'), 'b');
    } finally {
      await ctx.dispose();
    }
  });

  it('rebuilds cleanly when a referenced asset is deleted', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="gone.txt">',
      'src/assets/gone.txt': 'here'
    });

    let builds = 0;
    let lastErrors = [];
    const ctx = await esbuild.context({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['src/assets'],
          verbose: false
        }),
        {
          name: 'tracker',
          setup(build) {
            build.onEnd((result) => {
              builds++;
              lastErrors = result.errors;
            });
          }
        }
      ]
    });

    try {
      await ctx.watch();
      assert.ok(await waitFor(() => builds >= 1));
      const prevBuilds = builds;

      fs.unlinkSync(path.join(root, 'src/assets/gone.txt'));
      assert.ok(await waitFor(() => builds > prevBuilds));
      assert.equal(lastErrors.length, 0);
    } finally {
      await ctx.dispose();
    }
  });

  it('reports a build error when a watched HTML file is deleted', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<p>hello</p>'
    });

    let builds = 0;
    let lastErrors = [];
    const ctx = await esbuild.context({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          verbose: false
        }),
        {
          name: 'tracker',
          setup(build) {
            build.onEnd((result) => {
              builds++;
              lastErrors = result.errors;
            });
          }
        }
      ]
    });

    try {
      await ctx.watch();
      assert.ok(await waitFor(() => builds >= 1));
      assert.equal(lastErrors.length, 0);

      const prevBuilds = builds;
      fs.unlinkSync(path.join(root, 'src/index.html'));
      assert.ok(await waitFor(() => builds > prevBuilds));
      assert.ok(lastErrors.length > 0);
    } finally {
      await ctx.dispose();
    }
  });

  it('watches assets even when an earlier plugin resolves the entry point', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log(1);',
      'src/index.html': '<img src="a.txt">',
      'src/assets/a.txt': 'v1'
    });

    let builds = 0;
    const ctx = await esbuild.context({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      bundle: true,
      logLevel: 'warning',
      plugins: [
        {
          name: 'early-resolver',
          setup(build) {
            build.onResolve({ filter: /main\.js$/ }, () => ({
              path: path.join(root, 'src/main.js')
            }));
          }
        },
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['src/assets'],
          verbose: false
        }),
        {
          name: 'counter',
          setup(build) {
            build.onEnd(() => {
              builds++;
            });
          }
        }
      ]
    });

    try {
      await ctx.watch();
      assert.ok(await waitFor(() => builds >= 1));
      assert.equal(
        fs.readFileSync(path.join(root, 'dist/a.txt'), 'utf8'),
        'v1'
      );

      const prevBuilds = builds;
      write(root, { 'src/assets/a.txt': 'v2' });
      assert.ok(
        await waitFor(
          () =>
            builds > prevBuilds &&
            fs.readFileSync(path.join(root, 'dist/a.txt'), 'utf8') === 'v2'
        )
      );
    } finally {
      await ctx.dispose();
    }
  });
});

describe('serve mode', () => {
  it('serves copied HTML and assets via esbuild serve', async () => {
    const root = makeTempDir(tempDirs);
    write(root, {
      'src/main.js': 'console.log("serve");',
      'src/index.html': '<h1>Hello</h1><img src="logo.txt">',
      'src/assets/logo.txt': 'LOGO1'
    });

    const ctx = await esbuild.context({
      absWorkingDir: root,
      entryPoints: ['src/main.js'],
      outdir: 'dist',
      logLevel: 'silent',
      plugins: [
        ihEARP({
          htmlFiles: ['src/index.html'],
          assetPaths: ['src/assets'],
          verbose: false
        })
      ]
    });

    try {
      await ctx.watch();
      const server = await ctx.serve({
        host: '127.0.0.1',
        servedir: path.join(root, 'dist')
      });
      const baseUrl = `http://127.0.0.1:${server.port}`;

      assert.ok(
        await waitFor(() => fs.existsSync(path.join(root, 'dist/index.html')))
      );

      const htmlRes = await fetch(`${baseUrl}/index.html`);
      assert.equal(htmlRes.status, 200);
      assert.equal(await htmlRes.text(), '<h1>Hello</h1><img src="logo.txt">');

      const assetRes = await fetch(`${baseUrl}/logo.txt`);
      assert.equal(assetRes.status, 200);
      assert.equal(await assetRes.text(), 'LOGO1');

      const jsRes = await fetch(`${baseUrl}/main.js`);
      assert.equal(jsRes.status, 200);
      assert.ok((await jsRes.text()).includes('serve'));

      write(root, { 'src/assets/logo.txt': 'LOGO2' });
      assert.ok(
        await waitFor(
          () =>
            fs.readFileSync(path.join(root, 'dist/logo.txt'), 'utf8') ===
            'LOGO2'
        )
      );
      const assetRes2 = await fetch(`${baseUrl}/logo.txt`);
      assert.equal(assetRes2.status, 200);
      assert.equal(await assetRes2.text(), 'LOGO2');
    } finally {
      await ctx.dispose();
    }
  });
});
