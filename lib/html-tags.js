// A minimal HTML reader: it reports the start tags and their attributes. It reads
// the document from left to right, so broken markup cannot slow it down.

// The named character references of the HTML standard, generated from
// https://html.spec.whatwg.org/entities.json (grouped by decoded value).
const ENTITIES = Object.create(null);
for (const [value, names] of Object.entries(require('./entities.json'))) {
  for (const name of names.split(' ')) {
    ENTITIES[name] = value;
  }
}

// Sticky patterns: each of them is matched at the current position only.
const TAG_NAME = /<([a-z][^\s/>]*)/iy;
const ATTRIBUTE =
  /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/y;

// The content of these elements is text, not markup. Not so inside SVG and
// MathML, where they are ordinary elements.
const RAW_TEXT = ['script', 'style', 'textarea', 'title'];
const FOREIGN = ['svg', 'math'];
const FOREIGN_END = /<\/(?:svg|math)[\s/>]/iy;
// The end of a tag, with the "/" of a self closing one.
const SELF_CLOSING = /\s*\/>/y;
const COMMENT_END = /--!?>/g;

function decodeEntities(value) {
  return value.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi,
    (entity, hex, decimal, name) => {
      if (name) {
        // Entity names are case sensitive: &Eacute; differs from &eacute;.
        return ENTITIES[name] ?? entity;
      }
      const code = parseInt(hex ?? decimal, hex ? 16 : 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
  );
}

// Returns the position after the comment starting at `start`.
function skipComment(html, start) {
  // "<!-->" and "<!--->" are complete comments.
  for (const empty of ['<!-->', '<!--->']) {
    if (html.startsWith(empty, start)) {
      return start + empty.length;
    }
  }
  COMMENT_END.lastIndex = start + 4;
  return COMMENT_END.exec(html) ? COMMENT_END.lastIndex : html.length;
}

// Returns the position after the comment or the tag starting at `start`.
// `state.foreign` is the number of open SVG and MathML elements.
function readMarkup(html, start, state, onTag) {
  if (html.startsWith('<!--', start)) {
    return skipComment(html, start);
  }

  TAG_NAME.lastIndex = start;
  const opening = TAG_NAME.exec(html);
  if (opening === null) {
    FOREIGN_END.lastIndex = start;
    if (state.foreign > 0 && FOREIGN_END.test(html)) {
      state.foreign--;
    }
    return start + 1;
  }

  const tag = opening[1].toLowerCase();
  const attributes = {};
  let position = TAG_NAME.lastIndex;
  let match;
  ATTRIBUTE.lastIndex = position;
  while ((match = ATTRIBUTE.exec(html)) !== null) {
    const [, name, doubleQuoted, singleQuoted, unquoted] = match;
    // The first occurrence of an attribute counts.
    attributes[name.toLowerCase()] ??= decodeEntities(
      doubleQuoted ?? singleQuoted ?? unquoted ?? ''
    );
    position = ATTRIBUTE.lastIndex;
  }
  onTag(tag, attributes);

  if (FOREIGN.includes(tag)) {
    SELF_CLOSING.lastIndex = position;
    if (!SELF_CLOSING.test(html)) {
      state.foreign++;
    }
  }
  if (state.foreign > 0 || !RAW_TEXT.includes(tag)) {
    return position;
  }
  const closing = new RegExp(`</${tag}[\\s/>]`, 'gi');
  closing.lastIndex = position;
  return closing.exec(html)?.index ?? html.length;
}

function forEachTag(html, onTag) {
  const state = { foreign: 0 };
  let position = html.indexOf('<');
  while (position !== -1) {
    position = html.indexOf('<', readMarkup(html, position, state, onTag));
  }
}

module.exports = { forEachTag, decodeEntities };
