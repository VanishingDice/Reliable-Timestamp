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
  var SCHEME_V3 = 'PhotoAnchor/card/v3';
  var CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford Base32：无 I L O U

  /* drand quicknet —— 时间 ↔ 轮次的唯一换算，两个页面必须用同一份 */
  var DRAND = {
    chain: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
    genesis: 1692803367,
    period: 3,
    // 三台官方 relay，按实测延迟排序；谁先回用谁
    relays: [
      'https://drand.cloudflare.com',
      'https://api.drand.sh',
      'https://api2.drand.sh'
    ],
    roundFor: function (ms) {
      return Math.floor((ms / 1000 - DRAND.genesis) / DRAND.period) + 1;
    },
    timeOf: function (round) {
      return (DRAND.genesis + DRAND.period * (round - 1)) * 1000;
    },
    urlAt: function (relay, round) {
      return relay + '/' + DRAND.chain + '/public/' + round;
    },
    url: function (round) {
      return DRAND.urlAt(DRAND.relays[0], round);
    }
  };

  /* -------------------------- 轮次缓存 -------------------------- */
  // 同一秒重复渲染（换主题/全屏/改尺寸）不必再打网络；断网时也能重画刚出过的卡
  var CACHE_KEY = 'photoanchor:rounds';
  var CACHE_MAX = 200;

  function loadCache() {
    try {
      return JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(CACHE_KEY)) || '{}');
    } catch (e) { return {}; }
  }
  function saveCache(c) {
    try {
      var keys = Object.keys(c);
      if (keys.length > CACHE_MAX) {
        keys.sort(function (a, b) { return c[a].at - c[b].at; })
          .slice(0, keys.length - CACHE_MAX)
          .forEach(function (k) { delete c[k]; });
      }
      if (typeof localStorage !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(c));
    } catch (e) { /* 无痕模式等，忽略 */ }
  }
  function cacheGet(round) {
    var c = loadCache()[String(round)];
    return c ? c : null;
  }
  function cachePut(round, randomness) {
    var c = loadCache();
    c[String(round)] = { randomness: randomness, at: Date.now() };
    saveCache(c);
  }

  /**
   * 取某一轮的 randomness：
   *   0. 先查本地缓存
   *   1. 依次试三台 relay，单台 2s 超时，整体 5s 预算
   * 返回 {round, randomness, relay, ms, cached}
   */
  function fetchRound(round, budgetMs) {
    var hit = cacheGet(round);
    if (hit) {
      return Promise.resolve({ round: round, randomness: hit.randomness, relay: 'cache', ms: 0, cached: true });
    }
    var relays = DRAND.relays.slice();
    var deadline = Date.now() + (budgetMs || 5000);

    function attempt(i) {
      if (i >= relays.length || Date.now() > deadline) {
        return Promise.reject(new Error('三台 relay 都没取到第 ' + round + ' 轮'));
      }
      var relay = relays[i], t0 = Date.now();
      var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 2000);
      var opts = { cache: 'no-store' };
      if (ctl) opts.signal = ctl.signal;
      return fetch(DRAND.urlAt(relay, round), opts).then(function (r) {
        clearTimeout(timer);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (b) {
        if (!b || String(b.round) !== String(round)) throw new Error('轮次对不上');
        cachePut(round, b.randomness);
        return { round: b.round, randomness: b.randomness, relay: relay, ms: Date.now() - t0, cached: false };
      }).catch(function (e) {
        clearTimeout(timer);
        if (Date.now() > deadline) throw e;
        return attempt(i + 1);
      });
    }
    return attempt(0);
  }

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
   * identicon：N×N 网格、左右镜像，只用左半边（N=5 → 15 位，N=7 → 28 位）。
   * 位置按哈希字节打分，点亮分数最高的一批，密度固定 ⇒ 视觉稳定且 100% 可复算。
   * 颜色（色相）也来自同一份哈希。
   */
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    function hue2rgb(t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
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

  function identicon(idFull, grid) {
    var N = (grid === 9 || grid === 7) ? grid : 7;
    var indep = Math.ceil(N / 2);
    var slots = N * indep;
    // 9×9 需要 45 个打分字节，单次 SHA-256 只有 32 字节，所以拼两段
    var a = sha256Bytes(utf8('pattern|' + idFull + '|' + N));
    var b = sha256Bytes(utf8('pattern2|' + idFull + '|' + N));
    var h = new Uint8Array(64);
    h.set(a.subarray(4), 0);
    h.set(b, 28);

    var score = [];
    for (var i = 0; i < slots; i++) score.push({ i: i, v: h[i] });
    score.sort(function (x, y) { return y.v - x.v || (x.i - y.i); });

    var cell = [];
    for (var r = 0; r < N; r++) {
      cell.push([]);
      for (var c = 0; c < N; c++) cell[r].push(0);
    }
    var fill = Math.max(3, Math.round(slots * 0.46));
    for (var k = 0; k < fill; k++) {
      var idx = score[k].i;
      var rr = Math.floor(idx / indep), cc = idx % indep;
      cell[rr][cc] = 1;
      cell[rr][N - 1 - cc] = 1;
    }

    var hue = a[2] * 360 / 256;
    return { cell: cell, N: N, fg: hslToRgb(hue, 0.34, 0.56), hue: Math.round(hue) };
  }

  /* ====================== 主题（莫兰迪亮色系） ====================== */

  var THEMES = {
    sand:  { name: '莫兰迪·米', bg: '#f5f2ec', ink: '#3e3a34', dim: '#8b8378', line: '#e0d9cd',
             accent: '#8a7761', panel: '#efeae1', soft: '#e6e0d5' },
    mist:  { name: '莫兰迪·青', bg: '#eef2f0', ink: '#31403b', dim: '#7d8b86', line: '#d4ddd9',
             accent: '#6d8a7f', panel: '#e6ece9', soft: '#dde5e1' },
    rose:  { name: '莫兰迪·粉', bg: '#f7f0ee', ink: '#403633', dim: '#8f807b', line: '#e6d9d5',
             accent: '#a37e77', panel: '#f1e7e4', soft: '#eadedb' },
    blue:  { name: '莫兰迪·蓝', bg: '#eff2f6', ink: '#333a45', dim: '#7e8796', line: '#d6dce4',
             accent: '#6f8099', panel: '#e8ecf2', soft: '#dfe5ee' },
    slate: { name: '墨夜',       bg: '#0b0e14', ink: '#e8edf6', dim: '#8b97ad', line: '#1e2532',
             accent: '#7fa8d9', panel: '#121722', soft: '#1a2130' }
  };

  /* ======================== 版式常量（JS/Python 共用） ======================== */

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

  /* ============ 安全码（Signal/WhatsApp 那种 60 位数字）与色块验证图 ============ */

  /** 12 组 × 5 位 = 60 位十进制，人可以逐段念出来比对 */
  function safetyNumber(idFull) {
    var h = sha256Bytes(utf8('safety|' + idFull));
    var g = [];
    for (var i = 0; i < 12; i++) {
      var v = ((h[i * 2] << 8) | h[i * 2 + 1]) % 100000;
      g.push(('00000' + v).slice(-5));
    }
    return g;
  }

  // 莫兰迪六色（提亮版），专门给色块验证图用（不跟主题走，保证跨风格可复算）
  var MOSAIC_PALETTE = ['#b3a08a', '#9cc0b1', '#d3a79e', '#a6bad6', '#dfcfb4', '#b6c6c0'];

  /** 4×4 个格子、每格再分 2×2 色块 = 8×8 = 64 个色块，信息量远高于 identicon */
  function mosaic(idFull) {
    var a = sha256Bytes(utf8('mosaic|' + idFull));
    var b = sha256Bytes(utf8('mosaic2|' + idFull));
    var bytes = new Uint8Array(64);
    bytes.set(a, 0); bytes.set(b, 32);
    var cells = [];
    for (var i = 0; i < 16; i++) {
      cells.push([bytes[i * 4] % 6, bytes[i * 4 + 1] % 6,
                  bytes[i * 4 + 2] % 6, bytes[i * 4 + 3] % 6]);
    }
    return { cells: cells, palette: MOSAIC_PALETTE };
  }

  /**
   * v3 的 ID 只由「时间 + 该时刻的 drand 轮次」决定，
   * 所以任何人只要知道时间，就能重算出同一张图 —— 这是验证页"输入时间出图"的前提。
   * 行情等其它数据不参与 ID，另存为 evidenceHash（证明"我当时看到的就是这些字"）。
   */
  function timeCanonical(iso, drand) {
    return SCHEME_V3 + '\ntime=' + iso +
      '\ndrand=' + (drand && drand.round ? (drand.round + ':' + drand.randomness) : 'none');
  }

  var LAYOUT = {
    W: 1080, H: 1620, PAD: 64,
    IDENT_SIZE: 470,        // identicon 正方形边长
    IDENT_Y: 300,
    ROW_H: 54,
    ROWS_Y: 900
  };

  return {
    SCHEME: SCHEME,
    SCHEME_V3: SCHEME_V3,
    DRAND: DRAND,
    fetchRound: fetchRound,
    cacheGet: cacheGet,
    timeCanonical: timeCanonical,
    LAYOUT: LAYOUT,
    sha256Bytes: sha256Bytes,
    sha256Hex: sha256Hex,
    utf8: utf8,
    toHex: toHex,
    canonical: canonical,
    crockford: crockford,
    makeId: makeId,
    hslToRgb: hslToRgb,
    identicon: identicon,
    safetyNumber: safetyNumber,
    mosaic: mosaic,
    MOSAIC_PALETTE: MOSAIC_PALETTE,
    THEMES: THEMES,
    crc32: crc32,
    isPng: isPng,
    pngSize: pngSize,
    appendPngTextChunk: appendPngTextChunk,
    readPngTextChunk: readPngTextChunk
  };
});
