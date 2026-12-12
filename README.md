# JobSift

채용 사이트에서 조건에 맞는 공고를 내 PC에서 수집하고, AI로 점수를 매겨 맞는 공고만 보여주는 크롬 확장 프로그램입니다. 수집한 공고와 설정은 브라우저 안(IndexedDB, `chrome.storage.local`)에만 저장됩니다.

## 지원 사이트

잡코리아, 사람인, 나라일터, 링크드인. 사이트별 수집 규칙은 [`adapters/`](adapters/)의 JSON 파일에 있습니다.

## AI 채점

수집하려면 AI 채점이 연결되어 있어야 합니다. AI가 설정되지 않았거나 로컬 AI 서버가 응답하지 않으면 수집하지 않고 AI 설정을 안내합니다. AI는 "내가 원하는 일" 설명(비워 두면 조건 항목으로 만든 설명)을 기준으로 점수를 매기고, 기준 점수 미만 공고는 버립니다.

| 제공자 | 필요한 것 |
| --- | --- |
| 로컬 AI (기본값) | [Ollama](https://ollama.com)와 `exaone3.5:2.4b` 모델. API 키는 필요 없습니다. |
| Google Gemini | Gemini API 키 |
| LG EXAONE | EXAONE API 키 |

조건 설정의 **이력서 분석하기**는 TXT, DOCX, PDF 이력서를 연결된 AI로 읽어 선호 키워드, 경력, 고용형태, "내가 원하는 일"을 뽑습니다. 결과는 파일 이름·날짜별 기록으로 남고, 적용 화면에서 항목을 골라 조건에 넣습니다. 이메일·전화번호·주민번호는 가린 뒤 보내고, 이력서 원문은 저장하지 않습니다.

로컬 AI는 `http://localhost:11434`의 Ollama에 연결합니다. 연결이 403으로 거부되면 환경 변수 `OLLAMA_ORIGINS=*`를 설정하고 Ollama를 다시 실행하세요. 설정 화면의 로컬 AI 설정 안내에서 모델 설치까지 할 수 있습니다.

## 설치

1. 의존성을 설치하고 빌드합니다.

   ```bash
   npm install
   ```

   ```bash
   npm run build
   ```

2. 크롬에서 `chrome://extensions`를 열고 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다**를 누르고 `dist` 폴더를 선택합니다.
4. 툴바의 JobSift 아이콘을 누르면 새 탭에서 앱이 열립니다.

## 개발 명령

| 명령 | 하는 일 |
| --- | --- |
| `npm run dev` | 개발 서버(변경 시 자동 다시 빌드) |
| `npm run typecheck` | 타입 검사 |
| `npm test` | 테스트 실행 |
| `npm run verify` | 타입 검사, 테스트, 빌드를 차례로 실행 |
| `npm run zip` | 빌드 후 `dist`를 `jobsift-store.zip`으로 압축(스토어 업로드용) |
| `npm run collect:live -- <키워드> [사이트]` | 실제 사이트에서 한 키워드를 수집해 결과를 출력(사이트 구조 확인용) |

## 구조

| 경로 | 내용 |
| --- | --- |
| `src/background/` | 서비스 워커. 수집·채점·설정 저장을 한 번에 하나씩 처리합니다. |
| `src/engine/` | 수집, 규칙 필터, 중복 병합, 증분 수집 기록 |
| `src/ai/` | AI 제공자별 호출, 프롬프트, 응답 검증, 사용량 기록 |
| `src/adapter/` | 사이트 어댑터 스키마와 등록 |
| `src/storage/` | IndexedDB 저장소 |
| `src/page/` | 화면(React) |
| `tests/` | Vitest 테스트와 사이트 HTML 샘플 |
