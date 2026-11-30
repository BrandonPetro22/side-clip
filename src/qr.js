/* Side Clip - tiny offline QR code generator.
   Byte mode, error correction level M, versions 1-20.
   No network, no libraries. Produces a boolean matrix you can draw on a canvas.
   Exposes: window.CBQR.matrix(text) -> array of arrays of true/false */

(function () {
  "use strict";

  /* ---- Galois field (GF 256) tables ---- */
  var EXP = new Array(512);
  var LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function gmul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(deg) {
    var poly = [1];
    for (var i = 0; i < deg; i++) {
      var next = new Array(poly.length + 1);
      for (var k = 0; k < next.length; k++) next[k] = 0;
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= gmul(poly[j], 1);
        next[j + 1] ^= gmul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, deg) {
    var gen = rsGenerator(deg);
    var res = new Array(deg);
    for (var i = 0; i < deg; i++) res[i] = 0;
    for (var d = 0; d < data.length; d++) {
      var factor = data[d] ^ res[0];
      res.shift();
      res.push(0);
      for (var g = 0; g < gen.length - 1; g++) {
        res[g] ^= gmul(gen[g + 1], factor);
      }
    }
    return res;
  }

  /* ---- per-version tables for EC level M ---- */
  // [total codewords, ec codewords per block, group1 blocks, group2 blocks]
  var VER = {
    1: [26, 10, 1, 0],
    2: [44, 16, 1, 0],
    3: [70, 26, 1, 0],
    4: [100, 18, 2, 0],
    5: [134, 24, 2, 0],
    6: [172, 16, 4, 0],
    7: [196, 18, 4, 0],
    8: [242, 22, 2, 2],
    9: [292, 22, 3, 2],
    10: [346, 26, 4, 1],
    11: [404, 30, 1, 4],
    12: [466, 22, 6, 2],
    13: [532, 22, 8, 1],
    14: [581, 24, 4, 5],
    15: [655, 24, 5, 5],
    16: [733, 28, 7, 3],
    17: [815, 28, 10, 1],
    18: [901, 26, 9, 4],
    19: [991, 26, 3, 11],
    20: [1085, 26, 3, 13]
  };

  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
    11: [6, 30, 54], 12: [6, 32, 58], 13: [6, 34, 62], 14: [6, 26, 46, 66],
    15: [6, 26, 48, 70], 16: [6, 26, 50, 74], 17: [6, 30, 54, 78],
    18: [6, 30, 56, 82], 19: [6, 30, 58, 86], 20: [6, 34, 62, 90]
  };

  function blockLayout(ver) {
    var t = VER[ver];
    var total = t[0], ecLen = t[1], g1 = t[2], g2 = t[3];
    var blocks = g1 + g2;
    var dataCw = total - ecLen * blocks;
    var short = Math.floor(dataCw / blocks);
    var out = [];
    for (var i = 0; i < g1; i++) out.push(short);
    for (var j = 0; j < g2; j++) out.push(short + 1);
    // sanity: g1*short + g2*(short+1) must equal dataCw
    return { sizes: out, ecLen: ecLen, dataCw: dataCw, total: total };
  }

  function capacityBytes(ver) {
    var lay = blockLayout(ver);
    var lenBits = ver < 10 ? 8 : 16;
    return Math.floor((lay.dataCw * 8 - 4 - lenBits) / 8);
  }

  function toUtf8(str) {
    var out = [];
    var enc = unescape(encodeURIComponent(str));
    for (var i = 0; i < enc.length; i++) out.push(enc.charCodeAt(i) & 0xff);
    return out;
  }

  /* ---- bit stream ---- */
  function Bits() {
    this.bits = [];
  }
  Bits.prototype.push = function (val, len) {
    for (var i = len - 1; i >= 0; i--) this.bits.push((val >>> i) & 1);
  };

  function buildData(bytes, ver) {
    var lay = blockLayout(ver);
    var b = new Bits();
    b.push(4, 4); // byte mode
    b.push(bytes.length, ver < 10 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) b.push(bytes[i], 8);

    var cap = lay.dataCw * 8;
    var term = Math.min(4, cap - b.bits.length);
    b.push(0, term);
    while (b.bits.length % 8 !== 0) b.bits.push(0);

    var cw = [];
    for (var k = 0; k < b.bits.length; k += 8) {
      var v = 0;
      for (var m = 0; m < 8; m++) v = (v << 1) | b.bits[k + m];
      cw.push(v);
    }
    var pad = [0xec, 0x11], p = 0;
    while (cw.length < lay.dataCw) cw.push(pad[p++ % 2]);

    // split into blocks, compute EC, then interleave
    var dblocks = [], eblocks = [], pos = 0;
    for (var s = 0; s < lay.sizes.length; s++) {
      var chunk = cw.slice(pos, pos + lay.sizes[s]);
      pos += lay.sizes[s];
      dblocks.push(chunk);
      eblocks.push(rsRemainder(chunk, lay.ecLen));
    }

    var out = [];
    var maxLen = Math.max.apply(null, lay.sizes);
    for (var c = 0; c < maxLen; c++) {
      for (var d = 0; d < dblocks.length; d++) {
        if (c < dblocks[d].length) out.push(dblocks[d][c]);
      }
    }
    for (var e = 0; e < lay.ecLen; e++) {
      for (var f = 0; f < eblocks.length; f++) out.push(eblocks[f][e]);
    }
    return out;
  }

  /* ---- matrix building ---- */
  function makeMatrix(ver) {
    var size = ver * 4 + 17;
    var m = [], reserved = [];
    for (var i = 0; i < size; i++) {
      m.push(new Array(size).fill(false));
      reserved.push(new Array(size).fill(false));
    }

    function finder(r, c) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
          var inRing =
            (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
            (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6));
          var inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          m[rr][cc] = inRing || inCore;
          reserved[rr][cc] = true;
        }
      }
    }
    finder(0, 0);
    finder(0, size - 7);
    finder(size - 7, 0);

    // timing patterns
    for (var t = 8; t < size - 8; t++) {
      m[6][t] = t % 2 === 0;
      m[t][6] = t % 2 === 0;
      reserved[6][t] = true;
      reserved[t][6] = true;
    }

    // alignment patterns
    var ac = ALIGN[ver];
    for (var a = 0; a < ac.length; a++) {
      for (var b = 0; b < ac.length; b++) {
        var ar = ac[a], bc = ac[b];
        var last = ac.length - 1;
        // skip the three corners, they sit under the finder patterns
        if ((a === 0 && b === 0) || (a === 0 && b === last) || (a === last && b === 0)) continue;
        for (var y = -2; y <= 2; y++) {
          for (var x = -2; x <= 2; x++) {
            var on = Math.max(Math.abs(x), Math.abs(y)) !== 1;
            m[ar + y][bc + x] = on;
            reserved[ar + y][bc + x] = true;
          }
        }
      }
    }

    // dark module + format info areas
    m[size - 8][8] = true;
    reserved[size - 8][8] = true;
    for (var k = 0; k <= 8; k++) {
      if (k !== 6) {
        reserved[8][k] = true;
        reserved[k][8] = true;
      }
    }
    for (var q = 0; q < 8; q++) {
      reserved[8][size - 1 - q] = true;
      reserved[size - 1 - q][8] = true;
    }

    // version info blocks for v7+
    if (ver >= 7) {
      for (var vr = 0; vr < 6; vr++) {
        for (var vc = 0; vc < 3; vc++) {
          reserved[vr][size - 11 + vc] = true;
          reserved[size - 11 + vc][vr] = true;
        }
      }
    }

    return { m: m, reserved: reserved, size: size };
  }

  function placeData(state, data) {
    var m = state.m, reserved = state.reserved, size = state.size;
    var bitIdx = 0;
    var total = data.length * 8;
    var upward = true;
    for (var col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--; // skip vertical timing column
      for (var i = 0; i < size; i++) {
        var row = upward ? size - 1 - i : i;
        for (var c = 0; c < 2; c++) {
          var cc = col - c;
          if (reserved[row][cc]) continue;
          var bit = false;
          if (bitIdx < total) {
            bit = ((data[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          }
          m[row][cc] = bit;
          bitIdx++;
        }
      }
      upward = !upward;
    }
  }

  function maskFn(n, r, c) {
    switch (n) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
    return false;
  }

  function applyMask(state, n) {
    var out = [];
    for (var r = 0; r < state.size; r++) {
      out.push(state.m[r].slice());
      for (var c = 0; c < state.size; c++) {
        if (!state.reserved[r][c] && maskFn(n, r, c)) out[r][c] = !out[r][c];
      }
    }
    return out;
  }

  // format info: EC level M = 0b00
  function formatBits(mask) {
    var data = (0 << 3) | mask; // M -> 00
    var rem = data;
    for (var i = 0; i < 10; i++) {
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function versionBits(ver) {
    var rem = ver;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    return (ver << 12) | rem;
  }

  function drawFormat(mat, size, mask) {
    var bits = formatBits(mask);
    function get(i) { return ((bits >>> (14 - i)) & 1) === 1; }
    // around top-left
    for (var i = 0; i <= 5; i++) mat[8][i] = get(i);
    mat[8][7] = get(6);
    mat[8][8] = get(7);
    mat[7][8] = get(8);
    for (var j = 9; j <= 14; j++) mat[14 - j][8] = get(j);
    // the mirrored copy
    for (var k = 0; k <= 7; k++) mat[size - 1 - k][8] = get(k);
    for (var n = 8; n <= 14; n++) mat[8][size - 15 + n] = get(n);
    mat[size - 8][8] = true; // dark module
  }

  function drawVersion(mat, size, ver) {
    if (ver < 7) return;
    var bits = versionBits(ver);
    for (var i = 0; i < 18; i++) {
      var on = ((bits >>> i) & 1) === 1;
      var a = Math.floor(i / 3);
      var b = (i % 3) + size - 11;
      mat[a][b] = on;
      mat[b][a] = on;
    }
  }

  function penalty(mat, size) {
    var score = 0, r, c, run, i;

    // rule 1: runs of 5+
    for (r = 0; r < size; r++) {
      run = 1;
      for (c = 1; c < size; c++) {
        if (mat[r][c] === mat[r][c - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    for (c = 0; c < size; c++) {
      run = 1;
      for (r = 1; r < size; r++) {
        if (mat[r][c] === mat[r - 1][c]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }

    // rule 2: 2x2 blocks
    for (r = 0; r < size - 1; r++) {
      for (c = 0; c < size - 1; c++) {
        var v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
      }
    }

    // rule 3: finder-like patterns
    var pat1 = [true, false, true, true, true, false, true, false, false, false, false];
    var pat2 = [false, false, false, false, true, false, true, true, true, false, true];
    function match(get, len, start) {
      var ok1 = true, ok2 = true;
      for (var k = 0; k < 11; k++) {
        var val = get(start + k);
        if (val !== pat1[k]) ok1 = false;
        if (val !== pat2[k]) ok2 = false;
      }
      return (ok1 ? 1 : 0) + (ok2 ? 1 : 0);
    }
    for (r = 0; r < size; r++) {
      for (i = 0; i + 11 <= size; i++) {
        score += 40 * match(function (x) { return mat[r][x]; }, size, i);
      }
    }
    for (c = 0; c < size; c++) {
      for (i = 0; i + 11 <= size; i++) {
        score += 40 * match(function (x) { return mat[x][c]; }, size, i);
      }
    }

    // rule 4: dark/light balance
    var dark = 0;
    for (r = 0; r < size; r++) for (c = 0; c < size; c++) if (mat[r][c]) dark++;
    var pct = (dark * 100) / (size * size);
    var k5 = Math.floor(Math.abs(pct - 50) / 5);
    score += k5 * 10;

    return score;
  }

  function matrix(text) {
    var bytes = toUtf8(String(text));
    var ver = 0;
    for (var v = 1; v <= 20; v++) {
      if (bytes.length <= capacityBytes(v)) { ver = v; break; }
    }
    if (!ver) return null; // too long for a scannable code

    var data = buildData(bytes, ver);
    var state = makeMatrix(ver);
    placeData(state, data);

    var best = null, bestScore = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      var cand = applyMask(state, mask);
      drawFormat(cand, state.size, mask);
      drawVersion(cand, state.size, ver);
      var s = penalty(cand, state.size);
      if (s < bestScore) { bestScore = s; best = cand; }
    }
    return best;
  }

  var api = { matrix: matrix, capacityBytes: capacityBytes };
  if (typeof window !== "undefined") window.CBQR = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
