#!/usr/bin/env bash
# 게임 서버를 Cloud Run 서울 리전에 배포한다. 비용이 생길 수 있어 실행 전에 확인을 받는다.
#   scripts/deploy-server.sh <프로젝트ID>              접속이 없으면 꺼짐 (친구와 시험할 때)
#   scripts/deploy-server.sh <프로젝트ID> --always-on  항상 켜 둠 (24시간 과금)
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="${1:-}"
[[ "$PROJECT" =~ ^[a-z][a-z0-9-]+$ && "$PROJECT" != demo-* ]] || { echo "사용법: $0 <프로젝트ID> [--always-on]"; exit 1; }
case "${2:-}" in
  '') SCALE=(--min-instances=0 --cpu-throttling); MODE='접속이 없으면 꺼짐. 첫 접속이 몇 초 느릴 수 있습니다.' ;;
  --always-on) SCALE=(--min-instances=1 --no-cpu-throttling); MODE='항상 켜짐. 아무도 없어도 24시간 과금됩니다.' ;;
  *) echo "알 수 없는 옵션: $2"; exit 1 ;;
esac
SERVICE=volleyball-game
REGION=asia-northeast3
ACCOUNT="game-server@${PROJECT}.iam.gserviceaccount.com"
ORIGINS="https://${PROJECT}.web.app,https://${PROJECT}.firebaseapp.com"

cat <<INFO
프로젝트: $PROJECT / 리전: $REGION / 서비스: $SERVICE
방식: $MODE
할 일: API 활성화, 전용 서비스 계정 생성(Firestore 읽기/쓰기 권한만), 이미지 빌드, 공개 주소로 배포
이미 배포되어 있다면 진행 중인 경기가 끊깁니다.
INFO
read -r -p "계속하려면 프로젝트 ID 를 입력하세요: " ANSWER
[[ "$ANSWER" == "$PROJECT" ]] || { echo '취소했습니다.'; exit 1; }

gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com iam.googleapis.com --project "$PROJECT"
if ! gcloud iam service-accounts describe "$ACCOUNT" --project "$PROJECT" >/dev/null 2>&1; then
  gcloud iam service-accounts create game-server --display-name 'Volleyball game server' --project "$PROJECT"
  sleep 10 # 새 계정이 IAM 에 퍼질 때까지
fi
gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$ACCOUNT" --role roles/datastore.user --condition None >/dev/null

# gcloud 는 루트의 Dockerfile 만 찾으므로 필요한 파일만 임시 폴더에 모아 보낸다 (.env 등은 올라가지 않는다)
CONTEXT="$(mktemp -d)"
trap 'rm -rf "$CONTEXT"' EXIT
mkdir -p "$CONTEXT/packages/shared" "$CONTEXT/apps/server"
cp package.json package-lock.json "$CONTEXT/"
cp -R packages/shared/package.json packages/shared/src "$CONTEXT/packages/shared/"
cp -R apps/server/package.json apps/server/src "$CONTEXT/apps/server/"
cp apps/server/Dockerfile "$CONTEXT/Dockerfile"

# 방이 메모리에 있으므로 인스턴스는 반드시 1개. WebSocket 은 60분(최대값)마다 끊기고 클라이언트가 자동으로 다시 붙는다
gcloud run deploy "$SERVICE" --source "$CONTEXT" --project "$PROJECT" --region "$REGION" --service-account "$ACCOUNT" \
  --max-instances=1 "${SCALE[@]}" --cpu=1 --memory=512Mi --concurrency=200 --timeout=3600 --allow-unauthenticated \
  --set-env-vars "^;^FIREBASE_PROJECT_ID=$PROJECT;CLIENT_ORIGINS=$ORIGINS"

URL="$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(status.url)')"
curl -fsS --max-time 30 "$URL/health" && echo
echo "완료. .env.production.local 에 넣으세요: VITE_GAME_SERVER_URL=$URL"
