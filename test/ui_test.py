import json, os, sys, subprocess, socket, time, hashlib
from playwright.sync_api import sync_playwright

ROOT = '/workspace/projects/dk-tamagotchi-android/assets/www'
SHOTS = '/workspace/reports/dk-tamagotchi-android'
os.makedirs(SHOTS, exist_ok=True)

class Server:
    def __init__(self):
        s = socket.socket()
        s.bind(('127.0.0.1', 0))
        self.port = s.getsockname()[1]
        s.close()
        self.proc = subprocess.Popen(
            [sys.executable, '-m', 'http.server', str(self.port), '--bind', '127.0.0.1', '--directory', ROOT],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(80):
            try:
                with socket.create_connection(('127.0.0.1', self.port), timeout=0.3):
                    return
            except OSError:
                time.sleep(0.1)
        raise RuntimeError('http server did not start')
    def stop(self):
        self.proc.terminate()

def main():
    server = Server()
    port = server.port
    url = f'http://127.0.0.1:{port}/index.html'
    errors = []
    results = []
    def ok(name, cond, detail=''):
        results.append({'name': name, 'pass': bool(cond), 'detail': str(detail)})
        print(('PASS  ' if cond else 'FAIL  ') + name + (('  (' + str(detail) + ')') if detail else ''))

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/workspace/.cache/chrome/chrome-linux64/chrome',
                              args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--single-process'])
        ctx = b.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2,
                            is_mobile=True, has_touch=True, locale='ko-KR',
                            timezone_id='Asia/Seoul')
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append('PAGEERROR: ' + str(e)))
        pg.on('console', lambda m: errors.append('CONSOLE-' + m.type + ': ' + m.text) if m.type == 'error' else None)
        pg.goto(url, wait_until='load')
        pg.wait_for_function('window.__DK_READY__ === true', timeout=30000)
        time.sleep(0.5)

        ok('boot: stage egg', pg.inner_text('#stage-name').strip() == '🥚 알', pg.inner_text('#stage-name'))
        ok('boot: no old-theme wording', ('동숲' not in pg.content()) and ('동물의 숲' not in pg.content()) and ('Animal Crossing' not in pg.content()))
        pg.evaluate('document.querySelector("#screen-pet").scrollTop = 0')
        time.sleep(0.2)
        pg.screenshot(path=f'{SHOTS}/01-pet-egg.png')

        # 600 스텝 학습
        r = pg.evaluate('window.DKApp.trainSync(600)')
        ok('train 600: steps', r['steps'] == 600, r)
        ok('train: loss decreased', r['loss'] < 4.3, r['loss'])
        time.sleep(0.4)
        ok('stage after 600 = 첫 단어', '첫 단어' in pg.inner_text('#stage-name'), pg.inner_text('#stage-name'))
        pg.evaluate('document.querySelector("#screen-pet").scrollTop = 0')
        time.sleep(0.2)
        pg.screenshot(path=f'{SHOTS}/02-pet-first-word.png')

        # 캐릭터: 레드 드래곤
        pg.click('#char-picker .char-card[data-char="dragon"]')
        time.sleep(0.4)
        ok('character dragon theme', pg.get_attribute('#pet-stage', 'data-char') == 'dragon')
        pg.evaluate('document.querySelector("#screen-pet").scrollTop = 0')
        time.sleep(0.3)
        pg.screenshot(path=f'{SHOTS}/03-pet-dragon.png')

        # 4200 스텝
        pg.evaluate('window.DKApp.trainSync(3600)')
        time.sleep(0.5)
        ok('stage after 4200 = 문장', '문장' in pg.inner_text('#stage-name'), pg.inner_text('#stage-name'))
        pg.evaluate('document.querySelector("#screen-pet").scrollTop = 0')
        time.sleep(0.3)
        pg.screenshot(path=f'{SHOTS}/04-pet-sentence.png')

        # 채팅: 내장 AI
        pg.click('#tabbar .tab[data-tab="chat"]')
        time.sleep(0.3)
        pg.fill('#chat-input', '안녕?')
        pg.click('.send-btn')
        pg.wait_for_selector('.msg.ai .bub', timeout=20000)
        time.sleep(0.6)
        ai_text = pg.inner_text('.msg.ai .bub')
        ok('chat local reply', len(ai_text.strip()) > 0, ai_text)
        pg.screenshot(path=f'{SHOTS}/05-chat-local.png')

        # 웹 검색 켜고 질문
        pg.click('label[for="switch-search"] .switch i')
        time.sleep(0.2)
        ok('web search toggle on', pg.is_checked('#switch-search'))
        pg.fill('#chat-input', 'ESP32란?')
        pg.click('.send-btn')
        pg.wait_for_selector('.snippet-card', timeout=40000)
        time.sleep(0.5)
        snips = pg.eval_on_selector_all('.snippet-card .snip', 'els => els.map(e => e.innerText.slice(0,80))')
        ok('web search snippets shown', len(snips) > 0, snips[:2])
        notes = pg.eval_on_selector_all('.msg.ai .note-line', 'els => els.map(e => e.innerText)')
        note = notes[-1] if notes else ''
        ok('local mode search note', '외부 두뇌' in note, note[:90])
        first_title = pg.eval_on_selector('.snippet-card .snip b', 'e => e.innerText') if pg.query_selector('.snippet-card .snip b') else ''
        ok('search results relevant', 'ESP32' in first_title or '아두이노' in first_title, first_title)
        pg.screenshot(path=f'{SHOTS}/06-chat-websearch.png', full_page=False)

        # 책장: 인터넷 자료 수집
        pg.click('#tabbar .tab[data-tab="books"]')
        time.sleep(0.3)
        pg.fill('#collect-input', '아두이노')
        pg.click('#btn-collect')
        pg.wait_for_selector('#collect-preview:not([hidden])', timeout=40000)
        title = pg.inner_text('#cp-title')
        meta = pg.inner_text('#cp-meta')
        body = pg.inner_text('#cp-body')
        ok('collect article', len(body) > 100, f'{title} / {meta}')
        pg.screenshot(path=f'{SHOTS}/07-books-collect.png')
        pg.click('#btn-collect-book')
        time.sleep(0.5)
        ok('book saved', pg.eval_on_selector_all('.book', 'e => e.length') == 1, pg.inner_text('#book-count'))
        pg.click('#tabbar .tab[data-tab="books"]')
        time.sleep(0.2)
        # 다시 수집해서 학습 데이터에 넣기
        pg.fill('#collect-input', 'ESP32')
        pg.click('#btn-collect')
        pg.wait_for_selector('#collect-preview:not([hidden])', timeout=40000)
        pg.click('#btn-collect-train')
        time.sleep(0.5)
        ok('collect -> training data', pg.evaluate('window.DKApp.store.state.customDatasets.length') == 1,
           pg.evaluate('window.DKApp.store.state.customDatasets.map(c=>c.name)'))
        pg.click('#tabbar .tab[data-tab="books"]')
        time.sleep(0.3)

        # 책장 검색
        pg.fill('#book-search', '마이크로')
        pg.click('#btn-book-search')
        time.sleep(0.4)
        n = pg.eval_on_selector_all('.result', 'e => e.length')
        ok('book search results', n >= 1, n)
        pg.screenshot(path=f'{SHOTS}/08-books-search.png')

        # 설정
        pg.click('#tabbar .tab[data-tab="settings"]')
        time.sleep(0.4)
        pg.screenshot(path=f'{SHOTS}/09-settings.png')

        # 백업 왕복 (가중치 해시/스텝/책)
        before = pg.evaluate('''() => {
            const S = window.DKApp.store;
            const obj = S.backupObject();
            const h = window.DKb64.encode(S.model.W1);
            return { json: JSON.stringify(obj), w1: h, steps: S.model.steps,
                     books: S.state.books.length, chat: S.state.chat.length,
                     bytes: JSON.stringify(obj).length };
        }''')
        ok('backup has model weights', len(before['w1']) > 10000, len(before['w1']))
        # 상태를 흐트러뜨린 뒤 복원
        pg.evaluate('window.DKApp.trainSync(50)')
        pg.evaluate('''() => { window.DKApp.store.addBook('엉뚱한 책', '이 책은 복원되면 사라져야 합니다. 충분히 긴 문장입니다.'); }''')
        restored = pg.evaluate('''(json) => {
            const S = window.DKApp.store;
            const obj = JSON.parse(json);
            const info = S.restoreBackup(obj);
            window.DKApp.renderPet();
            return { info, steps: S.model.steps, books: S.state.books.length,
                     w1: window.DKb64.encode(S.model.W1), chat: S.state.chat.length };
        }''', before['json'])
        ok('restore steps', restored['steps'] == before['steps'], f"{restored['steps']} vs {before['steps']}")
        ok('restore weights exact', restored['w1'] == before['w1'], 'hash equal' if restored['w1'] == before['w1'] else 'DIFF')
        ok('restore books', restored['books'] == before['books'], f"{restored['books']} vs {before['books']}")
        ok('restore chat', restored['chat'] == before['chat'], f"{restored['chat']} vs {before['chat']}")

        # 새로고침 후 자동 저장 유지
        steps_now = pg.evaluate('window.DKApp.store.model.steps')
        pg.reload(wait_until='load')
        pg.wait_for_function('window.__DK_READY__ === true', timeout=30000)
        time.sleep(0.5)
        after = pg.evaluate('window.DKApp.store.model.steps')
        ok('persistence after reload', after == steps_now, f'{after} vs {steps_now}')
        ok('books persist', pg.evaluate('window.DKApp.store.state.books.length') == before['books'], '')

        # 마지막 화면
        pg.click('#tabbar .tab[data-tab="pet"]')
        time.sleep(0.5)
        pg.evaluate('document.querySelector("#screen-pet").scrollTop = 0')
        time.sleep(0.3)
        pg.screenshot(path=f'{SHOTS}/10-pet-after-reload.png')

        # 무한 연속 학습
        pg.click('#tabbar .tab[data-tab="pet"]')
        time.sleep(0.3)
        steps0 = pg.evaluate('window.DKApp.store.model.steps')
        pg.click('label[for="switch-auto"] .switch i')
        time.sleep(2.2)
        steps1 = pg.evaluate('window.DKApp.store.model.steps')
        ok('auto-train runs', steps1 > steps0 + 20, f'{steps0} -> {steps1}')
        pg.click('label[for="switch-auto"] .switch i')
        time.sleep(0.4)
        ok('auto-train stops', pg.evaluate('window.DKApp.ui.autoOn') is False)
        pg.screenshot(path=f'{SHOTS}/12-pet-autotrain-off.png')

        # 외부 두뇌: 주소 없이 전환하면 설정으로 유도, 잘못된 주소면 친절한 오류
        pg.click('#tabbar .tab[data-tab="chat"]')
        pg.click('#brain-segment .seg[data-brain="external"]')
        time.sleep(0.5)
        ok('external brain switch', pg.evaluate('window.DKApp.store.state.settings.brain') == 'external')
        ok('external without url goes to settings', pg.evaluate('window.DKApp.ui.tab') == 'settings',
           pg.evaluate('window.DKApp.ui.tab'))
        pg.fill('#ext-url', 'http://127.0.0.1:9')
        pg.fill('#ext-model', 'test-model')
        pg.click('#btn-ext-save')
        pg.click('#tabbar .tab[data-tab="chat"]')
        pg.fill('#chat-input', '안녕?')
        pg.click('.send-btn')
        pg.wait_for_function('window.DKApp.ui.typing === false', timeout=40000)
        time.sleep(0.4)
        last = pg.eval_on_selector_all('.msg.ai .bub', 'els => els.map(e=>e.innerText)')
        ok('external error message', any('연결' in t or '앗' in t for t in last), last[-1][:80] if last else '')
        pg.screenshot(path=f'{SHOTS}/11-chat-external-mode.png')
        pg.evaluate("window.DKApp.store.state.settings.brain = 'local'; window.DKApp.store.saveApp();")

        b.close()

    print('\n--- JS errors ---')
    print('\n'.join(errors[:20]) if errors else '(none)')
    passed = sum(1 for r in results if r['pass'])
    print(f'\nRESULT {passed}/{len(results)} passed')
    with open('/workspace/reports/dk-tamagotchi-android/ui-test-results.json', 'w') as f:
        json.dump({'results': results, 'errors': errors}, f, ensure_ascii=False, indent=1)
    server.stop()

main()
