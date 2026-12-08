param(
  [string]$Message = "chore: update my-talktalk"
)

$ErrorActionPreference = "Stop"

Write-Host "[1/3] Git 변경사항 스테이징 및 커밋..." -ForegroundColor Cyan
git add -A
$changes = git status --porcelain
if ($changes) {
  git commit -m $Message
} else {
  Write-Host "변경된 파일이 없어 커밋을 건너뜁니다." -ForegroundColor Yellow
}

Write-Host "[2/3] GitHub 원격 저장소 푸시..." -ForegroundColor Cyan
git push origin main

Write-Host "[3/3] Cloudflare Workers 운영 배포..." -ForegroundColor Cyan
npm run deploy

Write-Host "완료: https://my-talktalk.nomark0417.workers.dev" -ForegroundColor Green
