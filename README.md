# 다마고치 AI 단독형 (DK Tamagotchi AI) — Android

폰 안에서 **혼자 학습하는** 자모 단위 초경량 언어모델 다마고치.
PC·서버·인터넷 없이도 학습과 대화가 되고, 원하면 🧠 외부 두뇌(Ollama/API)를 붙여 똑똑한 대화로 넘어갈 수 있다.

- **APK 바로 내려받기: [DK_Tamagotchi_v1.0.apk 내려받기](https://github.com/kjhliebe/Dk-miniLLM-AI-Android/raw/main/dist/DK_Tamagotchi_v1.0.apk)** — 저장소 안 파일: [`dist/DK_Tamagotchi_v1.0.apk`](dist/DK_Tamagotchi_v1.0.apk) (83,351 bytes · sha256: `f61f9e2fefd0555f2308f31d9ada5f8349a36c1dfa96ea1d0a1eabaf63402481`)
- 패키지: `com.dk.tamagotchi` · versionName `1.0.0` · minSdk 26 (Android 8.0+) · targetSdk 34
- 권한: `INTERNET`, `ACCESS_NETWORK_STATE` (웹 검색 / 인터넷 자료 / 외부 두뇌 연결용, 저장 권한 없음 — SAF 사용)

## 설치

1. 폰에서 [DK_Tamagotchi_v1.0.apk 내려받기](https://github.com/kjhliebe/Dk-miniLLM-AI-Android/raw/main/dist/DK_Tamagotchi_v1.0.apk) 링크를 연다(또는 저장소를 클론해 `dist/` 의 APK를 폰으로 옮긴다).
2. 파일을 눌러 설치 (알 수 없는 앱 설치 허용 필요).
3. 첫 실행 시 바로 알(🥚) 상태로 시작. 밥을 주면 자란다.

## 화면

| 탭 | 내용 |
|---|---|
| 🐣 다마고치 | 캐릭터 무대, 성장 사다리(6단계), 스텝/Loss/글자/파라미터, Loss 그래프, **+100/+500/+1000 밥 주기**, **♾️ 무한 연속 학습**, 친구(캐릭터) 3종, 학습 데이터 선택 |
| 💬 채팅 | 🥚 내장 AI ↔ 🧠 외부 두뇌 전환, **🌐 웹 검색 ON/OFF**, 대화 기록(백업 포함), 검색 참고 카드, 추천 질문 |
| 📚 내 책장 | **🌐 인터넷 자료 수집**(키워드/URL) → 학습 데이터 추가 또는 책장 저장, 책 내용 검색, .txt/.md 추가·붙여넣기, 책 열기/학습/삭제 |
| ⚙️ 설정 | 두뇌 설정(서버 주소·모델·API 키·연결 테스트), **💾 백업 내보내기/불러오기**, 기기 상태, 알부터 다시 시작 |

### 스크린샷

| 다마고치(알) | 첫 단어 | 채팅 | 웹 검색 켠 채팅 | 설정 |
|---|---|---|---|---|
| ![알 단계](docs/screenshots/01-pet-egg.png) | ![첫 단어](docs/screenshots/02-pet-first-word.png) | ![내장 AI 대화](docs/screenshots/05-chat-local.png) | ![웹 검색](docs/screenshots/06-chat-websearch.png) | ![설정](docs/screenshots/09-settings.png) |

캐릭터: 🗡️ **광마**(중원 달밤) · 🐉 **레드 드래곤**(용암 레어) · 🐱 **냥이**(평화로운 정원) — 고르면 무대 테마(달/용암/정원)와 색이 함께 바뀐다.
단계: 🥚 알 → 🪶 옹알이(100) → 📜 첫 단어(500) → 🗡️ 두 단어(1,500) → ⚔️ 문장(4,000) → 👑 말대꾸(10,000)

## AI 엔진 (폰 CPU, 순수 JS)

- **토크나이저**: 한글 음절을 초성/중성/종성 3토큰으로 분해. 어휘 121개(자모 68 + 숫자/영문/문장부호). `안` → `ㅇ · ㅇㅏ · ㅇㅏㄴ` 조립 과정을 화면에 보여줄 수 있다.
- **모델**: 문맥 16토큰 임베딩(24차원) → tanh 은닉 128 → 어휘 softmax. **67,793 파라미터**.
- **학습**: Adam(lr 0.006), 미니배치 8, 그래디언트 노름 클리핑 5. 백지 랜덤 초기화에서 시작.
- **생성**: top-k + temperature + 반복 억제 + **자모 문법 제한**(초성 뒤 중성만 등) + 후보 3개 중 한국어스러운 답 선택.
- **속도**(데스크톱 Chromium 실측): 68k 모델 약 375스텝/초, 32k 모델 약 767스텝/초. 폰에서는 대략 1/3–1/5로 예상. +1000 밥은 수 초–수십 초.
- 학습 데이터 기본 4종 내장: 단편 소설(13.5k자), 대화 기본, ESP32/아두이노 기초, 바다 낚시 안내 + 직접 붙여넣기/파일/인터넷 수집.

## 채팅

- **🥚 내장 AI**: 학습한 모델이 이어서 말한다. 알 단계에서는 말을 못 하고, 자랄수록 길게 말한다(단계별 최대 토큰/온도).
- **🧠 외부 두뇌**: 설정에 넣은 서버로 대화를 넘긴다.
  - Ollama: `http://192.168.0.10:11434` + 모델명(`qwen2.5:3b` 등) → `POST /api/chat`
  - OpenAI 호환: 주소에 `/v1` 이 들어가면 `POST {base}/chat/completions` + Bearer 키
  - 네트워크는 **네이티브(HttpURLConnection)** 로 보내므로 WebView CORS 문제 없음. `usesCleartextTraffic=true` 로 LAN `http://` 허용.
- **🌐 웹 검색**: 켜면 질문에서 검색어를 뽑아(예: "ESP32란?"→`ESP32`) 네이티브로 검색한다. DuckDuckGo HTML → (막히면) 위키백과 검색 순.
  - 외부 두뇌: 검색 요약을 시스템 프롬프트에 넣어 답하게 하고, 답 아래에 `🌐 검색 참고 N건` 카드 표시.
  - 내장 AI: 요약을 읽지는 못하므로 카드와 함께 "외부 두뇌를 연결하면 읽고 답한다"는 안내를 붙인다.
- 대화 기록은 최근 400개까지 저장되고 백업 JSON 에 포함된다.

## 인터넷 자료 수집

- 키워드 → 위키백과 `action=query&prop=extracts&explaintext=1` → 없으면 검색 후 첫 문서.
- URL → 페이지 HTML 에서 스크립트/스타일/내비/푸터 제거, 태그·엔티티 정리, 문단 유지.
- 결과 미리보기 → **📚 학습 데이터에 추가** 또는 **📖 책장에 저장(.txt 내용 그대로)**.
- 위키미디어 요구에 맞춘 앱 UA + 429/503 재시도(1회).

## 백업 & 복원

`dk-tamagotchi-backup-YYYYMMDD-HHMM.json` (SAF `ACTION_CREATE_DOCUMENT` 로 사용자가 위치 선택):

```json
{
  "app": "dk-tamagotchi-ai", "format": 1, "version": "1.0.0", "exportedAt": "...",
  "pet": { "character": "dragon", "stage": "sentence" },
  "model": { "cfg": {...}, "steps": 4200, "loss": 0.86, "hist": [...],
             "weights": { "E": "base64 Float32", "W1": "...", "b1": "...", "W2": "...", "b2": "..." } },
  "chat": [ { "role": "user|ai", "text": "...", "ts": 0, "brain": "local|external", "search": [...] } ],
  "customDatasets": [ { "id": "c...", "name": "...", "text": "...", "src": "위키백과" } ],
  "activeDatasets": ["novel", "dialogue", "c..."],
  "books": [ { "id": "b...", "name": "...", "text": "...", "added": 0 } ],
  "settings": { "brain": "local", "extUrl": "", "extModel": "", "webSearch": false, "temp": 0.92 },
  "meta": { "created": 0, "updated": 0, "lastBackup": 0 }
}
```

- 가중치는 Float32 → base64 로 **비트 단위 그대로** 왕복한다(테스트로 확인).
- 불러오기: `ACTION_OPEN_DOCUMENT` → 내용 요약 확인 모달 → 복원(모델·스텝·대화·책장·설정 전부).
- 앱 내부 저장은 `getFilesDir()/dkstate/{app,model}.json` (앱 전용, 권한 불필요).

## 구조

```
AndroidManifest.xml
build.sh                      # aapt2/javac/d8/zipalign/apksigner (Gradle 없음)
src/com/dk/tamagotchi/
  MainActivity.java           # WebView + https://dk.local 자산 서버 + SAF 파일 선택
  NativeBridge.java           # @JavascriptInterface: 저장/백업/파일/HTTP/검색
  net/MiniJson.java           # 순수 자바 JSON 파서/직렬화
  net/TextExtract.java        # HTML→텍스트, 엔티티, 위키 정리(단위 테스트 대상)
  net/WebText.java            # 위키백과/URL/DDG 검색 (순수 자바)
assets/www/
  index.html · css/app.css
  js/tokenizer.js  js/model.js  js/data.js  js/bridge.js  js/store.js  js/app.js
test/
  engine-test.html            # 토크나이저/학습/직렬화 (14개)
  bridge-test.html            # 네이티브 다리 계약 (11개)
  ui_test.py                  # Playwright 모바일 UI 흐름 (28개) + 스크린샷
  java/com/dk/tamagotchi/net/TextExtractTest.java   # 글 추출 36개
```

## 빌드

```bash
git clone https://github.com/kjhliebe/Dk-miniLLM-AI-Android.git
cd Dk-miniLLM-AI-Android
echo 'KS_PASS=...' > keystore/signing.env   # 서명 키 비밀번호 (저장소에 없음 · 로컬에만)
./build.sh                                   # 단위 테스트 → APK → dist/ 복사
```

## 검증 결과

| 검증 | 결과 |
|---|---|
| 글 추출/정리 단위 테스트 | **36/36 통과** |
| 엔진 테스트 (토큰 왕복, Loss 감소, 직렬화 비트 일치, 이어 학습) | **14/14 통과** — Loss 4.04 → 1.83 (400스텝) |
| 네이티브 다리 계약 테스트 | **11/11 통과** |
| UI 흐름 테스트 (학습·채팅·검색·책장·백업·자동학습·외부두뇌 오류) | **28/28 통과**, JS 오류 없음 |
| 백업 왕복 | 스텝·가중치(해시 동일)·책장·대화 모두 복원 확인 |
| 새로고침 후 저장 유지 | 확인 |
| APK 서명 | v2·v3 검증 통과, zipalign 통과 |

스크린샷: `docs/screenshots/` · 상세 기록: [`reports/verification.md`](reports/verification.md)

## 알려진 한계

- **실기기 미검증**: 이 작업 환경에는 안드로이드 기기/에뮬레이터가 없어 APK 설치·실행은 정적 검증(aapt/apksigner/d8)과 WebView 레이어 테스트로 대체했다.
- **내장 AI의 말투**: 6.8만 파라미터 백지 모델이라 4,000–10,000스텝에서도 음절은 한국어지만 단어·문장은 아직 옹알이에 가깝다(다마고치 설정). 진짜 대화는 외부 두뇌로.
- **검색 품질**: DuckDuckGo HTML 이 봇 차단(202)을 자주 내므로 위키백과 검색으로 대체된다. 위키에 없는 주제는 결과가 빈약할 수 있다.
- 위키백과 요청 제한(429) 시 1회 재시도 후 실패 메시지를 보여 준다.
