# 배포와 친구 대전 시험

로컬 에뮬레이터와 로컬 HTTPS/WSS에서만 검증했습니다. **실제 Firebase, Cloud Run, 인터넷에서는 아직 시험하지 않았습니다.**
명령은 모두 저장소 루트에서 실행합니다.

## 비용

금액은 2026-12-28에 확인한 단가로 계산한 추정치입니다. 배포 전에 [Cloud Run 요금](https://cloud.google.com/run/pricing)과 [Firebase 요금](https://firebase.google.com/pricing)을 다시 확인하세요.

| 항목 | 비용 |
|---|---|
| Blaze 요금제 | Cloud Functions에 **필수**. 결제 수단을 등록해야 하고, 무료 사용량을 넘은 만큼 과금 |
| 게임 서버, 기본 방식 | 접속 중인 시간만 과금. 친구와 가끔 시험하는 용도에 권장 |
| 게임 서버, `--always-on` | 아무도 없어도 24시간 과금. **월 약 55~60달러** (서울, vCPU 1개) |
| Firestore | 접속(새로고침)할 때마다 선수·구단 문서 약 300개를 읽음 |
| 이미지 저장, 빌드 | 배포할 때마다 조금씩 쌓임 |

예산 알림은 메일만 보내며 **과금을 멈추지 않습니다.**

## 1. Firebase 설정 (계정 소유자)

1. [Firebase 콘솔](https://console.firebase.google.com)에서 프로젝트를 만들고 Blaze로 올립니다.
2. Google Cloud 결제 화면에서 예산 알림을 만듭니다.
3. Authentication에서 **이메일/비밀번호**와 **익명** 로그인을 켭니다.
4. Firestore를 **`asia-northeast3`(서울)**, 프로덕션 모드, 기본 데이터베이스로 만듭니다. 위치는 나중에 바꿀 수 없습니다.
5. 프로젝트 설정에서 웹 앱을 등록합니다.
6. `.env.example`을 `.env.production.local`로 복사하고 웹 앱 설정값을 넣습니다. 게임 서버 주소는 3단계에서 채웁니다.

Storage는 아직 게임에서 쓰지 않으므로 만들지 않아도 됩니다.

## 2. 규칙, 함수, 선수 데이터

[Google Cloud CLI](https://cloud.google.com/sdk/docs/install)가 필요합니다.

```bash
npm ci
npx firebase login
gcloud auth login
gcloud auth application-default login

npx firebase deploy --project <프로젝트ID> --only firestore,functions
FIREBASE_PROJECT_ID=<프로젝트ID> npm run seed -- --production
```

- 시드는 같은 ID의 선수·구단 문서를 덮어씁니다. 사용자 데이터는 건드리지 않습니다.
- 첫 함수 배포는 권한이 퍼지는 동안 실패할 수 있습니다. 몇 분 뒤 다시 실행하세요.

## 3. 게임 서버 (Cloud Run 서울)

```bash
scripts/deploy-server.sh <프로젝트ID>              # 접속이 없으면 꺼짐
scripts/deploy-server.sh <프로젝트ID> --always-on  # 항상 켜 둠
```

프로젝트 ID를 다시 입력해야 진행됩니다. 스크립트는 Firestore 권한만 가진 전용 서비스 계정을 만들어 연결하므로 키 파일이 필요 없습니다.
끝나면 출력되는 주소를 `.env.production.local`의 `VITE_GAME_SERVER_URL`에 넣습니다.

- 방이 메모리에 있어 인스턴스는 **1개로 고정**합니다. 늘리면 친구가 방 코드를 찾지 못합니다.
- 다시 배포하면 진행 중인 경기가 사라집니다.
- Cloud Run은 WebSocket을 최대 60분마다 끊습니다. 클라이언트가 자동으로 다시 붙어 경기를 잇습니다.
- 상태 확인은 `/health`입니다. Cloud Run이 예약한 `/healthz`는 쓸 수 없습니다.

## 4. 클라이언트

```bash
npm run build
npx firebase deploy --project <프로젝트ID> --only hosting
```

게임 서버 주소가 없거나 https가 아니면 빌드가 실패합니다. 배포된 주소는 `https://<프로젝트ID>.web.app`입니다.

## 5. 친구와 시험하기

먼저 같은 공유기의 컴퓨터 두 대로 무료 시험을 할 수 있습니다. `npm run dev:lan`을 실행하고, 출력된 주소를 다른 컴퓨터에서 엽니다.
에뮬레이터가 인증 없이 네트워크에 열리므로 집처럼 믿을 수 있는 곳에서만 쓰세요.

배포한 뒤에는 서로 다른 인터넷 회선에서 다음을 확인합니다.

- [ ] 두 사람 모두 `https://<프로젝트ID>.web.app`에서 가입하고, 상단에 `온라인 ○○ms`가 보인다
- [ ] A가 **멀티플레이 → 방 만들기**, B가 방 코드 6자리로 입장한다
- [ ] B가 **준비 완료**, A가 **경기 시작**을 누르면 두 화면의 점수가 같다
- [ ] B가 새로고침하면 같은 경기로 돌아온다
- [ ] B가 Wi-Fi를 10초 껐다 켜면 45초 안에 같은 경기로 돌아온다
- [ ] 15점까지 끝내면 두 사람 모두 결과 화면이 나온다
- [ ] 이긴 사람은 코인 +1,200, 진 사람은 +500이고 새로고침해도 유지된다
- [ ] Firebase 콘솔의 `matches`에 경기가 1건 저장되었다

문제가 있으면 서버 로그를 봅니다.

```bash
gcloud run services logs read volleyball-game --region asia-northeast3 --project <프로젝트ID> --limit 50
```

## 6. 끄는 방법

```bash
gcloud run services delete volleyball-game --region asia-northeast3 --project <프로젝트ID>
```

게임 서버만 삭제됩니다. 사용자 데이터와 함수는 남습니다.

## 7. 불특정 다수에게 공개하기 전

- [ ] App Check 적용 (현재 미적용)
- [ ] 익명 계정의 대량 생성 제한 (가입할 때마다 시작 지원금을 줌)
- [ ] 개인정보 처리방침, 계정 삭제 기능 (현재 없음)
- [ ] 스카우트 확률 표시 등 관련 법규 검토
- [ ] 게임 서버 로그의 `UNSAVED_MATCH` 감시 (저장에 4회 실패한 경기)
