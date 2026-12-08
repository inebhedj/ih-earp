const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { forEachTag, decodeEntities } = require('../lib/html-tags.js');

function read(html) {
  const tags = [];
  forEachTag(html, (tag, attributes) => tags.push([tag, attributes]));
  return tags;
}

const img = (src, rest = {}) => ['img', { ...rest, src }];

describe('forEachTag', () => {
  const cases = {
    '">" in a quoted value': ['<img src="a>b.png">', [img('a>b.png')]],
    'a quote in an unquoted value': [
      "<img alt=it's src=a.png>",
      [img('a.png', { alt: "it's" })]
    ],
    'self closing tag': ['<img src=a.png />', [img('a.png')]],
    'unquoted value ending with "/"': [
      '<a href=/x/>t</a>',
      [['a', { href: '/x/' }]]
    ],
    'line breaks and spaces': ['<IMG\n SRC = "a.png"\n>', [img('a.png')]],
    'a comment': ['<!-- <img src=c.png> --><img src=a.png>', [img('a.png')]],
    'an unclosed comment': ['<!-- <img src=c.png>', []],
    'markup inside a script': [
      '<script>x = "<img src=c.png>"</script><img src=a.png>',
      [['script', {}], img('a.png')]
    ],
    'a "<" in text and a doctype': [
      '<!DOCTYPE html>1 < 2<img src=a.png>',
      [img('a.png')]
    ],
    'the empty comment "<!-->"': ['<!--><img src=a.png>-->', [img('a.png')]],
    'the empty comment "<!--->"': ['<!---><img src=a.png>', [img('a.png')]],
    'a comment closed by "--!>"': [
      '<!-- x --!><img src=a.png>',
      [img('a.png')]
    ],
    'a self closing <title/> in SVG': [
      '<svg><title/></svg><img src=a.png>',
      [['svg', {}], ['title', {}], img('a.png')]
    ],
    'a self closing <script/> in MathML': [
      '<math><script/></math><img src=a.png>',
      [['math', {}], ['script', {}], img('a.png')]
    ],
    'raw text again after the SVG has ended': [
      '<svg/><svg></svg><title><img src=c.png></title>',
      [
        ['svg', {}],
        ['svg', {}],
        ['title', {}]
      ]
    ],
    'a "/" in an HTML <title/>, which does not close it': [
      '<title/><img src=c.png></title><img src=a.png>',
      [['title', {}], img('a.png')]
    ],
    entities: ['<img src="a&amp;b&#35;&#x41;.png">', [img('a&b#A.png')]],
    'a repeated attribute': ['<img src="a.png" src="b.png">', [img('a.png')]]
  };

  for (const [title, [html, expected]] of Object.entries(cases)) {
    it(`handles ${title}`, () => {
      assert.deepEqual(read(html), expected);
    });
  }

  it('stays fast on broken markup', { timeout: 5000 }, () => {
    const inputs = [
      `<a ${'x="y" '.repeat(100000)}`,
      `<a ${'="'.repeat(100000)}`,
      `<a x${' '.repeat(100000)}`,
      `<a ${'/'.repeat(100000)}`,
      '<a x="'.repeat(20000),
      '<'.repeat(100000),
      '<script>'.repeat(20000)
    ];
    const started = Date.now();
    inputs.forEach(read);
    assert.ok(Date.now() - started < 3000);
  });
});

describe('reference search on broken markup', () => {
  const internal = require('../lib/internal.js');
  const meta = '<meta property="og:image" content="a.png">';

  it('stays fast', () => {
    const inputs = [
      `<meta ${' '.repeat(100000)}`,
      '<meta '.repeat(20000),
      'content="a" '.repeat(20000),
      `<a ${'x="y" '.repeat(50000)}`,
      `<a ${'"'.repeat(100000)}`
    ];
    const started = Date.now();
    inputs.forEach((html) => internal.findReferences(html));
    assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
  });

  it('still finds an image meta in a comment and in a script', () => {
    for (const html of [
      `<!-- ${meta} -->`,
      `<script>x = '${meta}';</script>`,
      '<!-- <meta content="a.png" name="twitter:image"> -->',
      '<!-- <span content="a.png" property="og:image"> -->'
    ]) {
      assert.deepEqual(
        internal.findReferences(html).references,
        ['a.png'],
        html
      );
    }
  });
});

describe('decodeEntities', () => {
  it('decodes all 2125 named HTML character references identically', () => {
    const grouped = require('../lib/entities.json');
    const names = Object.values(grouped)
      .flatMap((list) => list.split(' '))
      .sort((a, b) => (a < b ? -1 : 1));
    assert.equal(names.length, 2125);

    const decodedEntries = names.map((name) => [
      name,
      decodeEntities(`&${name};`)
    ]);
    const digest = crypto
      .createHash('sha256')
      .update(JSON.stringify(decodedEntries))
      .digest('hex');
    assert.equal(
      digest,
      '083dc02ec806d6d630ad69cdcd3ebf4b3f04509f8ad00ad8772f8905d285beb4'
    );
  });
});
