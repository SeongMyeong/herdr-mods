<h1 align="center">
  <img src="docs/images/herdr-banner.svg" width="100%" alt="Herdr Agent Browser">
</h1>

<p align="center">
  <strong>캐릭터에 마우스를 올려 진행 상황을 보고, 클릭해서 터미널로 이동하세요.<br>
  닫아 둔 대화도 캐릭터 이름으로 찾아 이어갈 수 있습니다.</strong>
</p>
<p align="center">
  <a href="https://github.com/SeongMyeong/herdr_customize_for_me/archive/refs/heads/main.zip"><strong>📦 최신 소스 ZIP</strong></a>
  &nbsp; · &nbsp; <a href="#install">빠른 설치</a>
  &nbsp; · &nbsp; <a href="#preview">작업 미리보기</a>
  &nbsp; · &nbsp; <a href="#history">세션 기록</a>
  &nbsp; · &nbsp; <a href="#characters">캐릭터 만들기</a>
  &nbsp; · &nbsp; <a href="#xp">토큰과 레벨</a>
  &nbsp; · &nbsp; <a href="#sessions">세션 연결</a>
  &nbsp; · &nbsp; <a href="#adapters">어댑터</a>
</p>

![왼쪽은 Agents 목록, 가운데는 작업 중인 루나와 답변을 기다리는 미루의 미리보기, 오른쪽은 이동·재개·새 Space를 선택하는 세션 기록 창](docs/images/herdr-preview-history.png)

**루나**는 쿠폰 적용 후 결제 금액을 확인하고, **미루**는 기본 버튼에 어떤 색을 쓸지 묻고 있습니다. 미루를 누르면 `design-kit`의 해당 터미널로 이동합니다. 오른쪽 **세션 기록**에서 노바의 **재개**를 누르면 릴리스 노트 작성을 이어갈 수 있습니다.

<sub>Herdr에서 예시 데이터로 촬영한 화면입니다. 비교하기 쉽도록 두 캐릭터의 미리보기와 세션 기록 창을 나란히 배치했습니다.</sub>

| 화면에 보이는 숫자 | 의미 |
| --- | --- |
| 🟡 **작업 중 2** | 루나와 모카가 일하고 있습니다. 일반 셸과 대기 중인 AI는 제외합니다. |
| 🔴 **요청중 1** | 미루가 답변이나 승인을 기다립니다. |
| 🟣 **서브 2** | 루나가 맡긴 내부 작업 두 개입니다. 상위 에이전트 수와 별도로 셉니다. |

**Spaces**는 프로젝트별 한 줄로 시작합니다. <kbd>☆</kbd>로 자주 쓰는 Space를 고정하고 **트리**로 터미널과 하위 작업을 펼치세요. **간단히**를 누르면 한 줄 목록으로 돌아갑니다.

**Agents**는 Space를 접어도 계속 갱신됩니다. 작업 중인 캐릭터가 맨 앞에 오고, 응답 요청과 오류, 서브에이전트가 작업 중인 캐릭터가 뒤따릅니다. **활동만**을 누르면 이 항목들만 남습니다.

**전체**에서는 모든 Space의 **완료·대기** 카드를 모아 가장 최근에 작업을 마친 캐릭터부터 보여줍니다. 완료 카드를 열어 대기로 바뀌어도 순서는 유지됩니다. 아직 작업을 마친 적이 없거나 완료 시각을 알 수 없는 카드는 이 목록의 끝에 표시됩니다.

<a id="install"></a>
## 🚀 빠른 설치

**macOS 또는 Linux**에서 Herdr 데스크톱, `hc`, Python 3.9 이상이 필요합니다. Herdr를 한 번 열어 기본 레이아웃을 만든 뒤 [소스 ZIP](https://github.com/SeongMyeong/herdr_customize_for_me/archive/refs/heads/main.zip)을 풀거나 저장소를 체크아웃하세요.

- **macOS**에서는 Finder에서 **Herdr에 적용.command**를 더블클릭하세요. 설치와 모드 검사, 레이아웃 전환까지 진행합니다.
- **터미널**에서는 `install.py`가 있는 폴더에서 다음 명령을 실행하세요.

```sh
app_profile="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
python3 install.py
herdr-app check "$app_profile/mods/agent-browser"
herdr-app do layout.switch --name agent-browser
```

> [!IMPORTANT]
> 기본 설치는 Codex의 `hooks.json`에 세션 시작을 감지하는 `SessionStart` 훅을 추가합니다. Codex에서 `/hooks`로 명령을 검토하고 신뢰하세요. 이미 열려 있는 대화는 [모든 로컬 Space에서 자동으로 찾습니다](#sessions).

<details>
<summary><strong>수동 설치 옵션 · 업데이트 · 원래 레이아웃으로 돌아가기</strong></summary>

- 자동 연결 훅을 추가하지 않으려면 첫 설치 명령으로 `python3 install.py --no-codex-hook`을 사용하세요.
- 현재 레이아웃에 Spaces와 Agents 블록이 없다면 `python3 install.py --layout main`으로 기본 레이아웃을 사용하세요.
- 설치기는 개인 레이아웃 `agent-browser`를 별도로 만듭니다. Herdr 레이아웃 선택기에서 원래 레이아웃과 **Agent Browser** 사이를 전환할 수 있습니다.
- 설치 위치는 `HERDR_APP_HOME`, `$XDG_CONFIG_HOME/herdr-app`, `~/.config/herdr-app` 순으로 결정합니다. 모드는 `mods/agent-browser/`, 레이아웃은 `layouts/agent-browser.json`에 설치됩니다. 다른 프로필은 `--app-home`과 `--codex-home`으로 지정하세요.
- Herdr를 업데이트한 뒤 기본 화면이 보이면 **Agent Browser**를 다시 선택하세요. 모드 자체를 업데이트하려면 새 배포본에서 설치기를 다시 실행하세요. 같은 Herdr 프로필을 사용하면 즐겨찾기와 저장한 캐릭터를 이어서 쓸 수 있습니다.

[Herdr 레이아웃 및 모드 문서](https://github.com/herdrdev/herdr-app/blob/master/docs/mods.md#layouts-and-mods)

</details>

<a id="preview"></a>
## 🔎 캐릭터로 작업 미리보기

**Agents**에서 캐릭터에 마우스를 잠시 올리면 작업 폴더와 Git 브랜치, 레벨과 XP가 보입니다. [세션을 연결](#sessions)하면 현재 요청과 최근 활동도 확인할 수 있습니다.

| 캐릭터 상태 | 미리보기에서 확인할 내용 |
| --- | --- |
| 🟡 작업 중 | 현재 요청과 경과 시간, 최근 진행 메시지, 도구 실행 상태를 보여줍니다. |
| 🔴 승인 요청 | 확인할 수 있는 승인 사유나 도구 이름을 표시합니다. 캐릭터를 눌러 원래 터미널에서 승인하세요. |
| 🔴 답변 요청 | 에이전트가 기다리는 질문을 보여줍니다. 요청 종류를 구분할 수 없으면 **요청중**으로 표시합니다. |
| 🟢 완료 | 마지막 공개 답변에서 코드 블록을 제외하고 최대 220자를 보여줍니다. 별도로 AI를 호출하지 않습니다. |

Codex의 명령 실행 승인 사유는 연결된 터미널의 승인 창에 표시될 때만 읽습니다. CLI나 세션 연결 상태에 따라 일부 정보가 비어 있을 수 있습니다. 미리보기와 검색 결과는 캐릭터 저장소에 복사하지 않습니다.

<a id="history"></a>
## 🕘 지난 세션 찾기와 재개

1. **Agents → 기록**을 열고 사용할 AI를 선택하세요. 최근 기록부터 한 번에 최대 50건을 불러옵니다.
2. `노바`, `릴리스 노트`, `feature/checkout`처럼 기억나는 단어를 입력하세요. 제목, 첫 요청의 앞부분, 폴더, 브랜치, 캐릭터 이름, Space 이름, 세션 ID에서 일치하는 항목이 바로 보입니다.
3. 더 오래된 대화는 <kbd>Enter</kbd> 또는 **이전 기록 검색**으로 찾으세요. 다음 일치 항목이 있는 페이지까지 검색합니다. **검색 중지**를 누르면 현재 페이지까지만 읽습니다.

| 기록 창에 보이는 버튼 | 누르면 열리는 곳 |
| --- | --- |
| **이동** | 같은 세션이 이미 연결된 터미널로 이동합니다. |
| **재개** | 작업 폴더가 일치하는 로컬 Space의 새 탭에서 대화를 이어갑니다. |
| **새 Space** | 일치하는 Space가 없으면 원래 작업 폴더에 새 Space를 만들어 대화를 이어갑니다. |

세션을 다시 연결하면 저장한 캐릭터와 [누적 XP](#xp)가 이어집니다. 기록의 제목에 마우스를 올리면 전체 폴더 경로와 세션 ID를 확인할 수 있습니다.

> [!NOTE]
> **Codex**는 현재 계정의 로컬 대화 중 보관함에 넣은 대화를 제외하고 표시합니다. **Claude Code**는 이 모드의 플러그인이 기록한 로컬 대화를 표시합니다. 원래 폴더가 없거나 다른 곳에서 실행 중으로 확인된 세션에는 재개 버튼이 표시되지 않습니다.

<a id="characters"></a>
## 🎨 나만의 캐릭터 만들기

![Herdr 사이드바에 작업 중인 루나와 모카, 응답을 기다리는 미루가 보이고 오른쪽에 루나의 레벨과 초상화 편집창이 열려 있는 예시](docs/images/herdr-agent-party.png)

1. **AI 관리 → ＋ 캐릭터**에서 이름과 초상화를 선택하고 **저장**하세요. 이미 실행 중인 에이전트는 아래쪽 **Agents**에서 캐릭터 오른쪽 <kbd>⋯</kbd>를 누르면 됩니다.
2. 원하는 Space 옆 <kbd>＋</kbd>를 누르고 저장한 캐릭터를 선택하세요. 그 Space의 새 탭에서 실행되며, 다른 프로젝트로 옮겨도 이름과 레벨이 이어집니다.
3. 별도로 키우고 싶다면 **새 캐릭터로 실행** 아래에서 AI 이름을 선택하세요. 기존 대화를 재개할 때는 해당 세션에 저장한 캐릭터가 우선합니다.

![AI 관리에서 캐릭터를 만들고 Codex 로컬 토큰 집계를 설정하는 화면과, 다른 Space에서 저장한 캐릭터를 불러오는 화면](docs/images/herdr-character-launch.png)

기본 초상화는 **여우, 부엉이, 고양이, 새싹, 토끼, 로봇** 여섯 가지입니다. **내 이미지 선택**으로 PNG나 JPEG를 불러올 수도 있습니다. 파일은 최대 5 MB, 가로와 세로는 각각 4,096픽셀까지 지원합니다. 선택한 이미지는 Herdr 앱 홈의 `data/agent-browser/portraits/`에 복사됩니다.

같은 캐릭터를 여러 탭에서 사용하면 이름과 이미지 변경이 모든 탭에 반영됩니다. 저장한 캐릭터를 불러오는 기능은 로컬 Space에서 지원합니다.

<a id="xp"></a>
## ✨ 토큰과 레벨

**1,000토큰마다 1 XP**를 받습니다. 캐릭터의 <kbd>⋯</kbd>에서 누적 토큰, 다음 레벨까지 남은 XP, 함께한 일수를 확인하세요.

| | Lv.1 | Lv.2 | Lv.3 | Lv.4 | Lv.5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 누적 XP | 0 | 100 | 400 | 900 | 1,600 |
| 누적 토큰 | 0 | 10만 | 40만 | 90만 | 160만 |

첫 화면의 루나는 **125만 토큰**으로 **1,250 XP**를 모았습니다. Lv.4와 Lv.5 사이의 절반에 도달했고, **350 XP**를 더 모으면 Lv.5가 됩니다.

여러 세션에서 같은 캐릭터를 쓰면 세션마다 확인한 최대 누적값을 한 번씩만 더합니다. 대화를 다시 열어도 이전 사용량이 중복 적립되지 않습니다. **함께한 일수**는 확인한 세션 시작일이나 처음 관측한 시점부터 계산합니다. 저장한 캐릭터는 오래 함께한 순서로 표시합니다.

> [!TIP]
> **Codex에서 XP가 오르지 않나요?** 먼저 [세션 연결](#sessions)을 확인하세요. 연결 후에도 사용량이 비어 있으면 **AI 관리 → Codex 로컬 토큰 집계**에서 **꺼짐**을 눌러 켜세요. 기본값은 꺼짐입니다. 이 옵션을 켜면 공식 조회값이 없을 때만 연결된 세션의 로컬 기록에서 ID와 최근 토큰 누계를 읽습니다.

Claude Code는 부모 세션의 응답별 토큰을 중복 없이 합산합니다. 사용량을 확인할 수 없는 동안에는 기존 XP가 유지됩니다.

<a id="sessions"></a>
## 🌳 세션 연결과 하위 작업

Herdr 창이 보이면 Agent Browser가 **접힌 Space를 포함한 모든 로컬 Space**에서 Codex 터미널을 확인합니다. 새 터미널을 발견했을 때와 약 20초마다 공유 데몬에 열린 대화의 제목과 실제 작업 폴더를 대조합니다. 두 정보가 한 터미널과 한 대화에만 일치하면 자동으로 연결하며, 터미널에 명령을 입력하지 않습니다.

연결되면 해당 세션의 누적 토큰부터 반영합니다. 작업 중에는 약 30초, 대기 중에는 약 2분마다 사용량을 다시 확인합니다. 여러 Space가 열려 있으면 순서대로 조회하므로 조금 더 걸릴 수 있습니다.

> [!TIP]
> 대화 제목이 없거나 같은 폴더에 같은 제목의 대화가 여러 개 있으면 아래 방법으로 직접 연결하세요. 수동으로 지정한 세션은 자동 검색에서 변경하지 않습니다. 터미널에서 대화를 바꾼 뒤 예전 대화가 보이면 **⋯**에서 연결을 갱신하세요.

**트리**를 열면 같은 Space에서 실행한 AI마다 별도의 터미널과 하위 작업이 보입니다. 아래 예시에서 루나는 레이아웃 점검과 접근성 테스트를 동시에 진행합니다. 모카의 기존 Codex 대화를 연결하려면 **테스트 실행** 행의 **연결**을 누릅니다.

![상세 트리에서 루나의 내부 작업 두 개와 모카의 연결 버튼을 확인하고, 세션 연결 창에 Codex 세션 ID를 입력하는 예시](docs/images/herdr-session-tree.png)

1. 연결할 **부모 터미널**의 Codex 입력창에서 `/status`를 실행합니다.
2. **Session** 항목이나 탭에서 하이픈을 포함한 ID 전체를 복사합니다.
3. Herdr에서 해당 **터미널 행 → 연결 → Codex**를 선택하고 **세션 ID**에 붙여 넣은 뒤 **연결**을 누릅니다. 이미 연결된 터미널은 행 오른쪽 <kbd>⋯</kbd>에서 바꿀 수 있습니다.

| 누르는 곳 | 동작 |
| --- | --- |
| Spaces 제목 옆 <kbd>＋</kbd> | 새 Space를 만듭니다. |
| 개별 Space 옆 <kbd>＋</kbd> | 해당 Space에서 AI나 저장한 캐릭터를 실행합니다. |
| 터미널 이름 | 해당 터미널로 이동합니다. 독립 화면이 없는 자식 터미널은 미리보기로 열립니다. |
| 내부 서브에이전트 이름 | 해당 작업의 최근 공개 메시지와 도구 활동을 표시합니다. |
| 터미널 행의 **프로세스** | 로컬 에이전트가 실행한 작업과 PID를 보여줍니다. |

<details>
<summary><strong>프로세스 종료와 상태 갱신 방식</strong></summary>

프로세스 창 상단에 실행 머신이 표시됩니다. **종료**는 `SIGTERM`, **강제 종료**는 `SIGKILL`을 사용합니다. 확인을 누르면 선택한 PID와 소유 관계를 다시 검사합니다. 부모와 분리된 작업도 사이드바에서 시작한 에이전트의 실행 식별자가 남아 있으면 표시할 수 있습니다. 원격 머신이나 별도 데몬에 맡긴 작업은 조회할 수 없습니다.

Herdr 창이 보일 때 연결된 로컬 세션과 열린 상세 화면을 약 4초마다 최대 3개씩 순환 조회합니다. 토큰은 첫 조회와 상태 전환 시점에 요청하며, 작업 중에는 약 30초, 그 외에는 약 2분 간격으로 다시 요청합니다. 마지막 공개 답변에서 한국어와 영어 질문을 추정하므로 일부 응답 요청은 누락될 수 있습니다.

</details>

<a id="adapters"></a>
## 🔌 AI와 어댑터

Codex는 기본으로 등록됩니다. 다른 AI는 **AI 관리 → ＋ AI 추가**에서 표시 이름, 실행 명령, 어댑터를 저장하세요. 명령은 `codex --model "모델명"`처럼 따옴표가 있는 문자열이나 JSON 문자열 배열로 입력할 수 있습니다. 셸 확장이 필요하면 별도 실행 스크립트를 등록하세요.

| 어댑터 | 연결 방법과 지원 범위 |
| --- | --- |
| **Codex** | 같은 CLI와 `CODEX_HOME`을 사용하세요. 실험적 App Server를 통해 연결된 부모 스레드의 자손을 조회합니다. 공유 데몬이 없으면 마지막 턴 기록을 사용하므로 비정상 종료 직후에는 상태가 늦게 반영될 수 있습니다. |
| **Claude Code** | 명령에 `claude`를 입력하고 Claude Code 어댑터를 선택하세요. 사이드바에서 시작한 세션만 전용 플러그인을 사용합니다. 기존 설정과 인수는 유지하며 세션 이벤트는 Herdr 앱 홈의 `data/agent-browser/claude/`에 저장합니다. |
| **터미널만** | 등록한 CLI와 `hc run`으로 시작한 자식 터미널을 표시합니다. |
| **외부 어댑터** | 직접 만든 로컬 실행 파일에서 작업 관계, 상태, 활동 기록과 선택적 XP 데이터를 받습니다. |

원격 Space에서는 Herdr가 제공하는 터미널과 부모·자식 관계를 표시합니다. 내부 스레드 조회와 세션 훅은 로컬 머신에서 동작합니다.

<details>
<summary><strong>외부 어댑터의 JSON 요청과 응답 예시</strong></summary>

실행 권한이 있는 파일의 절대 경로를 등록하고 터미널의 **연결**에서 세션을 지정하세요. 외부 어댑터는 로그인한 사용자의 권한으로 실행됩니다. 호출마다 표준 입력에서 JSON 한 개를 읽습니다.

```json
{"version":1,"session":"root-session","detail":null}
```

표준 출력으로 JSON 한 개를 반환합니다.

```json
{
  "nodes": [
    {"id":"worker-1","parent":"root-session","title":"테스트 실패 원인 조사","status":"working"},
    {"id":"worker-2","parent":"worker-1","title":"회귀 테스트 확인","status":"done"}
  ],
  "detail": [],
  "rootStatus": "blocked",
  "preview": {
    "task": "테스트 실패 원인 조사",
    "branch": "feature/checkout",
    "activity": "회귀 테스트 완료",
    "wait": "input",
    "reason": "수정 사항을 어느 브랜치에 반영할까요?"
  },
  "totalTokens": 1250000
}
```

- 자식 행을 누르면 요청의 `detail`에 그 자식 ID가 들어갑니다. 해당 세션의 자손인지 확인한 뒤 응답의 `detail`에 사람이 읽을 활동 기록을 문자열 배열로 담으세요.
- 노드의 `task` 문자열은 사이드바 두 번째 줄에 표시됩니다. 상태는 `working`, `blocked`, `idle`, `done`, `error`, `unknown`을 지원합니다.
- 부모가 사용자 응답을 기다리는 동안에만 최상위에 `"rootStatus": "blocked"`를 넣으세요. 조회 실패 시 0이 아닌 종료 코드를 반환하세요.
- 선택 필드 `totalTokens`에는 세션의 누적 토큰 수를 정수로, `startedAt`에는 세션 시작 시각을 Unix 밀리초로 보냅니다. 모르는 값은 생략하세요.
- 캐릭터 카드에는 선택 객체 `preview`를 사용합니다. `task`는 현재 요청, `update`는 진행 메시지, `activity`는 최근 도구 활동, `result`는 완료 결과입니다. `branch`와 현재 작업 시작 시각 `turnAt`(Unix 밀리초)도 지원합니다. 응답을 기다릴 때는 `wait`에 `approval` 또는 `input`을 넣고 `reason`에 표시할 질문이나 사유를 보내세요. 공개 가능한 내용만 보내세요.

</details>

<details>
<summary><strong>개발 · 테스트 · 배포</strong></summary>

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.mjs
python3 scripts/package.py
```

설치 파일은 `dist/herdr-agent-browser.zip`에 생성됩니다. [GitHub Actions](https://github.com/SeongMyeong/herdr_customize_for_me/actions/workflows/release.yml)는 push와 pull request에서 테스트와 패키징을 실행합니다. `v0.1.0` 형식의 버전 태그를 올리면 검증한 ZIP을 [GitHub Releases](https://github.com/SeongMyeong/herdr_customize_for_me/releases)에 첨부합니다.

</details>
