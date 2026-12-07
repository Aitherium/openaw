/* openAW GitHub-Flavored Markdown + Safe HTML Renderer
 * Zero-dependency, XSS-safe, UMD/dual-compatible (browser global window.OpenAWMarkdown + Node).
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (typeof root !== 'undefined' && root) {
    root.OpenAWMarkdown = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const MAX_NESTING_DEPTH = 8;

  const ESC_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  }

  const escapeAttr = escapeHtml;

  const NAMED_ENTITIES = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    colon: ':',
    tab: '\t',
    newline: '\n',
    nbsp: ' ',
    sol: '/',
    bsol: '\\',
  };

  function decodeEntities(str) {
    let out = String(str || '');
    for (let pass = 0; pass < 2; pass++) {
      const next = out.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);?/g, (m, ent) => {
        if (ent[0] === '#') {
          const isHex = ent[1] === 'x' || ent[1] === 'X';
          const code = parseInt(isHex ? ent.slice(2) : ent.slice(1), isHex ? 16 : 10);
          if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
          try {
            return String.fromCodePoint(code);
          } catch (_) {
            return '';
          }
        }
        const key = ent.toLowerCase();
        return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : m;
      });
      if (next === out) break;
      out = next;
    }
    return out;
  }

  /**
   * Strict URL sanitizer.
   * kind === 'src'  -> https:// or self-hosted /api/media/<id> ONLY
   * kind === 'href' -> https://, http://, or single-leading-slash relative path (/...) ONLY
   * Explicitly blocks javascript:, vbscript:, data:, file:, blob:, protocol-relative //, /\, and control-char obfuscations.
   */
  const SAFE_MEDIA_PATH_RE = /^\/api\/media\/[A-Za-z0-9_-]{4,80}$/;
  const FORBIDDEN_SCHEME_RE = /^(?:javascript|vbscript|data|file|blob):/i;
  const NUL_OBFUSCATION_RE = /%00|&#0+(?![0-9])|&#x0+(?![0-9a-f])/i;

  function sanitizeUrl(rawUrl, kind) {
    if (rawUrl == null) return null;
    const rawTrimmed = String(rawUrl).trim();
    if (!rawTrimmed || /\s|["']/.test(rawTrimmed) || NUL_OBFUSCATION_RE.test(rawTrimmed)) return null;
    const decoded = decodeEntities(rawTrimmed);
    if (NUL_OBFUSCATION_RE.test(decoded)) return null;
    // Remove ASCII control characters and whitespace used to obfuscate schemes (e.g. "java\tscript:")
    const strippedForCheck = decoded.replace(/[\u0000-\u0020\u007f]+/g, '');
    if (!strippedForCheck) return null;

    const trimmed = decoded.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!trimmed) return null;

    // Reject whitespace or quotes inside URLs to prevent attribute/parser tricks
    if (/\s|["']/.test(trimmed)) return null;

    const lower = strippedForCheck.toLowerCase();
    if (FORBIDDEN_SCHEME_RE.test(lower)) return null;

    if (kind === 'src') {
      if (SAFE_MEDIA_PATH_RE.test(trimmed)) return trimmed;
      if (!lower.startsWith('https://')) return null;
      if (!/^https:\/\/[^\s/?#\\@]+(?=[/?#]|$)/i.test(trimmed)) return null;
      try {
        const u = new URL(trimmed);
        return (u.protocol === 'https:' && !u.username && !u.password) ? trimmed : null;
      } catch (_) {
        return null;
      }
    }

    // href
    if (lower.startsWith('https://') || lower.startsWith('http://')) {
      if (!/^https?:\/\/[^\s/?#\\@]+(?=[/?#]|$)/i.test(trimmed)) return null;
      try {
        const u = new URL(trimmed);
        return ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) ? trimmed : null;
      } catch (_) {
        return null;
      }
    }

    // Relative path starting with single '/' (strictly disallow '//' protocol-relative and '/\')
    if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
      const beforeQuery = trimmed.split(/[?#]/)[0];
      if (beforeQuery.includes(':')) return null;
      try {
        const u = new URL(trimmed, 'https://openaw.invalid');
        if (u.origin !== 'https://openaw.invalid') return null;
        return trimmed;
      } catch (_) {
        return null;
      }
    }

    return null;
  }

  function safeHttpUrl(rawUrl, fallback = '#') {
    const clean = sanitizeUrl(rawUrl, 'href');
    return clean || fallback;
  }

  function safeMediaUrl(rawUrl, fallback = '') {
    if (rawUrl == null) return fallback;
    const clean = sanitizeUrl(rawUrl, 'src');
    if (clean) return clean;
    const rawTrimmed = String(rawUrl).trim();
    if (!rawTrimmed || /\s|["']/.test(rawTrimmed) || NUL_OBFUSCATION_RE.test(rawTrimmed)) return fallback;
    const decoded = decodeEntities(rawTrimmed).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!decoded || /\s|["']/.test(decoded) || NUL_OBFUSCATION_RE.test(decoded)) return fallback;
    if (FORBIDDEN_SCHEME_RE.test(decoded.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase())) return fallback;
    if (typeof location !== 'undefined' && location && location.origin && /^http:\/\/[^\s/?#\\@]+(?=[/?#]|$)/i.test(decoded)) {
      try {
        const u = new URL(decoded);
        if (!u.username && !u.password && u.origin === location.origin && SAFE_MEDIA_PATH_RE.test(u.pathname)) return u.pathname;
      } catch (_) {}
    }
    return fallback;
  }

  // Tags whose entire element AND inner contents are stripped
  const STRIP_WITH_CONTENT_TAGS = new Set([
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'svg',
    'math',
    'form',
    'applet',
    'noscript',
    'template',
    'noembed',
    'noframes',
    'xmp',
    'title',
    'textarea',
    'select',
    'option',
    'frame',
    'frameset',
    'audio',
    'video',
    'source',
    'canvas',
    'portal',
  ]);

  // Allowlisted safe structural & formatting HTML tags
  const SAFE_TAGS = new Set([
    'details',
    'summary',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'caption',
    'kbd',
    'u',
    'br',
    'hr',
    'sup',
    'sub',
    'b',
    'i',
    'strong',
    'em',
    's',
    'del',
    'ins',
    'mark',
    'small',
    'code',
    'pre',
    'abbr',
    'cite',
    'q',
    'samp',
    'var',
    'span',
    'a',
    'img',
    'p',
    'ul',
    'ol',
    'li',
    'blockquote',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'dl',
    'dt',
    'dd',
  ]);

  const VOID_TAGS = new Set(['br', 'hr', 'img']);

  // Allowlisted attributes per tag (no on*, no style, no id, no class, no name)
  const ALLOWED_ATTRS = {
    a: new Set(['href', 'title']),
    img: new Set(['src', 'alt', 'title']),
    details: new Set(['open']),
    th: new Set(['colspan', 'rowspan', 'title']),
    td: new Set(['colspan', 'rowspan', 'title']),
    abbr: new Set(['title']),
    span: new Set(['title']),
    summary: new Set(['title']),
    kbd: new Set(['title']),
    code: new Set(['title']),
  };

  function makeVault(src) {
    let prefix = '\uE000OAW';
    while (src.includes(prefix)) {
      prefix += 'X';
    }
    const suffix = '\uE001';
    const items = [];
    const tokenRe = new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\d+)' + suffix, 'g');
    return {
      prefix,
      suffix,
      items,
      put(html) {
        const idx = items.length;
        items.push(html);
        return prefix + idx + suffix;
      },
      restore(text) {
        let out = text;
        for (let pass = 0; pass < 10; pass++) {
          let changed = false;
          out = out.replace(tokenRe, (_, n) => {
            changed = true;
            const v = items[Number(n)];
            return v === undefined ? '' : v;
          });
          if (!changed) break;
        }
        return out;
      },
    };
  }

  /**
   * Parse HTML attributes from raw attribute substring safely (linear scan, no ReDoS).
   */
  function parseAttributes(attrStr) {
    const attrs = [];
    const len = attrStr.length;
    let i = 0;
    while (i < len) {
      while (i < len && /[\s/]/.test(attrStr[i])) i++;
      if (i >= len) break;
      const nameStart = i;
      while (i < len && !/[\s=/>]/.test(attrStr[i])) i++;
      const name = attrStr.slice(nameStart, i).toLowerCase();
      if (!name) {
        i++;
        continue;
      }
      while (i < len && /\s/.test(attrStr[i])) i++;
      let value = '';
      let hasValue = false;
      if (i < len && attrStr[i] === '=') {
        hasValue = true;
        i++;
        while (i < len && /\s/.test(attrStr[i])) i++;
        if (i < len && (attrStr[i] === '"' || attrStr[i] === "'")) {
          const quote = attrStr[i++];
          const valStart = i;
          while (i < len && attrStr[i] !== quote) i++;
          value = attrStr.slice(valStart, i);
          if (i < len && attrStr[i] === quote) i++;
        } else {
          const valStart = i;
          while (i < len && !/[\s>]/.test(attrStr[i])) i++;
          value = attrStr.slice(valStart, i);
        }
      }
      attrs.push({ name, value, hasValue });
    }
    return attrs;
  }

  /**
   * Reconstruct an allowlisted opening tag from scratch with validated attributes only.
   * Returns { html, valid, tagName, isVoid } or null if tag must be dropped.
   */
  function buildSafeOpenTag(tagName, attrStr) {
    const allowedSet = ALLOWED_ATTRS[tagName] || null;
    const parsed = attrStr ? parseAttributes(attrStr) : [];
    const outAttrs = [];
    let hrefVal = null;
    let srcVal = null;
    let isExternalHref = false;

    for (const { name, value } of parsed) {
      // Explicitly block all event handlers regardless
      if (name.startsWith('on')) continue;
      if (!allowedSet || !allowedSet.has(name)) continue;

      if (name === 'href') {
        const clean = sanitizeUrl(value, 'href');
        if (clean) {
          hrefVal = clean;
          isExternalHref = /^https?:\/\//i.test(clean);
        }
      } else if (name === 'src') {
        const clean = sanitizeUrl(value, 'src');
        if (clean) srcVal = clean;
      } else if (name === 'open') {
        outAttrs.push('open');
      } else if (name === 'colspan' || name === 'rowspan') {
        const n = parseInt(decodeEntities(value).trim(), 10);
        if (Number.isInteger(n) && n >= 1 && n <= 100) {
          outAttrs.push(name + '="' + n + '"');
        }
      } else if (name === 'alt' || name === 'title') {
        outAttrs.push(name + '="' + escapeAttr(decodeEntities(value)) + '"');
      }
    }

    if (tagName === 'img') {
      if (!srcVal) return null; // Drop img without valid https: src
      const parts = ['class="md-img"', 'src="' + escapeAttr(srcVal) + '"'];
      for (const a of outAttrs) parts.push(a);
      parts.push('loading="lazy"');
      return { html: '<img ' + parts.join(' ') + '>', tagName, isVoid: true };
    }

    if (tagName === 'a') {
      if (!hrefVal) return null; // Drop unsafe/missing href link wrapper (keep inner text)
      const parts = ['href="' + escapeAttr(hrefVal) + '"'];
      if (isExternalHref) {
        parts.push('target="_blank"', 'rel="noopener noreferrer"');
      }
      for (const a of outAttrs) parts.push(a);
      return { html: '<a ' + parts.join(' ') + '>', tagName, isVoid: false };
    }

    if (tagName === 'table') {
      return { html: '<table class="md-table">', tagName, isVoid: false };
    }

    if (/^h[1-6]$/.test(tagName)) {
      return { html: '<' + tagName + ' class="md-' + tagName + '">', tagName, isVoid: false };
    }

    if (tagName === 'br' || tagName === 'hr') {
      return { html: '<' + tagName + '>', tagName, isVoid: true };
    }

    const attrSuffix = outAttrs.length ? ' ' + outAttrs.join(' ') : '';
    return { html: '<' + tagName + attrSuffix + '>', tagName, isVoid: VOID_TAGS.has(tagName) };
  }

  /**
   * Scan from index `pos` (where str[pos] === '<') to find the end '>' of an HTML tag,
   * respecting quoted attribute values. Returns index of '>' or -1.
   */
  function findTagEnd(str, pos) {
    const len = str.length;
    let quote = '';
    for (let i = pos + 1; i < len; i++) {
      const ch = str[i];
      if (quote) {
        if (ch === quote) quote = '';
      } else {
        if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          return i;
        } else if (ch === '<') {
          // Malformed tag interrupted by another '<'
          return -1;
        }
      }
    }
    return -1;
  }

  /**
   * Find closing tag `</tagName>` starting from `startPos`, supporting nested occurrences
   * of the same tag name. Returns { closeStart, closeEnd } or null if unclosed.
   */
  function findMatchingCloseTag(str, tagName, startPos) {
    const lowerTag = tagName.toLowerCase();
    const re = new RegExp('<(\\/)?' + lowerTag + '(?=[\\s/>])[^>]*>', 'gi');
    re.lastIndex = startPos;
    let depth = 1;
    let m;
    while ((m = re.exec(str)) !== null) {
      if (m[1]) {
        depth--;
        if (depth === 0) {
          return { closeStart: m.index, closeEnd: re.lastIndex };
        }
      } else if (!m[0].endsWith('/>')) {
        depth++;
      }
    }
    return null;
  }

  /**
   * Step 1 of inline processing: extract inline code spans (`...`, ``...``) into vault.
   */
  function extractInlineCode(src, vault) {
    const len = src.length;
    let out = '';
    let i = 0;
    while (i < len) {
      if (src[i] === '\\' && i + 1 < len && src[i + 1] === '`') {
        out += vault.put('`');
        i += 2;
        continue;
      }
      if (src[i] === '`') {
        let ticks = 0;
        while (i + ticks < len && src[i + ticks] === '`') ticks++;
        const closer = '`'.repeat(ticks);
        let searchFrom = i + ticks;
        let found = -1;
        while (searchFrom < len) {
          const idx = src.indexOf(closer, searchFrom);
          if (idx === -1) break;
          // Ensure exact tick run length
          const beforeOk = idx === i + ticks || src[idx - 1] !== '`';
          const afterOk = idx + ticks >= len || src[idx + ticks] !== '`';
          if (beforeOk && afterOk) {
            found = idx;
            break;
          }
          searchFrom = idx + 1;
        }
        if (found !== -1) {
          let code = src.slice(i + ticks, found);
          // CommonMark: strip one single leading and trailing space if both present and not all spaces
          if (code.length >= 2 && code[0] === ' ' && code[code.length - 1] === ' ' && /[^ ]/.test(code)) {
            code = code.slice(1, -1);
          }
          out += vault.put('<code class="ic">' + escapeHtml(code) + '</code>');
          i = found + ticks;
          continue;
        }
        out += closer;
        i += ticks;
        continue;
      }
      out += src[i++];
    }
    return out;
  }

  /**
   * Step 2 of inline processing: scan `<...>` constructs in linear time:
   * - HTML comments `<!-- ... -->` -> stripped
   * - Discord angle-bracket links `<https://...>` / `<http://...>` -> `<a>` in vault
   * - Dangerous container tags (`<script>`, `<style>`, `<iframe>`, `<svg>`, `<object>`, `<embed>`, `<form>`, etc.) -> stripped WITH content
   * - Safe allowlisted HTML tags -> reconstructed from scratch + balanced stack -> vaulted
   * - Unknown/disallowed tags -> stripped (tag only)
   * - Non-tag `<` (e.g. `a < b`, `x < 5`) -> preserved as literal `<` (escaped later)
   */
  function processInlineHtmlAndAngleLinks(src, vault, state) {
    const len = src.length;
    let out = '';
    let i = 0;
    const openStack = []; // entries: { tagName, dropped }

    while (i < len) {
      if (src[i] === '\\' && i + 1 < len && (src[i + 1] === '<' || src[i + 1] === '>')) {
        out += vault.put(escapeHtml(src[i + 1]));
        i += 2;
        continue;
      }

      if (src[i] !== '<') {
        out += src[i++];
        continue;
      }

      // HTML comment <!-- ... -->
      if (src.startsWith('<!--', i)) {
        const endComment = src.indexOf('-->', i + 4);
        i = endComment === -1 ? len : endComment + 3;
        continue;
      }

      // Discord / CommonMark angle-bracket autolink: <https://...> or <http://...>
      const angleMatch = src.slice(i).match(/^<(https?:\/\/[^\s<>"'`]+)>/i);
      if (angleMatch) {
        const cleanUrl = sanitizeUrl(angleMatch[1], 'href');
        if (cleanUrl) {
          out += vault.put(
            '<a href="' +
              escapeAttr(cleanUrl) +
              '" target="_blank" rel="noopener noreferrer">' +
              escapeHtml(cleanUrl) +
              '</a>'
          );
          i += angleMatch[0].length;
          continue;
        }
      }

      // Check if this looks like an HTML tag: <[!/]?[A-Za-z]...
      const tagStartMatch = src.slice(i).match(/^<(\/)?([A-Za-z][A-Za-z0-9:-]*)(?=[\s/>]|$)/);
      if (!tagStartMatch) {
        // Not an HTML tag (e.g., `a < b` or `x < 5`)
        out += src[i++];
        continue;
      }

      const isClosing = Boolean(tagStartMatch[1]);
      const tagName = tagStartMatch[2].toLowerCase();
      const tagEnd = findTagEnd(src, i);

      if (tagEnd === -1) {
        // Unclosed `<tag...` without `>`
        if (STRIP_WITH_CONTENT_TAGS.has(tagName)) {
          // Dangerous unclosed tag: strip to end
          i = len;
        } else {
          out += src[i++];
        }
        continue;
      }

      const rawTag = src.slice(i, tagEnd + 1);
      const isSelfClosing = rawTag.endsWith('/>');
      const attrStr = rawTag.slice(tagStartMatch[0].length, isSelfClosing ? -2 : -1);

      // 1. Dangerous tags: strip tag AND inner content
      if (STRIP_WITH_CONTENT_TAGS.has(tagName)) {
        if (isClosing || isSelfClosing) {
          i = tagEnd + 1;
        } else {
          const closeInfo = findMatchingCloseTag(src, tagName, tagEnd + 1);
          i = closeInfo ? closeInfo.closeEnd : len;
        }
        continue;
      }

      // 2. Allowlisted safe HTML tags
      if (SAFE_TAGS.has(tagName)) {
        if (isClosing) {
          // Find matching open tag in stack
          let matchIdx = -1;
          for (let s = openStack.length - 1; s >= 0; s--) {
            if (openStack[s].tagName === tagName) {
              matchIdx = s;
              break;
            }
          }
          if (matchIdx !== -1) {
            // Close any misnested inner tags first
            for (let s = openStack.length - 1; s >= matchIdx; s--) {
              const entry = openStack.pop();
              if (!entry.dropped) {
                if (entry.tagName === 'a') state.openLinks = Math.max(0, state.openLinks - 1);
                out += vault.put('</' + entry.tagName + '>');
              }
            }
          }
          // Stray unmatched closing tag is dropped silently
          i = tagEnd + 1;
          continue;
        }

        // Opening safe tag
        // Disallow nested <a> inside <a>
        if (tagName === 'a' && state.openLinks > 0) {
          if (!isSelfClosing) openStack.push({ tagName: 'a', dropped: true });
          i = tagEnd + 1;
          continue;
        }

        const built = buildSafeOpenTag(tagName, attrStr);
        if (!built) {
          // e.g. <img> without https src, or <a href="javascript:...">
          if (!VOID_TAGS.has(tagName) && !isSelfClosing) {
            openStack.push({ tagName, dropped: true });
          }
          i = tagEnd + 1;
          continue;
        }

        if (built.tagName === 'a' && !isSelfClosing) {
          state.openLinks++;
          // Mark in text so autolinker knows we are inside an <a>
          out += vault.put(built.html);
          openStack.push({ tagName: 'a', dropped: false });
        } else {
          out += vault.put(built.html);
          if (!built.isVoid && !isSelfClosing) {
            openStack.push({ tagName: built.tagName, dropped: false });
          }
        }
        i = tagEnd + 1;
        continue;
      }

      // 3. Any other non-allowlisted HTML tag (e.g. <div>, <input>, <meta>, <link>, <body onload=...>):
      // strip the tag itself while leaving safe text content intact
      i = tagEnd + 1;
    }

    // Balance any unclosed safe tags
    while (openStack.length > 0) {
      const entry = openStack.pop();
      if (!entry.dropped) {
        if (entry.tagName === 'a') state.openLinks = Math.max(0, state.openLinks - 1);
        out += vault.put('</' + entry.tagName + '>');
      }
    }

    return out;
  }

  /**
   * Precompute matching ']' index for every '[' in O(N) time (prevents O(N^2) on unmatched '[').
   */
  function buildBracketMap(str) {
    const map = new Map();
    const stack = [];
    for (let i = 0; i < str.length; i++) {
      if (str[i] === '\\' && i + 1 < str.length) {
        i++;
        continue;
      }
      if (str[i] === '[') {
        stack.push(i);
      } else if (str[i] === ']' && stack.length > 0) {
        map.set(stack.pop(), i);
      }
    }
    return map;
  }

  /**
   * Scan balanced `( ... )` destination starting at `pos` (where str[pos] === '(').
   * Supports optional title `url "title"` or `url 'title'` and balanced parens in URLs.
   * Returns { url, title, endIndex } or null.
   */
  function parseLinkDestination(str, pos) {
    if (str[pos] !== '(') return null;
    const len = str.length;
    let i = pos + 1;
    while (i < len && /\s/.test(str[i])) i++;
    if (i >= len) return null;

    let url = '';
    if (str[i] === '<') {
      const endAngle = str.indexOf('>', i + 1);
      if (endAngle === -1) return null;
      url = str.slice(i + 1, endAngle);
      i = endAngle + 1;
    } else {
      const start = i;
      let parenDepth = 0;
      while (i < len) {
        const ch = str[i];
        if (ch === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (ch === '(') {
          parenDepth++;
        } else if (ch === ')') {
          if (parenDepth === 0) break;
          parenDepth--;
        } else if (/\s/.test(ch)) {
          break;
        }
        i++;
      }
      url = str.slice(start, i);
    }

    while (i < len && /\s/.test(str[i])) i++;

    let title = '';
    if (i < len && (str[i] === '"' || str[i] === "'")) {
      const quote = str[i++];
      const tStart = i;
      while (i < len && str[i] !== quote) {
        if (str[i] === '\\' && i + 1 < len) i++;
        i++;
      }
      if (i >= len) return null;
      title = str.slice(tStart, i);
      i++;
      while (i < len && /\s/.test(str[i])) i++;
    }

    if (i >= len || str[i] !== ')') return null;
    return { url, title, endIndex: i };
  }

  /**
   * Step 3: Parse Markdown images `![alt](url)` and links `[label](url)` using an O(N) scanner.
   */
  function processMarkdownImagesAndLinks(src, vault, allowLinks) {
    // First pass: images ![alt](url)
    const imgBrackets = src.includes('![') ? buildBracketMap(src) : null;
    let pass1 = '';
    if (imgBrackets) {
      for (let i = 0; i < src.length; ) {
        if (src[i] === '\\' && i + 1 < src.length) {
          pass1 += src[i] + src[i + 1];
          i += 2;
          continue;
        }
        if (src[i] === '!' && src[i + 1] === '[') {
          const closeBr = imgBrackets.get(i + 1);
          if (closeBr !== undefined && src[closeBr + 1] === '(') {
            const dest = parseLinkDestination(src, closeBr + 1);
            if (dest) {
              const altRaw = src.slice(i + 2, closeBr);
              const cleanSrc = sanitizeUrl(dest.url, 'src');
              if (cleanSrc) {
                const titleAttr = dest.title ? ' title="' + escapeAttr(dest.title) + '"' : '';
                pass1 += vault.put(
                  '<img class="md-img" src="' +
                    escapeAttr(cleanSrc) +
                    '" alt="' +
                    escapeAttr(altRaw) +
                    '"' +
                    titleAttr +
                    ' loading="lazy">'
                );
              } else {
                // Unsafe image URL (javascript:, data:, http:, etc.) -> render plain escaped alt text only
                pass1 += altRaw ? vault.put(escapeHtml(altRaw)) : '';
              }
              i = dest.endIndex + 1;
              continue;
            }
          }
        }
        pass1 += src[i++];
      }
    } else {
      pass1 = src;
    }

    if (!allowLinks || !pass1.includes('[')) return pass1;

    // Second pass: links [label](url)
    const linkBrackets = buildBracketMap(pass1);
    let pass2 = '';
    for (let i = 0; i < pass1.length; ) {
      if (pass1[i] === '\\' && i + 1 < pass1.length) {
        pass2 += pass1[i] + pass1[i + 1];
        i += 2;
        continue;
      }
      if (pass1[i] === '[') {
        const closeBr = linkBrackets.get(i);
        if (closeBr !== undefined && pass1[closeBr + 1] === '(') {
          const dest = parseLinkDestination(pass1, closeBr + 1);
          if (dest) {
            const labelRaw = pass1.slice(i + 1, closeBr);
            const cleanHref = sanitizeUrl(dest.url, 'href');
            const labelHtml = renderInlineInner(labelRaw, vault, false);
            if (cleanHref) {
              const isExternal = /^https?:\/\//i.test(cleanHref);
              const extra = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
              const titleAttr = dest.title ? ' title="' + escapeAttr(dest.title) + '"' : '';
              pass2 += vault.put(
                '<a href="' + escapeAttr(cleanHref) + '"' + extra + titleAttr + '>' + labelHtml + '</a>'
              );
            } else {
              // Unsafe URL (javascript:, vbscript:, data:, etc.) -> keep safe formatted label without <a>
              pass2 += vault.put(labelHtml);
            }
            i = dest.endIndex + 1;
            continue;
          }
        }
      }
      pass2 += pass1[i++];
    }

    return pass2;
  }

  /**
   * Trim trailing sentence punctuation from a bare URL while preserving balanced parens/brackets.
   */
  function trimBareUrl(raw) {
    let url = raw;
    let trail = '';
    while (url.length > 0) {
      const last = url[url.length - 1];
      if (/[.,;:!?'"~*_>]/.test(last)) {
        trail = last + trail;
        url = url.slice(0, -1);
        continue;
      }
      if (last === ')') {
        const opens = (url.match(/\(/g) || []).length;
        const closes = (url.match(/\)/g) || []).length;
        if (closes > opens) {
          trail = last + trail;
          url = url.slice(0, -1);
          continue;
        }
      }
      if (last === ']') {
        const opens = (url.match(/\[/g) || []).length;
        const closes = (url.match(/\]/g) || []).length;
        if (closes > opens) {
          trail = last + trail;
          url = url.slice(0, -1);
          continue;
        }
      }
      if (last === '}') {
        const opens = (url.match(/\{/g) || []).length;
        const closes = (url.match(/\}/g) || []).length;
        if (closes > opens) {
          trail = last + trail;
          url = url.slice(0, -1);
          continue;
        }
      }
      break;
    }
    return { url, trail };
  }

  /**
   * Step 4: Autolink bare https:// and http:// URLs outside existing <a> tags and vault tokens.
   */
  function autolinkBareUrls(src, vault) {
    const tokenRe = new RegExp(
      vault.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\d+)' + vault.suffix,
      'g'
    );
    // Split on vault tokens so we can track whether we are inside an HTML <a>...</a>
    let out = '';
    let lastIdx = 0;
    let inAnchor = 0;
    const urlRe = new RegExp(
      '(^|[\\s(\\[{"\'\\u2014\\u2013-])(https?:\\/\\/[^\\s<>"\'`' + vault.prefix[0] + vault.suffix + ']+)',
      'gi'
    );

    function linkSegment(seg) {
      if (inAnchor > 0 || !seg.includes('://')) return seg;
      return seg.replace(urlRe, (full, pre, rawUrl) => {
        const { url, trail } = trimBareUrl(rawUrl);
        const clean = sanitizeUrl(url, 'href');
        if (!clean) return full;
        return (
          pre +
          vault.put(
            '<a href="' +
              escapeAttr(clean) +
              '" target="_blank" rel="noopener noreferrer">' +
              escapeHtml(clean) +
              '</a>'
          ) +
          trail
        );
      });
    }

    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      const before = src.slice(lastIdx, m.index);
      out += linkSegment(before);
      const tokenStr = m[0];
      const html = vault.items[Number(m[1])] || '';
      if (/^<a[\s>]/i.test(html) && !/<\/a>$/i.test(html)) {
        inAnchor++;
      } else if (/^<\/a>$/i.test(html)) {
        inAnchor = Math.max(0, inAnchor - 1);
      }
      out += tokenStr;
      lastIdx = tokenRe.lastIndex;
    }
    out += linkSegment(src.slice(lastIdx));
    return out;
  }

  /**
   * Apply escaping + Markdown emphasis + issue refs + line breaks on a vault-tokenized string.
   */
  function formatTextWithTokens(src, vault, allowRefs) {
    // Handle Markdown backslash escapes for ASCII punctuation
    let s = src.replace(/\\([\\`*_{}[\]()#+\-.!~<>|])/g, (_, ch) => vault.put(escapeHtml(ch)));

    // Escape remaining raw HTML characters (&, <, >, ", ')
    s = escapeHtml(s);

    // Bold + Italic: ***text***
    s = s.replace(/\*\*\*(?!\s)([^\n*](?:[^\n*]*?[^\s*])?)\*\*\*/g, '<strong><em>$1</em></strong>');

    // Bold: **text**
    s = s.replace(/\*\*(?!\s)([^\n*](?:[^\n*]*?[^\s*])?)\*\*/g, '<strong>$1</strong>');

    // Bold: __text__ (word-boundary safe so foo__bar__baz is not bolded)
    s = s.replace(/(^|[^\w])__(?!\s)([^\n_](?:[^\n_]*?[^\s_])?)__(?![\w])/g, '$1<strong>$2</strong>');

    // Italic: *text* (does not trigger on "2 * 3 * 4")
    s = s.replace(/(^|[^*])\*(?!\s|\*)([^\n*](?:[^\n*]*?[^\s*])?)\*(?!\*)/g, '$1<em>$2</em>');

    // Italic: _text_ (word-boundary safe so snake_case_var is NOT italicized, O(N) deterministic)
    s = s.replace(/(^|[^\w])_(?!\s|_)((?:[^\n_]|(?<=\w)_(?=\w))*?[^\s_])_(?![\w])/g, '$1<em>$2</em>');

    // Strikethrough: ~~text~~
    s = s.replace(/~~(?!\s)([^\n~](?:[^\n~]*?[^\s~])?)~~/g, '<del>$1</del>');

    // Issue / PR refs: #123 when at start or preceded by whitespace or '('
    if (allowRefs) {
      s = s.replace(/(^|[\s(])#(\d{1,5})\b/g, (_, pre, num) => {
        return pre + vault.put('<button type="button" class="ref" data-act="ref" data-n="' + num + '">#' + num + '</button>');
      });
    }

    // Single newlines -> <br>
    s = s.replace(/\n/g, '<br>');

    return s;
  }

  function renderInlineInner(raw, vault, allowLinks) {
    if (!raw) return '';
    let s = String(raw);
    const state = { openLinks: allowLinks ? 0 : 1 };
    s = extractInlineCode(s, vault);
    s = processInlineHtmlAndAngleLinks(s, vault, state);
    s = processMarkdownImagesAndLinks(s, vault, allowLinks);
    if (allowLinks) {
      s = autolinkBareUrls(s, vault);
    }
    s = formatTextWithTokens(s, vault, allowLinks);
    return s;
  }

  function renderInline(src) {
    if (src == null) return '';
    const norm = String(src).replace(/\r\n?/g, '\n');
    if (!norm) return '';
    const vault = makeVault(norm);
    const tokenized = renderInlineInner(norm, vault, true);
    return vault.restore(tokenized);
  }

  // -------------------- Block-Level Parsers --------------------

  const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})([^\n]*)$/;
  const HEADING_RE = /^[ ]{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
  const HR_RE = /^[ ]{0,3}(?:(-[ \t]*){3,}|(\*[ \t]*){3,}|(_[ \t]*){3,})$/;
  const BLOCKQUOTE_RE = /^[ ]{0,3}>[ ]?(.*)$/;
  const UL_RE = /^([ ]{0,3})([-*+])[ \t]+(.*)$/;
  const OL_RE = /^([ ]{0,3})(\d{1,9})[.)][ \t]+(.*)$/;
  const TABLE_SEP_RE = /^[ ]{0,3}\|?[ \t]*:?-{1,}:?[ \t]*(?:\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/;
  const DANGEROUS_BLOCK_RE = /^[ ]{0,3}<(script|style|iframe|object|embed|svg|math|form|noscript|template|xmp)(?=[\s/>]|$)/i;
  const DETAILS_OPEN_RE = /^[ ]{0,3}<details(?:\s[^>]*)?>/i;
  const TABLE_HTML_OPEN_RE = /^[ ]{0,3}<table(?:\s[^>]*)?>/i;

  function splitTableRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);

    const cells = [];
    let cur = '';
    let inCode = false;
    let tickCount = 0;

    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (!inCode && ch === '\\' && i + 1 < s.length && s[i + 1] === '|') {
        cur += '|';
        i++;
        continue;
      }
      if (ch === '`') {
        let run = 0;
        while (i + run < s.length && s[i + run] === '`') run++;
        if (!inCode) {
          inCode = true;
          tickCount = run;
        } else if (run === tickCount) {
          inCode = false;
          tickCount = 0;
        }
        cur += s.slice(i, i + run);
        i += run - 1;
        continue;
      }
      if (!inCode && ch === '|') {
        cells.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function isGfmTableStart(lines, idx) {
    if (idx + 1 >= lines.length) return false;
    const header = lines[idx];
    const sep = lines[idx + 1];
    if (!header.includes('|') || !sep.includes('|')) return false;
    if (!TABLE_SEP_RE.test(sep)) return false;
    const hCells = splitTableRow(header);
    const sCells = splitTableRow(sep);
    if (hCells.length === 0 || sCells.length === 0) return false;
    // Validate every separator cell matches :?-{1,}:?
    for (const sc of sCells) {
      if (!/^:?-{1,}:?$/.test(sc)) return false;
    }
    return true;
  }

  function parseTableAlign(sepCell) {
    const left = sepCell.startsWith(':');
    const right = sepCell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return '';
  }

  function isBlockStarter(lines, idx) {
    const line = lines[idx];
    if (!line || !line.trim()) return true;
    const fenceM = line.match(FENCE_OPEN_RE);
    if (fenceM && !(fenceM[1][0] === '`' && fenceM[2].includes('`'))) return true;
    if (HEADING_RE.test(line)) return true;
    if (HR_RE.test(line)) return true;
    if (BLOCKQUOTE_RE.test(line)) return true;
    if (UL_RE.test(line) || OL_RE.test(line)) return true;
    if (isGfmTableStart(lines, idx)) return true;
    if (DANGEROUS_BLOCK_RE.test(line)) return true;
    if (DETAILS_OPEN_RE.test(line)) return true;
    if (TABLE_HTML_OPEN_RE.test(line)) return true;
    return false;
  }

  /**
   * Collect lines for a multi-line HTML block element (e.g. <details>, <table>, <script>)
   * tracking tag nesting depth so nested tags match cleanly.
   */
  function collectHtmlBlock(lines, startIdx, tagName) {
    const lowerTag = tagName.toLowerCase();
    const openRe = new RegExp('<' + lowerTag + '(?=[\\s/>])[^>]*>', 'gi');
    const closeRe = new RegExp('<\\/' + lowerTag + '\\s*>', 'gi');
    let depth = 0;
    const collected = [];
    let i = startIdx;

    while (i < lines.length) {
      const line = lines[i];
      collected.push(line);

      let m;
      openRe.lastIndex = 0;
      while ((m = openRe.exec(line)) !== null) {
        if (!m[0].endsWith('/>')) depth++;
      }
      closeRe.lastIndex = 0;
      while (closeRe.exec(line) !== null) {
        depth--;
      }

      i++;
      if (depth <= 0) break;
    }

    return { text: collected.join('\n'), nextIdx: i };
  }

  /**
   * Render a `<details>...</details>` HTML block with sanitized attributes and Markdown body support.
   */
  function renderDetailsBlock(rawText, depth) {
    const openMatch = rawText.match(/^[ ]{0,3}<details(\s[^>]*)?>/i);
    if (!openMatch) return renderInline(rawText);

    const openBuilt = buildSafeOpenTag('details', openMatch[1] || '');
    const openHtml = openBuilt ? openBuilt.html : '<details>';

    let inner = rawText.slice(openMatch[0].length);
    // Strip matching final </details> if present
    inner = inner.replace(/<\/details\s*>[ \t]*$/i, '');

    let summaryHtml = '';
    const sumMatch = inner.match(/^\s*<summary(\s[^>]*)?>([\s\S]*?)<\/summary\s*>/i);
    if (sumMatch) {
      const sumBuilt = buildSafeOpenTag('summary', sumMatch[1] || '');
      const sumOpen = sumBuilt ? sumBuilt.html : '<summary>';
      summaryHtml = sumOpen + renderInline(sumMatch[2].trim()) + '</summary>';
      inner = inner.slice(sumMatch[0].length);
    }

    const bodyTrimmed = inner.trim();
    let bodyHtml = '';
    if (bodyTrimmed) {
      // If multi-line or contains block markdown, parse as blocks; otherwise inline or paragraph
      if (bodyTrimmed.includes('\n') || /^[ ]{0,3}(#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t]|>|```|~~~|\|)/m.test(bodyTrimmed)) {
        bodyHtml = parseBlocks(bodyTrimmed.split('\n'), depth + 1);
      } else {
        bodyHtml = renderInline(bodyTrimmed);
      }
    }

    return openHtml + summaryHtml + bodyHtml + '</details>';
  }

  /**
   * Render an HTML `<table>...</table>` block through the safe allowlist sanitizer and wrap in `.md-table-wrap`.
   */
  function renderHtmlTableBlock(rawText) {
    // Strip whitespace-only gaps between table structural tags so white-space:pre-wrap never inserts blank rows
    const compact = rawText.replace(/>\s+</g, '><').trim();
    const safe = renderInline(compact);
    if (!safe.includes('<table')) return safe;
    return '<div class="md-table-wrap">' + safe + '</div>';
  }

  function renderListItem(itemLines, isOrdered, depth) {
    // Check for GFM task list item on unordered lists
    let prefixHtml = '';
    const lines = itemLines.slice();
    if (!isOrdered && lines.length > 0) {
      const taskM = lines[0].match(/^\[( |x|X)\][ \t]+(.*)$/);
      if (taskM) {
        const checked = taskM[1].toLowerCase() === 'x';
        prefixHtml = checked
          ? '<span class="md-task md-task-done" aria-label="checked">&#9745;</span> '
          : '<span class="md-task" aria-label="unchecked">&#9744;</span> ';
        lines[0] = taskM[2];
      }
    }

    // Detect if there are nested list lines or block-level children inside this item
    const hasNestedBlock =
      depth < MAX_NESTING_DEPTH &&
      lines.length > 1 &&
      lines.slice(1).some((l) => UL_RE.test(l) || OL_RE.test(l) || FENCE_OPEN_RE.test(l) || BLOCKQUOTE_RE.test(l));

    if (hasNestedBlock) {
      // Render leading inline lines before the first nested block, then recursively parse the rest
      let splitAt = 1;
      while (
        splitAt < lines.length &&
        !(UL_RE.test(lines[splitAt]) || OL_RE.test(lines[splitAt]) || FENCE_OPEN_RE.test(lines[splitAt]) || BLOCKQUOTE_RE.test(lines[splitAt]))
      ) {
        splitAt++;
      }
      const headText = lines.slice(0, splitAt).join('\n').trim();
      const tailBlocks = parseBlocks(lines.slice(splitAt), depth + 1);
      return '<li>' + prefixHtml + renderInline(headText) + tailBlocks + '</li>';
    }

    const joined = lines.map((l) => l.trim()).join('\n').trim();
    return '<li>' + prefixHtml + renderInline(joined) + '</li>';
  }

  function parseBlocks(lines, depth) {
    const out = [];
    const len = lines.length;
    let i = 0;

    while (i < len) {
      const line = lines[i];

      // 1. Blank lines
      if (!line.trim()) {
        i++;
        continue;
      }

      // 2. Fenced code block (``` or ~~~)
      const fenceM = line.match(FENCE_OPEN_RE);
      if (fenceM && !(fenceM[1][0] === '`' && fenceM[2].includes('`'))) {
        const fenceChar = fenceM[1][0];
        const fenceLen = fenceM[1].length;
        const info = fenceM[2].trim();
        const langToken = info.split(/\s+/)[0] || '';
        const lang = /^[A-Za-z0-9_.+#-]{1,32}$/.test(langToken) ? langToken : 'text';
        const closeRe = new RegExp('^[ ]{0,3}' + (fenceChar === '`' ? '`' : '~') + '{' + fenceLen + ',}[ \\t]*$');

        const codeLines = [];
        i++;
        while (i < len && !closeRe.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < len) i++; // consume closing fence

        out.push(
          '<div class="code"><div class="codeh"><span>' +
            escapeHtml(lang) +
            '</span><button type="button" data-act="copycode">Copy</button></div><pre><code>' +
            escapeHtml(codeLines.join('\n')) +
            '</code></pre></div>'
        );
        continue;
      }

      // 3. Dangerous raw HTML block (<script>, <style>, <iframe>, <svg>, <object>, <embed>, <form>, etc.)
      const dangerM = line.match(DANGEROUS_BLOCK_RE);
      if (dangerM) {
        const tag = dangerM[1].toLowerCase();
        const closeTagRe = new RegExp('<\\/' + tag + '\\s*>', 'i');
        // Check if a matching closing tag exists on this or a subsequent line
        let hasClose = false;
        for (let k = i; k < len; k++) {
          if (closeTagRe.test(lines[k])) {
            hasClose = true;
            break;
          }
        }
        if (hasClose) {
          const collected = collectHtmlBlock(lines, i, tag);
          i = collected.nextIdx;
          const remainder = renderInline(collected.text).trim();
          if (remainder) out.push('<p>' + remainder + '</p>');
        } else {
          // Unclosed dangerous tag: neutralize this line without swallowing later paragraphs
          const remainder = renderInline(line).trim();
          if (remainder) out.push('<p>' + remainder + '</p>');
          i++;
        }
        continue;
      }

      // 4. Safe HTML <details> block
      if (DETAILS_OPEN_RE.test(line) && depth < MAX_NESTING_DEPTH) {
        const collected = collectHtmlBlock(lines, i, 'details');
        i = collected.nextIdx;
        out.push(renderDetailsBlock(collected.text, depth));
        continue;
      }

      // 5. Safe HTML <table> block
      if (TABLE_HTML_OPEN_RE.test(line)) {
        const collected = collectHtmlBlock(lines, i, 'table');
        i = collected.nextIdx;
        const rendered = renderHtmlTableBlock(collected.text);
        if (rendered) out.push(rendered);
        continue;
      }

      // 6. ATX Headings (# through ######)
      const headM = line.match(HEADING_RE);
      if (headM) {
        const level = headM[1].length;
        out.push('<h' + level + ' class="md-h' + level + '">' + renderInline(headM[2].trim()) + '</h' + level + '>');
        i++;
        continue;
      }

      // 7. Horizontal rule (---, ***, ___)
      if (HR_RE.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      // 8. GFM Table
      if (isGfmTableStart(lines, i)) {
        const headers = splitTableRow(lines[i]);
        const aligns = splitTableRow(lines[i + 1]).map(parseTableAlign);
        const colCount = headers.length;
        i += 2;

        const bodyRows = [];
        while (i < len && lines[i].trim() && lines[i].includes('|') && !FENCE_OPEN_RE.test(lines[i]) && !HEADING_RE.test(lines[i])) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }

        let html = '<div class="md-table-wrap"><table class="md-table"><thead><tr>';
        for (let c = 0; c < colCount; c++) {
          const al = aligns[c];
          const cls = al ? ' class="md-align-' + al + '"' : '';
          html += '<th' + cls + '>' + renderInline(headers[c] || '') + '</th>';
        }
        html += '</tr></thead>';
        if (bodyRows.length > 0) {
          html += '<tbody>';
          for (const row of bodyRows) {
            html += '<tr>';
            for (let c = 0; c < colCount; c++) {
              const al = aligns[c];
              const cls = al ? ' class="md-align-' + al + '"' : '';
              html += '<td' + cls + '>' + renderInline(row[c] || '') + '</td>';
            }
            html += '</tr>';
          }
          html += '</tbody>';
        }
        html += '</table></div>';
        out.push(html);
        continue;
      }

      // 9. Blockquote (> ...)
      if (BLOCKQUOTE_RE.test(line)) {
        const qLines = [];
        while (i < len) {
          const qm = lines[i].match(BLOCKQUOTE_RE);
          if (qm) {
            qLines.push(qm[1]);
            i++;
          } else {
            break;
          }
        }
        const innerHtml =
          depth < MAX_NESTING_DEPTH
            ? parseBlocks(qLines, depth + 1)
            : '<p>' + renderInline(qLines.join('\n')) + '</p>';
        if (innerHtml) {
          out.push('<blockquote>' + innerHtml + '</blockquote>');
        }
        continue;
      }

      // 10. Unordered or Ordered List
      const ulM = line.match(UL_RE);
      const olM = !ulM ? line.match(OL_RE) : null;
      if (ulM || olM) {
        const isOrdered = Boolean(olM);
        const startNum = isOrdered ? parseInt(olM[2], 10) : 1;
        const baseIndent = (isOrdered ? olM[1] : ulM[1]).length;
        const items = [];

        while (i < len) {
          const curLine = lines[i];
          if (!curLine.trim()) {
            // Check if list continues after a single blank line
            if (i + 1 < len) {
              const nextLine = lines[i + 1];
              const nextMatch = isOrdered ? nextLine.match(OL_RE) : nextLine.match(UL_RE);
              if (nextMatch && nextMatch[1].length <= baseIndent + 1 && !HR_RE.test(nextLine)) {
                i++;
                continue;
              }
            }
            break;
          }

          if (HR_RE.test(curLine)) break;

          const itemMatch = isOrdered ? curLine.match(OL_RE) : curLine.match(UL_RE);
          if (itemMatch && itemMatch[1].length <= baseIndent + 1) {
            const markerWidth = itemMatch[0].length - itemMatch[3].length;
            const itemLines = [itemMatch[3]];
            i++;
            // Gather multi-line continuation lines belonging to this list item
            while (i < len) {
              const cont = lines[i];
              if (!cont.trim()) break;
              if (HR_RE.test(cont)) break;

              // Check indented continuation (2+ spaces or tab) — belongs to current item (may be nested list)
              const indentM = cont.match(/^([ ]{2,}|\t)(.*)$/);
              if (indentM) {
                const dedented =
                  indentM[1] === '\t'
                    ? indentM[2]
                    : cont.slice(Math.min(markerWidth, indentM[1].length));
                itemLines.push(dedented);
                i++;
                continue;
              }

              // Stop if a new top-level block or sibling list item starts
              if (isBlockStarter(lines, i)) break;

              // Lazy continuation line of the same list item
              itemLines.push(cont.trim());
              i++;
            }
            items.push(itemLines);
            continue;
          }

          break;
        }

        const tag = isOrdered ? 'ol' : 'ul';
        const startAttr = isOrdered && startNum !== 1 ? ' start="' + startNum + '"' : '';
        out.push(
          '<' +
            tag +
            startAttr +
            '>' +
            items.map((it) => renderListItem(it, isOrdered, depth)).join('') +
            '</' +
            tag +
            '>'
        );
        continue;
      }

      // 11. Paragraph
      const pLines = [line];
      i++;
      while (i < len && !isBlockStarter(lines, i)) {
        pLines.push(lines[i]);
        i++;
      }
      const pHtml = renderInline(pLines.join('\n')).trim();
      if (pHtml) {
        out.push('<p>' + pHtml + '</p>');
      }
    }

    return out.join('');
  }

  /**
   * Render full GitHub-Flavored Markdown + Safe HTML document into sanitized HTML.
   */
  function render(src) {
    if (src == null) return '';
    const norm = String(src).replace(/\r\n?/g, '\n');
    if (!norm.trim()) return '';
    return parseBlocks(norm.split('\n'), 0);
  }

  return Object.freeze({
    render,
    renderInline,
    escapeHtml,
    sanitizeUrl,
    safeHttpUrl,
    safeMediaUrl,
  });
});
