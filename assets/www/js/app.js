/* 다마고치 AI 단독형 - 화면 조작 */
(function (root) {
  'use strict';

  var B = root.DKBridge;
  var S = root.DKStore;
  var T = root.DKTokenizer;
  var STAGES = root.DKStages;
  var CHARS = root.DKCharacters;

  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function kb(n) { return n > 1024 ? (n / 1024).toFixed(1) + 'KB' : n + 'B'; }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
    B.toast(msg);
  }

  /* ---------------- 모달 ---------------- */
  var modalOnClose = null;
  function openModal(html, onClose) {
    $('#modal-box').innerHTML = html;
    $('#modal').hidden = false;
    modalOnClose = onClose || null;
  }
  function closeModal() {
    $('#modal').hidden = true;
    $('#modal-box').innerHTML = '';
    if (modalOnClose) { var f = modalOnClose; modalOnClose = null; f(); }
  }
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'modal') closeModal();
    var closer = e.target && e.target.closest && e.target.closest('[data-close]');
    if (closer) closeModal();
  });

  /* ---------------- 상태 ---------------- */
  var ui = {
    tab: 'pet',
    training: false,
    cancelTrain: false,
    trainDone: 0,
    trainTarget: 0,
    trainT0: 0,
    autoOn: false,
    autoTimer: null,
    typing: false,
    collected: null,
    lastStageIdx: 0
  };

  function stageInfo() { return STAGES.of(S.model.steps); }

  /* ---------------- 탭 ---------------- */
  function switchTab(tab) {
    ui.tab = tab;
    $$('.screen').forEach(function (s) { s.classList.remove('active'); });
    var el = $('#screen-' + tab);
    if (el) el.classList.add('active');
    $$('#tabbar .tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    if (tab === 'chat') { renderChat(); scrollChat(); }
    if (tab === 'books') { renderBooks(); }
    if (tab === 'settings') { renderSettings(); }
  }

  /* ---------------- 다마고치 화면 ---------------- */
  function renderPet() {
    var st = S.state, steps = S.model.steps;
    var stage = STAGES.of(steps);
    var char = CHARS[st.character] || CHARS.gwangma;
    var idx = STAGES.index(steps);

    var stageEl = $('#pet-stage');
    stageEl.setAttribute('data-char', char.key);
    stageEl.setAttribute('data-stage', stage.key);

    var emoji = $('#char-emoji');
    var shown = idx === 0 ? '🥚' : char.avatar;
    emoji.textContent = shown;
    emoji.className = 'char' + (idx === 0 ? ' egg' : '');
    emoji.setAttribute('data-stage', String(idx));

    $('#logo').textContent = idx === 0 ? '🥚' : char.emoji;
    $('#stage-name').textContent = stage.emoji + ' ' + stage.name;
    $('#pill-stage').textContent = stage.emoji + ' ' + stage.name;

    // 사다리
    var ladder = $('#ladder');
    ladder.innerHTML = '';
    STAGES.list.forEach(function (s, i) {
      var d = document.createElement('div');
      d.className = 'rung' + (i < idx ? ' done' : '') + (i === idx ? ' now' : '');
      d.innerHTML = '<span class="re">' + s.emoji + '</span>' + esc(s.name);
      ladder.appendChild(d);
    });

    var nxt = STAGES.next(steps);
    $('#next-stage-hint').textContent = nxt ? ('다음 ' + nxt.emoji + ' ' + nxt.name + '까지 ' + num(nxt.at - steps) + '스텝') : '마지막 단계예요 👑';
    $('#progress-fill').style.width = Math.round(STAGES.progress(steps) * 100) + '%';

    $('#stat-steps').textContent = num(steps);
    $('#stat-loss').textContent = S.model.loss ? S.model.loss.toFixed(2) : '-';
    $('#stat-chars').textContent = num(S.datasetText().length);
    $('#stat-params').textContent = Math.round(S.model.paramCount() / 1000) + 'k';

    // 캐릭터 선택
    $$('#char-picker .char-card').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-char') === char.key);
    });

    renderDatasetChips();
    drawChart();
    updateChatFoot();
    renderSettingsLite();
  }

  function renderDatasetChips() {
    var chips = $('#dataset-chips');
    chips.innerHTML = '';
    var list = S.datasetList();
    list.forEach(function (item) {
      var on = S.state.activeDatasets.indexOf(item.id) >= 0;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (on ? ' on' : '');
      b.innerHTML = (on ? '✓ ' : '') + esc(item.name) + ' <span class="x">' + num(item.size) + '자</span>';
      b.addEventListener('click', function () {
        S.toggleDataset(item.id);
        renderPet();
      });
      if (!item.builtin) {
        b.addEventListener('longpress', function () {});
      }
      chips.appendChild(b);
    });
    var total = S.datasetText().length;
    $('#dataset-size').textContent = num(total) + '자 · ' + num(list.length) + '권';
  }

  function drawChart() {
    var cv = $('#loss-chart');
    if (!cv) return;
    var dpr = window.devicePixelRatio || 1;
    var w = cv.clientWidth || 320, h = 88;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(217,169,74,.10)';
    ctx.lineWidth = 1;
    for (var i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(0, (h / 4) * i); ctx.lineTo(w, (h / 4) * i); ctx.stroke();
    }
    var hist = (S.model.hist || []).filter(function (p) { return isFinite(p[1]); });
    if (hist.length < 2) {
      ctx.fillStyle = 'rgba(168,152,128,.55)';
      ctx.font = '11px sans-serif';
      ctx.fillText('밥을 주면 Loss 그래프가 그려져요', 10, h / 2 + 4);
      return;
    }
    var min = Infinity, max = -Infinity;
    hist.forEach(function (p) { min = Math.min(min, p[1]); max = Math.max(max, p[1]); });
    if (max - min < 0.4) { var m = (max + min) / 2; min = m - 0.2; max = m + 0.2; }
    var pad = (max - min) * 0.15;
    min -= pad; max += pad;
    if (min < 0) min = 0;
    var xs = hist.length > 1 ? (w - 4) / (hist.length - 1) : 1;
    var ys = (h - 6) / (max - min);

    ctx.beginPath();
    hist.forEach(function (p, i) {
      var x = 2 + i * xs, y = h - 3 - (p[1] - min) * ys;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#e0b45a';
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.lineTo(2 + (hist.length - 1) * xs, h); ctx.lineTo(2, h); ctx.closePath();
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(217,169,74,.28)');
    g.addColorStop(1, 'rgba(217,169,74,0)');
    ctx.fillStyle = g;
    ctx.fill();

    ctx.fillStyle = 'rgba(168,152,128,.75)';
    ctx.font = '9px sans-serif';
    ctx.fillText(max.toFixed(2), 2, 10);
    ctx.fillText(min.toFixed(2), 2, h - 4);
  }

  function setBubble(text) {
    var b = $('#bubble');
    b.innerHTML = text;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  /* ---------------- 학습 ---------------- */
  function nextFrame() {
    return new Promise(function (r) { setTimeout(r, 0); });
  }

  function makeDS() {
    var text = S.datasetText();
    if (!text || text.length < 30) return null;
    var ds = new root.DKDataset(text, S.model.cfg.ctx);
    return ds.size() > 8 ? ds : null;
  }

  function updateTrainUI() {
    var pct = ui.trainTarget ? Math.min(100, (ui.trainDone / ui.trainTarget) * 100) : 0;
    $('#train-bar-fill').style.width = pct.toFixed(1) + '%';
    if (ui.training) {
      var elapsed = (performance.now() - ui.trainT0) / 1000;
      var sps = elapsed > 0 ? ui.trainDone / elapsed : 0;
      $('#train-status').textContent = '학습 중 ' + num(ui.trainDone) + '/' + num(ui.trainTarget) + ' · ' + Math.round(sps) + '스텝/초';
      $('#stat-steps').textContent = num(S.model.steps);
      $('#stat-loss').textContent = S.model.loss.toFixed(2);
    } else if (ui.autoOn) {
      $('#train-status').textContent = '무한 학습 중 · ' + num(S.model.steps) + '스텝';
    } else {
      $('#train-status').textContent = '대기 중';
    }
  }

  function checkStageUp(beforeIdx) {
    var after = STAGES.index(S.model.steps);
    if (after > beforeIdx) {
      var stg = STAGES.list[after];
      setBubble(stg.emoji + ' <b>' + esc(stg.name) + '</b> 단계가 되었어요!<br>' + esc(stg.line));
      toast('🎉 새 단계: ' + stg.emoji + ' ' + stg.name);
      return true;
    }
    return false;
  }

  function trainSteps(n) {
    if (ui.training) { toast('지금 학습 중이에요'); return; }
    var ds = makeDS();
    if (!ds) { toast('학습할 글이 없어요. 데이터를 골라 주세요'); return; }
    var model = S.model;
    var beforeIdx = STAGES.index(model.steps);
    ui.training = true;
    ui.cancelTrain = false;
    ui.trainDone = 0;
    ui.trainTarget = n;
    ui.trainT0 = performance.now();
    setTrainBusy(true);

    var seed = (Date.now() % 100000) + 1;
    var rand = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    var batchSize = 8;
    var chunk = 8;

    function loop() {
      if (!ui.training) return;
      var t0 = performance.now();
      var todo = Math.min(chunk, n - ui.trainDone);
      for (var i = 0; i < todo; i++) model.trainBatch(ds.sample(rand, batchSize));
      ui.trainDone += todo;
      var dt = performance.now() - t0;
      // 화면이 멈추지 않게 한 덩어리 시간을 45ms 근처로 맞춘다
      if (dt < 25) chunk = Math.min(64, chunk + 4);
      else if (dt > 60) chunk = Math.max(2, chunk - 2);

      updateTrainUI();
      if (ui.trainDone < n && !ui.cancelTrain) {
        setTimeout(loop, 0);
      } else {
        finishTraining(beforeIdx);
      }
    }
    setTimeout(loop, 0);
  }

  function finishTraining(beforeIdx) {
    ui.training = false;
    setTrainBusy(false);
    S.saveModel();
    renderPet();
    var up = checkStageUp(beforeIdx);
    var elapsed = (performance.now() - ui.trainT0) / 1000;
    if (!up) setBubble('냠냠! <b>' + num(ui.trainDone) + '스텝</b> 더 먹었어요.<br>Loss ' + S.model.loss.toFixed(2));
    var sps = elapsed > 0 ? Math.round(ui.trainDone / elapsed) : 0;
    $('#train-status').textContent = '완료 · ' + num(ui.trainDone) + '스텝 (' + sps + '스텝/초)';
    $('#train-bar-fill').style.width = '100%';
    setTimeout(function () { if (!ui.training) $('#train-bar-fill').style.width = '0%'; }, 1200);
  }

  function setTrainBusy(busy) {
    $$('.feed').forEach(function (b) { b.disabled = busy; });
    $('#switch-auto').disabled = false;
  }

  function startAuto() {
    if (ui.autoOn) return;
    if (ui.training) {
      toast('지금 학습 중이에요. 끝난 뒤에 켜 주세요');
      $('#switch-auto').checked = false;
      return;
    }
    ui.autoOn = true;
    $('#switch-auto').checked = true;
    var beforeIdx = STAGES.index(S.model.steps);
    var lastSave = S.model.steps;
    var ds = makeDS();
    if (!ds) { ui.autoOn = false; $('#switch-auto').checked = false; toast('학습할 글이 없어요'); return; }
    var seed = (Date.now() % 100000) + 7;
    var rand = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    ui.trainT0 = performance.now();
    ui.trainDone = 0;
    ui.trainTarget = 0;

    function tick() {
      if (!ui.autoOn) return;
      if (document.hidden) { ui.autoTimer = setTimeout(tick, 400); return; }
      var dsNow = makeDS() || ds;
      var t0 = performance.now();
      var did = 0;
      while (performance.now() - t0 < 40 && did < 80) { S.model.trainBatch(dsNow.sample(rand, 8)); did++; }
      ui.trainDone += did;
      $('#train-status').textContent = '무한 학습 중 · ' + num(S.model.steps) + '스텝 · Loss ' + S.model.loss.toFixed(2);
      $('#stat-steps').textContent = num(S.model.steps);
      $('#stat-loss').textContent = S.model.loss.toFixed(2);
      if (S.model.steps - lastSave >= 150) { lastSave = S.model.steps; S.saveModel(); }
      if (STAGES.index(S.model.steps) > beforeIdx) {
        beforeIdx = STAGES.index(S.model.steps);
        checkStageUp(STAGES.index(S.model.steps) - 1);
        renderPet();
      }
      drawChart();
      $('#progress-fill').style.width = Math.round(STAGES.progress(S.model.steps) * 100) + '%';
      var nxt = STAGES.next(S.model.steps);
      if (nxt) $('#next-stage-hint').textContent = '다음 ' + nxt.emoji + ' ' + nxt.name + '까지 ' + num(nxt.at - S.model.steps) + '스텝';
      ui.autoTimer = setTimeout(tick, 16);
    }
    tick();
  }

  function stopAuto() {
    ui.autoOn = false;
    $('#switch-auto').checked = false;
    if (ui.autoTimer) { clearTimeout(ui.autoTimer); ui.autoTimer = null; }
    S.saveModel();
    $('#train-status').textContent = '무한 학습 멈춤 · ' + num(S.model.steps) + '스텝';
    renderPet();
  }

  /* ---------------- 채팅 ---------------- */
  function updateChatFoot() {
    var st = stageInfo();
    var brain = S.state.settings.brain === 'external' ? '🧠 ' + (S.state.settings.extModel || '외부 두뇌') : '내장 AI · ' + num(S.model.steps) + '스텝 · ' + st.emoji + ' ' + st.name;
    var foot = $('#chat-foot');
    if (foot) foot.textContent = brain;
    var seg = $('#brain-segment');
    if (seg) $$('.seg', seg).forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-brain') === S.state.settings.brain); });
    var seg2 = $('#brain-segment2');
    if (seg2) $$('.seg', seg2).forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-brain') === S.state.settings.brain); });
    var sw = $('#switch-search');
    if (sw) sw.checked = !!S.state.settings.webSearch;
    var hint = $('#search-hint');
    if (hint) {
      hint.textContent = S.state.settings.brain === 'external'
        ? '검색 결과를 외부 두뇌가 읽고 요약해요'
        : '내장 AI는 결과를 보여주기만 해요 (요약은 외부 두뇌)';
    }
  }

  function addMsgEl(msg) {
    var log = $('#chat-log');
    var wrap = document.createElement('div');
    wrap.className = 'msg ' + (msg.role === 'user' ? 'me' : 'ai');

    if (msg.role !== 'user') {
      var who = document.createElement('div');
      who.className = 'who';
      who.textContent = (msg.brain === 'external' ? '🧠 외부 두뇌' : '🥚 내장 AI') + ' · ' + stageInfo().emoji + ' ' + stageInfo().name;
      wrap.appendChild(who);
    }

    var bub = document.createElement('div');
    bub.className = 'bub';
    bub.textContent = msg.text;
    if (msg.role !== 'user' && /^[\u1100-\u11FF\u3130-\u318F\s]+$/.test(msg.text)) bub.classList.add('jamo');
    wrap.appendChild(bub);

    if (msg.search && msg.search.length) {
      wrap.appendChild(snippetCard(msg.search));
    }
    if (msg.searchNote) {
      var n = document.createElement('div');
      n.className = 'note-line';
      n.textContent = msg.searchNote;
      wrap.appendChild(n);
    }

    var meta = document.createElement('div');
    meta.className = 'meta';
    var bits = [];
    if (msg.brain === 'external') bits.push('🧠 ' + (msg.model || '외부'));
    if (msg.ts) bits.push(new Date(msg.ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }));
    meta.textContent = bits.join(' · ');
    wrap.appendChild(meta);

    log.appendChild(wrap);
  }

  function shortUrl(u) {
    try {
      var m = String(u || '').match(/^https?:\/\/([^\/]+)(\/[^?#]*)?/i);
      if (!m) return String(u || '');
      var path = m[2] || '';
      if (path.length > 26) path = path.slice(0, 26) + '…';
      return m[1] + path;
    } catch (e) { return String(u || ''); }
  }

  function snippetCard(items) {
    var card = document.createElement('div');
    card.className = 'snippet-card';
    var head = document.createElement('div');
    head.className = 'snippet-head';
    var firstTitle = items[0] && items[0].title ? String(items[0].title) : '';
    if (firstTitle.length > 18) firstTitle = firstTitle.slice(0, 18) + '…';
    head.innerHTML = '<span>🌐 검색 참고 ' + items.length + '건' + (firstTitle ? ' · ' + esc(firstTitle) : '') + '</span><span>펼치기 ▴</span>';
    var body = document.createElement('div');
    body.className = 'snippet-body';
    body.style.display = 'none';
    items.forEach(function (it) {
      var d = document.createElement('div');
      d.className = 'snip';
      var t = document.createElement('b');
      t.textContent = it.title || '제목 없음';
      d.appendChild(t);
      var s = document.createElement('div');
      var snip = String(it.snippet || '');
      s.textContent = snip.length > 220 ? snip.slice(0, 220) + '…' : snip;
      d.appendChild(s);
      var a = document.createElement('a');
      a.href = it.url || '#';
      a.textContent = (it.source ? it.source + ' · ' : '') + shortUrl(it.url);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener');
      d.appendChild(a);
      body.appendChild(d);
    });
    card.appendChild(head);
    card.appendChild(body);
    head.addEventListener('click', function () {
      var hidden = body.style.display === 'none';
      body.style.display = hidden ? '' : 'none';
      head.lastElementChild.textContent = hidden ? '펼치기 ▴' : '접기 ▾';
    });
    return card;
  }

  function renderChat() {
    var log = $('#chat-log');
    log.innerHTML = '';
    if (!S.state.chat.length) {
      var empty = document.createElement('div');
      empty.className = 'chat-empty';
      empty.innerHTML = '<span class="big">💬</span>' +
        '아직 말을 걸지 않았어요.<br>' +
        (S.model.steps < 100 ? '알이 깨어나면 말을 하기 시작해요.<br>먼저 밥을 조금 주세요.' : '아래에 하고 싶은 말을 적어 보세요.');
      log.appendChild(empty);
    } else {
      S.state.chat.forEach(addMsgEl);
    }
    if (ui.typing) {
      var t = document.createElement('div');
      t.className = 'msg ai';
      t.innerHTML = '<div class="bub"><span class="typing"><i></i><i></i><i></i></span></div>';
      log.appendChild(t);
    }
  }

  function scrollChat() {
    var log = $('#chat-log');
    log.scrollTop = log.scrollHeight;
  }

  function koreanScore(t) {
    var good = 0, bad = 0, spaces = 0;
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) good++;
      else if ((c >= 0x3131 && c <= 0x318E) || (c >= 0x1100 && c <= 0x11FF) || c === 0x25A1) bad++;
      else if (c === 32) spaces++;
    }
    var score = good - bad * 1.2 + Math.min(spaces, 8) * 0.6 + Math.min(good, 18) * 0.12;
    if (t.replace(/\s/g, '').length < 4) score -= 6;
    return score;
  }

  function trimJamoHead(t) {
    var out = String(t || '');
    for (var i = 0; i < out.length; i++) {
      var c = out.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) return out.slice(i).trim();
      if (c >= 0x1100 && c <= 0x11FF) continue;
      if (c >= 0x3131 && c <= 0x318E) continue;
      return out.slice(i).trim();
    }
    return out.trim();
  }

  function localReply(prompt) {
    var steps = S.model.steps;
    if (STAGES.index(steps) === 0) {
      return { text: '(아직 알 속이라 말을 못 해요. 밥을 주면 깨어나요 🥚)', meta: { brain: 'local' } };
    }
    var talk = STAGES.talk(steps);
    var seed = T.encode(prompt, true);
    var best = null, bestScore = -1e9;
    for (var k = 0; k < 3; k++) {
      var res = S.model.generate(seed, {
        maxTokens: talk.maxTokens,
        temp: talk.temp,
        topK: talk.topK,
        grammar: true,
        stopAtSentence: true
      });
      var text = trimJamoHead(res.text || '');
      var score = koreanScore(text);
      if (score > bestScore && text) { bestScore = score; best = text; }
    }
    if (!best) best = '…';
    return { text: best, meta: { brain: 'local' } };
  }

  function searchQuery(q) {
    var s = String(q || '').trim();
    s = s.replace(/[?!.,~。？！]+$/g, '').trim();
    var tails = /(이란|이라는|라는|란|이 뭐야|뭐야|무엇인가요|무엇인가|알려\s*줘|알려줘|설명해\s*줘|설명해줘|찾아\s*줘|찾아줘|에\s*대해|에\s*대해서|대해서|대해|좀|해\s*줘)$/;
    for (var i = 0; i < 3; i++) {
      var before = s;
      s = s.replace(tails, '').trim();
      s = s.replace(/[?!.,~。？！]+$/g, '').trim();
      if (s === before) break;
    }
    return s || String(q || '').trim();
  }

  function normUrl(u) {
    var s = String(u || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s.replace(/\/+$/, '');
  }

  function buildExternalMessages(userText, snippets) {
    var msgs = [];
    var sys = '너는 사용자의 안드로이드 폰 속 다마고치 AI다. 사용자와 한국어로 편하게 대화한다. 답은 짧고 다정하게, 보통 1~3문장으로 한다.';
    if (snippets && snippets.length) {
      sys += '\n\n아래는 방금 인터넷에서 찾은 검색 결과다. 답할 때 참고하고, 사실을 말할 때는 어느 자료인지 짧게 언급한다. 검색 결과에 없는 내용은 지어내지 말고 모른다고 말한다.\n';
      snippets.forEach(function (s, i) {
        sys += '\n[' + (i + 1) + '] ' + (s.title || '') + '\n' + (s.snippet || '') + '\n출처: ' + (s.url || '');
      });
    }
    msgs.push({ role: 'system', content: sys });
    var hist = S.state.chat.filter(function (m) { return m.text; }).slice(-12);
    hist.forEach(function (m) {
      if (m.role === 'ai' && m.brain === 'external') msgs.push({ role: 'assistant', content: m.text });
      else if (m.role === 'user') msgs.push({ role: 'user', content: m.text });
    });
    if (!hist.length || hist[hist.length - 1].text !== userText) msgs.push({ role: 'user', content: userText });
    return msgs;
  }

  function externalReply(messages) {
    var cfg = S.state.settings;
    var base = normUrl(cfg.extUrl);
    if (!base) return Promise.reject(new Error('설정에서 외부 두뇌 서버 주소를 먼저 넣어 주세요'));
    var model = (cfg.extModel || '').trim() || 'qwen2.5:3b';
    var isOpenAI = /\/v1(\/|$)/.test(base) || /openai|anthropic|groq|together|deepseek/i.test(base);
    var url, body, headers;
    if (isOpenAI) {
      url = /\/chat\/completions$/.test(base) ? base : base.replace(/\/$/, '') + '/chat/completions';
      headers = { 'Content-Type': 'application/json' };
      if (cfg.extKey) headers['Authorization'] = 'Bearer ' + cfg.extKey;
      body = JSON.stringify({ model: model, messages: messages, temperature: 0.8, stream: false });
    } else {
      url = base + '/api/chat';
      headers = { 'Content-Type': 'application/json' };
      body = JSON.stringify({ model: model, messages: messages, stream: false, options: { temperature: 0.8 } });
    }
    return B.httpPost(url, headers, body).then(function (res) {
      if (!res || res.ok === false) {
        var msg = (res && res.body) ? String(res.body).slice(0, 200) : ('HTTP ' + (res && res.status));
        throw new Error('서버 응답 오류: ' + msg);
      }
      var data;
      try { data = JSON.parse(res.body); } catch (e) { throw new Error('서버 응답을 읽지 못했어요'); }
      var text = '';
      if (data.message && data.message.content) text = data.message.content;           // Ollama
      else if (data.choices && data.choices[0]) text = data.choices[0].message ? data.choices[0].message.content : data.choices[0].text;
      else if (data.response) text = data.response;                                    // /api/generate
      if (!text) throw new Error('답이 비어 있어요 (모델 이름을 확인해 주세요)');
      return { text: String(text).trim(), meta: { brain: 'external', model: model } };
    }, function (err) {
      throw new Error('서버에 연결하지 못했어요. PC의 Ollama가 켜져 있는지, 같은 와이파이인지 확인해 주세요. (' + (err && err.message ? err.message : err) + ')');
    });
  }

  function sendChat(text) {
    var msg = String(text || '').trim();
    if (!msg || ui.typing) return;
    var settings = S.state.settings;
    var useExternal = settings.brain === 'external';
    var useSearch = !!settings.webSearch;

    $('#chat-input').value = '';
    autoGrow();
    S.addChat('user', msg);
    renderChat(); scrollChat();

    ui.typing = true;
    renderChat(); scrollChat();

    function fail(err) {
      ui.typing = false;
      var text = '앗, ' + (err && err.message ? err.message : '답을 만들지 못했어요');
      var m = S.addChat('ai', text, { brain: useExternal ? 'external' : 'local', model: settings.extModel });
      renderChat(); scrollChat();
      toast('답변 실패');
    }

    var query = searchQuery(msg);
    var searchPromise = useSearch
      ? B.webSearch(query).catch(function (e) { return { ok: false, items: [], error: String(e && e.message || e) }; })
      : Promise.resolve(null);

    searchPromise.then(function (searchRes) {
      var items = (searchRes && searchRes.items) || [];
      var snippets = items.map(function (it) { return { title: it.title, snippet: it.snippet, url: it.url, source: it.source }; });

      if (useExternal) {
        var messages = buildExternalMessages(msg, snippets);
        return externalReply(messages).then(function (reply) {
          ui.typing = false;
          var extra = { brain: 'external', model: reply.meta.model };
          if (snippets.length) extra.search = snippets;
          S.addChat('ai', reply.text, extra);
          renderChat(); scrollChat();
          updateChatFoot();
        });
      }

      // 내장 AI
      return new Promise(function (resolve) { setTimeout(resolve, 60); }).then(function () {
        ui.typing = false;
        var reply = localReply(msg);
        var extra = { brain: 'local' };
        if (useSearch) {
          if (snippets.length) extra.search = snippets;
          extra.searchNote = snippets.length
            ? '내장 AI는 아직 검색 결과를 읽고 요약하지 못해요. 🧠 외부 두뇌를 연결하면 이 내용을 읽고 답해 줘요.'
            : '검색 결과를 찾지 못했어요.' + (searchRes && searchRes.error ? ' (' + searchRes.error + ')' : '');
        }
        S.addChat('ai', reply.text, extra);
        renderChat(); scrollChat();
        updateChatFoot();
      });
    }).catch(fail);
  }

  function autoGrow() {
    var ta = $('#chat-input');
    ta.style.height = 'auto';
    ta.style.height = Math.min(110, ta.scrollHeight) + 'px';
  }

  /* ---------------- 책장 ---------------- */
  function renderBooks() {
    var list = $('#book-list');
    list.innerHTML = '';
    $('#book-count').textContent = S.state.books.length + '권';
    if (!S.state.books.length) {
      var e = document.createElement('div');
      e.className = 'empty-note';
      e.textContent = '아직 책이 없어요. .txt/.md 파일을 넣거나 인터넷 자료를 저장해 보세요.';
      list.appendChild(e);
    }
    S.state.books.forEach(function (book) {
      var row = document.createElement('div');
      row.className = 'book';
      row.innerHTML = '<span class="b-cover">📖</span><div class="b-main"><div class="b-name"></div><div class="b-meta"></div></div><div class="b-actions"><button class="mini-btn" data-act="open">열기</button><button class="mini-btn" data-act="train">학습</button><button class="mini-btn" data-act="del">삭제</button></div>';
      $('.b-name', row).textContent = book.name;
      $('.b-meta', row).textContent = num(book.text.length) + '자 · ' + new Date(book.added).toLocaleDateString('ko-KR');
      row.addEventListener('click', function (e) {
        var act = e.target && e.target.getAttribute('data-act');
        if (!act) return;
        e.stopPropagation();
        if (act === 'open') openBook(book.id);
        else if (act === 'del') {
          openModal('<h3>책 삭제</h3><p>“' + esc(book.name) + '”을(를) 책장에서 지울까요? 되돌릴 수 없어요.</p><div class="modal-actions"><button class="btn" data-close>취소</button><button class="btn danger" id="do-del-book">삭제</button></div>');
          $('#do-del-book').addEventListener('click', function () {
            S.removeBook(book.id); closeModal(); renderBooks(); toast('책을 지웠어요');
          });
        } else if (act === 'train') {
          try {
            var item = S.addCustomDataset(book.name, book.text, '책장');
            renderPet();
            toast('“' + item.name + '”을(를) 학습 데이터에 넣었어요');
            switchTab('pet');
          } catch (err) { toast(err.message); }
        }
      });
      list.appendChild(row);
    });

    if (!S.state.customDatasets.length) return;
  }

  function openBook(id) {
    var book = S.findBook(id);
    if (!book) return;
    openModal('<h3><span>' + esc(book.name) + '</span><button class="close" data-close>닫기</button></h3>' +
      '<p class="fine">' + num(book.text.length) + '자 · ' + new Date(book.added).toLocaleString('ko-KR') + '</p>' +
      '<div class="doc-view" id="doc-view"></div>' +
      '<div class="modal-actions"><button class="btn" id="book-train2">📚 학습 데이터에 추가</button></div>');
    $('#doc-view').textContent = book.text.slice(0, 60000);
    $('#book-train2').addEventListener('click', function () {
      try {
        S.addCustomDataset(book.name, book.text, '책장');
        renderPet(); closeModal(); toast('학습 데이터에 넣었어요');
      } catch (err) { toast(err.message); }
    });
  }

  function highlight(text, q) {
    var safe = esc(text);
    if (!q) return safe;
    var re = new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    return safe.replace(re, '<mark>$1</mark>');
  }

  function doSearch() {
    var q = $('#book-search').value.trim();
    var box = $('#search-results');
    box.innerHTML = '';
    if (!q) { box.innerHTML = '<div class="empty-note">찾을 낱말을 적어 주세요.</div>'; return; }
    var results = S.searchBooks(q, 20);
    if (!results.length) {
      box.innerHTML = '<div class="empty-note">“' + esc(q) + '”이(가) 들어간 구절을 찾지 못했어요.</div>';
      return;
    }
    results.forEach(function (r) {
      var d = document.createElement('div');
      d.className = 'result';
      d.innerHTML = '<div class="r-book">' + esc(r.bookName) + '</div><div class="r-text">' + highlight(r.text, q) + '</div>';
      d.addEventListener('click', function () { openBook(r.bookId); });
      box.appendChild(d);
    });
  }

  /* ---------------- 인터넷 자료 수집 ---------------- */
  function collectArticle() {
    var q = $('#collect-input').value.trim();
    if (!q) { toast('키워드나 주소를 넣어 주세요'); return; }
    var btn = $('#btn-collect');
    btn.disabled = true;
    btn.textContent = '가져오는 중…';
    $('#collect-preview').hidden = true;
    B.fetchArticle(q).then(function (res) {
      btn.disabled = false;
      btn.textContent = '가져오기';
      if (!res || !res.text || res.text.length < 30) throw new Error('글이 너무 짧거나 비어 있어요');
      ui.collected = {
        title: res.title || q,
        url: res.url || '',
        source: res.source || '',
        text: String(res.text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
      };
      $('#cp-title').textContent = ui.collected.title;
      $('#cp-meta').textContent = (ui.collected.source ? ui.collected.source + ' · ' : '') + num(ui.collected.text.length) + '자';
      $('#cp-body').textContent = ui.collected.text.slice(0, 400);
      $('#collect-preview').hidden = false;
      toast('자료를 가져왔어요');
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = '가져오기';
      $('#collect-preview').hidden = true;
      toast('가져오지 못했어요: ' + (err && err.message ? err.message : err));
    });
  }

  /* ---------------- 설정 ---------------- */
  function renderSettings() {
    var cfg = S.state.settings;
    $('#ext-url').value = cfg.extUrl || '';
    $('#ext-model').value = cfg.extModel || '';
    if ($('#ext-key')) $('#ext-key').value = cfg.extKey || '';
    $('#kv-model').textContent = '자모 MLP · ' + (Math.round(S.model.paramCount() / 100) / 10) + 'k';
    $('#kv-steps').textContent = num(S.model.steps);
    $('#kv-loss').textContent = S.model.loss ? S.model.loss.toFixed(3) : '-';
    $('#kv-store').textContent = B.native ? '폰 내부 저장소' : '브라우저 저장소';
    $('#kv-version').textContent = '1.0.0';
    $('#autosave-state').textContent = '자동 저장 켜짐';
    var lb = S.state.meta.lastBackup;
    if (lb) $('#backup-info').textContent = '마지막 백업: ' + new Date(lb).toLocaleString('ko-KR');
    updateChatFoot();
  }

  function renderSettingsLite() {
    if (ui.tab === 'settings') renderSettings();
  }

  function testExternal() {
    var cfg = S.state.settings;
    cfg.extUrl = $('#ext-url').value.trim();
    cfg.extModel = $('#ext-model').value.trim();
    S.saveAppSoon();
    var base = normUrl(cfg.extUrl);
    if (!base) { toast('서버 주소를 넣어 주세요'); return; }
    var st = $('#ext-status');
    st.textContent = '연결을 확인하는 중…';
    var url = /\/v1(\/|$)/.test(base) ? base.replace(/\/$/, '') + '/models' : base + '/api/tags';
    B.httpGet(url).then(function (res) {
      if (!res || res.ok === false) throw new Error('HTTP ' + (res && res.status));
      var names = [];
      try {
        var data = JSON.parse(res.body);
        if (data.models) names = data.models.map(function (m) { return m.name; });
        else if (data.data) names = data.data.map(function (m) { return m.id; });
      } catch (e) { /* ignore */ }
      st.innerHTML = '✅ 연결됐어요.' + (names.length ? '<br>모델: ' + esc(names.slice(0, 6).join(', ')) + (names.length > 6 ? ' 외' : '') : '');
      toast('외부 두뇌 연결 성공');
    }).catch(function (err) {
      st.innerHTML = '❌ 연결 실패: ' + esc(err && err.message ? err.message : err) + '<br>주소, 같은 와이파이, Ollama 실행 여부를 확인해 주세요.';
      toast('연결 실패');
    });
  }

  function exportBackup() {
    try {
      S.saveAll();
      var obj = S.backupObject();
      var json = JSON.stringify(obj);
      var name = S.backupFilename();
      toast('백업 파일을 만드는 중…');
      B.exportBackup(json, name).then(function (res) {
        S.state.meta.lastBackup = Date.now();
        S.saveApp();
        renderSettings();
        var where = res && res.path ? res.path.split('/').pop() : name;
        openModal('<h3>📤 백업 완료</h3><p><b>' + esc(where) + '</b> 파일로 저장했어요.</p>' +
          '<p>' + num(S.model.steps) + '스텝 · 책 ' + S.state.books.length + '권 · 대화 ' + S.state.chat.length + '개 · ' + kb(json.length) + '</p>' +
          '<p class="fine">이 파일을 다른 폰이나 새로 설치한 앱에서 “백업 불러오기”로 열면 그대로 이어서 자라요.</p>' +
          '<div class="modal-actions"><button class="btn primary" data-close>좋아요</button></div>');
      }).catch(function (err) {
        toast('백업 실패: ' + (err && err.message ? err.message : err));
      });
    } catch (e) { toast('백업 실패: ' + e.message); }
  }

  function importBackup() {
    B.importBackup().then(function (res) {
      if (!res || !res.text) throw new Error('파일을 읽지 못했어요');
      var obj;
      try { obj = JSON.parse(res.text); } catch (e) { throw new Error('JSON 파일이 아니에요'); }
      if (!obj.model || obj.app !== root.DK_APP_ID) throw new Error('다마고치 AI 백업 파일이 아니에요');
      var steps = (obj.model && obj.model.steps) || 0;
      var books = Array.isArray(obj.books) ? obj.books.length : 0;
      openModal('<h3>📥 백업 불러오기</h3>' +
        '<p>이 백업으로 덮어쓸까요?</p>' +
        '<ul><li>학습 스텝: <b>' + num(steps) + '</b></li><li>책장: <b>' + books + '권</b></li><li>대화: <b>' + ((obj.chat && obj.chat.length) || 0) + '개</b></li></ul>' +
        '<p class="fine">지금 폰에 있는 AI 상태는 이 백업 내용으로 바뀝니다.</p>' +
        '<div class="modal-actions"><button class="btn" data-close>취소</button><button class="btn primary" id="do-import">불러오기</button></div>');
      $('#do-import').addEventListener('click', function () {
        try {
          var info = S.restoreBackup(obj);
          closeModal();
          ui.lastStageIdx = STAGES.index(S.model.steps);
          renderPet(); renderChat(); renderBooks(); renderSettings(); updateChatFoot();
          switchTab('pet');
          setBubble('백업을 불러왔어요!<br>' + num(info.steps) + '스텝 · 책 ' + info.books + '권에서 이어가요.');
          toast('복원 완료 · ' + num(info.steps) + '스텝');
        } catch (err) {
          closeModal();
          toast('복원 실패: ' + err.message);
        }
      });
    }).catch(function (err) {
      if (err && /취소/.test(err.message)) return;
      toast('불러오기 실패: ' + (err && err.message ? err.message : err));
    });
  }

  function resetAll() {
    openModal('<h3>🔄 알부터 다시 시작</h3><p>AI가 배운 것을 모두 잊고 알로 돌아갑니다.<br>대화 기록도 지워져요.</p>' +
      '<p class="fine">책장과 직접 넣은 학습 글은 그대로 남아요. 먼저 백업해 두면 안전해요.</p>' +
      '<div class="modal-actions"><button class="btn" data-close>취소</button><button class="btn danger" id="do-reset">초기화</button></div>');
    $('#do-reset').addEventListener('click', function () {
      S.model = new root.DKTinyLM({ ctx: 16, emb: 24, hidden: 128 });
      S.state.chat = [];
      S.saveAll();
      closeModal();
      renderPet(); renderChat(); renderSettings();
      setBubble('새로 태어났어요.<br>다시 밥을 주면 자라요 🥚');
      toast('알부터 다시 시작해요');
    });
  }

  /* ---------------- 데이터 넣기 ---------------- */
  function openPasteData() {
    openModal('<h3><span>✍️ 학습할 글 붙여넣기</span><button class="close" data-close>닫기</button></h3>' +
      '<p class="fine">소설, 대화, 설명문 아무거나 좋아요. 많이 넣을수록 말을 잘하게 돼요.</p>' +
      '<textarea class="paste-area" id="paste-box" placeholder="여기에 글을 붙여넣으세요"></textarea>' +
      '<div class="modal-actions"><button class="btn" data-close>취소</button><button class="btn primary" id="paste-add">학습 데이터에 추가</button></div>');
    $('#paste-add').addEventListener('click', function () {
      var text = $('#paste-box').value;
      try {
        var item = S.addCustomDataset('붙여넣은 글 · ' + new Date().toLocaleDateString('ko-KR'), text, '직접 입력');
        closeModal(); renderPet(); switchTab('pet');
        setBubble('새 글을 먹었어요!<br>이제 이 이야기도 할 수 있어요.');
        toast('“' + item.name + '” 추가 · ' + num(item.text.length) + '자');
      } catch (e) { toast(e.message); }
    });
  }

  function openFileData() {
    B.pickTextFile().then(function (res) {
      if (!res || !res.text) throw new Error('파일을 읽지 못했어요');
      var item = S.addCustomDataset(res.name || '불러온 글', res.text, '파일');
      renderPet(); switchTab('pet');
      setBubble('새 책을 먹었어요!<br>' + num(item.text.length) + '자가 늘었어요.');
      toast('“' + item.name + '” 학습 데이터에 추가');
    }).catch(function (err) { toast('파일을 못 읽었어요: ' + (err.message || err)); });
  }

  function openPasteBook() {
    openModal('<h3><span>✍️ 책장에 넣기</span><button class="close" data-close>닫기</button></h3>' +
      '<input type="text" id="book-title" placeholder="책 제목" style="margin-bottom:8px">' +
      '<textarea class="paste-area" id="book-text" placeholder="책 내용을 붙여넣으세요"></textarea>' +
      '<div class="modal-actions"><button class="btn" data-close>취소</button><button class="btn primary" id="book-add">저장</button></div>');
    $('#book-add').addEventListener('click', function () {
      try {
        var b = S.addBook($('#book-title').value || '제목 없는 책', $('#book-text').value);
        closeModal(); renderBooks(); toast('책장에 저장했어요 · ' + num(b.text.length) + '자');
      } catch (e) { toast(e.message); }
    });
  }

  function addBookFile() {
    B.pickTextFile().then(function (res) {
      if (!res || !res.text) throw new Error('파일을 읽지 못했어요');
      var b = S.addBook(res.name || '불러온 책', res.text);
      renderBooks(); toast('책장에 저장했어요 · ' + num(b.text.length) + '자');
    }).catch(function (err) { toast('파일을 못 읽었어요: ' + (err.message || err)); });
  }

  /* ---------------- 도움말 ---------------- */
  function openHelp() {
    openModal('<h3><span>❔ 다마고치 AI 사용법</span><button class="close" data-close>닫기</button></h3>' +
      '<ul>' +
      '<li><b>밥 주기</b> — +100/+500/+1000을 누르면 그만큼 폰에서 직접 학습해요. Loss가 내려가고 단계가 올라가요.</li>' +
      '<li><b>♾️ 무한 연속 학습</b> — 앱을 켜 둔 동안 계속 학습하고 중간중간 자동 저장해요.</li>' +
      '<li><b>💬 채팅</b> — 자란 만큼 대답해요. 똑똑한 대화가 필요하면 설정에서 🧠 외부 두뇌(Ollama)를 연결하세요.</li>' +
      '<li><b>🌐 웹 검색</b> — 켜면 답하기 전에 인터넷에서 자료를 찾아 참고해요. 외부 두뇌가 읽고 요약해요.</li>' +
      '<li><b>🌐 인터넷 자료 수집</b> — 키워드나 주소로 글을 가져와 학습 데이터나 책장에 넣어요.</li>' +
      '<li><b>💾 백업</b> — 모델·스텝·대화·책장을 한 JSON 파일로 저장하고 그대로 복원해요.</li>' +
      '</ul>' +
      '<p class="fine">학습은 모두 이 폰 안에서만 이루어져요. 인터넷은 자료를 모으거나 외부 두뇌를 쓸 때만 사용합니다.</p>' +
      '<div class="modal-actions"><button class="btn primary" data-close>알겠어요</button></div>');
  }

  /* ---------------- 초기화 ---------------- */
  function init() {
    S.init();
    ui.lastStageIdx = STAGES.index(S.model.steps);

    switchTab('pet');
    renderPet();
    renderChat();
    renderBooks();
    renderSettings();
    updateChatFoot();

    var stg = stageInfo();
    setBubble(S.model.steps < 100
      ? '안녕! 나는 아직 <b>알</b>이야.<br>밥을 주면 조금씩 자랄 거야.'
      : stg.emoji + ' <b>' + esc(stg.name) + '</b> 단계야.<br>' + esc(stg.line));

    // 탭
    $$('#tabbar .tab').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
    });

    // 밥
    $$('.feed').forEach(function (b) {
      b.addEventListener('click', function () {
        var n = parseInt(b.getAttribute('data-steps'), 10) || 100;
        if (ui.autoOn) stopAuto();
        trainSteps(n);
      });
    });

    $('#switch-auto').addEventListener('change', function (e) {
      if (e.target.checked) startAuto(); else stopAuto();
    });

    // 캐릭터
    $$('#char-picker .char-card').forEach(function (b) {
      b.addEventListener('click', function () {
        S.state.character = b.getAttribute('data-char');
        S.saveApp();
        renderPet();
        var c = CHARS[S.state.character];
        toast(c.emoji + ' ' + c.name + ' · ' + c.place);
      });
    });

    // 데이터
    $('#btn-paste-data').addEventListener('click', openPasteData);
    $('#btn-open-file').addEventListener('click', openFileData);
    $('#btn-go-collect').addEventListener('click', function () { switchTab('books'); setTimeout(function () { $('#collect-input').focus(); }, 150); });

    // 채팅
    $('#chat-form').addEventListener('submit', function (e) {
      e.preventDefault();
      sendChat($('#chat-input').value);
    });
    $('#chat-input').addEventListener('input', autoGrow);
    $('#chat-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChat($('#chat-input').value);
      }
    });
    $$('#suggest button').forEach(function (b) {
      b.addEventListener('click', function () { sendChat(b.getAttribute('data-say')); });
    });
    $$('#brain-segment .seg, #brain-segment2 .seg').forEach(function (b) {
      b.addEventListener('click', function () {
        S.state.settings.brain = b.getAttribute('data-brain');
        S.saveApp();
        updateChatFoot();
        if (S.state.settings.brain === 'external' && !S.state.settings.extUrl) {
          toast('설정에서 서버 주소를 넣어 주세요');
          switchTab('settings');
        } else {
          toast(S.state.settings.brain === 'external' ? '🧠 외부 두뇌로 대화해요' : '🥚 내장 AI로 대화해요');
        }
      });
    });
    $('#switch-search').addEventListener('change', function (e) {
      S.state.settings.webSearch = e.target.checked;
      S.saveApp();
      updateChatFoot();
      toast(e.target.checked ? '🌐 웹 검색 켜짐' : '🌐 웹 검색 꺼짐');
    });

    // 책장
    $('#btn-collect').addEventListener('click', collectArticle);
    $('#collect-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); collectArticle(); } });
    $('#btn-collect-train').addEventListener('click', function () {
      if (!ui.collected) return;
      try {
        var item = S.addCustomDataset(ui.collected.title, ui.collected.text, ui.collected.source || '인터넷');
        renderPet(); toast('학습 데이터에 추가 · ' + num(item.text.length) + '자');
        switchTab('pet');
        setBubble('인터넷에서 가져온 <b>' + esc(item.name) + '</b>을(를) 먹었어요!');
      } catch (e2) { toast(e2.message); }
    });
    $('#btn-collect-book').addEventListener('click', function () {
      if (!ui.collected) return;
      try {
        var b = S.addBook(ui.collected.title, ui.collected.text);
        renderBooks(); toast('책장에 저장했어요 · ' + num(b.text.length) + '자');
      } catch (e2) { toast(e2.message); }
    });
    $('#btn-book-search').addEventListener('click', doSearch);
    $('#book-search').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
    $('#btn-book-file').addEventListener('click', addBookFile);
    $('#btn-book-paste').addEventListener('click', openPasteBook);

    // 설정
    $('#btn-ext-test').addEventListener('click', testExternal);
    $('#btn-ext-save').addEventListener('click', function () {
      S.state.settings.extUrl = $('#ext-url').value.trim();
      S.state.settings.extModel = $('#ext-model').value.trim();
      if ($('#ext-key')) S.state.settings.extKey = $('#ext-key').value.trim();
      S.saveApp();
      updateChatFoot();
      toast('저장했어요');
    });
    $('#btn-export').addEventListener('click', exportBackup);
    $('#btn-import').addEventListener('click', importBackup);
    $('#btn-reset').addEventListener('click', resetAll);
    $('#btn-help').addEventListener('click', openHelp);

    // 화면 갱신/저장
    window.addEventListener('resize', drawChart);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) S.saveAll();
      else { renderPet(); updateChatFoot(); }
    });
    window.addEventListener('beforeunload', function () { S.saveAll(); });

    // 자동화 테스트/미리보기용
    root.DKApp = {
      store: S, ui: ui, switchTab: switchTab, trainSteps: trainSteps,
      sendChat: sendChat, renderPet: renderPet, renderChat: renderChat,
      collectArticle: collectArticle, doSearch: doSearch, toast: toast,
      state: function () { return S.state; },
      trainSync: function (n) {
        var ds = makeDS();
        if (!ds) throw new Error('no dataset');
        var before = STAGES.index(S.model.steps);
        var seed = 99;
        var rand = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
        for (var i = 0; i < n; i++) S.model.trainBatch(ds.sample(rand, 8));
        S.saveModel(); renderPet();
        if (!checkStageUp(before)) setBubble('냠냠! <b>' + num(n) + '스텝</b> 더 먹었어요.<br>Loss ' + S.model.loss.toFixed(2));
        return { steps: S.model.steps, loss: S.model.loss };
      }
    };
    root.__DK_READY__ = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : globalThis);
