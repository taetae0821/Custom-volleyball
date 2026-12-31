# 친구와 인터넷으로 대전하기

결제 없이 쓰는 방법입니다. 로그인과 데이터는 Firebase 무료 요금제에 두고, 게임 서버는 내 컴퓨터에서 켭니다.
로컬 에뮬레이터와 로컬 HTTPS/WSS에서 검증했고, **실제 터널과 인터넷에서는 아직 시험하지 않았습니다.**
명령은 모두 저장소 루트에서 실행합니다.

## 1. Firebase 준비 (처음 한 번)

1. [Firebase 콘솔](https://console.firebase.google.com)에서 프로젝트를 만듭니다. 요금제는 Spark(무료) 그대로 둡니다.
2. Authentication에서 **이메일/비밀번호**와 **익명** 로그인을 켭니다.
3. Firestore를 `asia-northeast3`(서울), 프로덕션 모드로 만듭니다. 위치는 나중에 바꿀 수 없습니다.
4. 웹 앱을 등록하고 `.env.example`을 `.env.production.local`로 복사해 설정값 4개를 넣습니다. `VITE_GAME_SERVER_URL`은 비워 둡니다.
5. [Google Cloud CLI](https://cloud.google.com/sdk/docs/install)를 설치하고 로그인합니다.

```bash
npx firebase login
gcloud auth application-default login
```

6. 보안 규칙과 선수 데이터를 올립니다. 시드는 같은 ID의 선수·구단 문서를 덮어쓰며 사용자 데이터는 건드리지 않습니다.

```bash
npx firebase deploy --project <프로젝트ID> --only firestore
FIREBASE_PROJECT_ID=<프로젝트ID> npm run seed -- --production
```

7. 터널 프로그램을 설치합니다 (Apple Silicon Mac 기준).

```bash
mkdir -p .tools
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-arm64.tgz | tar -xz -C .tools
```

## 2. 게임 켜기

```bash
npm run play
```

`친구에게 보낼 주소`가 나오면 두 사람 모두 그 주소로 접속합니다. 끝나면 `Ctrl+C`로 끕니다.
혼자 할 때는 `npm run play -- --local`을 쓰면 인터넷에 공개하지 않습니다.

- 게임하는 동안 이 컴퓨터가 켜져 있고 인터넷에 연결되어 있어야 합니다. 노트북 덮개도 열어 두세요.
- 주소는 켤 때마다 바뀝니다. 주소를 아는 사람은 누구나 가입할 수 있으니 친구에게만 보내세요.
- 주소가 바뀌면 브라우저의 로그인도 풀립니다. **게스트 계정은 다시 들어갈 수 없으므로** 계속 키울 계정은 이메일로 가입하세요.
- 게임을 끄면 진행 중인 경기는 사라집니다. 계정, 선수, 전적은 Firebase에 남습니다.
- [Cloudflare 임시 주소](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)는 시험용 무료 서비스라 가동을 보장하지 않습니다.
- Firestore 무료 한도는 하루 읽기 5만 회, 쓰기 2만 회입니다. 접속(새로고침) 한 번에 약 300회를 읽습니다. 넘으면 과금되지 않고 다음 초기화(태평양 시간 자정)까지 멈춥니다.

## 3. 친구와 시험할 것

같은 공유기의 컴퓨터끼리는 `npm run dev:lan`으로 Firebase 없이 시험할 수 있습니다. 에뮬레이터가 인증 없이 네트워크에 열리므로 믿을 수 있는 곳에서만 쓰세요.

- [ ] 두 사람 모두 가입하고, 상단에 `온라인 ○○ms`가 보인다
- [ ] A가 **멀티플레이 → 방 만들기**, B가 방 코드 6자리로 입장한다
- [ ] B가 **준비 완료**, A가 **경기 시작**을 누르면 두 화면의 점수가 같다
- [ ] B가 새로고침하면 같은 경기로 돌아온다
- [ ] B가 Wi-Fi를 10초 껐다 켜면 45초 안에 같은 경기로 돌아온다
- [ ] 15점까지 끝내면 두 사람 모두 결과 화면이 나온다
- [ ] 이긴 사람은 코인 +1,200, 진 사람은 +500이고 새로고침해도 유지된다
- [ ] Firebase 콘솔의 `matches`에 경기가 1건 저장되었다

## 4. 나중에: 컴퓨터를 켜 두지 않으려면 (Cloud Run)

Blaze 요금제와 결제 등록이 필요합니다. 아직 실제로 배포해 보지 않았습니다.

```bash
gcloud auth login
scripts/deploy-server.sh <프로젝트ID>              # 접속이 없으면 꺼짐
scripts/deploy-server.sh <프로젝트ID> --always-on  # 항상 켜 둠. 월 약 55~60달러 (추정)
```

끝나면 출력되는 주소를 `.env.production.local`의 `VITE_GAME_SERVER_URL`에 넣고 화면을 올립니다.

```bash
npm run build
npx firebase deploy --project <프로젝트ID> --only hosting
```

- 방이 메모리에 있어 인스턴스는 **1개로 고정**합니다.
- Cloud Run은 WebSocket을 최대 60분마다 끊습니다. 클라이언트가 자동으로 다시 붙습니다.
- 예산 알림은 메일만 보내며 과금을 멈추지 않습니다. [요금](https://cloud.google.com/run/pricing)을 먼저 확인하세요.
- 삭제: `gcloud run services delete volleyball-game --region asia-northeast3 --project <프로젝트ID>`

## 5. 불특정 다수에게 공개하기 전

- [ ] App Check 적용 (현재 미적용)
- [ ] 익명 계정의 대량 생성 제한 (가입할 때마다 시작 지원금을 줌)
- [ ] 개인정보 처리방침, 계정 삭제 기능 (현재 없음)
- [ ] 스카우트 확률 표시 등 관련 법규 검토
- [ ] 게임 서버 로그의 `UNSAVED_MATCH` 감시 (저장에 4회 실패한 경기)
