# Custom-volleyball

V-리그 배구 선수를 영입해 팀을 만들고, 선수를 직접 조작해 3D 6대6 경기를 하는 웹 게임입니다.
친구와는 게임 서버를 통해 1대1로 대전합니다.

> 한국배구연맹 및 구단과 무관한 비공식 개인 프로젝트입니다. 선수 이름과 소속은 공개 정보이고, 능력치와 특성은 이 게임이 추정한 값입니다. 공개 서비스나 수익화 전에 확인할 권리는 [docs/DATA_LICENSING.md](docs/DATA_LICENSING.md)에 있습니다.

## 바로 실행하기

필요한 것: Node.js 20.19 이상, Java 17 이상(Firebase 에뮬레이터용). Firebase 계정은 필요 없습니다.

```bash
npm install
npm run dev
```

`[dev] 준비 완료`가 나오면 <http://localhost:5173>을 열고 **게스트로 시작**을 누르세요.
에뮬레이터, 선수 데이터, 게임 서버, 클라이언트가 한 번에 준비됩니다. `Ctrl+C`로 모두 종료되며, 데이터는 `.emulator-data/`에 남습니다.

혼자서 1대1을 시험하려면 일반 창과 시크릿 창에서 각각 게스트로 시작하세요.
같은 공유기의 다른 컴퓨터와 시험하려면 `npm run dev:lan`을 실행하고 출력된 주소를 여세요. 인터넷으로 친구와 하려면 [친구와 대전하기](docs/DEPLOYMENT.md)를 따라 준비한 뒤 `npm run play`를 실행하세요.

## 조작법

| 키 | 동작 |
|---|---|
| W A S D | 이동 |
| 마우스 | 코트 위 조준 |
| 왼쪽 클릭 / J | 서브, 리시브, 토스, 스파이크 |
| Space | 점프, 블로킹 |
| 오른쪽 클릭 / F | 다이빙 디그 |
| 1~6 / 휠 | 선수 전환 |
| Q | 자동 전환·이동 보조 켜기/끄기 |
| Tab | 선수 교체 |
| C | 카메라 전환 |
| Esc | 메뉴 |

- 노란 링이 흰 원까지 줄어드는 순간에 누르면 정확합니다.
- 토스는 길게 누를수록 높이 올라갑니다.
- 서브는 눌러서 힘을 모으고, 놓은 뒤 링에 맞춰 한 번 더 누릅니다.

## 테스트와 빌드

| 명령 | 내용 | 조건 |
|---|---|---|
| `npm run typecheck` | 전체 타입 검사 | |
| `npm test` | 규칙·경기·게임 서버·보간 테스트 | |
| `npm run test:firebase` | 보안 규칙, 게임 서버 API, 경기 저장 | `npm run dev`를 끈 상태 |
| `npm run test:e2e` | 브라우저 전체 흐름 | `npm run dev` 실행 중, Chrome 설치 |
| `npm run build` | 전체 프로덕션 빌드 | |

## 구조

```text
packages/shared   도메인 타입, 라인업·경제 규칙, 배구 시뮬레이션 (서버와 클라이언트가 함께 사용)
apps/server       게임 서버 (방, 경기 진행, 재접속, 가입·영입·라인업·친구 API)
apps/client       React + React Three Fiber 클라이언트
scripts           개발 실행, 데이터 시드, 선수 3D 모델 생성
tests             Firebase 테스트와 E2E 테스트
```

## 문서

- [설계](docs/ARCHITECTURE.md)
- [배구 규칙과 실제 규칙과의 차이](docs/RULES.md)
- [친구와 인터넷으로 대전하기](docs/DEPLOYMENT.md)
- [선수 데이터와 권리](docs/DATA_LICENSING.md)
- [개발 단계별 현황](docs/STATUS.md)
