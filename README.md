# 마이톡톡 (My TalkTalk) v2

내부망 PC에서 카카오톡 사용이 제한된 환경에서도 **메시지·긴 글·사진·문서 파일(최대 25MB)**을 상대방 카카오톡으로 안전하고 간편하게 전달하는 웹앱입니다.

## 주요 기능
- **임시 파일·사진 공유 (Cloudflare R2 + KV)**: 드래그앤드롭 또는 `📎 파일`/`🖼️ 사진` 버튼으로 업로드 → 자동 만료(10분·1시간·24시간), 1회 다운로드 후 즉시 삭제, 선택 비밀번호(PIN) 보호 링크 생성
- **200자 초과 '원문 뷰어 링크'**: 긴 안내문도 모바일 최적화 뷰어 페이지(`/v/<id>`) 링크 1개로 전송
- **방화벽 우회용 오프라인 QR 코드**: 입력창 또는 보낸 메시지의 `📱 QR` 버튼으로 스마트폰 즉시 스캔
- **개인정보(민감정보) 발송 전 경고 & 자동 마스킹**: 주민번호·전화번호·계좌·카드번호 패턴 감지 시 마스킹 후 전송 선택
- **서식 정리 (`✨ 서식정리`)**: 한글·엑셀 복사 텍스트의 불필요한 공백·줄바꿈 원클릭 정리
- **대용량 로컬 저장 (`IndexedDB`)**: 기존 `localStorage` 자동 마이그레이션, 즐겨찾기(고정) 배너, 원클릭 복사·재전송, `.txt` 내보내기 및 JSON 전체 백업·복원

## 로컬 실행
```bash
npm install
npm run dev
```
- 실행 후 `http://localhost:8088` 접속 (로컬 KV·R2 에뮬레이션이 자동으로 활성화됩니다.)

## Cloudflare Workers 배포 준비
1. Cloudflare 로그인: `npx wrangler login`
2. KV 네임스페이스 생성: `npx wrangler kv namespace create SHARE_KV` → 출력된 `id`를 `wrangler.jsonc`의 `kv_namespaces[0].id`에 입력
3. R2 버킷 생성: `npx wrangler r2 bucket create my-talktalk-files`
4. 배포: `npm run deploy`
5. 카카오 디벨로퍼스 **플랫폼 > Web**에 배포된 `https://my-talktalk.<계정>.workers.dev` 주소를 등록하고, 앱 내 `⚙️ 환경설정`에 **JavaScript 앱 키** 입력
