/* 다마고치 AI - 폰에서 직접 학습하는 초경량 신경망 언어모델 (순수 JS)
 * 구조: 자모 임베딩 -> 문맥창(ctx개 토큰) 평탄화 -> tanh 은닉층 -> 어휘 softmax
 * 학습: Adam, 미니배치, 그래디언트 클리핑. 백지 상태에서 시작해 스텝마다 Loss가 내려간다.
 */
(function (root) {
  'use strict';

  var TOK = root.DKTokenizer;

  function zeros(n) { return new Float32Array(n); }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gauss(rand) {
    var u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function b64FromF32(arr) {
    var bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    var out = '';
    var i;
    for (i = 0; i + 2 < bytes.length; i += 3) {
      var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    var rem = bytes.length - i;
    if (rem === 1) {
      var a = bytes[i] << 16;
      out += B64[(a >> 18) & 63] + B64[(a >> 12) & 63] + '==';
    } else if (rem === 2) {
      var b = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out += B64[(b >> 18) & 63] + B64[(b >> 12) & 63] + B64[(b >> 6) & 63] + '=';
    }
    return out;
  }

  function f32FromB64(str) {
    var clean = String(str || '').replace(/[^A-Za-z0-9+/=]/g, '');
    var len = clean.length;
    var pad = 0;
    if (len && clean.charAt(len - 1) === '=') pad++;
    if (len > 1 && clean.charAt(len - 2) === '=') pad++;
    var nbytes = Math.floor(len * 3 / 4) - pad;
    var bytes = new Uint8Array(nbytes);
    var acc = 0, bits = 0, pos = 0;
    for (var i = 0; i < len; i++) {
      var ch = clean.charAt(i);
      if (ch === '=') break;
      var v = B64.indexOf(ch);
      if (v < 0) continue;
      acc = (acc << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes[pos++] = (acc >> bits) & 255;
      }
    }
    var out = new Float32Array(nbytes >> 2);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, nbytes);
    for (var k = 0; k < out.length; k++) out[k] = dv.getFloat32(k * 4, true);
    return out;
  }

  function TinyLM(cfg) {
    this.cfg = Object.assign({ ctx: 12, emb: 16, hidden: 96, vocab: TOK.vocabSize() }, cfg || {});
    this.steps = 0;
    this.loss = 0;
    this.bestLoss = 0;
    this.hist = [];       // [step, loss] 최근 기록
    this.lr = 0.006;
    this.clip = 5.0;
    this.adamT = 0;
    this._alloc();
    this.reset(42);
  }

  TinyLM.prototype._alloc = function () {
    var c = this.cfg, V = c.vocab, emb = c.emb, H = c.hidden, D = c.ctx * emb;
    this.D = D;
    this.E = zeros(V * emb); this.W1 = zeros(H * D); this.b1 = zeros(H);
    this.W2 = zeros(V * H); this.b2 = zeros(V);
    this.gE = zeros(V * emb); this.gW1 = zeros(H * D); this.gb1 = zeros(H);
    this.gW2 = zeros(V * H); this.gb2 = zeros(V);
    this.mE = zeros(V * emb); this.vE = zeros(V * emb);
    this.mW1 = zeros(H * D); this.vW1 = zeros(H * D);
    this.mb1 = zeros(H); this.vb1 = zeros(H);
    this.mW2 = zeros(V * H); this.vW2 = zeros(V * H);
    this.mb2 = zeros(V); this.vb2 = zeros(V);
    this._z = new Float32Array(D);
    this._h = new Float32Array(H);
    this._p = new Float32Array(V);
    this._dlog = new Float32Array(V);
    this._dz = new Float32Array(H);
    this._dzin = new Float32Array(D);
  };

  TinyLM.prototype.paramCount = function () {
    var c = this.cfg;
    return c.vocab * c.emb + c.hidden * c.ctx * c.emb + c.hidden + c.vocab * c.hidden + c.vocab;
  };

  TinyLM.prototype.reset = function (seed) {
    var c = this.cfg, V = c.vocab, emb = c.emb, H = c.hidden, D = c.ctx * emb;
    var rand = mulberry32(seed || 42);
    var i;
    var embScale = 0.12, w1Scale = Math.sqrt(2.0 / (D + H)), w2Scale = 1 / Math.sqrt(H);
    for (i = 0; i < this.E.length; i++) this.E[i] = gauss(rand) * embScale;
    for (i = 0; i < this.W1.length; i++) this.W1[i] = gauss(rand) * w1Scale;
    for (i = 0; i < this.b1.length; i++) this.b1[i] = 0;
    for (i = 0; i < this.W2.length; i++) this.W2[i] = gauss(rand) * w2Scale;
    for (i = 0; i < this.b2.length; i++) this.b2[i] = 0;
    this.gE.fill(0); this.gW1.fill(0); this.gb1.fill(0); this.gW2.fill(0); this.gb2.fill(0);
    this.mE.fill(0); this.vE.fill(0); this.mW1.fill(0); this.vW1.fill(0);
    this.mb1.fill(0); this.vb1.fill(0); this.mW2.fill(0); this.vW2.fill(0);
    this.mb2.fill(0); this.vb2.fill(0);
    this.adamT = 0;
    this.steps = 0;
    this.loss = Math.log(c.vocab);
    this.bestLoss = this.loss;
    this.hist = [[0, this.loss]];
  };

  /* 문맥창 하나에 대한 순전파 (추론/생성용). logits 를 this._p 에 채운다. */
  TinyLM.prototype._forward = function (x, needSoftmax) {
    var c = this.cfg, V = c.vocab, emb = c.emb, H = c.hidden, D = this.D;
    var E = this.E, W1 = this.W1, b1 = this.b1, W2 = this.W2, b2 = this.b2;
    var z = this._z, h = this._h, p = this._p;
    var cc, e, i, j, k, off, base, row, sum;
    for (cc = 0; cc < c.ctx; cc++) {
      base = x[cc] * emb; off = cc * emb;
      for (e = 0; e < emb; e++) z[off + e] = E[base + e];
    }
    for (j = 0; j < H; j++) {
      row = j * D; sum = b1[j];
      for (i = 0; i < D; i++) sum += z[i] * W1[row + i];
      h[j] = Math.tanh(sum);
    }
    var max = -1e30;
    for (k = 0; k < V; k++) {
      row = k * H; sum = b2[k];
      for (j = 0; j < H; j++) sum += h[j] * W2[row + j];
      p[k] = sum;
      if (sum > max) max = sum;
    }
    if (needSoftmax) {
      var tot = 0;
      for (k = 0; k < V; k++) { p[k] = Math.exp(p[k] - max); tot += p[k]; }
      for (k = 0; k < V; k++) p[k] /= tot;
    }
    return p;
  };

  /* 학습 1회: batch = [{x: Int32Array(ctx), y: int}, ...] */
  TinyLM.prototype.trainBatch = function (batch) {
    if (!batch.length) return 0;
    var c = this.cfg, V = c.vocab, emb = c.emb, H = c.hidden, D = this.D, ctx = c.ctx;
    var E = this.E, W1 = this.W1, b1 = this.b1, W2 = this.W2, b2 = this.b2;
    var gE = this.gE, gW1 = this.gW1, gb1 = this.gb1, gW2 = this.gW2, gb2 = this.gb2;
    var z = this._z, h = this._h, p = this._p, dlog = this._dlog, dz = this._dz, dzin = this._dzin;
    gE.fill(0); gW1.fill(0); gb1.fill(0); gW2.fill(0); gb2.fill(0);

    var totalLoss = 0;
    for (var s = 0; s < batch.length; s++) {
      var x = batch[s].x, y = batch[s].y;
      var cc, e, i, j, k, off, base, row, sum;
      for (cc = 0; cc < ctx; cc++) {
        base = x[cc] * emb; off = cc * emb;
        for (e = 0; e < emb; e++) z[off + e] = E[base + e];
      }
      for (j = 0; j < H; j++) {
        row = j * D; sum = b1[j];
        for (i = 0; i < D; i++) sum += z[i] * W1[row + i];
        h[j] = Math.tanh(sum);
      }
      var max = -1e30;
      for (k = 0; k < V; k++) {
        row = k * H; sum = b2[k];
        for (j = 0; j < H; j++) sum += h[j] * W2[row + j];
        p[k] = sum;
        if (sum > max) max = sum;
      }
      var tot = 0;
      for (k = 0; k < V; k++) { p[k] = Math.exp(p[k] - max); tot += p[k]; }
      var inv = 1 / tot;
      for (k = 0; k < V; k++) p[k] *= inv;
      totalLoss += -Math.log(Math.max(p[y], 1e-9));

      for (k = 0; k < V; k++) dlog[k] = p[k];
      dlog[y] -= 1;

      for (j = 0; j < H; j++) dz[j] = 0;
      for (k = 0; k < V; k++) {
        var g = dlog[k];
        row = k * H;
        gb2[k] += g;
        for (j = 0; j < H; j++) {
          gW2[row + j] += h[j] * g;
          dz[j] += g * W2[row + j];
        }
      }
      for (j = 0; j < H; j++) dz[j] *= (1 - h[j] * h[j]);
      dzin.fill(0);
      for (j = 0; j < H; j++) {
        var gj = dz[j]; row = j * D; gb1[j] += gj;
        for (i = 0; i < D; i++) { gW1[row + i] += z[i] * gj; dzin[i] += gj * W1[row + i]; }
      }
      for (cc = 0; cc < ctx; cc++) {
        base = x[cc] * emb; off = cc * emb;
        for (e = 0; e < emb; e++) gE[base + e] += dzin[off + e];
      }
    }

    var n = batch.length;
    var batchLoss = totalLoss / n;
    this.steps++;
    this.loss = this.steps === 1 ? batchLoss : (this.loss * 0.92 + batchLoss * 0.08);
    if (this.loss < this.bestLoss) this.bestLoss = this.loss;
    this._adam(n);
    if (this.steps % 10 === 0 || this.steps < 5) {
      this.hist.push([this.steps, Math.round(batchLoss * 10000) / 10000]);
      if (this.hist.length > 240) this.hist.splice(0, this.hist.length - 240);
    }
    return batchLoss;
  };

  TinyLM.prototype._adam = function (n) {
    var lr = this.lr * (this.steps > 20000 ? 0.5 : 1);
    var b1 = 0.9, b2 = 0.999, eps = 1e-8;
    this.adamT++;
    var t = this.adamT;
    var bc1 = 1 - Math.pow(b1, t), bc2 = 1 - Math.pow(b2, t);
    var stepSize = lr * Math.sqrt(bc2) / bc1;
    var arrays = [
      [this.E, this.gE, this.mE, this.vE],
      [this.W1, this.gW1, this.mW1, this.vW1],
      [this.b1, this.gb1, this.mb1, this.vb1],
      [this.W2, this.gW2, this.mW2, this.vW2],
      [this.b2, this.gb2, this.mb2, this.vb2]
    ];
    // 그래디언트 노름 계산 (배치 평균 기준)
    var sumsq = 0;
    for (var a = 0; a < arrays.length; a++) {
      var g0 = arrays[a][1];
      for (var i = 0; i < g0.length; i++) { var gg = g0[i] / n; sumsq += gg * gg; }
    }
    var norm = Math.sqrt(sumsq);
    var scale = norm > this.clip ? this.clip / norm : 1;

    for (var q = 0; q < arrays.length; q++) {
      var P = arrays[q][0], G = arrays[q][1], M = arrays[q][2], Vv = arrays[q][3];
      for (var k = 0; k < P.length; k++) {
        var gk = (G[k] / n) * scale;
        M[k] = b1 * M[k] + (1 - b1) * gk;
        Vv[k] = b2 * Vv[k] + (1 - b2) * gk * gk;
        P[k] -= stepSize * M[k] / (Math.sqrt(Vv[k]) + eps);
      }
    }
  };

  /* 문맥 토큰으로 다음 토큰 확률을 샘플링해 이어 쓴다. */
  TinyLM.prototype.generate = function (seedIds, opts) {
    opts = opts || {};
    var c = this.cfg, ctx = c.ctx, V = c.vocab;
    var maxTokens = opts.maxTokens || 40;
    var temp = opts.temp === undefined ? 0.95 : opts.temp;
    var topK = opts.topK || 8;
    var repPenalty = opts.repPenalty === undefined ? 0.35 : opts.repPenalty;
    var rand = opts.rand || Math.random;
    var stopAtSentence = opts.stopAtSentence !== false;
    var ctxBuf = new Int32Array(ctx);
    var i;
    var hist = seedIds.slice();
    // 문맥창 채우기: 마지막 ctx 개 토큰, 모자란 앞쪽은 BOS
    var last = hist.slice(Math.max(0, hist.length - ctx));
    for (i = 0; i < ctx; i++) ctxBuf[i] = i < ctx - last.length ? TOK.BOS : last[i - (ctx - last.length)];

    var out = [];
    var recent = last.slice(-6);
    var grammar = opts.grammar !== false;
    var pendingCho = -1, pendingSyl = false; // 자모 조립 상태(문법 제한용)
    var allowed = null;
    for (var step = 0; step < maxTokens; step++) {
      var p = this._forward(ctxBuf, true);
      // 자모 문법: 초성 뒤에는 중성만, 중성 뒤에는 종성/초성만 오게 제한
      if (grammar) {
        if (pendingCho >= 0) allowed = 'jung';
        else if (pendingSyl) allowed = 'jong';
        else allowed = null;
      }
      // top-k + temperature + 반복 억제
      var order = [];
      for (var k = 0; k < V; k++) {
        if (allowed) {
          var tk = TOK.token(k);
          if (allowed === 'jung' && tk.kind !== 'jung') continue;
          if (allowed === 'jong' && tk.kind !== 'jong' && tk.kind !== 'cho') continue;
        }
        order.push(k);
      }
      if (!order.length) { for (var kk = 0; kk < V; kk++) order.push(kk); }
      order.sort(function (a, b) { return p[b] - p[a]; });
      var cand = order.slice(0, Math.max(1, topK));
      var weights = [];
      var tot = 0;
      for (var ci = 0; ci < cand.length; ci++) {
        var id = cand[ci];
        var lp = Math.log(Math.max(p[id], 1e-9)) / Math.max(temp, 0.05);
        if (recent.indexOf(id) >= 0) lp -= repPenalty * 2;
        var w = Math.exp(lp);
        weights.push(w); tot += w;
      }
      var r = rand() * tot, acc = 0, chosen = cand[0];
      for (var wi = 0; wi < cand.length; wi++) {
        acc += weights[wi];
        if (r <= acc) { chosen = cand[wi]; break; }
      }
      out.push(chosen);
      recent.push(chosen);
      if (recent.length > 6) recent.shift();
      if (grammar) {
        var ct = TOK.token(chosen);
        if (ct.kind === 'cho') { pendingCho = ct.index; pendingSyl = false; }
        else if (ct.kind === 'jung') { pendingCho = -1; pendingSyl = true; }
        else if (ct.kind === 'jong') { pendingCho = -1; pendingSyl = false; }
        else { pendingCho = -1; pendingSyl = false; }
      }
      // 문맥창 밀기
      for (i = 0; i < ctx - 1; i++) ctxBuf[i] = ctxBuf[i + 1];
      ctxBuf[ctx - 1] = chosen;

      if (stopAtSentence && out.length >= 8) {
        var t = TOK.token(chosen);
        if (t.kind === 'char' && (t.symbol === '.' || t.symbol === '?' || t.symbol === '!' || t.symbol === '\n')) break;
      }
    }
    return { ids: out, text: TOK.decode(out) };
  };

  TinyLM.prototype.toJSON = function () {
    return {
      cfg: { ctx: this.cfg.ctx, emb: this.cfg.emb, hidden: this.cfg.hidden, vocab: this.cfg.vocab },
      steps: this.steps,
      loss: Math.round(this.loss * 1e6) / 1e6,
      bestLoss: Math.round(this.bestLoss * 1e6) / 1e6,
      hist: this.hist.slice(-120),
      weights: {
        E: b64FromF32(this.E), W1: b64FromF32(this.W1), b1: b64FromF32(this.b1),
        W2: b64FromF32(this.W2), b2: b64FromF32(this.b2)
      }
    };
  };

  TinyLM.fromJSON = function (obj) {
    if (!obj || !obj.cfg || !obj.weights) throw new Error('모델 데이터가 없습니다');
    var model = new TinyLM(obj.cfg);
    var w = obj.weights;
    var map = { E: 'E', W1: 'W1', b1: 'b1', W2: 'W2', b2: 'b2' };
    for (var key in map) {
      var target = model[map[key]];
      var arr = f32FromB64(w[key]);
      if (arr.length !== target.length) {
        throw new Error('모델 크기가 맞지 않습니다 (' + key + ' ' + arr.length + ' != ' + target.length + ')');
      }
      target.set(arr);
    }
    model.steps = obj.steps || 0;
    model.loss = obj.loss || 0;
    model.bestLoss = obj.bestLoss || model.loss;
    model.hist = Array.isArray(obj.hist) ? obj.hist.slice(-120) : [[model.steps, model.loss]];
    model.adamT = 0;
    return model;
  };

  /* 데이터셋(문자열)에서 학습 샘플을 뽑는 도우미 */
  function Dataset(text, ctx) {
    this.tokens = TOK.encode(text + '\n', true);
    this.ctx = ctx;
  }
  Dataset.prototype.size = function () { return Math.max(0, this.tokens.length - this.ctx - 1); };
  Dataset.prototype.sample = function (rand, batchSize) {
    var out = [];
    var n = this.size();
    if (n <= 0) return out;
    for (var b = 0; b < batchSize; b++) {
      var start = Math.floor((rand ? rand() : Math.random()) * n);
      var x = new Int32Array(this.ctx);
      for (var i = 0; i < this.ctx; i++) x[i] = this.tokens[start + i];
      out.push({ x: x, y: this.tokens[start + this.ctx] });
    }
    return out;
  };

  root.DKTinyLM = TinyLM;
  root.DKDataset = Dataset;
  root.DKb64 = { encode: b64FromF32, decode: f32FromB64 };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TinyLM: TinyLM, Dataset: Dataset, b64FromF32: b64FromF32, f32FromB64: f32FromB64 };
  }
})(typeof window !== 'undefined' ? window : globalThis);
