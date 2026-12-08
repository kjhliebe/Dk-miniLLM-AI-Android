/* 다마고치 AI - 상태 저장/불러오기, 책장, 백업 */
(function (root) {
  'use strict';

  var B = root.DKBridge;
  var APP_KEY = 'app';
  var MODEL_KEY = 'model';
  var APP_ID = 'dk-tamagotchi-ai';
  var FORMAT = 1;

  function now() { return Date.now(); }
  function uid(p) { return (p || 'x') + now().toString(36) + Math.floor(Math.random() * 1000).toString(36); }

  function defaultState() {
    return {
      version: 1,
      character: 'gwangma',
      activeDatasets: ['novel', 'dialogue'],
      customDatasets: [],
      books: [],
      chat: [],
      settings: {
        brain: 'local',
        extUrl: '',
        extModel: '',
        webSearch: false,
        temp: 0.92
      },
      meta: { created: now(), updated: now(), lastBackup: null }
    };
  }

  var Store = {
    state: null,
    model: null,
    ready: false,
    _timer: null,

    init: function () {
      var raw = B.loadState(APP_KEY);
      var st = null;
      if (raw) { try { st = JSON.parse(raw); } catch (e) { st = null; } }
      this.state = st && typeof st === 'object' ? Object.assign(defaultState(), st) : defaultState();
      this.state.settings = Object.assign(defaultState().settings, (st && st.settings) || {});
      if (!Array.isArray(this.state.chat)) this.state.chat = [];
      if (!Array.isArray(this.state.books)) this.state.books = [];
      if (!Array.isArray(this.state.customDatasets)) this.state.customDatasets = [];
      if (!Array.isArray(this.state.activeDatasets) || !this.state.activeDatasets.length) {
        this.state.activeDatasets = ['novel', 'dialogue'];
      }

      var mraw = B.loadState(MODEL_KEY);
      if (mraw) {
        try { this.model = root.DKTinyLM.fromJSON(JSON.parse(mraw)); } catch (e) { this.model = null; }
      }
      if (!this.model) this.model = new root.DKTinyLM({ ctx: 16, emb: 24, hidden: 128 });
      this.ready = true;
      return this;
    },

    saveApp: function () {
      this.state.meta.updated = now();
      B.saveState(APP_KEY, JSON.stringify(this.state));
    },

    saveAppSoon: function () {
      var self = this;
      if (this._timer) clearTimeout(this._timer);
      this._timer = setTimeout(function () { self._timer = null; self.saveApp(); }, 500);
    },

    saveModel: function () {
      B.saveState(MODEL_KEY, JSON.stringify(this.model.toJSON()));
    },

    saveAll: function () {
      this.saveApp();
      this.saveModel();
    },

    /* ---------- 데이터셋 ---------- */
    datasetList: function () {
      var out = [];
      var builtins = root.DKDATA.starter;
      for (var i = 0; i < builtins.length; i++) {
        out.push({ id: builtins[i].id, name: builtins[i].name, builtin: true, size: builtins[i].text.length });
      }
      for (var k = 0; k < this.state.customDatasets.length; k++) {
        var c = this.state.customDatasets[k];
        out.push({ id: c.id, name: c.name, builtin: false, size: c.text.length });
      }
      return out;
    },

    datasetText: function () {
      var parts = [];
      var ids = this.state.activeDatasets;
      for (var i = 0; i < ids.length; i++) {
        var b = root.DKDATA.get(ids[i]);
        if (b) { parts.push(b.text); continue; }
        var c = this.customById(ids[i]);
        if (c) parts.push(c.text);
      }
      return parts.join('\n\n');
    },

    customById: function (id) {
      for (var i = 0; i < this.state.customDatasets.length; i++) {
        if (this.state.customDatasets[i].id === id) return this.state.customDatasets[i];
      }
      return null;
    },

    toggleDataset: function (id) {
      var idx = this.state.activeDatasets.indexOf(id);
      if (idx >= 0) this.state.activeDatasets.splice(idx, 1);
      else this.state.activeDatasets.push(id);
      if (!this.state.activeDatasets.length) this.state.activeDatasets = ['novel'];
      this.saveAppSoon();
    },

    addCustomDataset: function (name, text, src) {
      var clean = String(text || '').trim();
      if (clean.length < 20) throw new Error('글이 너무 짧아요 (20자 이상)');
      var item = { id: uid('c'), name: String(name || '내 글').slice(0, 60), text: clean, src: src || '', added: now() };
      this.state.customDatasets.push(item);
      if (this.state.activeDatasets.indexOf(item.id) < 0) this.state.activeDatasets.push(item.id);
      this.saveApp();
      return item;
    },

    removeCustomDataset: function (id) {
      this.state.customDatasets = this.state.customDatasets.filter(function (c) { return c.id !== id; });
      this.state.activeDatasets = this.state.activeDatasets.filter(function (x) { return x !== id; });
      if (!this.state.activeDatasets.length) this.state.activeDatasets = ['novel'];
      this.saveApp();
    },

    /* ---------- 책장 ---------- */
    addBook: function (name, text) {
      var clean = String(text || '').trim();
      if (clean.length < 10) throw new Error('내용이 너무 짧아요');
      var book = {
        id: uid('b'),
        name: String(name || '제목 없는 책').replace(/\.(txt|md)$/i, '').slice(0, 80),
        text: clean,
        added: now()
      };
      this.state.books.unshift(book);
      this.saveApp();
      return book;
    },

    removeBook: function (id) {
      this.state.books = this.state.books.filter(function (b) { return b.id !== id; });
      this.saveApp();
    },

    findBook: function (id) {
      for (var i = 0; i < this.state.books.length; i++) if (this.state.books[i].id === id) return this.state.books[i];
      return null;
    },

    searchBooks: function (query, limit) {
      var q = String(query || '').trim();
      if (!q) return [];
      var lq = q.toLowerCase();
      var out = [];
      for (var i = 0; i < this.state.books.length; i++) {
        var book = this.state.books[i];
        var paras = book.text.split(/\n+/);
        for (var p = 0; p < paras.length; p++) {
          var line = paras[p];
          var at = line.toLowerCase().indexOf(lq);
          if (at >= 0) {
            out.push({
              bookId: book.id,
              bookName: book.name,
              text: line.length > 220 ? (at > 60 ? '…' + line.slice(at - 50, at + 170) + '…' : line.slice(0, 220) + '…') : line,
              at: at
            });
            if (out.length >= (limit || 20)) return out;
          }
        }
      }
      return out;
    },

    /* ---------- 대화 ---------- */
    addChat: function (role, text, extra) {
      var msg = Object.assign({ role: role, text: String(text || ''), ts: now() }, extra || {});
      this.state.chat.push(msg);
      if (this.state.chat.length > 400) this.state.chat.splice(0, this.state.chat.length - 400);
      this.saveAppSoon();
      return msg;
    },

    clearChat: function () {
      this.state.chat = [];
      this.saveApp();
    },

    /* ---------- 백업 ---------- */
    backupObject: function () {
      return {
        app: APP_ID,
        name: '다마고치 AI 단독형',
        format: FORMAT,
        version: '1.0.0',
        exportedAt: new Date().toISOString(),
        pet: { character: this.state.character, stage: root.DKStages ? root.DKStages.of(this.model.steps).key : null },
        model: this.model.toJSON(),
        chat: this.state.chat,
        customDatasets: this.state.customDatasets,
        activeDatasets: this.state.activeDatasets,
        books: this.state.books,
        settings: this.state.settings,
        meta: this.state.meta
      };
    },

    backupFilename: function () {
      var d = new Date();
      function p(n) { return (n < 10 ? '0' : '') + n; }
      return 'dk-tamagotchi-backup-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    },

    restoreBackup: function (obj) {
      if (!obj || obj.app !== APP_ID) throw new Error('다마고치 AI 백업 파일이 아니에요');
      if (!obj.model || !obj.model.weights) throw new Error('모델 데이터가 없어요');
      var model = root.DKTinyLM.fromJSON(obj.model); // 검증 포함 (크기 다르면 throw)
      var st = defaultState();
      st.character = obj.pet && obj.pet.character ? obj.pet.character : 'gwangma';
      st.chat = Array.isArray(obj.chat) ? obj.chat.slice(-400) : [];
      st.customDatasets = Array.isArray(obj.customDatasets) ? obj.customDatasets : [];
      st.activeDatasets = Array.isArray(obj.activeDatasets) && obj.activeDatasets.length ? obj.activeDatasets : ['novel', 'dialogue'];
      st.books = Array.isArray(obj.books) ? obj.books : [];
      st.settings = Object.assign(defaultState().settings, obj.settings || {});
      st.meta = Object.assign(defaultState().meta, obj.meta || {});
      this.model = model;
      this.state = st;
      this.saveAll();
      return { steps: model.steps, books: st.books.length, chat: st.chat.length, datasets: st.customDatasets.length };
    }
  };

  /* 성장 단계 정의 (6단계) */
  var STAGES = [
    { key: 'egg', emoji: '🥚', name: '알', at: 0, line: '아직 아무것도 몰라요. 밥을 주면 깨어나요.' },
    { key: 'babble', emoji: '🪶', name: '옹알이', at: 100, line: '옹알옹알… 글자를 따라 하기 시작했어요.' },
    { key: 'word', emoji: '📜', name: '첫 단어', at: 500, line: '드디어 한 단어를 말해요!' },
    { key: 'two', emoji: '🗡️', name: '두 단어', at: 1500, line: '두 단어를 붙여 말해요.' },
    { key: 'sentence', emoji: '⚔️', name: '문장', at: 4000, line: '문장을 만들어요. 제법 말이 돼요!' },
    { key: 'talkback', emoji: '👑', name: '말대꾸', at: 10000, line: '이제 말대꾸도 해요. 완전히 자랐어요!' }
  ];

  var DKStages = {
    list: STAGES,
    of: function (steps) {
      var cur = STAGES[0];
      for (var i = 0; i < STAGES.length; i++) if (steps >= STAGES[i].at) cur = STAGES[i];
      return cur;
    },
    index: function (steps) {
      var idx = 0;
      for (var i = 0; i < STAGES.length; i++) if (steps >= STAGES[i].at) idx = i;
      return idx;
    },
    next: function (steps) {
      for (var i = 0; i < STAGES.length; i++) if (steps < STAGES[i].at) return STAGES[i];
      return null;
    },
    progress: function (steps) {
      var cur = this.of(steps), nxt = this.next(steps);
      if (!nxt) return 1;
      return Math.max(0, Math.min(1, (steps - cur.at) / (nxt.at - cur.at)));
    },
    /* 단계별 말버릇/생성 길이 */
    talk: function (steps) {
      var i = this.index(steps);
      return {
        maxTokens: [16, 26, 34, 52, 78, 110][i],
        temp: [0.8, 0.95, 0.95, 0.92, 0.9, 0.88][i],
        topK: [6, 8, 8, 8, 9, 10][i]
      };
    }
  };

  var CHARACTERS = {
    gwangma: { key: 'gwangma', name: '광마', place: '중원 달밤', emoji: '🗡️', avatar: '🥷', accent: '#9fb8d6' },
    dragon: { key: 'dragon', name: '레드 드래곤', place: '용암 레어', emoji: '🐉', avatar: '🐉', accent: '#e2602f' },
    cat: { key: 'cat', name: '냥이', place: '평화로운 정원', emoji: '🐱', avatar: '🐱', accent: '#7fbf8a' }
  };

  root.DKStore = Store;
  root.DKStages = DKStages;
  root.DKCharacters = CHARACTERS;
  root.DK_APP_ID = APP_ID;
})(typeof window !== 'undefined' ? window : globalThis);
