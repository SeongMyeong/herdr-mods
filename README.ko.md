# Herdr Mods

[English](README.md) · **한국어** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

**Herdr의 여러 Space에서 실행 중인 Codex CLI와 Claude Code 세션을 한눈에 확인하세요.** 답변을 기다리는 AI 코딩 에이전트를 클릭하면 해당 터미널로 이동합니다. [캐릭터별 토큰 사용량](#xp)을 확인하고, Git 브랜치로 [지난 세션을 재개](#history)하거나 미리보기에서 [생성된 파일의 위치](#file-location)를 찾을 수 있습니다.

[📦 소스 ZIP 다운로드](https://github.com/SeongMyeong/herdr-mods/archive/refs/heads/main.zip) · [설치 방법](#install) · [Agent Browser](#browser) · [File Path](#file-location) · [문제 해결](#troubleshooting)

![왼쪽은 Agents 목록, 가운데는 작업 중인 루나와 답변을 기다리는 미루의 미리보기, 오른쪽은 이동·재개·새 Space를 선택하는 세션 기록 창](docs/images/herdr-preview-history.png)

**루나**는 쿠폰 적용 후 결제 금액을 확인하고, **미루**는 기본 버튼에 어떤 색을 쓸지 묻고 있습니다. 미루를 누르면 `design-kit`의 해당 터미널로 이동합니다. 오른쪽 **세션 기록**에서 노바의 **재개**를 누르면 릴리스 노트 작성을 이어갈 수 있습니다.

<sub>Herdr에서 예시 데이터로 촬영한 화면입니다. 비교하기 쉽도록 두 캐릭터의 미리보기와 세션 기록 창을 나란히 배치했습니다.</sub>

[Herdr](https://github.com/herdrdev/herdr-app)에서 쓸 수 있는 네 가지 모드와 Agent Browser 애드온 두 가지입니다. 필요한 기능만 골라 설치하고 나중에 같은 설치기로 [다른 기능을 추가](#update)할 수 있습니다.

| 입력 | 설치할 기능 | 달라지는 부분 |
|:---:|---|---|
| **1** | [Agent Browser](#browser) | 에이전트와 서브에이전트의 작업 상태, 캐릭터별 토큰 사용량, 세션 기록을 보여줍니다. |
| **2** | [File Path](#file-location) | 열린 파일의 경로를 확인하고 Files나 Finder, 파일 탐색기에서 찾을 수 있습니다. |
| **3** | [Run Configurations](#run-configs) | 서버 실행 구성을 저장하고 JDK와 Node 버전, 프로필을 지정해 실행하거나 디버그합니다. |
| **4** | [DB Browser](#db-browser) | MySQL, MariaDB, PostgreSQL, Oracle, SQLite에 접속해 테이블을 보고 고치고 SQL을 실행합니다. |
| **5** | [Agent Ports](#agent-ports) | Agent Browser 애드온 · 에이전트 셸이 연 포트를 표시하고 브라우저로 바로 엽니다. |
| **6** | [Agent Conflicts](#agent-conflicts) | Agent Browser 애드온 · 여러 에이전트가 같은 파일을 고치면 경고합니다. |
| **7** | [Top Navigator](#top-nav) | 상단 탭 바 버튼 · Run/DB/Git 패널, 답을 기다리는 에이전트, 터미널에서 실행 중인 서버 |
| **8** | [Token Dashboard](#token-dashboard) | 프로젝트별 Claude Code · Codex 토큰 사용량과 계정별 잔여량 |
| **0** | **전체 설치** | 현재 배포본에 들어 있는 모든 기능을 설치합니다. |

<a id="install"></a>
## 🚀 macOS, Linux, Windows에서 선택 설치하기

**macOS, Linux 또는 Windows**에서 Herdr 데스크톱과 Python 3.9 이상이 필요합니다. Agent Browser를 사용하려면 `hc`도 준비하세요.

1. Herdr를 한 번 실행해 기본 레이아웃을 만들고 창을 열어 둡니다.
2. 위의 ZIP을 내려받아 압축을 풉니다.
3. **macOS**에서는 **Herdr에 적용.command**를, **Windows**에서는 **install-windows.cmd**를 더블클릭합니다. **터미널**에서는 압축을 푼 폴더에서 아래 명령을 실행합니다.
4. 설치할 번호를 입력하고 Enter를 누릅니다. 설치기가 선택한 모드를 검사한 뒤 레이아웃을 전환합니다.

```sh
python3 install.py --menu --activate   # macOS · Linux
py install.py --menu --activate        # Windows
```

```text
Herdr Mods · 선택 설치

  1  Agent Browser (agent-browser)
     에이전트 사이드바 · 캐릭터 · 토큰 집계
  2  File Path (file-path)
     파일 위치 · 경로 복사 · Files 및 Finder 연동
  0  전체 설치     Q  취소
```

**여러 기능**은 `1,2`처럼 쉼표로 구분하세요. `0`, `전체`, `all`은 모두 전체 설치입니다. 기능이 더 추가되면 `1,2`로는 두 기능만, `0`으로는 새 기능까지 설치합니다.

> [!TIP]
> 기존 사이드바를 그대로 두고 파일 위치만 확인하고 싶다면 첫 설치에서 **2**를 선택하세요. File Path만 설치할 때는 Codex 설정을 읽거나 변경하지 않습니다.

> [!IMPORTANT]
> **Agent Browser**를 선택하면 기본적으로 Codex의 `hooks.json`에 `SessionStart` 훅을 추가합니다. Codex에서 `/hooks`로 명령을 검토하고 신뢰하세요. 이미 열려 있는 대화는 [모든 로컬 Space에서 자동으로 찾습니다](#sessions). 훅을 추가하지 않으려면 실행 명령에 `--no-codex-hook`을 붙이세요.

<details>
<summary><strong>Windows 준비 사항과 차이점</strong></summary>

- [python.org](https://www.python.org/downloads/) 설치 프로그램에서 **Add python.exe to PATH**를 선택해 설치하세요. Agent Browser는 백그라운드에서 `python` 명령을 실행하므로 `py` 런처만으로는 동작하지 않습니다.
- 설치기는 `%LOCALAPPDATA%\Programs\herdr-app`에서 Herdr를 찾고, 열린 창이 없으면 직접 실행합니다. PowerShell에서 다른 프로필을 쓰려면 `$env:HERDR_APP_HOME`을 지정하세요.
- Claude Code 세션 훅은 Windows용 Claude Code가 이미 사용하는 Git Bash에서 실행됩니다.
- 프로세스 창의 **종료**와 **강제 종료**는 모두 프로세스를 즉시 끝냅니다. 부모와 분리된 작업은 표시하지 않습니다.
- Herdr가 WSL 안에서 실행하는 터미널은 세션 세부 정보를 지원하지 않습니다.
- Windows 지원은 새로 추가된 기능입니다. 환경에 따라 다르게 동작하면 [이슈로 알려 주세요](https://github.com/SeongMyeong/herdr-mods/issues).

</details>

<a id="update"></a>
### 기능 추가와 업데이트

새 배포본에서 설치기를 다시 실행하면 기존 기능 옆에 `[설치됨]`이 표시됩니다. 선택한 기능만 설치하거나 업데이트하며, 선택하지 않은 기능은 유지합니다. 예를 들어 **1 → 다음 설치에서 2**를 선택하면 두 기능이 같은 레이아웃에서 동작합니다. 새 배포본의 **모든 기능을 추가하고 업데이트**하려면 **0**을 선택하세요.

<details>
<summary><strong>터미널에서 메뉴 없이 설치하거나 설정 확인하기</strong></summary>

```sh
# 설치 가능한 기능과 현재 설치 상태 확인
python3 install.py --list

# 아래 명령 중 하나를 선택
python3 install.py --features 1 --activate
python3 install.py --features 2 --activate
python3 install.py --features all --activate
```

- 번호 대신 `--features agent-browser`, `--features file-path` 또는 `--features agent-browser,file-path`도 사용할 수 있습니다.
- 5~6번 [애드온](#addons)은 Agent Browser가 필요합니다. 처음이라면 `--features agent-browser,agent-ports,agent-conflicts`처럼 함께 고르세요.
- 7번 Top Navigator는 Herdr 기본 탭 바가 있는 레이아웃이면 됩니다. **서버** 버튼은 [Agent Ports](#agent-ports)가 있어야 나타납니다.
- `--activate`를 빼면 파일만 설치하고 마지막에 레이아웃 전환 명령을 표시합니다. 자동화에서는 `--features`로 선택을 명시하세요. 메뉴를 사용할 수 없는 환경에서 선택 옵션을 생략하면 기존 설치 기능을 업데이트하며, 첫 설치는 Agent Browser만 설치합니다.
- 현재 레이아웃이 호환되지 않으면 `--layout main`을 추가해 기본 레이아웃에서 시작하세요. Agent Browser는 같은 영역의 Spaces와 Agents 블록이 필요합니다. File Path는 호환되는 터미널 헤더나 Files 패널이 필요합니다.
- 처음에 Agent Browser를 포함하면 `agent-browser`, File Path만 선택하면 `herdr-custom`이라는 개인 레이아웃이 만들어집니다. 이후 기능을 추가해도 이 이름은 유지됩니다. 원래 화면으로 돌아가려면 Herdr 레이아웃 선택기에서 이전 레이아웃을 고르세요.
- 설치 위치는 `HERDR_APP_HOME`, `$XDG_CONFIG_HOME/herdr-app`, `~/.config/herdr-app` 순으로 결정합니다. 다른 프로필은 `--app-home`과 `--codex-home`으로 지정하세요. 기존 버전의 설치 기록과 캐릭터, 즐겨찾기는 같은 프로필에서 이어집니다.

[Herdr 레이아웃 및 모드 문서](https://github.com/herdrdev/herdr-app/blob/master/docs/mods.md#layouts-and-mods)

</details>

<a id="browser"></a>
## Agent Browser · Herdr에서 AI 에이전트 모니터링하기

<p align="center">
  <img src="docs/images/herdr-banner.svg" width="100%" alt="Herdr Agent Browser">
</p>

<p align="center">
  <strong>캐릭터에 마우스를 올려 진행 상황을 보고, 클릭해서 터미널로 이동하세요.<br>
  닫아 둔 대화도 캐릭터 이름으로 찾아 이어갈 수 있습니다.</strong>
</p>
<p align="center">
  <a href="#install">선택 설치</a>
  &nbsp; · &nbsp; <a href="#preview">작업 미리보기</a>
  &nbsp; · &nbsp; <a href="#file-location">파일 위치</a>
  &nbsp; · &nbsp; <a href="#history">세션 기록</a>
  &nbsp; · &nbsp; <a href="#characters">캐릭터 만들기</a>
  &nbsp; · &nbsp; <a href="#xp">토큰과 레벨</a>
  &nbsp; · &nbsp; <a href="#sessions">세션 연결</a>
  &nbsp; · &nbsp; <a href="#adapters">어댑터</a>
</p>

| 화면에 보이는 숫자 | 의미 |
| --- | --- |
| 🟡 **작업 중 2** | 루나와 모카가 일하고 있습니다. 일반 셸과 대기 중인 AI는 제외합니다. |
| 🔴 **요청중 1** | 미루가 답변이나 승인을 기다립니다. |
| 🟣 **서브 2** | 루나가 맡긴 내부 작업 두 개입니다. 상위 에이전트 수와 별도로 셉니다. |
| 🟡 **셸 1** | 카드와 트리 행에 붙습니다. 에이전트가 직접 띄워서 아직 실행 중인 셸 명령(`npm run dev`, 빌드 등)이 하나 있다는 뜻입니다. Spaces에서는 에이전트 아래에 하나씩 나오고(마우스를 올리면 전체 명령), 누르면 프로필에서 확인하고 종료할 수 있습니다. git과 에이전트 CLI의 보조 프로세스는 빠집니다. |

**Spaces**는 프로젝트별 한 줄로 시작합니다. <kbd>☆</kbd>로 자주 쓰는 Space를 고정하고 **트리**로 터미널과 하위 작업을 펼치세요. **간단히**를 누르면 한 줄 목록으로 돌아갑니다.

**Agents**는 Space를 접어도 계속 갱신됩니다. 작업 중인 캐릭터가 맨 앞에 오고, 응답 요청과 오류, 서브에이전트가 작업 중인 캐릭터가 뒤따릅니다. **활동만**을 누르면 이 항목들만 남습니다.

**전체**에서는 모든 Space의 **완료·대기** 카드를 모아 가장 최근에 작업을 마친 캐릭터부터 보여줍니다. 완료 카드를 열어 대기로 바뀌어도 순서는 유지됩니다. 아직 작업을 마친 적이 없거나 완료 시각을 알 수 없는 카드는 이 목록의 끝에 표시됩니다.

<a id="preview"></a>
### 🔎 진행 상황과 승인 요청 미리보기

**Agents**에서 캐릭터에 마우스를 잠시 올리면 작업 폴더와 Git 브랜치, 레벨과 XP가 보입니다. [세션을 연결](#sessions)하면 현재 요청과 최근 활동도 확인할 수 있습니다.

| 캐릭터 상태 | 미리보기에서 확인할 내용 |
| --- | --- |
| 🟡 작업 중 | 현재 요청과 경과 시간, 최근 진행 메시지, 도구 실행 상태를 보여줍니다. |
| 🔴 승인 요청 | 확인할 수 있는 승인 사유나 도구 이름을 표시합니다. 캐릭터를 눌러 원래 터미널에서 승인하세요. |
| 🔴 답변 요청 | 에이전트가 기다리는 질문을 보여줍니다. 요청 종류를 구분할 수 없으면 **요청중**으로 표시합니다. |
| 🟢 완료 | 마지막 공개 답변에서 코드 블록을 제외하고 최대 220자를 보여줍니다. 별도로 AI를 호출하지 않습니다. |

Codex의 명령 실행 승인 사유는 연결된 터미널의 승인 창에 표시될 때만 읽습니다. CLI나 세션 연결 상태에 따라 일부 정보가 비어 있을 수 있습니다. 미리보기와 검색 결과는 캐릭터 저장소에 복사하지 않습니다.

<a id="history"></a>
### 🕘 Codex와 Claude Code 세션 검색 및 재개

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
> **Codex**는 현재 계정의 로컬 대화 중 보관함에 넣은 대화를 제외하고 표시합니다. **Claude Code**는 `~/.claude/projects`의 로컬 대화를 모두 표시하며, 터미널에서 직접 실행한 대화도 포함합니다. 원래 폴더가 없거나 다른 곳에서 실행 중으로 확인된 세션에는 재개 버튼이 표시되지 않습니다.

### 🔁 재시작 후 자동 재개

Herdr나 컴퓨터를 다시 켜면 마지막에 열려 있던 Codex와 Claude Code 세션을 원래 Space의 새 탭에서 이어갑니다. 세션이 연결된 에이전트만 대상이며, Herdr가 켜져 있는 동안 직접 닫은 에이전트는 다시 열지 않습니다. 한 번에 최대 8개, 7일 이내에 열려 있던 세션만 재개합니다. **AI 관리 → 재시작 후 에이전트 자동 재개**에서 끌 수 있습니다.

<a id="characters"></a>
### 🎨 나만의 캐릭터 만들기

![Herdr 사이드바에 작업 중인 루나와 모카, 응답을 기다리는 미루가 보이고 오른쪽에 루나의 레벨과 초상화 편집창이 열려 있는 예시](docs/images/herdr-agent-party.png)

1. **AI 관리 → ＋ 캐릭터**에서 이름과 초상화를 선택하고 **저장**하세요. 이미 실행 중인 에이전트는 아래쪽 **Agents**에서 캐릭터 오른쪽 <kbd>⋯</kbd>를 누르면 됩니다.
2. 원하는 Space 옆 <kbd>＋</kbd>를 누르고 저장한 캐릭터를 선택하세요. 그 Space의 새 탭에서 실행되며, 다른 프로젝트로 옮겨도 이름과 레벨이 이어집니다.
3. 별도로 키우고 싶다면 **새 캐릭터로 실행** 아래에서 AI 이름을 선택하세요. 기존 대화를 재개할 때는 해당 세션에 저장한 캐릭터가 우선합니다.

![AI 관리에서 캐릭터를 만들고 Codex 로컬 토큰 집계를 설정하는 화면과, 다른 Space에서 저장한 캐릭터를 불러오는 화면](docs/images/herdr-character-launch.png)

기본 초상화는 **여우, 부엉이, 고양이, 새싹, 토끼, 로봇** 여섯 가지입니다. **내 이미지 선택**으로 PNG나 JPEG를 불러올 수도 있습니다. 파일은 최대 5 MB, 가로와 세로는 각각 4,096픽셀까지 지원합니다. 선택한 이미지는 Herdr 앱 홈의 `data/agent-browser/portraits/`에 복사됩니다.

같은 캐릭터를 여러 탭에서 사용하면 이름과 이미지 변경이 모든 탭에 반영됩니다. 저장한 캐릭터를 불러오는 기능은 로컬 Space에서 지원합니다.

<a id="xp"></a>
### ✨ 토큰 사용량과 캐릭터 레벨

**1,000토큰마다 1 XP**를 받습니다. 캐릭터의 <kbd>⋯</kbd>에서 누적 토큰, 다음 레벨까지 남은 XP, 함께한 일수를 확인하세요.

| | Lv.1 | Lv.2 | Lv.3 | Lv.4 | Lv.5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 누적 XP | 0 | 100 | 400 | 900 | 1,600 |
| 누적 토큰 | 0 | 10만 | 40만 | 90만 | 160만 |

첫 화면의 루나는 **125만 토큰**으로 **1,250 XP**를 모았습니다. Lv.4와 Lv.5 사이의 절반에 도달했고, **350 XP**를 더 모으면 Lv.5가 됩니다.

여러 세션에서 같은 캐릭터를 쓰면 세션마다 확인한 최대 누적값을 한 번씩만 더합니다. 대화를 다시 열어도 이전 사용량이 중복 적립되지 않습니다. **함께한 일수**는 확인한 세션 시작일과 처음 관측한 시점 중 더 이른 날부터 계산합니다. 저장한 캐릭터는 오래 함께한 순서로 표시합니다.

Claude Code는 부모 세션의 응답별 토큰을 중복 없이 합산합니다. 사용량을 확인할 수 없는 동안에는 기존 XP가 유지됩니다.

<a id="sessions"></a>
<a id="weapons"></a>
### ⚔️ 모델을 무기로 확인하기

카드와 Space 목록, 미리보기에 에이전트가 지금 쓰는 모델이 무기로 표시됩니다. 좋은 모델일수록 등급이 높은 무기를 들고, 추론 강도는 강화 수치로 붙습니다. 예를 들어 `Opus 5.5 +2`는 추론 강도 보통의 Opus 5.5입니다. 마우스를 올리면 정확한 모델 ID를 볼 수 있습니다.

| 무기 | 등급 | 모델 |
| --- | --- | --- |
| 별빛 성검 | 전설 | Claude Fable, Mythos · GPT Astra |
| 룬 전투도끼 | 영웅 | Claude Opus · GPT Sol, Pro |
| 기사의 장검 | 희귀 | Claude Sonnet · GPT Terra와 그 밖의 GPT |
| 강철 단검 | 고급 | Claude Haiku · GPT Luna, Mini |
| 나무 몽둥이 | 일반 | 그 밖의 모델 |

강화 수치는 low `+1`, medium `+2`, high `+3`, xhigh `+4`, max `+5`입니다. 모델은 세션 기록에서 읽기 때문에 에이전트가 처음 답한 뒤에 나타나고, `/model`로 바꾸면 따라 바뀝니다.

### 🌳 Codex 세션 연결과 서브에이전트 확인

Herdr 창이 보이면 Agent Browser가 **접힌 Space를 포함한 모든 로컬 Space**에서 Codex 터미널을 확인합니다. 새 터미널을 발견했을 때와 약 20초마다 공유 데몬에 열린 대화의 제목과 실제 작업 폴더를 대조합니다. 두 정보가 한 터미널과 한 대화에만 일치하면 자동으로 연결하며, 터미널에 명령을 입력하지 않습니다.

연결되면 해당 세션의 누적 토큰부터 반영합니다. 작업 중에는 약 30초, 대기 중에는 약 2분마다 사용량을 다시 확인합니다. 여러 Space가 열려 있으면 순서대로 조회하므로 조금 더 걸릴 수 있습니다.

> [!TIP]
> 대화 제목이 없거나 같은 폴더에 같은 제목의 대화가 여러 개 있으면 아래 방법으로 직접 연결하세요. 수동으로 지정한 세션은 자동 검색에서 변경하지 않습니다. 터미널에서 대화를 바꾼 뒤 예전 대화가 보이면 <kbd>⋯</kbd>에서 연결을 갱신하세요.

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
| 터미널 행의 **정보**, 카드의 캐릭터 그림 | 에이전트 프로필을 엽니다. 레벨과 무기(모델), 지금 실행 중인 셸과 PID·실행 시간(여기서 종료 가능), 최근 실행한 셸 명령과 성공 여부를 보여줍니다. **작업한 파일**에는 에이전트가 만들거나 고친 파일이 최근 순으로 나오며, 파일 이름이나 **열기**를 누르면 그 탭의 Herdr 편집기에서 열리고, **복사**, **Finder**/**탐색기**, **폴더 열기**(파일이 있는 폴더를 Finder나 탐색기로 열기)로 바로 찾을 수 있습니다. |

<details>
<summary><strong>프로세스 종료와 상태 갱신 방식</strong></summary>

프로세스 창 상단에 실행 머신이 표시됩니다. macOS와 Linux에서 **종료**는 `SIGTERM`, **강제 종료**는 `SIGKILL`을 사용합니다. 확인을 누르면 선택한 PID와 소유 관계를 다시 검사합니다. 부모와 분리된 작업도 사이드바에서 시작한 에이전트의 실행 식별자가 남아 있으면 표시할 수 있습니다. 원격 머신이나 별도 데몬에 맡긴 작업은 조회할 수 없습니다.

Herdr 창이 보일 때 연결된 로컬 세션과 열린 상세 화면을 약 4초마다 최대 3개씩 순환 조회합니다. 토큰은 첫 조회와 상태 전환 시점에 요청하며, 작업 중에는 약 30초, 그 외에는 약 2분 간격으로 다시 요청합니다. 마지막 공개 답변에서 한국어와 영어 질문을 추정하므로 일부 응답 요청은 누락될 수 있습니다.

</details>

<a id="file-location"></a>
## File Path · Codex와 Claude Code가 만든 파일의 경로 확인하기

**Codex 미리보기**에서 파일을 열었다면 터미널 상단 **Codex** 옆의 **파일 위치 P**를 누르세요. 미리보기에서 키보드 `p`를 눌러도 됩니다. 오른쪽에 **File path**와 전체 경로가 뜨고, 터미널 상단에 **Files · 복사**와 함께 macOS에서는 **Finder**, Windows에서는 **탐색기**가 표시됩니다. `c`는 경로 복사, `p`를 한 번 더 누르면 파일 내용으로 돌아갑니다.

**Claude Code**에는 미리보기 화면이 없으므로 에이전트가 만들거나 고친 파일을 따로 보여줍니다. Agent Browser가 함께 설치되어 있으면 Claude 터미널 상단과 Files 패널 제목 옆에 **작업 파일 N**이 표시됩니다. 누르면 터미널 위가 아닌 별도의 **작업 파일 브라우저** 창이 열립니다. 왼쪽에서 에이전트(Claude Code·Codex)를 고르고, 가운데에서 파일을 고르면 오른쪽에 내용 미리보기와 **편집기에서 열기**, **경로 복사**, **Finder에서 보기**/**탐색기에서 보기**, **폴더 열기**가 나옵니다. 창은 끌어서 옮길 수 있고, 닫기 전까지 터미널 옆에 떠 있습니다. 에이전트 프로필의 **브라우저로 보기**로도 열 수 있습니다.

Codex 연동은 현재 터미널에 보이는 경로를 사용합니다. **File path** 화면을 닫으면 연동도 끝납니다. **Herdr 편집기**로 연 파일은 편집기가 알려 주는 경로가 바로 표시됩니다. 긴 경로는 상단에 마우스를 올려 확인하세요.

- **Files**를 누르면 현재 파일이 있는 폴더가 열리고 파일이 맨 위에 강조됩니다. Files 패널을 먼저 열었다면 **파일 위치 P**를 눌러 이동하세요.
- **복사**는 파일 이름을 포함한 전체 경로를 복사합니다. 로컬 파일을 열었다면 macOS에서는 **Finder**, Windows에서는 **탐색기**를 눌러 해당 파일을 선택할 수도 있습니다.
- Files 패널의 **작업 폴더**를 누르면 기존 폴더로 돌아갑니다. **파일 위치**를 누르면 다시 열린 파일을 따라갑니다.

설치기는 호환되는 기본 패널을 복제해 `agent-browser-pane` 또는 `agent-browser-sheet-pane`, `agent-browser-files`를 만듭니다. 원본 패널은 그대로 유지됩니다. Herdr 업데이트로 구조가 달라져 복제할 수 없는 패널은 기존 동작을 유지합니다.

<a id="run-configs"></a>
## Run Configurations · 서버 실행 구성 저장하고 실행하기

명령 팔레트에서 **실행 구성 열기**를 고르면 창이 열립니다. 사이드 패널이 있는 레이아웃에서는 패널 탭으로도 들어가며, 창의 **패널에 고정**을 누르면 그 탭으로 옮겨 갑니다.

| 할 일 | 방법 |
| --- | --- |
| 구성 만들기 | **+ 추가**를 누르고 종류를 고릅니다. 셸 명령, Gradle, Maven, Java(JAR 또는 메인 클래스), Node 스크립트, npm 스크립트, 여러 구성을 한 번에 띄우는 묶음이 있습니다. |
| 프로젝트에서 가져오기 | 포커스된 터미널이 작업 중인 프로젝트(`.idea`나 `.git`이 있는 루트까지)를 바뀔 때마다 자동으로 읽습니다. IntelliJ 실행 구성(`.idea/workspace.xml`, `.idea/runConfigurations`, `.run`의 Spring Boot·Gradle·npm)을 먼저 보여 줍니다. Spring Boot 구성은 그 모듈의 `bootRun`(Maven은 `spring-boot:run`)으로 옮기고, 메인 클래스, 프로필, VM 옵션(`JAVA_TOOL_OPTIONS`), 환경 변수, JDK를 함께 가져옵니다. 그 아래에는 `package.json` 스크립트와 빌드 파일의 Spring Boot·Quarkus 작업이 접혀 있습니다. ▶는 저장하고 바로 실행, **추가**는 저장만 하며, 둘 다 프로젝트가 요구하는 설치 버전(IntelliJ 프로젝트 SDK, `.java-version`, `.nvmrc` 등)을 지정합니다. **다시 찾기**로 다시 읽습니다. |
| 런타임 버전 고르기 | JDK는 `JAVA_HOME`, SDKMAN, IntelliJ(`~/.jdks`), asdf, mise, Homebrew와 시스템 설치 위치에서, Node는 nvm, Volta, fnm, asdf, mise에서 찾은 목록 중에 고릅니다. 고르지 않으면 셸의 기본 버전을 씁니다. |
| 프로필과 환경 변수 | 프로필은 Java 계열에서 `SPRING_PROFILES_ACTIVE`, Node 계열에서 `NODE_ENV`가 됩니다. 환경 변수는 `KEY=값`을 한 줄에 하나씩 적거나 `.env` 파일을 지정합니다. 둘이 겹치면 직접 적은 값을 씁니다. |
| 실행과 디버그 | ▶는 실행, 🐞는 디버그입니다. 디버그는 JVM을 5005 포트에서 붙을 수 있게 열고 Node에는 `--inspect`를 붙입니다. 셸 구성은 따로 적어 둔 디버그 명령을 씁니다. |

실행한 프로세스는 Herdr 터미널로 뜨므로 창을 닫아도 계속 돌고, Spaces 목록에서 실행한 Space의 선택된 터미널 아래에 나타납니다. 아래쪽에서 선택한 구성의 최근 출력을 볼 수 있습니다. 구성은 Herdr 앱 홈의 `run-configs.json`에 저장하고, 작업 폴더가 지금 프로젝트 밖에 있는 구성은 **다른 프로젝트** 아래에 접어 둡니다. 이전에 `name`, `cwd`, `command`만 적어 둔 항목은 셸 구성으로 그대로 읽습니다. Python 3이 필요합니다.

<a id="db-browser"></a>
## DB Browser · 데이터베이스 접속과 쿼리

명령 팔레트에서 **DB 브라우저 열기**를 고릅니다. **+ 새 연결**에서 종류를 고르고 호스트, 포트, 사용자, 데이터베이스를 적습니다. SQLite는 파일만 고르면 됩니다. IntelliJ를 쓰는 프로젝트라면 `.idea/dataSources.xml`에 있는 연결을 **IntelliJ에서 가져오기**로 한 번에 가져올 수 있습니다.

| 데이터베이스 | 필요한 프로그램 |
| --- | --- |
| MySQL, MariaDB | `mysql` 또는 `mariadb` 명령줄 클라이언트 |
| PostgreSQL | `psql` |
| Oracle | `sqlplus` 또는 SQLcl(`sql`) |
| SQLite | 없음. Python에 들어 있습니다. |

- 왼쪽 트리에서 연결, 스키마, 테이블 순으로 펼치고 테이블을 누르면 200행씩 보여 줍니다.
- 기본 키가 있는 테이블은 셀을 두 번 눌러 고칠 수 있습니다. 수정, 삭제, 행 추가는 표시만 해 두었다가 **적용**을 누를 때 한 트랜잭션으로 보냅니다. 하나라도 실패하면 모두 취소됩니다.
- **콘솔** 탭에서 SQL을 적고 <kbd>⌘</kbd><kbd>Enter</kbd> 또는 <kbd>Ctrl</kbd><kbd>Enter</kbd>로 실행합니다. 결과는 5,000행까지 표시합니다.
- 비밀번호는 연결할 때 묻고, 연결에 성공하면 macOS 키체인, Windows 사용자 계정 암호화(DPAPI), Linux `secret-tool` 중 하나에 보관합니다. 연결 목록 파일에는 넣지 않으며 명령 인수로도 넘기지 않습니다. `secret-tool`이 없는 Linux에서는 Herdr를 다시 열 때마다 묻습니다.

Oracle 연결과 Windows에서의 동작은 자동 테스트로만 확인했습니다. 실제 서버에서 문제가 보이면 이슈로 알려 주세요.

<a id="top-nav"></a>
## Top Navigator · 상단 탭 바 버튼

상단 탭 바의 **Files**, **Changes** 옆에 버튼을 더합니다. Herdr의 원래 탭 바는 건드리지 않고, 버튼을 넣은 사본(`mods/top-nav-<탭 바>`)을 레이아웃이 쓰도록 바꿉니다.

| 버튼 | 하는 일 |
| --- | --- |
| **Run** · **DB** | [Run Configurations](#run-configs)나 [DB Browser](#db-browser) 패널을 열고 닫습니다. 그 기능이 설치되어 있을 때만 보입니다. |
| **Git** | 어느 레이아웃에도 없던 Herdr 기본 Git 패널(브랜치 그래프 · Fetch · Pull · Push · 커밋)입니다. Top Navigator를 설치하면 오른쪽 패널에 들어갑니다. |
| **토큰** | [Token Dashboard](#token-dashboard)를 설치했을 때 그 패널을 열고 닫습니다. 이때 agent-usage 탭 바의 **Usage** 버튼은 빠집니다. 같은 잔여량을 대시보드가 보여 주기 때문입니다. |
| **● 응답 N** · **● 완료 N** | 답이나 승인을 기다리는 에이전트(빨강)와, 보지 않는 사이 끝난 에이전트입니다. 마우스를 올리면 오래 기다린 순서로 목록이 나오고, 누를 때마다 다음 에이전트로 이동합니다. 없으면 숨습니다. |
| **서버 N** | [Agent Ports](#agent-ports)가 있으면, Herdr 터미널과 그 아래 프로그램이 연 TCP 포트를 모아 보여 줍니다. 마우스를 올려 목록에서 행을 누르면 브라우저로 열고, **터미널**을 누르면 그 서버를 실행한 터미널로 갑니다. 에이전트 CLI가 내부용으로 여는 포트는 뺍니다. 10초마다 확인합니다. |

Herdr 업데이트로 탭 바가 바뀌어 버튼을 넣을 자리를 찾지 못하면, 설치기는 원래 탭 바를 그대로 두고 알려 줍니다.

<a id="token-dashboard"></a>
## Token Dashboard · 프로젝트별 토큰 사용량과 잔여량

AI CLI가 쓴 토큰을 프로젝트별로 묶어 오른쪽 패널에 보여 줍니다. 명령 팔레트의 **토큰 대시보드 열기**로도 엽니다.

| 영역 | 내용 |
| --- | --- |
| **잔여량** | 로그인한 계정마다 사용 한도 창(예: Claude의 5시간 · 7일)이 몇 % 남았는지와 초기화까지 남은 시간을 보여 줍니다. Herdr Agent Usage의 도우미(`usagebar`)에서 읽으며, 없으면 그 사실을 알려 줍니다. 각 서비스가 토큰 개수가 아닌 비율만 알려 주므로 비율로 표시합니다. |
| **프로젝트별 사용량** | **오늘** · **7일** · **30일** 기준으로 새 입력(IN), 출력(OUT), 캐시 읽기/쓰기, 응답 횟수를 프로젝트별과 합계로 보여 줍니다. 줄에 마우스를 올리면 폴더와 사용한 CLI가 나옵니다. |

- 프로젝트는 세션의 작업 폴더가 속한 git 저장소입니다. 하위 폴더와 worktree는 그 저장소로 합치고, 저장소 밖의 폴더는 폴더 자체를 프로젝트로 봅니다.
- Claude Code(`~/.claude/projects`)와 Codex(`~/.codex/sessions`)가 이 컴퓨터에 남긴 기록만 읽습니다. 외부로 보내는 것은 없습니다. 1분마다, 또는 **새로고침**을 누르면 다시 읽습니다.
- [Top Navigator](#top-nav)를 설치했다면 **토큰** 버튼으로 열고, 탭 바의 Herdr **Usage** 버튼은 빠집니다. Herdr의 Usage 패널 자체는 그대로입니다. Python 3이 필요합니다.

<a id="addons"></a>
## Agent Browser 애드온

아래 두 기능은 **Agent Browser에 붙는 애드온**입니다. Agent Browser와 함께 설치해야 하며(`--features agent-browser,agent-ports`처럼), 이미 Agent Browser가 있다면 애드온만 골라 추가하면 됩니다. 애드온은 `mods/<이름>` 폴더에 Python 도우미만 설치하고 레이아웃이나 Agent Browser 파일은 바꾸지 않습니다. Agent Browser가 30초 안에 폴더를 찾아 해당 화면을 켜므로 Herdr를 다시 시작할 필요가 없습니다. 지우려면 그 폴더를 삭제하세요.

<a id="agent-ports"></a>
### 🔌 Agent Ports · 에이전트가 연 포트 바로 열기

에이전트가 띄운 셸(`npm run dev`, `./gradlew bootRun` 등)과 그 아래 프로세스가 여는 TCP 포트를 찾아 **:5173** 같은 칩으로 보여 줍니다. 칩은 Spaces 트리의 셸 줄과 Agents 카드에 붙고, 누르면 기본 브라우저에서 `http://localhost:5173`이 열립니다.

- 5초마다 셸 목록과 함께 확인합니다. macOS·Linux는 `lsof`(없으면 `ss`), Windows는 `netstat`을 사용합니다.
- 내 컴퓨터에서 실행 중인 에이전트만 대상입니다.

<a id="agent-conflicts"></a>
### ⚠️ Agent Conflicts · 같은 파일을 고친 에이전트 경고

여러 에이전트를 동시에 돌릴 때 **최근 12시간 안에 두 에이전트 이상이 고친 파일**을 찾아 알려 줍니다.

- 해당 에이전트의 카드에 **⚠ 충돌 N**, Spaces 트리 행에 **⚠ N**이 붙습니다. 마우스를 올리면 파일과 함께 고친 다른 에이전트가 보입니다.
- 새 충돌이 생기면 한 번 경고 알림을 보냅니다. Herdr를 열 때 이미 있던 충돌은 배지만 표시합니다.
- 작업 파일 브라우저에서는 충돌한 파일 옆에 ⚠가 붙고, 파일을 고르면 다른 에이전트 이름이 표시됩니다.
- 15초마다 내 컴퓨터의 Claude Code·Codex 세션 기록을 읽어 확인합니다. 셸 명령으로 바꾼 파일은 세지 않습니다.

<a id="troubleshooting"></a>
## 문제 해결

**Codex에서 XP가 오르지 않나요?** 먼저 [세션 연결](#sessions)을 확인하세요. 연결 후에도 사용량이 비어 있으면 **AI 관리 → Codex 로컬 토큰 집계**에서 **꺼짐**을 눌러 켜세요. 기본값은 꺼짐입니다. 이 옵션을 켜면 공식 조회값이 없을 때만 연결된 세션의 로컬 기록에서 ID와 최근 토큰 누계를 읽습니다.

**파일을 눌렀는데 HTML 태그가 보이나요?** Codex 미리보기에는 마크다운 원문이 보일 수 있습니다. `<h1>`, `<img>` 등은 문서에 포함된 HTML입니다. 미리보기에서 `p`를 누르면 [파일 경로](#file-location)가 표시됩니다.

**원격 Space에서 세션 세부 정보가 보이지 않나요?** 원격 Space에서는 Herdr가 제공하는 터미널과 부모·자식 관계를 표시합니다. 내부 스레드 조회와 세션 훅은 로컬 머신에서 동작합니다.

<a id="adapters"></a>
## 🔌 지원하는 CLI와 외부 어댑터

Codex는 기본으로 등록됩니다. 다른 AI는 **AI 관리 → ＋ AI 추가**에서 표시 이름, 실행 명령, 어댑터를 저장하세요. 명령은 `codex --model "모델명"`처럼 따옴표가 있는 문자열이나 JSON 문자열 배열로 입력할 수 있습니다. 셸 확장이 필요하면 별도 실행 스크립트를 등록하세요.

| 어댑터 | 연결 방법과 지원 범위 |
| --- | --- |
| **Codex** | 같은 CLI와 `CODEX_HOME`을 사용하세요. 실험적 App Server를 통해 연결된 부모 스레드의 자손을 조회합니다. 공유 데몬이 없으면 마지막 턴 기록을 사용하므로 비정상 종료 직후에는 상태가 늦게 반영될 수 있습니다. |
| **Claude Code** | 명령에 `claude`를 입력하고 Claude Code 어댑터를 선택하세요. 사이드바에서 시작한 세션만 전용 플러그인을 사용합니다. 터미널에서 직접 실행한 `claude`도 20초 안팎이면 자동으로 연결되어 토큰 사용량이 집계됩니다. 기존 설정과 인수는 유지하며 세션 이벤트는 Herdr 앱 홈의 `data/agent-browser/claude/`에 저장합니다. |
| **터미널만** | 등록한 CLI와 `hc run`으로 시작한 자식 터미널을 표시합니다. |
| **외부 어댑터** | 직접 만든 로컬 실행 파일에서 작업 관계, 상태, 활동 기록과 선택적 XP 데이터를 받습니다. |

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
<summary><strong>새 기능을 메뉴에 추가하기 · 개발 · 테스트 · 배포</strong></summary>

1. 기능별 파일을 `mods/<기능 ID>/`에 둡니다. 예를 들어 시계를 추가한다면 `mods/clock/`을 만듭니다.
2. `install.py`의 `add_browser`와 `add_file_locations`처럼 레이아웃에 기능을 연결하는 함수를 만듭니다. `update`가 참일 때만 설치 대상 파일을 `files`에 담으세요. 다른 기능을 설치할 때도 기존 레이아웃 연결은 유지해야 합니다.
3. `FEATURES` 마지막에 `"clock": Feature("Clock", "시계", ("clock",), add_clock)`을 추가합니다. 등록 순서대로 번호가 붙어 5번과 전체 설치에 자동으로 포함됩니다. 기존 번호와 설치 기록을 유지하도록 순서와 ID를 보존하세요.
4. 각 언어별 README의 선택 표와 설치 테스트를 갱신하세요. 배포 스크립트는 `mods/` 아래의 Python, JS, JSON, SVG 파일을 포함합니다. 다른 형식의 리소스가 필요하면 `scripts/package.py`에도 등록하세요.

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.mjs
python3 scripts/package.py
```

설치 파일은 `dist/herdr-mods.zip`에 생성됩니다. [GitHub Actions](https://github.com/SeongMyeong/herdr-mods/actions/workflows/release.yml)는 push와 pull request에서 테스트와 패키징을 실행합니다. `v0.1.0` 형식의 버전 태그를 올리면 검증한 ZIP을 [GitHub Releases](https://github.com/SeongMyeong/herdr-mods/releases)에 첨부합니다.

</details>

Herdr Mods이 여러 에이전트를 관리하는 데 도움이 됐다면 GitHub에서 ⭐ Star를 눌러 주세요. [문제를 신고할 때](https://github.com/SeongMyeong/herdr-mods/issues)는 운영체제, 레이아웃, 재현 방법을 적고 스크린샷에서 개인 경로와 프롬프트를 가려 주세요.
