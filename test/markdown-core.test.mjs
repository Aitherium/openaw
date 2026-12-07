// node --test test/markdown-core.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import '../public/markdown-core.js';

const md = globalThis.OpenAWMarkdown;
const { render, renderInline, escapeHtml, sanitizeUrl } = md;

test('UMD classic browser <script> execution attaches window.OpenAWMarkdown without module syntax errors', () => {
  const code = fs.readFileSync(new URL('../public/markdown-core.js', import.meta.url), 'utf8');
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  assert.equal(typeof sandbox.window.OpenAWMarkdown, 'object');
  assert.equal(typeof sandbox.window.OpenAWMarkdown.render, 'function');
  assert.equal(typeof sandbox.window.OpenAWMarkdown.renderInline, 'function');
  assert.equal(sandbox.window.OpenAWMarkdown.render('# Hello'), '<h1 class="md-h1">Hello</h1>');
});

test('UMD API exposes render, renderInline, escapeHtml, sanitizeUrl on globalThis.OpenAWMarkdown', () => {
  assert.equal(typeof md, 'object');
  assert.equal(typeof render, 'function');
  assert.equal(typeof renderInline, 'function');
  assert.equal(typeof escapeHtml, 'function');
  assert.equal(typeof sanitizeUrl, 'function');
  assert.equal(render(''), '');
  assert.equal(render(null), '');
  assert.equal(render(undefined), '');
  assert.equal(renderInline(''), '');
});

test('fenced code blocks render copy header and escape HTML/Markdown inside', () => {
  const src = '```js\nconst s = "<script>alert(1)</script>";\n// **not bold**\n```';
  const out = render(src);
  assert.equal(
    out,
    '<div class="code"><div class="codeh"><span>js</span><button type="button" data-act="copycode">Copy</button></div><pre><code>const s = &quot;&lt;script&gt;alert(1)&lt;/script&gt;&quot;;\n// **not bold**</code></pre></div>'
  );

  // Default language when omitted
  const plain = render('```\nhello\n```');
  assert.match(plain, /<div class="codeh"><span>text<\/span><button type="button" data-act="copycode">Copy<\/button><\/div>/);
  assert.match(plain, /<pre><code>hello<\/code><\/pre>/);

  // Tilde fences work too
  const tilde = render('~~~bash\necho "hi"\n~~~');
  assert.match(tilde, /<span>bash<\/span>/);
  assert.match(tilde, /echo &quot;hi&quot;/);
});

test('headings # through ###### render with md-h1..md-h6 classes', () => {
  const src = [
    '# Heading 1',
    '## Heading 2',
    '### Heading 3',
    '#### Heading 4',
    '##### Heading 5',
    '###### Heading 6',
  ].join('\n');
  const out = render(src);
  assert.equal(
    out,
    '<h1 class="md-h1">Heading 1</h1>' +
      '<h2 class="md-h2">Heading 2</h2>' +
      '<h3 class="md-h3">Heading 3</h3>' +
      '<h4 class="md-h4">Heading 4</h4>' +
      '<h5 class="md-h5">Heading 5</h5>' +
      '<h6 class="md-h6">Heading 6</h6>'
  );

  // #123 without space is an issue ref, NOT a heading
  const refOut = render('#123 is fixed');
  assert.ok(!refOut.includes('<h1'));
  assert.ok(refOut.includes('data-n="123"'));
});

test('GFM tables render wrapped md-table with alignments and inline formatting', () => {
  const src = [
    '| Name | Count | Status |',
    '|:-----|------:|:------:|',
    '| **awdk** | `42` | [Live](https://openaw.org) |',
    '| `a | b` | 7 | ok |',
  ].join('\n');
  const out = render(src);
  assert.ok(out.startsWith('<div class="md-table-wrap"><table class="md-table">'));
  assert.ok(out.endsWith('</table></div>'));
  assert.ok(out.includes('<th class="md-align-left">Name</th>'));
  assert.ok(out.includes('<th class="md-align-right">Count</th>'));
  assert.ok(out.includes('<th class="md-align-center">Status</th>'));
  assert.ok(out.includes('<td><strong>awdk</strong></td>') || out.includes('<td class="md-align-left"><strong>awdk</strong></td>'));
  assert.ok(out.includes('<code class="ic">42</code>'));
  assert.ok(out.includes('<code class="ic">a | b</code>'));
  assert.ok(out.includes('<a href="https://openaw.org" target="_blank" rel="noopener noreferrer">Live</a>'));
});

test('unordered and ordered lists handle multi-line items, nested lists, and task items', () => {
  const ulSrc = [
    '- First item',
    '  continued line',
    '* Second item',
    '+ Third item',
  ].join('\n');
  const ulOut = render(ulSrc);
  assert.equal(
    ulOut,
    '<ul><li>First item<br>continued line</li><li>Second item</li><li>Third item</li></ul>'
  );

  const olSrc = ['1. Alpha', '2. Beta', '   more beta', '3. Gamma'].join('\n');
  const olOut = render(olSrc);
  assert.equal(
    olOut,
    '<ol><li>Alpha</li><li>Beta<br>more beta</li><li>Gamma</li></ol>'
  );

  // Nested list
  const nested = ['- Parent', '  - Child A', '  - Child B', '- Sibling'].join('\n');
  const nestedOut = render(nested);
  assert.equal(
    nestedOut,
    '<ul><li>Parent<ul><li>Child A</li><li>Child B</li></ul></li><li>Sibling</li></ul>'
  );

  // Task list
  const tasks = ['- [x] Ship renderer', '- [ ] Celebrate'].join('\n');
  const tasksOut = render(tasks);
  assert.ok(tasksOut.includes('md-task-done'));
  assert.ok(tasksOut.includes('Ship renderer'));
  assert.ok(tasksOut.includes('Celebrate'));
});

test('blockquotes, horizontal rules, and paragraphs with single newline <br>', () => {
  const src = [
    'Line one',
    'Line two',
    '',
    '> Quoted **text**',
    '> - Nested item',
    '',
    '---',
    '',
    '***',
  ].join('\n');
  const out = render(src);
  assert.equal(
    out,
    '<p>Line one<br>Line two</p>' +
      '<blockquote><p>Quoted <strong>text</strong></p><ul><li>Nested item</li></ul></blockquote>' +
      '<hr><hr>'
  );
});

test('inline code escapes contents and prevents inner markdown/URL parsing', () => {
  const out = renderInline('Run `**bold** _italic_ https://example.com <script>x</script> #123` now.');
  assert.equal(
    out,
    'Run <code class="ic">**bold** _italic_ https://example.com &lt;script&gt;x&lt;/script&gt; #123</code> now.'
  );

  // Multi-backtick inline code containing single backtick
  const multi = renderInline('Use `` `code` `` here');
  assert.equal(multi, 'Use <code class="ic">`code`</code> here');
});

test('bold, italic, and strikethrough respect word boundaries and do not break snake_case', () => {
  assert.equal(renderInline('**bold** and __also bold__'), '<strong>bold</strong> and <strong>also bold</strong>');
  assert.equal(renderInline('*italic* and _also italic_'), '<em>italic</em> and <em>also italic</em>');
  assert.equal(renderInline('***bold italic***'), '<strong><em>bold italic</em></strong>');
  assert.equal(renderInline('~~struck~~'), '<del>struck</del>');

  // Word-boundary safety for snake_case and multiplication
  assert.equal(renderInline('snake_case_var'), 'snake_case_var');
  assert.equal(renderInline('use my_var_1 and my_var_2 today'), 'use my_var_1 and my_var_2 today');
  assert.equal(renderInline('foo__bar__baz'), 'foo__bar__baz');
  assert.equal(renderInline('2 * 3 * 4 = 24'), '2 * 3 * 4 = 24');
  assert.equal(renderInline('check _italic with snake_case inside_!'), 'check <em>italic with snake_case inside</em>!');
});

test('Discord angle-bracket links <https://...> strip brackets cleanly', () => {
  const out = renderInline('Join <https://discord.com/invite/openaw> and read <https://github.com/Aitherium/awdk>.');
  assert.equal(
    out,
    'Join <a href="https://discord.com/invite/openaw" target="_blank" rel="noopener noreferrer">https://discord.com/invite/openaw</a> and read <a href="https://github.com/Aitherium/awdk" target="_blank" rel="noopener noreferrer">https://github.com/Aitherium/awdk</a>.'
  );
  assert.ok(!out.includes('&lt;https://'));
});

test('bare URL autolinking trims trailing punctuation and never breaks existing hrefs', () => {
  const out = renderInline(
    'See https://github.com/Aitherium/awdk, (https://discord.com/channels/1/2), and https://en.wikipedia.org/wiki/Rust_(programming_language).'
  );
  assert.ok(out.includes('<a href="https://github.com/Aitherium/awdk" target="_blank" rel="noopener noreferrer">https://github.com/Aitherium/awdk</a>,'));
  assert.ok(out.includes('(<a href="https://discord.com/channels/1/2" target="_blank" rel="noopener noreferrer">https://discord.com/channels/1/2</a>),'));
  assert.ok(
    out.includes(
      '<a href="https://en.wikipedia.org/wiki/Rust_(programming_language)" target="_blank" rel="noopener noreferrer">https://en.wikipedia.org/wiki/Rust_(programming_language)</a>.'
    )
  );

  // Must not double-link already rendered markdown or HTML links
  const mdLink = renderInline('Docs: [openAW](https://openaw.org/docs) and <a href="https://openaw.org">https://openaw.org</a>');
  assert.equal((mdLink.match(/<a /g) || []).length, 2);
  assert.ok(!mdLink.includes('href="<a'));

  // Underscores in bare URLs must NOT be italicized
  const underUrl = renderInline('https://example.com/my_path_name/file_v2');
  assert.ok(!underUrl.includes('<em>'));
  assert.ok(underUrl.includes('href="https://example.com/my_path_name/file_v2"'));
});

test('markdown images (https only), markdown links (https/http/relative), and #123 refs', () => {
  const imgOk = renderInline('![Diagram](https://openaw.org/og.png)');
  assert.equal(imgOk, '<img class="md-img" src="https://openaw.org/og.png" alt="Diagram" loading="lazy">');

  // Relative link & http link allowed
  const relLink = renderInline('[openAW Space](/p/openaw) and [HTTP](http://example.com/test)');
  assert.ok(relLink.includes('<a href="/p/openaw">openAW Space</a>'));
  assert.ok(relLink.includes('<a href="http://example.com/test" target="_blank" rel="noopener noreferrer">HTTP</a>'));

  // Linked badge image [![alt](https://...)](https://...)
  const badge = renderInline('[![Build](https://img.shields.io/badge/ok-green)](https://github.com/Aitherium)');
  assert.ok(badge.includes('<a href="https://github.com/Aitherium" target="_blank" rel="noopener noreferrer"><img class="md-img" src="https://img.shields.io/badge/ok-green" alt="Build" loading="lazy"></a>'));

  // Issue refs
  const refs = renderInline('Fixes #42 and (#123), ignores #123456 hex');
  assert.ok(refs.includes('<button type="button" class="ref" data-act="ref" data-n="42">#42</button>'));
  assert.ok(refs.includes('(<button type="button" class="ref" data-act="ref" data-n="123">#123</button>)'));
  assert.ok(!refs.includes('data-n="123456"'));
});

test('Safe HTML allowlist preserves <details><summary>, <table>, <kbd>, <u>, <sup>, <sub>, <b>, <i>, safe <a>/<img>', () => {
  const detailsSrc = [
    '<details open>',
    '<summary>Changelog</summary>',
    '',
    '- Added **Markdown**',
    '- Press <kbd>Ctrl</kbd>+<kbd>K</kbd>',
    '</details>',
  ].join('\n');
  const detailsOut = render(detailsSrc);
  assert.equal(
    detailsOut,
    '<details open><summary>Changelog</summary><ul><li>Added <strong>Markdown</strong></li><li>Press <kbd>Ctrl</kbd>+<kbd>K</kbd></li></ul></details>'
  );

  const inlineHtml = renderInline('<b>Bold</b> <i>Italic</i> <u>Under</u> H<sub>2</sub>O x<sup>2</sup><br><a href="https://openaw.org" title="Home">openAW</a> <img src="https://openaw.org/og.png" alt="OG">');
  assert.ok(inlineHtml.includes('<b>Bold</b>'));
  assert.ok(inlineHtml.includes('<i>Italic</i>'));
  assert.ok(inlineHtml.includes('<u>Under</u>'));
  assert.ok(inlineHtml.includes('H<sub>2</sub>O'));
  assert.ok(inlineHtml.includes('x<sup>2</sup>'));
  assert.ok(inlineHtml.includes('<br>'));
  assert.ok(inlineHtml.includes('<a href="https://openaw.org" target="_blank" rel="noopener noreferrer" title="Home">openAW</a>'));
  assert.ok(inlineHtml.includes('<img class="md-img" src="https://openaw.org/og.png" alt="OG" loading="lazy">'));

  const htmlTable = render('<table><thead><tr><th colspan="2">Header</th></tr></thead><tbody><tr><td rowspan="1">A</td><td>B</td></tr></tbody></table>');
  assert.ok(htmlTable.includes('<div class="md-table-wrap"><table class="md-table">'));
  assert.ok(htmlTable.includes('<th colspan="2">Header</th>'));
  assert.ok(htmlTable.includes('<td rowspan="1">A</td>'));

  // Tag balancing prevents DOM breakout
  const broken = renderInline('</div></table><b>unclosed');
  assert.equal(broken, '<b>unclosed</b>');
});

test('adversarial XSS suite: >= 16 distinct XSS payloads are completely neutralized', () => {
  const payloads = [
    { name: 'basic script tag', input: '<script>alert(1)</script>' },
    { name: 'uppercase external script', input: '<SCRIPT SRC="https://evil.com/xss.js"></SCRIPT>' },
    { name: 'nested script reconstruction', input: '<scr<script>ipt>alert(1)</scr</script>ipt>' },
    { name: 'img onerror', input: '<img src=x onerror=alert(1)>' },
    { name: 'img https with onerror/onload', input: '<img src="https://example.com/a.png" onerror="alert(1)" onload="alert(2)">' },
    { name: 'img http (non-https blocked)', input: '<img src="http://insecure.example.com/a.png" alt="bad">' },
    { name: 'img data svg xss', input: '<img src="data:image/svg+xml,<svg onload=alert(1)>">' },
    { name: 'markdown javascript link', input: '[click](javascript:alert(1))' },
    { name: 'markdown mixed-case javascript link', input: '[click](JaVaScRiPt:alert(1))' },
    { name: 'markdown entity-encoded javascript link', input: '[click](&#106;avascript:alert(1))' },
    { name: 'markdown tab-obfuscated javascript link', input: '[click](java&#x09;script:alert(1))' },
    { name: 'markdown vbscript link', input: '[click](vbscript:msgbox(1))' },
    { name: 'markdown data html link', input: '[click](data:text/html,<script>alert(1)</script>)' },
    { name: 'markdown protocol-relative link', input: '[phish](//evil.com/steal)' },
    { name: 'markdown javascript image', input: '![alt](javascript:alert(1))' },
    { name: 'svg onload', input: '<svg onload=alert(1)>' },
    { name: 'svg nested script', input: '<svg><script>alert(1)</script></svg>' },
    { name: 'iframe injection', input: '<iframe src="https://evil.com"></iframe>' },
    { name: 'object and embed', input: '<object data="https://evil.com/x.swf"></object><embed src="https://evil.com/x.swf">' },
    { name: 'style css injection', input: '<style>body{background:url(javascript:alert(1))}</style>' },
    { name: 'form phishing injection', input: '<form action="https://evil.com"><input name="pw"><button>Steal</button></form>' },
    { name: 'html anchor javascript + onclick', input: '<a href="javascript:alert(1)" onclick="alert(2)">click</a>' },
    { name: 'details ontoggle + summary onclick', input: '<details open ontoggle="alert(1)"><summary onclick="alert(2)">Title</summary>Safe body</details>' },
    { name: 'attribute breakout via quotes', input: '<a href="https://example.com/a&quot;onclick=&quot;alert(1)">breakout</a>' },
    { name: 'empty userinfo link', input: '[x](https://@evil.example/)' },
    { name: 'colon empty userinfo link', input: '[x](https://:@evil.example/)' },
    { name: 'authority backslash link', input: '[x](https://evil.example\\@good.example/)' },
    { name: 'nul entity link', input: '[x](https://evil.example/&#x00;foo)' },
    { name: 'percent nul link', input: '[x](https://evil.example/%00)' },
  ];

  for (const { name, input } of payloads) {
    const out = render(input);
    assert.ok(!/<script\b/i.test(out), `[${name}] leaked <script>: ${out}`);
    assert.ok(!/<style\b/i.test(out), `[${name}] leaked <style>: ${out}`);
    assert.ok(!/<iframe\b/i.test(out), `[${name}] leaked <iframe>: ${out}`);
    assert.ok(!/<object\b/i.test(out), `[${name}] leaked <object>: ${out}`);
    assert.ok(!/<embed\b/i.test(out), `[${name}] leaked <embed>: ${out}`);
    assert.ok(!/<svg\b/i.test(out), `[${name}] leaked <svg>: ${out}`);
    assert.ok(!/<form\b/i.test(out), `[${name}] leaked <form>: ${out}`);
    assert.ok(!/<input\b/i.test(out), `[${name}] leaked <input>: ${out}`);
    assert.ok(!/\son[a-z]+\s*=/i.test(out), `[${name}] leaked event handler: ${out}`);
    assert.ok(!/(?:href|src)\s*=\s*["']?\s*(?:javascript|vbscript|data):/i.test(out), `[${name}] leaked unsafe URL scheme: ${out}`);
    assert.ok(!/href\s*=\s*["']\/\//i.test(out), `[${name}] leaked protocol-relative href: ${out}`);
    assert.ok(!/<img[^>]+src="http:/i.test(out), `[${name}] allowed non-https img src: ${out}`);
  }

  // Verify legitimate parts of mixed payloads survived safely
  const safeDetails = render('<details open ontoggle="alert(1)"><summary onclick="alert(2)">Title</summary>Safe body</details>');
  assert.equal(safeDetails, '<details open><summary>Title</summary>Safe body</details>');

  const safeImg = render('<img src="https://example.com/a.png" onerror="alert(1)" alt="ok">');
  assert.equal(safeImg, '<p><img class="md-img" src="https://example.com/a.png" alt="ok" loading="lazy"></p>');

  const afterScript = render('<script>alert(1)</script>Hello safe world');
  assert.equal(afterScript, '<p>Hello safe world</p>');

  const afterUnclosedSvg = render('<svg onload=alert(1)>\n\nStill visible');
  assert.equal(afterUnclosedSvg, '<p>Still visible</p>');
});

test('linear-time ReDoS resilience on pathological inputs', () => {
  const start = Date.now();
  render('_a '.repeat(4000));
  render('*a '.repeat(4000));
  render('['.repeat(4000) + '('.repeat(4000));
  render('<a '.repeat(4000));
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 500, `Pathological render took too long: ${elapsed}ms`);
});
