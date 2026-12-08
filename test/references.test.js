const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { makeTempDir, cleanupTempDirs } = require('../test-helpers/temp.js');
const ihEARP = require('../lib/ih-earp.js');
const internal = require('../lib/internal.js');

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

async function build({
  pages,
  files = {},
  options = {},
  publicPath,
  outdir = 'dist'
}) {
  const root = makeTempDir(tempDirs);
  write(root, { 'src/main.js': 'console.log("ok");', ...files });

  const pagePaths = [];
  for (const [name, content] of Object.entries(pages)) {
    const htmlPath = path.join(root, name);
    fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
    fs.writeFileSync(htmlPath, content);
    pagePaths.push(name);
  }

  await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['src/main.js'],
    outdir,
    publicPath,
    logLevel: 'silent',
    plugins: [
      ihEARP({
        htmlFiles: pagePaths,
        assetPaths: ['assets'],
        verbose: false,
        ...options
      })
    ]
  });

  const outAbs = path.resolve(root, outdir);
  return {
    root,
    outDir: outAbs,
    allFiles: listFiles(outAbs),
    copied: listFiles(outAbs).filter((name) => name !== 'main.js')
  };
}

function assets(...names) {
  return Object.fromEntries(names.map((name) => [`assets/${name}`, name]));
}

describe('reference detection', () => {
  const cases = {
    'double quoted attributes': '<img src="a.png">',
    'single quoted attributes': "<img src='a.png'>",
    'unquoted attributes (minified HTML)': '<img src=a.png>',
    'poster attribute': '<video poster="a.png"></video>',
    'data-src attribute': '<img data-src="a.png">',
    'og:image meta': '<meta property="og:image" content="a.png">',
    'twitter:image meta, content first':
      '<meta content=a.png name=twitter:image>',
    'query string': '<img src="a.png?v=1">',
    fragment: '<svg><use href="a.png#icon"/></svg>',
    'root relative path': '<img src="/a.png">'
  };

  for (const [title, html] of Object.entries(cases)) {
    it(`copies the file referenced with ${title}`, async () => {
      const { copied } = await build({
        pages: { 'src/index.html': html },
        files: assets('a.png')
      });
      assert.deepEqual(copied, ['a.png', 'index.html']);
    });
  }

  const embedded = {
    'an HTML comment': '<!-- <img src="a.png"> -->',
    'an inline script': '<script>image.src = "a.png";</script>',
    'an attribute value': '<div data-html=\'<img src="a.png">\'></div>'
  };

  for (const [title, html] of Object.entries(embedded)) {
    it(`copies the file referenced inside ${title}`, async () => {
      const { copied } = await build({
        pages: { 'src/index.html': html },
        files: assets('a.png')
      });
      assert.deepEqual(copied, ['a.png', 'index.html']);
    });
  }

  it('copies all candidates from srcset, including commas in URLs', async () => {
    const { copied } = await build({
      pages: {
        'src/index.html':
          '<img srcset="a.png 1x, b.png 2x, /img/w=400,f=auto/c.png 3x">'
      },
      files: {
        ...assets('a.png', 'b.png'),
        'assets/img/w=400,f=auto/c.png': 'c'
      }
    });
    assert.deepEqual(copied, [
      'a.png',
      'b.png',
      'img/w=400,f=auto/c.png',
      'index.html'
    ]);
  });

  it('decodes percent-encoded URLs, ignoring encoded slashes', async () => {
    const { copied } = await build({
      pages: { 'src/index.html': '<img src="hello%20world.png">' },
      files: assets('hello world.png')
    });
    assert.deepEqual(copied, ['hello world.png', 'index.html']);
  });

  it('keeps literal %20 when the file on disk has %20 in its name', async () => {
    const { copied } = await build({
      pages: { 'src/index.html': '<img src="hello%20world.png">' },
      files: assets('hello%20world.png')
    });
    assert.deepEqual(copied, ['hello%20world.png', 'index.html']);
  });

  it('ignores external URLs, data URIs, and references without extension', async () => {
    const { copied } = await build({
      pages: {
        'src/index.html':
          '<img src="https://example.com/a.png"><img src="data:image/png;base64,AA=="><a href="about">about</a>'
      },
      files: assets('a.png')
    });
    assert.deepEqual(copied, ['index.html']);
  });
});

describe('base href and publicPath', () => {
  it('follows a relative <base href>', async () => {
    const { copied } = await build({
      pages: {
        'src/index.html': '<base href="sub/"><img src="logo.png">'
      },
      files: { 'assets/sub/logo.png': 'logo' }
    });
    assert.deepEqual(copied, ['index.html', 'sub/logo.png']);
  });

  it('resolves references below esbuild publicPath', async () => {
    const { copied } = await build({
      pages: {
        'src/index.html': '<img src="/app/img/logo.png">'
      },
      files: { 'assets/img/logo.png': 'logo' },
      publicPath: '/app/'
    });
    assert.deepEqual(copied, ['img/logo.png', 'index.html']);
  });

  it('resolves full-URL references below full-URL publicPath', async () => {
    const { copied } = await build({
      pages: {
        'src/index.html': '<img src="https://cdn.example.com/app/img/logo.png">'
      },
      files: { 'assets/img/logo.png': 'logo' },
      publicPath: 'https://cdn.example.com/app/'
    });
    assert.deepEqual(copied, ['img/logo.png', 'index.html']);
  });
});

describe('exclusions and sensitive files', () => {
  it('excludes HTML files listed in exceptHTML', async () => {
    const { copied } = await build({
      pages: {
        'src/index.html': '<img src="a.png">',
        'src/ignore.html': '<img src="b.png">'
      },
      files: assets('a.png', 'b.png'),
      options: { exceptHTML: ['ignore.html'] }
    });
    assert.deepEqual(copied, ['a.png', 'index.html']);
  });

  it('excludes assets listed in exceptAssets', async () => {
    const { copied } = await build({
      pages: {
        'src/index.html': '<img src="a.png"><img src="b.png">'
      },
      files: assets('a.png', 'b.png'),
      options: { exceptAssets: ['b.png'] }
    });
    assert.deepEqual(copied, ['a.png', 'index.html']);
  });

  for (const sensitive of ['.env', '.env.local', 'cert.pem', 'ca.crt']) {
    it(`blocks copying sensitive file ${sensitive}`, async () => {
      const warnings = [];
      const { warn } = console;
      console.warn = (line) => warnings.push(String(line));
      try {
        const { copied } = await build({
          pages: {
            'src/index.html': `<a href="${sensitive}">secret</a>`
          },
          files: { [`assets/${sensitive}`]: 'SECRET' }
        });
        assert.deepEqual(copied, ['index.html']);
      } finally {
        console.warn = warn;
      }
      if (sensitive !== '.env') {
        assert.ok(
          warnings.some((w) => w.includes('skipped sensitive file')),
          `Expected sensitive file warning for ${sensitive}`
        );
      }
    });
  }
});

describe('internal helpers', () => {
  it('parseOption normalizes strings, arrays, and defaults', () => {
    assert.deepEqual(internal.parseOption(' a '), ['a']);
    assert.deepEqual(internal.parseOption(['a', 'b']), ['a', 'b']);
    assert.deepEqual(internal.parseOption(undefined, ['x']), ['x']);
    assert.deepEqual(internal.parseOption('   ', ['x']), ['x']);
  });
});
