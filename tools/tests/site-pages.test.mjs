import assert from 'node:assert/strict';
import { test } from 'node:test';
import { body, page } from '../site-pages.mjs';

test('each kind of Markdown that the plugin pages use becomes HTML', () => {
  const { html, sections } = body(
    '# A <b>\n\nOne `a < b`\nand [two](guide.md#x).\n\n## Part 1\n\n- a\n  b\n- **c**\n\n1. d\n\n| H |\n|---|\n| `e` |\n\n<!-- example: x -->\n```blood\nlet a = "<"\n```'.replace(' <b>', ''),
  );
  assert.equal(
    html,
    '<h1>A</h1>\n<p>One <code>a &lt; b</code> and <a href="guide.html#x">two</a>.</p>\n<h2 id="part-1">Part 1</h2>\n' +
      '<ul>\n<li>a b</li>\n<li><strong>c</strong></li>\n</ul>\n<ol>\n<li>d</li>\n</ol>\n' +
      '<table>\n<thead><tr><th scope="col">H</th></tr></thead>\n<tbody>\n<tr><td><code>e</code></td></tr>\n</tbody>\n</table>\n' +
      '<pre><code>let a = "&lt;"</code></pre>',
  );
  assert.deepEqual(sections, [{ id: 'part-1', title: 'Part 1' }]);
});

test('indented code is code, and a second heading with the same words gets a name of its own, as on GitHub', () => {
  const { html } = body('## Secret\n\nText:\n\n    @a("b")\n    c\n\n### Secret\n');
  assert.equal(html, '<h2 id="secret">Secret</h2>\n<p>Text:</p>\n<pre><code>@a("b")\nc</code></pre>\n<h3 id="secret-1">Secret</h3>');
});

test('Markdown that is not known, and a link that leads nowhere, are refused', () => {
  for (const text of ['#### Four', '> quote', '- a\n\n    - b', '```\nx\n```', '```sh\nx', 'a <b>c</b>', '| a |\n| b |', '[a](other.md)', '[a](javascript:x)', 'a ` b']) {
    assert.throws(() => body(text), undefined, text);
  }
});

test('a page says what it is made from', () => {
  assert.match(page({ name: 'guide', about: 'x' }, '# T\n\ntext\n'), /docs\/plugins\/guide\.md/);
});
