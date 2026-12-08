/* 다마고치 AI - 네이티브(안드로이드) 연결 다리
 * 앱 안에서는 window.DK 자바 인터페이스를 쓰고, 브라우저 미리보기에서는 그럴듯한 대체 동작을 한다.
 */
(function (root) {
  'use strict';

  var pending = {};
  var seq = 0;
  var native = !!(root.DK && root.DK.version);

  // 자바 -> JS 알림: 결과는 자바 쪽에 두고 여기서 동기로 꺼내 온다 (긴 글도 안전)
  root.__dkcb = function (id) {
    var p = pending[id];
    if (!p) return;
    delete pending[id];
    var raw = null;
    try { raw = root.DK.getResult(id); } catch (e) { raw = null; }
    var data = null;
    try { data = raw ? JSON.parse(raw) : { ok: false, error: '빈 응답' }; } catch (e2) { data = { ok: false, error: String(e2) }; }
    if (data && data.ok === false && data.error) p.reject(new Error(data.error));
    else p.resolve(data);
  };

  function callNative(fn, args) {
    return new Promise(function (resolve, reject) {
      if (!native || typeof root.DK[fn] !== 'function') {
        reject(new Error('이 기기에서는 사용할 수 없어요'));
        return;
      }
      var id = 'r' + (++seq);
      pending[id] = { resolve: resolve, reject: reject };
      try {
        root.DK[fn].apply(root.DK, args.concat([id]));
      } catch (e) {
        delete pending[id];
        reject(e);
      }
      setTimeout(function () {
        if (pending[id]) { delete pending[id]; reject(new Error('시간이 너무 오래 걸려요')); }
      }, 70000);
    });
  }

  function pickFileFallback(accept) {
    return new Promise(function (resolve, reject) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = accept || '.txt,.md,text/plain';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', function () {
        var f = input.files && input.files[0];
        if (!f) { reject(new Error('파일을 고르지 않았어요')); cleanup(); return; }
        var rd = new FileReader();
        rd.onload = function () { resolve({ ok: true, name: f.name, text: String(rd.result || '') }); cleanup(); };
        rd.onerror = function () { reject(new Error('파일을 읽지 못했어요')); cleanup(); };
        rd.readAsText(f, 'utf-8');
      });
      input.click();
      function cleanup() { setTimeout(function () { input.remove(); }, 500); }
    });
  }

  var Bridge = {
    native: native,

    version: function () {
      try { return native ? root.DK.version() : 'web-preview'; } catch (e) { return 'web-preview'; }
    },

    /* 앱 내부 저장 (가중치/책장/대화) */
    saveState: function (name, data) {
      try {
        if (native) return root.DK.saveState(name, data) === true;
        localStorage.setItem('dkstate:' + name, data);
        return true;
      } catch (e) { return false; }
    },
    loadState: function (name) {
      try {
        if (native) return root.DK.loadState(name);
        return localStorage.getItem('dkstate:' + name);
      } catch (e) { return null; }
    },
    clearState: function () {
      try {
        if (native) { root.DK.clearState(); return true; }
        Object.keys(localStorage).forEach(function (k) { if (k.indexOf('dkstate:') === 0) localStorage.removeItem(k); });
        return true;
      } catch (e) { return false; }
    },

    /* 백업 파일 */
    exportBackup: function (json, filename) {
      if (native) return callNative('exportBackup', [json, filename]);
      return new Promise(function (resolve) {
        var blob = new Blob([json], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        resolve({ ok: true, path: filename, web: true });
      });
    },

    importBackup: function () {
      if (native) return callNative('importBackup', []);
      return pickFileFallback('.json,application/json');
    },

    pickTextFile: function () {
      if (native) return callNative('pickTextFile', []);
      return pickFileFallback('.txt,.md,text/plain');
    },

    /* 인터넷: 키워드/주소 -> 깨끗한 글 */
    fetchArticle: function (queryOrUrl) {
      if (native) return callNative('fetchArticle', [queryOrUrl]);
      var isUrl = /^https?:\/\//i.test(queryOrUrl);
      var url = isUrl ? queryOrUrl
        : 'https://ko.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&origin=*&titles=' + encodeURIComponent(queryOrUrl);
      return fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (text) {
        if (isUrl) return { ok: true, title: queryOrUrl, source: 'URL', url: queryOrUrl, text: text.replace(/<[^>]+>/g, ' ') };
        var data = JSON.parse(text);
        var pages = data.query && data.query.pages || {};
        var first = null;
        Object.keys(pages).forEach(function (k) { if (!first) first = pages[k]; });
        if (!first || !first.extract) throw new Error('문서를 찾지 못했어요');
        return { ok: true, title: first.title, source: '위키백과', url: 'https://ko.wikipedia.org/wiki/' + encodeURIComponent(first.title), text: first.extract };
      });
    },

    webSearch: function (query) {
      if (native) return callNative('webSearch', [query]);
      var url = 'https://ko.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
        encodeURIComponent(query) + '&format=json&origin=*&srlimit=4';
      return fetch(url).then(function (r) { return r.json(); }).then(function (data) {
        var items = ((data.query && data.query.search) || []).map(function (s) {
          return {
            title: s.title,
            snippet: String(s.snippet || '').replace(/<[^>]+>/g, ''),
            url: 'https://ko.wikipedia.org/wiki/' + encodeURIComponent(s.title),
            source: '위키백과'
          };
        });
        return { ok: true, query: query, items: items };
      });
    },

    httpPost: function (url, headers, body) {
      if (native) return callNative('httpPost', [url, JSON.stringify(headers || {}), body]);
      return fetch(url, { method: 'POST', headers: headers || {}, body: body }).then(function (r) {
        return r.text().then(function (t) { return { ok: r.ok, status: r.status, body: t }; });
      });
    },

    httpGet: function (url) {
      if (native) return callNative('httpGet', [url]);
      return fetch(url).then(function (r) {
        return r.text().then(function (t) { return { ok: r.ok, status: r.status, body: t }; });
      });
    },

    toast: function (msg) {
      try { if (native) root.DK.toast(String(msg)); } catch (e) { /* ignore */ }
    }
  };

  root.DKBridge = Bridge;
})(typeof window !== 'undefined' ? window : globalThis);
