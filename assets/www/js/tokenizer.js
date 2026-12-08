/* 다마고치 AI - 한글 자모 토크나이저 (순수 JS)
 * 한글 음절 한 글자를 초성/중성/종성 토큰 3개로 쪼개고 다시 조립한다.
 * 어휘는 120개 남짓으로 작게 유지해서 폰에서도 즉시 학습/생성이 된다.
 */
(function (root) {
  'use strict';

  var CHOSUNG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'.split('');
  var JUNGSUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'.split('');
  var JONGSUNG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ',
    'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  var SBASE = 0xAC00;
  var SLAST = 0xD7A3;

  var PAD = 0, UNK = 1, BOS = 2;

  var PUNCT = [' ', '\n', '.', ',', '?', '!', '~', "'", '"', '-', '(', ')', ':', ';'];
  var DIGITS = '0123456789';
  var LETTERS = 'abcdefghijklmnopqrstuvwxyz';

  function Tokenizer() {
    this.tokens = [];
    this._add('pad', '', -1);
    this._add('unk', '', -1);
    this._add('bos', '', -1);
    this.choIds = [];
    this.jungIds = [];
    this.jongIds = [];
    var i;
    for (i = 0; i < CHOSUNG.length; i++) this.choIds.push(this._add('cho', CHOSUNG[i], i));
    for (i = 0; i < JUNGSUNG.length; i++) this.jungIds.push(this._add('jung', JUNGSUNG[i], i));
    for (i = 0; i < 28; i++) this.jongIds.push(this._add('jong', JONGSUNG[i], i));
    this.charIds = {};
    for (i = 0; i < PUNCT.length; i++) this.charIds[PUNCT[i]] = this._add('char', PUNCT[i]);
    for (i = 0; i < DIGITS.length; i++) this.charIds[DIGITS[i]] = this._add('char', DIGITS[i]);
    for (i = 0; i < LETTERS.length; i++) this.charIds[LETTERS[i]] = this._add('char', LETTERS[i]);
    this.singleJamo = {};
    for (i = 0; i < CHOSUNG.length; i++) this.singleJamo[CHOSUNG[i]] = this.choIds[i];
    for (i = 0; i < JUNGSUNG.length; i++) this.singleJamo[JUNGSUNG[i]] = this.jungIds[i];
  }

  Tokenizer.prototype._add = function (kind, symbol, index) {
    var id = this.tokens.length;
    this.tokens.push({ id: id, kind: kind, symbol: symbol, index: index === undefined ? -1 : index });
    return id;
  };

  Tokenizer.prototype.vocabSize = function () { return this.tokens.length; };
  Tokenizer.prototype.token = function (id) { return this.tokens[id]; };

  Tokenizer.prototype.encode = function (text, addBos) {
    var ids = addBos ? [BOS] : [];
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      var code = ch.charCodeAt(0);
      if (code >= SBASE && code <= SLAST) {
        var n = code - SBASE;
        var cho = Math.floor(n / (21 * 28));
        var rest = n % (21 * 28);
        var jung = Math.floor(rest / 28);
        var jong = rest % 28;
        ids.push(this.choIds[cho], this.jungIds[jung], this.jongIds[jong]);
        continue;
      }
      if (this.singleJamo[ch] !== undefined) { ids.push(this.singleJamo[ch]); continue; }
      var key = (ch >= 'A' && ch <= 'Z') ? ch.toLowerCase() : ch;
      if (this.charIds[key] !== undefined) ids.push(this.charIds[key]);
      else ids.push(UNK);
    }
    return ids;
  };

  /* 토큰 하나가 들어올 때마다 "지금 조립 중인 자모"와 "여기까지 글자"를 돌려준다.
     채팅 화면에서 ㅇㅏㄴ -> 안 조립 과정을 보여주는 데 쓴다. */
  Tokenizer.prototype.frames = function (ids) {
    var out = [];
    var frames = [];
    var buf = null;     // [cho, jung, jong]
    var pending = [];

    function preview() {
      if (!buf) return '';
      if (buf[1] < 0) return buf[0] >= 0 ? CHOSUNG[buf[0]] : '';
      if (buf[0] < 0) return JUNGSUNG[buf[1]];
      return String.fromCharCode(SBASE + (buf[0] * 21 + buf[1]) * 28 + (buf[2] > 0 ? buf[2] : 0));
    }
    function flush() {
      if (!buf) return '';
      var b = buf; buf = null;
      if (b[1] < 0) return b[0] >= 0 ? CHOSUNG[b[0]] : '';
      if (b[0] < 0) return JUNGSUNG[b[1]];
      return String.fromCharCode(SBASE + (b[0] * 21 + b[1]) * 28 + (b[2] > 0 ? b[2] : 0));
    }

    for (var i = 0; i < ids.length; i++) {
      var t = this.tokens[ids[i]];
      var committed = '';
      if (t.kind === 'cho') {
        committed = flush();
        buf = [t.index, -1, -1];
        pending = [CHOSUNG[t.index]];
      } else if (t.kind === 'jung') {
        if (!buf || buf[1] >= 0) {
          committed = flush();
          buf = [-1, t.index, -1];
          pending = [];
        } else {
          buf[1] = t.index;
        }
        pending.push(JUNGSUNG[t.index]);
      } else if (t.kind === 'jong') {
        if (buf && buf[1] >= 0 && buf[2] < 0) {
          if (t.index === 0) {
            committed = flush();
          } else {
            buf[2] = t.index;
            pending.push(JONGSUNG[t.index]);
            committed = flush();
          }
        } else {
          committed = flush();
          if (t.index !== 0) {
            committed += JONGSUNG[t.index];
            pending = [JONGSUNG[t.index]];
          } else {
            pending = [];
          }
        }
      } else if (t.kind === 'char') {
        committed = flush() + t.symbol;
        pending = [t.symbol];
      } else if (t.kind === 'unk') {
        committed = flush() + '□';
        pending = ['□'];
      } else {
        committed = flush();
        pending = [];
      }
      if (committed) out.push(committed);
      frames.push({
        i: i,
        raw: pending.join(''),
        text: out.join('') + preview(),
        char: committed,
        label: t.kind === 'jong' && t.symbol === '' ? '받침없음' : t.symbol
      });
      if (committed) pending = [];
    }
    var tail = flush();
    if (tail) {
      out.push(tail);
      frames.push({ i: frames.length, raw: pending.join(''), text: out.join(''), char: tail, label: '끝' });
    }
    return frames;
  };

  Tokenizer.prototype.decode = function (ids) {
    var frames = this.frames(ids);
    return frames.length ? frames[frames.length - 1].text : '';
  };

  Tokenizer.prototype.describe = function () {
    var counts = {};
    for (var i = 0; i < this.tokens.length; i++) {
      var k = this.tokens[i].kind;
      counts[k] = (counts[k] || 0) + 1;
    }
    return { vocabSize: this.tokens.length, byKind: counts };
  };

  var tokenizer = new Tokenizer();
  tokenizer.PAD = PAD; tokenizer.UNK = UNK; tokenizer.BOS = BOS;
  tokenizer.CHOSUNG = CHOSUNG; tokenizer.JUNGSUNG = JUNGSUNG; tokenizer.JONGSUNG = JONGSUNG;

  root.DKTokenizer = tokenizer;
  if (typeof module !== 'undefined' && module.exports) module.exports = tokenizer;
})(typeof window !== 'undefined' ? window : globalThis);
