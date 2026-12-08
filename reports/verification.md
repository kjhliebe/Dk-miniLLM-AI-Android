# 검증 기록 — 다마고치 AI 단독형 v1.0.0

- 일시: 2026-12-08 (Asia/Seoul)
- 산출물: `/workspace/downloads/DK_Tamagotchi_v1.0.apk`
- 크기: 83,351 bytes (약 82KB)
- sha256: `f61f9e2fefd0555f2308f31d9ada5f8349a36c1dfa96ea1d0a1eabaf63402481`
- 패키지: `com.dk.tamagotchi` · versionCode 1 · versionName 1.0.0 · minSdk 26 · targetSdk 34
- 서명: APK Signature Scheme v2 + v3 검증 통과 (CN=DK Tamagotchi AI), zipalign 통과
- 권한: INTERNET, ACCESS_NETWORK_STATE (저장 권한 없음 — SAF 사용)

## 테스트

| 파일 | 내용 | 결과 |
|---|---|---|
| test/java/com/dk/tamagotchi/net/TextExtractTest.java | HTML→텍스트, 엔티티, 위키 정리, JSON, DDG 파싱, 문단 나누기 | 36/36 |
| test/engine-test.html | 자모 토큰 왕복, Loss 감소, 생성, 가중치 비트 단위 직렬화, 이어 학습 | 14/14 |
| test/bridge-test.html | 네이티브 다리 계약(저장/백업/파일/HTTP/검색/오류) | 11/11 |
| test/ui_test.py | 실제 화면 흐름 28개 + 스크린샷 12장 | 28/28 |

- 엔진: Loss **4.038 → 1.833** (400스텝, 배치 8, ctx 12/emb 16/hidden 96 기준), 767스텝/초
- 앱 기본 모델: ctx 16 / emb 24 / hidden 128 = **67,793 파라미터**
- 백업 왕복: 스텝(4200=4200), W1 base64 해시 동일, 책 1권, 대화 4개 모두 일치
- 새로고침 후 자동 저장 유지 확인
- 무한 학습: 2.2초에 448스텝 진행(데스크톱 Chromium)
- 실패 경로: 외부 두뇌 주소 없음 → 설정 이동, 잘못된 주소 → 안내 문구 표시

## 실기기 미검증 항목

- APK 설치/실행 (환경에 안드로이드 기기·에뮬레이터 없음)
- SAF 파일 선택 창 동작 (ACTION_CREATE_DOCUMENT / ACTION_OPEN_DOCUMENT)
- WebView `https://dk.local` 자산 서빙, JS 브리지 실통신
- 실제 Ollama 서버와의 대화 (프로토콜은 목으로 검증)

## 스크린샷

`/workspace/reports/dk-tamagotchi-android/01~12-*.png`
