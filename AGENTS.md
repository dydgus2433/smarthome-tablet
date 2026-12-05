# AGENTS.md — smarthome-tablet (`smarthome-tablet-ui`)

에이전트(Claude Code 등)가 이 파일을 읽고 프로젝트 전체 맥락·관례·함정을 파악할 수 있도록 정리한 문서.

## 한 줄 소개
`smarthome-ai-gateway`(백엔드 API 서버)와 연동하는 **태블릿 전용 스마트홈 컨트롤 웹앱**. 아내가 태블릿에서 편하게 사용할 수 있도록 PWA로 제공.

## 기술 스택
- **UI/언어**: React 18 + TypeScript (`strict`, `noUnusedLocals`, `noUnusedParameters`)
- **빌드/PWA**: Vite 5, `vite-plugin-pwa` (Workbox `autoUpdate`), Docker 멀티스테이지(`node:20-alpine` → `nginx:alpine`)
- **스타일/테스트**: Tailwind CSS 3, Vitest 2 + Testing Library(`react`, `user-event`, `jest-dom`) + `jsdom`

## 폴더 구조 (`smarthome-tablet/`, 구 `smarthome-local-tablet/`)
- `src/App.tsx`: 방 목록(`ROOMS`) 정의, 탭 전환, 초기/오류 화면, 하단 `SceneControl` 배치
- `src/main.tsx` · `src/index.css` · `src/vite-env.d.ts`: 진입점, Tailwind 진입점·터치/스크롤바 스타일, `VITE_*` 타입 선언
- `src/types/index.ts`: 공통 타입(`Device`, `DeviceType`, `Room`, `CommandStatus`, `VacuumState`, `Gateway*`)
- `src/api/gateway.ts`: `POST ${VITE_GATEWAY_URL}/chat` 호출(`sendCommand`) 및 `X-API-Key` 인증 헤더 생성
- `src/api/homeassistant.ts`: `${VITE_GATEWAY_URL}/ha-proxy` 경유 HA 상태 조회(`getAllStates`/`getState`), 연결 확인, 도메인별 서비스 호출
- `src/hooks/`:
  - `useHAStates.ts`: 벌크 상태 조회·15초 폴링·도메인별 상태 매핑
  - `useHAConnection.ts`: 30초 주기 HA 연결 상태 확인
  - `useDirectControl.ts`: 직접 HA 제어 + 상태(`idle`→`loading`→`success`/`error`→2초 후 `idle`) 관리
  - `useDeviceControl.ts`: 자연어 명령 전송(`sendCommand`) + 상태(`idle→loading→success/error`) 관리
- `src/components/`:
  - 레이아웃/공통: `RoomTab.tsx`(방 탭 전환 + 기기 그리드), `DeviceCard.tsx`(기기 타입별 컴포넌트 라우팅), `StatusRing.tsx`(버튼 상태 피드백 `idle/loading/success/error`), `SceneControl.tsx`(하단 씬 버튼), `ButtonGuide.tsx`(리모컨 버튼 가이드 모달), `RadioPlayer.tsx`(KBS 라디오; `input_select.tablet_radio`를 약 3초 폴링해 원격 play/stop, 화면 숨김 시 폴링 중지, 자동재생 차단 시 「▶ 라디오 켜기 (탭)」 안내)
  - 기기 제어: `LightControl.tsx`, `ClimateControl.tsx`, `CurtainControl.tsx`, `SwitchControl.tsx`, `VacuumControl.tsx`, `TVControl.tsx`, `AirconditionerIRControl.tsx`, `TVIRControl.tsx`
- `src/test/setup.ts` · `src/**/*.test.{ts,tsx}`: Vitest 셋업 및 컴포넌트·훅 단위 테스트
- 루트 설정: `package.json`, `vite.config.ts`(Vite+PWA+Vitest 설정), `tsconfig.json`, `tailwind.config.js`, `postcss.config.js`, `index.html`, `Dockerfile`, `.env.example`, `README.md`, `AGENTS.md`, `CLAUDE.md`

## 실행·빌드·타입검사·테스트 명령
- `npm run dev`: Vite 개발 서버 (`0.0.0.0:5173`)
- `npm run build`: `tsc && vite build` (타입검사 + 프로덕션 PWA 빌드)
- `npx tsc --noEmit`: 빌드 없이 TypeScript 타입검사만 실행
- `npm run preview`: 빌드 결과물 로컬 미리보기
- `npm test`: `vitest run` (단일 실행) / `npm run test:watch`: `vitest` (워치 모드)

## API 연동 및 제어 기기
### 1) Gateway 자연어 API (`src/api/gateway.ts`)
- 엔드포인트: `POST ${VITE_GATEWAY_URL}/chat` | `session_id`: `"tablet_ui"` (고정) | 메시지 형식: 자연어(예: `"거실 조명 꺼줘"`)
- 요청: `{ "message": "거실 조명 꺼줘", "session_id": "tablet_ui" }`
- 응답: `{ "reply": "거실 조명을 껐습니다.", "actions_taken": [ { ... } ] }`
- Gateway 주소는 `.env` 파일의 `VITE_GATEWAY_URL`로 관리(`VITE_GATEWAY_API_KEY` 설정 시 `X-API-Key` 헤더 추가).

### 2) HA 프록시 직접 제어 (`src/api/homeassistant.ts`, 현재 UI 주 경로)
- HA 직접 호출 대신 `${VITE_GATEWAY_URL}/ha-proxy/api/...` 경유(CORS 우회), 모든 요청에 `getGatewayAuthHeaders()` 포함.

### 3) 제어 기기 (`DeviceCard.tsx` 라우팅)
| 타입 | 컴포넌트 | 기능 |
|---|---|---|
| `light` | `LightControl` | 켜기/끄기, 밝기 슬라이더(10~100%), 색온도(153~500 mireds), `switch.*` 분기 |
| `climate` | `ClimateControl` | 켜기/끄기, 온도 +1/−1 (16~30°C) |
| `curtain` | `CurtainControl` | 열기/닫기 (+ `booleanEntityId` 동기화) |
| `switch` | `SwitchControl` | 스위치/스마트 플러그 토글 |
| `vacuum` | `VacuumControl` | 청소 시작(`smart`) / 귀환(`chargego`) |
| `ac_ir` | `AirconditionerIRControl` | IR 에어컨 HA 스크립트 제어(전원/온도/모드/더보기) |
| `tv_ir` / `tv` | `TVIRControl` / `TVControl` | WebOS TV(WOL 켜기·끄기·앱·볼륨·채널) / 일반 TV 볼륨(현재 미사용) |

## UI/UX 원칙 및 기기/방 추가 방법
- **텍스트 입력 없음**: 모든 제어는 버튼/슬라이더만으로 가능
- **즉각적인 시각 피드백**: `StatusRing`으로 로딩(노랑)/성공(초록)/실패(빨강) 표시 후 2초 뒤 `idle` 복귀
- **태블릿 가로모드 최적화**: `grid-cols-device` (`auto-fill`, min `220px`)
- **다크 테마**: `slate-900` 베이스, 기기 타입별 강조색(조명=amber, 에어컨=blue, 커튼=emerald; 추가 스위치=violet, 청소기=teal, TV=indigo)
- **방별 탭**: 거실 / 침실 / 화장실 / 기타 (초기 거실 / 침실 / 기타에서 화장실 탭 확장)
- **기기/방 추가**: `src/App.tsx`의 `ROOMS` 배열에 추가 (`entity_id` 미지정 시 직접 제어 비활성화):
```ts
{
  id: 'new-room', name: '새 방',
  devices: [{ id: 'device-id', name: '기기명', type: 'light', isOn: false, brightness: 80, entity_id: 'light.example' }],
}
```

## 코드 규칙
- **상태관리**: 외부 스토어 없이 React 기본 훅만 사용. `useDirectControl().call(fn)`은 예외를 던지지 않고 `Promise<boolean>` 반환 → 컴포넌트는 낙관적 업데이트 후 `false` 시 이전 값으로 롤백. 영화 모드 앱 선택만 `localStorage`(`smarthome_movie_app`)에 저장.
- **스타일**: Tailwind 유틸리티 클래스 직접 사용(`tailwind.config.js` 커스텀 `surface`·`grid-cols-device`).
- **API·로깅**: 브라우저 `fetch`만 사용, `console.*` 로깅 지양. 오류는 한국어 `Error` throw 후 UI 배너·`StatusRing`으로 노출. 상태 조회는 개별 `getState` 대신 벌크 `getAllStates()` 우선.
- **환경변수**: `import.meta.env.VITE_*` 사용, 신규 키는 `.env.example`·`src/vite-env.d.ts`·`Dockerfile`에 함께 반영.

## 테스트 작성 규칙
- 대상 파일 옆에 `*.test.ts(x)` 배치(`vite.config.ts`의 Vitest `jsdom` + `src/test/setup.ts` 사용).
- **외부 접속 금지**: `vi.mock('../api/homeassistant', ...)` 등으로 API 모듈 모킹, `beforeEach`/`afterEach`에서 `mockReset()`/`vi.restoreAllMocks()`로 격리.
- **핵심 검증**: 낙관적 업데이트 롤백, 실패 시 콜백(`onSceneDone`) 미호출, 타이머 언마운트 정리(`vi.useFakeTimers()`), 초기 조회 실패 vs 재조회 실패(`hasData` 유지).

## 함정 (실제 코드 근거)
- **Vite `VITE_*` 빌드 타임 인라인 & Docker 재빌드**: `VITE_GATEWAY_URL`(기본 `http://localhost:3000`)과 `VITE_GATEWAY_API_KEY`는 `npm run build` 시 번들에 정적 인라인됨. `Dockerfile`의 `builder` 스테이지 `ARG`/`ENV`로 빌드 전에 주입해야 하며, 런타임 Nginx 컨테이너 env 변경은 무효(재빌드 필요). `VITE_GATEWAY_API_KEY`는 번들에 노출되므로 LAN 내부 요청 구분용으로만 사용(빈 값이면 `X-API-Key` 생략), 실제 시크릿 커밋 금지.
- **커튼 방향 반전 & 이중 반전 주의**: `cover.geisul_curtain`/`cover.anbang_curtain`은 물리 방향이 반전되어 `open_cover`/`close_cover` 대신 `set_cover_position` 사용(`homeassistant.ts`: `coverOpen`=`position: 0`, `coverClose`=`position: 100`), `useHAStates.ts`는 `state === 'closed'`를 `isOpen = true`로 매핑. 단 현재 `CurtainControl.tsx`는 `open ? coverClose(eid) : coverOpen(eid)`로 호출하고 `booleanEntityId`(`input_boolean.*_curtain_state`)도 함께 갱신하므로 수정 시 양쪽 파일과 실기기를 반드시 함께 확인.
- **HTTP 폴링 기반 (WebSocket 미사용)**: `useHAStates`는 탭이 `visible`일 때만 15초마다 + 포커스/복귀 시 `getAllStates()` 호출, `useHAConnection`은 30초마다 `checkConnection()`(5초 타임아웃) 호출. 초기 조회 실패(`!hasData && error`)는 기기가 꺼진 것처럼 보이지 않게 전체 오류 화면을 띄우고, 이후 재조회 실패(`hasData && error`)는 마지막 상태를 유지하며 상단 배너만 표시.
- **엔티티 도메인·기기 특이사항**:
  - `ROOMS`의 조명은 `type: 'light'`이나 실제 `entity_id`는 `switch.*`(`LightControl`이 `switch.` 접두사로 서비스 분기). 화장실 환풍기(`switch.toliet_fan_light_right`)는 HA 실제 ID 오타 그대로 유지.
  - 로봇 청소기(`ACE ARC 312`)는 제어 시 `select.ace_arc_312_mode`(`smart`/`chargego`), 상태 표시는 `vacuum.ace_arc_312` 우선 후 `select` 폴백.
  - 에어컨 IR은 토글 중복 방지를 위해 `input_boolean.ac_state`와 HA 스크립트(`airconditioner_*`) 사용; TV 켜기는 `wake_on_lan`(`homeassistant.ts`에 MAC 하드코딩), 끄기는 `media_player/turn_off`. `AirconditionerIRControl`·`TVControl`은 props 변화 동기화 `useEffect`가 없음.
  - `SceneControl`의 영화 모드는 `movie_mode` 후 11초 대기 뒤 앱 전환, 전체 조명 토글은 1.2초 뒤 상태 재조회.
  - 라디오(`RadioPlayer`): HA `input_select.tablet_radio`(`off`/`kbs1radio`/`kbs2fm`)를 약 3초 폴링. 값 **변화**에만 play/stop. 화면에서 조작하면 `input_select.select_option`으로 HA도 맞춤(자기 쓰기 무시). 자동재생이 막히면(`NotAllowedError` 또는 로드 시 이미 on) 「▶ 라디오 켜기 (탭)」 표시. 미디어 세션 `play`는 스트림 URL을 다시 받아 재생(토큰 5분).
- **PWA 캐시 & SPA 라우팅**: Workbox 프리캐시(`autoUpdate`)와 `nginx` `try_files $uri $uri/ /index.html` 사용.

## 협업·배포 및 소통 규칙
- **소통 방식**: **한국어로 소통**, 코드 수정 시 변경 이유를 간단히 설명한 뒤 진행.
- **역할 분업**: 배포·`main` 머지·미니PC 운영 변경은 **사람(Claude)** 담당. 봇은 최신 `origin/main` 기준 브랜치 생성 → 변경·검증 → PR 생성까지 담당(`main` 직접 push, 임의 머지·배포, 시크릿 노출 금지).
