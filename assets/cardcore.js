/*!
 * 指数锚 · 卡片核心（PhotoAnchor Card / v2）
 *
 * 一串公开数据 → 一个规范化字节串 → 一个 ID → 一张图案。
 * 全程没有 Math.random，没有任何隐藏输入：同样的输入永远得到同样的 ID 和同样的图案。
 *
 * 浏览器与 Node 共用（UMD）。
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.CardCore = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SCHEME = 'PhotoAnchor/card/v2';
  var CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford Base32：无 I L O U

  /* ============================ SHA-256 ============================ */

  var K256 = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  function rotr(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }

  function sha256Bytes(msg) {
    if (!(msg instanceof Uint8Array)) msg = new Uint8Array(msg);
    var ml = msg.length;
    var total = (((ml + 9) + 63) >> 6) << 6;
    var buf = new Uint8Array(total);
    buf.set(msg);
    buf[ml] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor(ml / 0x20000000) >>> 0);
    dv.setUint32(total - 4, (ml << 3) >>> 0);

    var H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                             0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    var W = new Uint32Array(64);

    for (var off = 0; off < total; off += 64) {
      var i;
      for (i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
      for (i = 16; i < 64; i++) {
        var w15 = W[i - 15], w2 = W[i - 2];
        var s0 = (rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3)) >>> 0;
        var s1 = (rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10)) >>> 0;
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + S1 + ch + K256[i] + W[i]) >>> 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    var odv = new DataView(out.buffer);
    for (var j = 0; j < 8; j++) odv.setUint32(j * 4, H[j]);
    return out;
  }

  var ENC = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : null;
  function utf8(str) {
    if (ENC) return ENC.encode(str);
    var arr = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) arr.push(c);
      else if (c < 0x800) arr.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else arr.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(arr);
  }
  function toHex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return s;
  }
  function sha256Hex(x) { return toHex(sha256Bytes(typeof x === 'string' ? utf8(x) : x)); }

  /* ========================= 规范化 → ID ========================= */

  /**
   * 规范化：一行一个数据源，`id|value|at|raw`，用 \n 分隔。
   * id 段顺序由调用方固定，数值一律原始字符串，这样任何语言都能逐字节重现。
   */
  function canonical(now, items) {
    var lines = [SCHEME, 'time=' + now.iso];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      lines.push([it.id, it.value, it.at || '', it.raw || ''].join('|'));
    }
    return lines.join('\n');
  }

  function crockford(bytes) {
    var out = '', bits = 0, value = 0;
    for (var i = 0; i < bytes.length; i++) {
      value = ((value << 8) | bytes[i]) & 0xffffffff;
      bits += 8;
      while (bits >= 5) { out += CROCK[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += CROCK[(value << (5 - bits)) & 31];
    return out;
  }

  /** 25 位载荷 + 1 位校验 = 26 位，展示成 5-5-5-5-5-1 */
  function makeId(canonStr) {
    var h = sha256Bytes(utf8(canonStr));
    var payload = crockford(h.subarray(0, 16)).slice(0, 25);   // 125 bit
    var check = CROCK[h[16] & 31];
    return {
      id: payload,
      check: check,
      full: payload + check,
      grouped: [payload.slice(0, 5), payload.slice(5, 10), payload.slice(10, 15),
                payload.slice(15, 20), payload.slice(20, 25), check].join('-'),
      hash: toHex(h)
    };
  }

  /* ====================== identicon（GitHub 风格） ====================== */

  /**
   * 5×5 网格，左右镜像，只用左边 3 列 = 15 个决定位。
   * 颜色、亮度、底色再从哈希里继续取，把图案的视觉熵抬到 ~28 bit。
   */
  function patternBits(idFull) {
    var h = sha256Bytes(utf8('pattern|' + idFull));
    // 15 个位置各拿一个哈希字节打分，取分数最高的 7 个点亮：
    // 密度固定 → 图案不会有时糊成一片、有时空得发慌，且完全可复算。
    var score = [];
    for (var i = 0; i < 15; i++) score.push({ i: i, v: h[4 + i] });
    score.sort(function (a, b) { return b.v - a.v || (a.i - b.i); });
    var bits = [];
    for (var k = 0; k < 15; k++) bits.push(0);
    for (var m = 0; m < 7; m++) bits[score[m].i] = 1;

    var hue = h[2];                                // 8 bit
    var light = 0.40 + ((h[3] >> 5) & 7) * 0.035;  // 3 bit → 0.40~0.645
    var bgIdx = (h[3] >> 2) & 3;                   // 2 bit
    return { bits: bits, hue: Math.round(hue * 360 / 256), light: light, bgIdx: bgIdx };
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    function hue2rgb(t) {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    return [
      Math.round(hue2rgb(h + 1 / 3) * 255),
      Math.round(hue2rgb(h) * 255),
      Math.round(hue2rgb(h - 1 / 3) * 255)
    ];
  }

  var BG = [
    { bg: '#0e1117', fgInvert: false },
    { bg: '#f5f6f8', fgInvert: false },
    { bg: '#12161f', fgInvert: false },
    { bg: '#eef0f4', fgInvert: false }
  ];

  function identicon(idFull) {
    var p = patternBits(idFull);
    var cell = [];   // cell[row][col] 0/1
    for (var r = 0; r < 5; r++) {
      cell.push([0, 0, 0, 0, 0]);
      for (var c = 0; c < 3; c++) {
        var v = p.bits[r * 3 + c];
        cell[r][c] = v;
        cell[r][4 - c] = v;
      }
    }
    return {
      cell: cell,
      fg: hslToRgb(p.hue, 0.62, p.light),
      bg: BG[p.bgIdx].bg,
      hue: p.hue
    };
  }

  /* ====================== PNG 文本块（把证明塞进图里） ====================== */

  var CRC_T = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_T[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function isPng(bytes) {
    var sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (var i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return false;
    return true;
  }

  function pngSize(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20) };
  }

  function appendPngTextChunk(png, key, text) {
    if (!isPng(png)) throw new Error('不是 PNG 文件');
    var dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
    var off = 8, iend = -1;
    while (off + 12 <= png.length) {
      var len = dv.getUint32(off);
      var type = String.fromCharCode(png[off + 4], png[off + 5], png[off + 6], png[off + 7]);
      if (type === 'IEND') { iend = off; break; }
      off += 12 + len;
    }
    if (iend < 0) throw new Error('PNG 缺少 IEND');

    var payload = utf8(key + '\u0000' + text);
    var chunk = new Uint8Array(12 + payload.length);
    var cdv = new DataView(chunk.buffer);
    cdv.setUint32(0, payload.length);
    chunk[4] = 116; chunk[5] = 69; chunk[6] = 88; chunk[7] = 116;   // 'tEXt'
    chunk.set(payload, 8);
    cdv.setUint32(8 + payload.length, crc32(chunk.subarray(4, 8 + payload.length)));

    var out = new Uint8Array(png.length + chunk.length);
    out.set(png.subarray(0, iend), 0);
    out.set(chunk, iend);
    out.set(png.subarray(iend), iend + chunk.length);
    return out;
  }

  function readPngTextChunk(png, key) {
    if (!isPng(png)) return null;
    var dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
    var off = 8;
    while (off + 12 <= png.length) {
      var len = dv.getUint32(off);
      var type = String.fromCharCode(png[off + 4], png[off + 5], png[off + 6], png[off + 7]);
      if (type === 'tEXt') {
        var data = png.subarray(off + 8, off + 8 + len);
        var z = data.indexOf(0);
        if (z > 0) {
          var k = '';
          for (var i = 0; i < z; i++) k += String.fromCharCode(data[i]);
          if (k === key) {
            var s = '';
            for (var j = z + 1; j < data.length; j++) s += String.fromCharCode(data[j]);
            return s;
          }
        }
      }
      if (type === 'IEND') break;
      off += 12 + len;
    }
    return null;
  }

  /* ======================== 版式常量（JS/Python 共用） ======================== */

  var LAYOUT = {
    W: 1080, H: 1620, PAD: 64,
    IDENT_SIZE: 470,        // identicon 正方形边长
    IDENT_Y: 300,
    ROW_H: 54,
    ROWS_Y: 900
  };

  return {
    SCHEME: SCHEME,
    LAYOUT: LAYOUT,
    sha256Bytes: sha256Bytes,
    sha256Hex: sha256Hex,
    utf8: utf8,
    toHex: toHex,
    canonical: canonical,
    crockford: crockford,
    makeId: makeId,
    patternBits: patternBits,
    hslToRgb: hslToRgb,
    identicon: identicon,
    crc32: crc32,
    isPng: isPng,
    pngSize: pngSize,
    appendPngTextChunk: appendPngTextChunk,
    readPngTextChunk: readPngTextChunk
  };
});
