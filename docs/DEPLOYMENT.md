# 배포 전 계정 소유자가 할 일

계정 생성, 결제, 비밀키 입력, 배포는 진행하지 않았습니다. 아래 순서는 실제 Firebase 프로젝트에서 **아직 검증하지 않았습니다.**

## 1. Firebase 프로젝트 (소유자 결정 필요)

1. Firebase 콘솔에서 프로젝트를 만듭니다.
2. Cloud Functions에는 **Blaze 요금제(종량제)**가 필요합니다. 결제 등록과 함께 예산 알림을 설정하세요.
3. Authentication에서 **이메일/비밀번호**와 **익명** 로그인을 켭니다.
4. Firestore와 Storage를 만듭니다. 함수가 `asia-northeast3`(서울)에 배포되므로 같은 리전을 권합니다.
5. 웹 앱을 등록하고 설정값을 받습니다.

## 2. 환경 변수

루트의 `.env.example`을 참고합니다.

| 대상 | 변수 |
|---|---|
| 클라이언트 빌드 | `VITE_FIREBASE_*`, `VITE_GAME_SERVER_URL`(https 주소) |
| 게임 서버 | `FIREBASE_PROJECT_ID`, `PORT`, `CLIENT_ORIGINS`(클라이언트 주소) |

서비스 계정 키는 저장소에 넣지 마세요. 가능하면 키 파일 대신 실행 환경에 연결된 서비스 계정을 씁니다. 게임 서버에는 Firestore 읽기/쓰기와 Auth 토큰 검증 권한이 필요합니다.

## 3. 배포

```bash
npx firebase login
npm run build
npx firebase deploy --project <프로젝트ID> --only firestore,storage,functions
FIREBASE_PROJECT_ID=<프로젝트ID> npm run seed -- --production
npx firebase deploy --project <프로젝트ID> --only hosting
```

시드는 같은 ID의 문서를 덮어씁니다. 로컬 사용자 인증(`gcloud auth application-default login`)이 필요합니다.

## 4. 게임 서버

저장소 루트에서 `npm ci && npm run build` 후 `node apps/server/dist/main.js`로 실행합니다. 상태 확인 주소는 `/healthz`입니다.

- WebSocket과 HTTPS를 지원하고 **항상 켜져 있는** 호스팅이 필요합니다.
- 방과 경기는 메모리에 있습니다. 인스턴스는 **1개**로 운영해야 하며, 재시작하면 진행 중인 경기가 사라집니다.
- 지연을 줄이려면 한국 리전을 고르세요.

## 5. 공개 전 확인

- [ ] App Check 적용 (현재 미적용)
- [ ] 익명 계정의 대량 생성 제한 (가입할 때마다 시작 지원금을 줌)
- [ ] 개인정보 처리방침, 계정 삭제 기능 (현재 없음)
- [ ] 스카우트 확률 표시 등 관련 법규 검토
- [ ] 게임 서버 로그의 `UNSAVED_MATCH` 감시 (저장에 4회 실패한 경기)
