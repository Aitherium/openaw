// Zero-dependency LinkedIn profile file importer (PDF / ZIP / CSV / TXT / MD).
// Uses Web Standard DecompressionStream so it runs identically in Cloudflare
// Workers and Node 20+ without native or WASM dependencies.

export const MAX_LINKEDIN_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_ZIP_ENTRIES_SCAN = 500;
const MAX_ZIP_MEMBER_BYTES = 2 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 6 * 1024 * 1024;
const MAX_PDF_TEXT_CHARS = 120_000;
const MAX_PDF_STREAMS = 400;

const WANTED_ZIP_CSVS = new Set([
  "profile.csv",
  "skills.csv",
  "positions.csv",
  "projects.csv",
  "languages.csv",
]);

const LI_URL_RE = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/([A-Za-z0-9][A-Za-z0-9._%-]{1,99})/i;
const LI_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._%-]{1,99}$/;

export function canonicalLinkedInUrl(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const m = text.match(LI_URL_RE);
  let slug = "";
  let host = "www.linkedin.com";
  if (m) {
    slug = m[1].replace(/[.,;)\]]+$/, "").replace(/\/+$/, "");
    if (/^https?:\/\/linkedin\.com\/in\//i.test(m[0])) host = "linkedin.com";
  } else if (/^in\//i.test(text)) {
    slug = text.slice(3).split(/[/?#]/)[0].trim();
  } else {
    return "";
  }
  return LI_SLUG_RE.test(slug) ? `https://${host}/in/${slug}` : "";
}

async function inflateBytes(compressed, format, maxOutBytes = MAX_ZIP_MEMBER_BYTES) {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(compressed).then(() => writer.close()).catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        total += value.byteLength;
        if (total > maxOutBytes) {
          await reader.cancel().catch(() => {});
          throw new Error("Compressed entry exceeds maximum allowed size");
        }
        chunks.push(value);
      }
    }
  } finally {
    await writePromise;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function inflateFlateStream(rawBytes, maxOutBytes = MAX_ZIP_MEMBER_BYTES) {
  // Try exact bytes first (important when the zlib Adler-32 trailer itself ends in 0x0a or 0x0d),
  // then strip at most one trailing PDF EOL marker (\r\n, \n, or \r) before endstream.
  const candidates = [rawBytes];
  const n = rawBytes.byteLength;
  if (n >= 2 && rawBytes[n - 2] === 0x0d && rawBytes[n - 1] === 0x0a) {
    candidates.push(rawBytes.subarray(0, n - 2));
  }
  if (n >= 1 && (rawBytes[n - 1] === 0x0a || rawBytes[n - 1] === 0x0d)) {
    candidates.push(rawBytes.subarray(0, n - 1));
  }
  let lastErr;
  for (const slice of candidates) {
    for (const fmt of ["deflate", "deflate-raw"]) {
      try {
        return await inflateBytes(slice, fmt, maxOutBytes);
      } catch (err) {
        lastErr = err;
      }
    }
  }
  throw lastErr || new Error("FlateDecode stream failed");
}

export async function extractZipCsvs(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (buf.byteLength < 22) throw new Error("ZIP archive is truncated or empty");
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  // Locate End of Central Directory record (0x06054b50).
  const minOffset = Math.max(0, buf.byteLength - 65557);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Could not open ZIP archive (missing central directory)");

  const cdEntries = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (cdOffset + cdSize > buf.byteLength) {
    throw new Error("ZIP central directory is out of bounds");
  }

  const dec = new TextDecoder("utf-8", { fatal: false });
  const files = new Map();
  let pos = cdOffset;
  let totalRead = 0;
  const limit = Math.min(cdEntries, MAX_ZIP_ENTRIES_SCAN);

  for (let n = 0; n < limit && pos + 46 <= buf.byteLength; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOff = view.getUint32(pos + 42, true);

    const nameBytes = buf.subarray(pos + 46, pos + 46 + nameLen);
    const fullName = dec.decode(nameBytes);
    pos += 46 + nameLen + extraLen + commentLen;

    if (fullName.endsWith("/")) continue;
    const base = fullName.split(/[\\/]/).pop().toLowerCase();
    if (!WANTED_ZIP_CSVS.has(base) || files.has(base)) continue;
    if (uncompSize > MAX_ZIP_MEMBER_BYTES || compSize > MAX_ZIP_MEMBER_BYTES) continue;
    if (totalRead + uncompSize > MAX_ZIP_TOTAL_BYTES) break;

    if (localOff + 30 > buf.byteLength || view.getUint32(localOff, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.byteLength) continue;

    const rawEntry = buf.subarray(dataStart, dataEnd);
    let plain;
    if (method === 0) {
      plain = rawEntry;
    } else if (method === 8) {
      plain = await inflateBytes(rawEntry, "deflate-raw", MAX_ZIP_MEMBER_BYTES);
    } else {
      continue;
    }
    totalRead += plain.byteLength;
    if (totalRead > MAX_ZIP_TOTAL_BYTES) break;
    files.set(base, dec.decode(plain));
  }
  return files;
}

// --- Lightweight PDF text extractor (FlateDecode + Type0 /ToUnicode CMaps + ObjStm) ---

function bytesToLatin1(bytes) {
  let out = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += step) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.byteLength, i + step)));
  }
  return out;
}

function decodeHexToUnicode(hex) {
  const clean = hex.replace(/\s+/g, "");
  if (!clean || clean.length % 2 !== 0) return "";
  if (clean.length === 2) {
    return String.fromCharCode(parseInt(clean, 16));
  }
  let out = "";
  for (let i = 0; i + 4 <= clean.length; i += 4) {
    out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
  }
  return out;
}

function parseCMap(cmapText) {
  const map = new Map();
  let codeHexLen = 4;

  // Parse beginbfchar ... endbfchar
  const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m;
  while ((m = bfcharRe.exec(cmapText)) !== null) {
    const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let p;
    while ((p = pairRe.exec(m[1])) !== null) {
      const src = p[1].toUpperCase();
      codeHexLen = src.length;
      map.set(src, decodeHexToUnicode(p[2]));
    }
  }

  // Parse beginbfrange ... endbfrange
  const bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfrangeRe.exec(cmapText)) !== null) {
    const block = m[1];
    // Array form: <start> <end> [<u1> <u2> ...]
    const arrRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g;
    let r;
    while ((r = arrRe.exec(block)) !== null) {
      const start = parseInt(r[1], 16);
      const end = parseInt(r[2], 16);
      const width = r[1].length;
      codeHexLen = width;
      const targets = [...r[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
      for (let i = 0; i <= Math.min(end - start, targets.length - 1, 512); i++) {
        const key = (start + i).toString(16).toUpperCase().padStart(width, "0");
        map.set(key, decodeHexToUnicode(targets[i]));
      }
    }
    // Scalar form: <start> <end> <destStart>
    const scalarRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    while ((r = scalarRe.exec(block)) !== null) {
      const start = parseInt(r[1], 16);
      const end = parseInt(r[2], 16);
      const destStart = parseInt(r[3], 16);
      const width = r[1].length;
      codeHexLen = width;
      const destWidth = r[3].length;
      for (let i = 0; i <= Math.min(end - start, 512); i++) {
        const key = (start + i).toString(16).toUpperCase().padStart(width, "0");
        const dstHex = (destStart + i).toString(16).toUpperCase().padStart(destWidth, "0");
        map.set(key, decodeHexToUnicode(dstHex));
      }
    }
  }

  return map.size ? { map, codeHexLen } : null;
}

function decodePdfLiteralString(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    i++;
    if (i >= raw.length) break;
    const nxt = raw[i];
    if (nxt === "n") out += "\n";
    else if (nxt === "r") out += "\r";
    else if (nxt === "t") out += "\t";
    else if (nxt === "b") out += "\b";
    else if (nxt === "f") out += "\f";
    else if (nxt === "(" || nxt === ")" || nxt === "\\") out += nxt;
    else if (nxt === "\r") {
      if (raw[i + 1] === "\n") i++;
    } else if (nxt === "\n") {
      // line continuation
    } else if (nxt >= "0" && nxt <= "7") {
      let oct = nxt;
      if (raw[i + 1] >= "0" && raw[i + 1] <= "7") { oct += raw[++i]; }
      if (raw[i + 1] >= "0" && raw[i + 1] <= "7") { oct += raw[++i]; }
      out += String.fromCharCode(parseInt(oct, 8) & 0xff);
    } else {
      out += nxt;
    }
  }
  return out;
}

function decodePdfHexString(hex, cmap) {
  const clean = hex.replace(/\s+/g, "").toUpperCase();
  if (!clean) return "";
  const padded = clean.length % 2 === 1 ? clean + "0" : clean;

  if (cmap && cmap.map.size) {
    const step = cmap.codeHexLen || 4;
    let out = "";
    let hits = 0;
    for (let i = 0; i + step <= padded.length; i += step) {
      const code = padded.slice(i, i + step);
      const mapped = cmap.map.get(code);
      if (mapped !== undefined) {
        out += mapped;
        hits++;
      } else {
        const v = parseInt(code, 16);
        if (v >= 0x20 && v <= 0x7e) out += String.fromCharCode(v);
      }
    }
    if (hits > 0) return out;
  }

  // UTF-16BE with BOM
  if (padded.startsWith("FEFF")) {
    return decodeHexToUnicode(padded.slice(4));
  }
  // Plain 1-byte Latin/ASCII hex
  let ascii = "";
  for (let i = 0; i + 2 <= padded.length; i += 2) {
    const v = parseInt(padded.slice(i, i + 2), 16);
    if (v === 0x09 || v === 0x0a || v === 0x0d || (v >= 0x20 && v <= 0xff)) {
      ascii += String.fromCharCode(v);
    }
  }
  return ascii;
}

function decodeWithOptionalCMap(literalStr, cmap) {
  if (!cmap || !cmap.map.size) return literalStr;
  const stepBytes = Math.max(1, Math.floor((cmap.codeHexLen || 2) / 2));
  let out = "";
  let hits = 0;
  for (let i = 0; i + stepBytes <= literalStr.length; i += stepBytes) {
    let hex = "";
    for (let b = 0; b < stepBytes; b++) {
      hex += (literalStr.charCodeAt(i + b) & 0xff).toString(16).toUpperCase().padStart(2, "0");
    }
    const mapped = cmap.map.get(hex);
    if (mapped !== undefined) {
      out += mapped;
      hits++;
    } else if (stepBytes === 1) {
      out += literalStr[i];
    }
  }
  return hits > 0 ? out : literalStr;
}

function tokenizeContentStream(content) {
  const tokens = [];
  const len = content.length;
  let i = 0;
  while (i < len) {
    const ch = content[i];
    if (ch <= " ") { i++; continue; }
    // Comment
    if (ch === "%") {
      while (i < len && content[i] !== "\n" && content[i] !== "\r") i++;
      continue;
    }
    // Literal string (...)
    if (ch === "(") {
      let depth = 1;
      let start = ++i;
      let buf = "";
      while (i < len && depth > 0) {
        const c = content[i];
        if (c === "\\") {
          buf += content.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (c === "(") depth++;
        else if (c === ")") {
          depth--;
          if (depth === 0) { i++; break; }
        }
        buf += c;
        i++;
      }
      tokens.push({ t: "str", v: decodePdfLiteralString(buf) });
      continue;
    }
    // Hex string <...> or dict <<...>>
    if (ch === "<") {
      if (content[i + 1] === "<") {
        // Skip inline dict
        let depth = 1;
        i += 2;
        while (i < len && depth > 0) {
          if (content[i] === "<" && content[i + 1] === "<") { depth++; i += 2; }
          else if (content[i] === ">" && content[i + 1] === ">") { depth--; i += 2; }
          else i++;
        }
        continue;
      }
      i++;
      const start = i;
      while (i < len && content[i] !== ">") i++;
      tokens.push({ t: "hex", v: content.slice(start, i) });
      if (content[i] === ">") i++;
      continue;
    }
    // Array [ ... ]
    if (ch === "[" || ch === "]") {
      tokens.push({ t: ch, v: ch });
      i++;
      continue;
    }
    // Name /Foo
    if (ch === "/") {
      const start = i++;
      while (i < len && !/[\s<>\[\]()/{}%]/.test(content[i])) i++;
      tokens.push({ t: "name", v: content.slice(start + 1, i) });
      continue;
    }
    // Number or operator
    const start = i;
    while (i < len && !/[\s<>\[\]()/{}%]/.test(content[i])) i++;
    const word = content.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ t: "num", v: parseFloat(word) });
    } else {
      tokens.push({ t: "op", v: word });
    }
  }
  return tokens;
}

function extractTextFromContentStream(content, fontCmaps, fallbackCmap) {
  if (!content.includes("Tj") && !content.includes("TJ") && !content.includes("BT")) {
    return "";
  }
  const tokens = tokenizeContentStream(content);
  const lines = [];
  let curLine = "";
  let inText = false;
  let activeFont = "";
  let lastY = null;
  let lastX = null;
  const operands = [];

  const flushLine = () => {
    const trimmed = curLine.replace(/[ \t]+/g, " ").trim();
    if (trimmed) lines.push(trimmed);
    curLine = "";
  };

  const resolveCmap = () => (activeFont && fontCmaps.get(activeFont)) || fallbackCmap || null;

  const appendTokenText = (tok) => {
    const cmap = resolveCmap();
    if (tok.t === "str") {
      curLine += decodeWithOptionalCMap(tok.v, cmap);
    } else if (tok.t === "hex") {
      curLine += decodePdfHexString(tok.v, cmap);
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.t === "[") {
      const items = [];
      i++;
      while (i < tokens.length && tokens[i].t !== "]") {
        items.push(tokens[i]);
        i++;
      }
      operands.push({ t: "arr", v: items });
      continue;
    }
    if (tok.t !== "op") {
      operands.push(tok);
      continue;
    }

    const op = tok.v;
    if (op === "BT") {
      inText = true;
      lastY = null;
      lastX = null;
    } else if (op === "ET") {
      if (inText) flushLine();
      inText = false;
    } else if (op === "Tf") {
      const nameTok = operands.length >= 2 ? operands[operands.length - 2] : null;
      if (nameTok && nameTok.t === "name") activeFont = nameTok.v;
    } else if (inText && (op === "Td" || op === "TD")) {
      const dy = operands.length >= 1 && operands[operands.length - 1].t === "num" ? operands[operands.length - 1].v : 0;
      const dx = operands.length >= 2 && operands[operands.length - 2].t === "num" ? operands[operands.length - 2].v : 0;
      if (Math.abs(dy) >= 2) {
        flushLine();
      } else if (dx > 12 && curLine && !curLine.endsWith(" ")) {
        curLine += " ";
      }
      if (lastY !== null) lastY += dy;
      if (lastX !== null) lastX += dx;
    } else if (inText && op === "Tm") {
      const y = operands.length >= 1 && operands[operands.length - 1].t === "num" ? operands[operands.length - 1].v : null;
      const x = operands.length >= 2 && operands[operands.length - 2].t === "num" ? operands[operands.length - 2].v : null;
      if (y !== null && lastY !== null && Math.abs(y - lastY) >= 2) {
        flushLine();
      } else if (x !== null && lastX !== null && Math.abs(x - lastX) > 40 && curLine && !curLine.endsWith(" ")) {
        curLine += " ";
      }
      if (y !== null) lastY = y;
      if (x !== null) lastX = x;
    } else if (inText && op === "T*") {
      flushLine();
    } else if (inText && (op === "Tj" || op === "'" || op === '"')) {
      if (op === "'" || op === '"') flushLine();
      const sTok = operands[operands.length - 1];
      if (sTok) appendTokenText(sTok);
    } else if (inText && op === "TJ") {
      const arrTok = operands[operands.length - 1];
      if (arrTok && arrTok.t === "arr") {
        for (const item of arrTok.v) {
          if (item.t === "num") {
            if (item.v <= -120 && curLine && !curLine.endsWith(" ")) curLine += " ";
          } else {
            appendTokenText(item);
          }
        }
      }
    }
    operands.length = 0;
  }
  flushLine();
  return lines.join("\n");
}

function parsePdfObjects(latin1, bytes) {
  const objects = new Map();
  const objRe = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  let count = 0;
  while ((m = objRe.exec(latin1)) !== null && count < MAX_PDF_STREAMS * 4) {
    count++;
    const num = parseInt(m[1], 10);
    const bodyStart = m.index + m[0].length;
    const endObjIdx = latin1.indexOf("endobj", bodyStart);
    if (endObjIdx < 0) break;
    const rawBody = latin1.slice(bodyStart, endObjIdx);
    const streamMatch = rawBody.match(/\bstream\r?\n/);
    if (streamMatch) {
      const dict = rawBody.slice(0, streamMatch.index);
      const streamDataStart = bodyStart + streamMatch.index + streamMatch[0].length;
      const endStreamRel = rawBody.lastIndexOf("endstream");
      const fallbackEnd = endStreamRel > streamMatch.index
        ? bodyStart + endStreamRel
        : endObjIdx;
      const lenMatch = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      const explicitEnd = lenMatch ? streamDataStart + parseInt(lenMatch[1], 10) : 0;
      const streamDataEnd = (explicitEnd > streamDataStart && explicitEnd <= fallbackEnd)
        ? explicitEnd
        : fallbackEnd;
      objects.set(num, {
        num,
        dict,
        streamBytes: bytes.subarray(streamDataStart, Math.max(streamDataStart, streamDataEnd)),
      });
    } else {
      objects.set(num, { num, dict: rawBody, streamBytes: null });
    }
    objRe.lastIndex = endObjIdx + 6;
  }
  return objects;
}

export async function extractPdfText(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (buf.byteLength < 8) return { text: "", encrypted: false };
  const latin1 = bytesToLatin1(buf);

  // Detect encrypted PDFs via trailer/dictionary /Encrypt entry.
  if (/\/Encrypt\s+(?:\d+\s+\d+\s+R|<<)/.test(latin1)) {
    return { text: "", encrypted: true };
  }

  const objects = parsePdfObjects(latin1, buf);
  const decodedStreams = new Map();

  // First pass: decompress /FlateDecode streams (including /ObjStm for PDF 1.5+).
  let streamCount = 0;
  for (const [num, obj] of objects.entries()) {
    if (!obj.streamBytes || streamCount >= MAX_PDF_STREAMS) continue;
    streamCount++;
    const isFlate = /\/FlateDecode\b/.test(obj.dict);
    const isImage = /\/Subtype\s*\/Image\b/.test(obj.dict);
    if (isImage) continue;
    try {
      const plainBytes = isFlate
        ? await inflateFlateStream(obj.streamBytes, MAX_ZIP_MEMBER_BYTES)
        : obj.streamBytes;
      const text = bytesToLatin1(plainBytes);
      decodedStreams.set(num, text);

      // Unpack compressed /ObjStm objects (used by Chromium Save-as-PDF).
      if (/\/Type\s*\/ObjStm\b/.test(obj.dict)) {
        const firstM = obj.dict.match(/\/First\s+(\d+)/);
        const nM = obj.dict.match(/\/N\s+(\d+)/);
        if (firstM && nM) {
          const first = parseInt(firstM[1], 10);
          const nObjs = parseInt(nM[1], 10);
          const hdrTokens = text.slice(0, first).trim().split(/\s+/).map(Number);
          for (let k = 0; k < nObjs && k * 2 + 1 < hdrTokens.length; k++) {
            const oNum = hdrTokens[k * 2];
            const oOff = first + hdrTokens[k * 2 + 1];
            const nextOff = (k + 1 < nObjs && (k + 1) * 2 + 1 < hdrTokens.length)
              ? first + hdrTokens[(k + 1) * 2 + 1]
              : text.length;
            if (!objects.has(oNum)) {
              objects.set(oNum, { num: oNum, dict: text.slice(oOff, nextOff), streamBytes: null });
            }
          }
        }
      }
    } catch {
      // Skip unreadable stream cleanly
    }
  }

  // Second pass: collect /ToUnicode CMaps by object number and map Font resource names -> CMap.
  const cmapsByObj = new Map();
  let firstCmap = null;
  for (const [num, txt] of decodedStreams.entries()) {
    if (txt.includes("begincmap") || txt.includes("beginbfchar") || txt.includes("beginbfrange")) {
      const parsed = parseCMap(txt);
      if (parsed) {
        cmapsByObj.set(num, parsed);
        if (!firstCmap) firstCmap = parsed;
      }
    }
  }

  // Map Font object -> ToUnicode CMap object
  const fontObjToCmap = new Map();
  for (const [num, obj] of objects.entries()) {
    const tu = obj.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
    if (tu) {
      const cmap = cmapsByObj.get(parseInt(tu[1], 10));
      if (cmap) fontObjToCmap.set(num, cmap);
    }
  }

  // Map Font resource alias (/F1, /TT0, /C0_0) -> CMap from page/resource dicts.
  const fontNameToCmap = new Map();
  for (const obj of objects.values()) {
    const fontBlockRe = /\/([A-Za-z0-9_.-]+)\s+(\d+)\s+\d+\s+R/g;
    let fm;
    while ((fm = fontBlockRe.exec(obj.dict)) !== null) {
      const targetNum = parseInt(fm[2], 10);
      if (fontObjToCmap.has(targetNum)) {
        fontNameToCmap.set(fm[1], fontObjToCmap.get(targetNum));
      }
    }
  }

  // Third pass: extract text from page content streams in page order when possible,
  // falling back to all non-CMap content streams.
  const orderedContentNums = [];
  const seenContent = new Set();
  for (const obj of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(obj.dict) || /\/Type\s*\/Pages\b/.test(obj.dict)) continue;
    const single = obj.dict.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
    if (single) {
      const n = parseInt(single[1], 10);
      if (!seenContent.has(n)) { seenContent.add(n); orderedContentNums.push(n); }
    } else {
      const arrM = obj.dict.match(/\/Contents\s*\[([\s\S]*?)\]/);
      if (arrM) {
        for (const r of arrM[1].matchAll(/(\d+)\s+\d+\s+R/g)) {
          const n = parseInt(r[1], 10);
          if (!seenContent.has(n)) { seenContent.add(n); orderedContentNums.push(n); }
        }
      }
    }
  }
  if (!orderedContentNums.length) {
    for (const num of decodedStreams.keys()) {
      if (!cmapsByObj.has(num)) orderedContentNums.push(num);
    }
  }

  const outParts = [];
  let totalChars = 0;
  for (const num of orderedContentNums) {
    const streamText = decodedStreams.get(num);
    if (!streamText || cmapsByObj.has(num)) continue;
    const extracted = extractTextFromContentStream(streamText, fontNameToCmap, firstCmap);
    if (extracted) {
      outParts.push(extracted);
      totalChars += extracted.length;
      if (totalChars >= MAX_PDF_TEXT_CHARS) break;
    }
  }

  const joined = outParts.join("\n").slice(0, MAX_PDF_TEXT_CHARS);
  return { text: joined, encrypted: false };
}

export async function parseLinkedInFile({ filename = "", bytes, linkedinUrl = "" }) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!buf.byteLength) {
    return { ok: false, error: "The uploaded file was empty." };
  }
  if (buf.byteLength > MAX_LINKEDIN_UPLOAD_BYTES) {
    return { ok: false, error: "File exceeds the 5 MB limit. Upload a LinkedIn Save-to-PDF, CSV, or smaller Data Export ZIP." };
  }

  const lower = String(filename || "").trim().toLowerCase();
  const isZip = lower.endsWith(".zip") || (buf.byteLength >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04);
  const isPdf = lower.endsWith(".pdf") || (buf.byteLength >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46);

  if (isZip) {
    let entries;
    try {
      entries = await extractZipCsvs(buf);
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : "Could not read that LinkedIn .zip export." };
    }
    if (!entries.size) {
      return {
        ok: false,
        error: "No LinkedIn CSVs (Profile.csv, Skills.csv, Positions.csv) were found inside that .zip archive.",
      };
    }
    return {
      ok: true,
      source: "linkedin_zip",
      profileCsv: entries.get("profile.csv") || "",
      skillsCsv: entries.get("skills.csv") || "",
      positionsCsv: entries.get("positions.csv") || "",
      projectsCsv: entries.get("projects.csv") || "",
      languagesCsv: entries.get("languages.csv") || "",
      linkedinUrl: canonicalLinkedInUrl(linkedinUrl) || linkedinUrl || "",
    };
  }

  if (isPdf) {
    const { text, encrypted } = await extractPdfText(buf);
    if (encrypted) {
      return {
        ok: false,
        error: "That PDF is encrypted/password-protected. Export via LinkedIn More → Save to PDF or upload a LinkedIn Data Export (.zip / .csv).",
      };
    }
    if (!text.trim()) {
      return {
        ok: false,
        error: "Could not extract text from that PDF (it may be scanned/image-only). Try LinkedIn's More → Save to PDF, Data Export .zip/.csv, or paste your profile text.",
      };
    }
    return {
      ok: true,
      source: "linkedin_pdf",
      pasteText: text,
      linkedinUrl: canonicalLinkedInUrl(linkedinUrl) || canonicalLinkedInUrl(text) || linkedinUrl || "",
    };
  }

  const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  if (lower.endsWith(".csv")) {
    const head = (text.split(/\r?\n/, 1)[0] || "").toLowerCase();
    const isSkills = lower.includes("skill") || (/^name\s*$/i.test(head.trim()));
    const isPositions = lower.includes("position") || (head.includes("company") && head.includes("title"));
    const isProjects = lower.includes("project");
    const isLanguages = lower.includes("language");
    return {
      ok: true,
      source: "linkedin_csv",
      profileCsv: (!isSkills && !isPositions && !isProjects && !isLanguages) ? text : "",
      skillsCsv: isSkills ? text : "",
      positionsCsv: isPositions ? text : "",
      projectsCsv: isProjects ? text : "",
      languagesCsv: isLanguages ? text : "",
      linkedinUrl: canonicalLinkedInUrl(linkedinUrl) || linkedinUrl || "",
    };
  }

  return {
    ok: true,
    source: "linkedin_text",
    pasteText: text,
    linkedinUrl: canonicalLinkedInUrl(linkedinUrl) || canonicalLinkedInUrl(text) || linkedinUrl || "",
  };
}
