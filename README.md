# Herdr Mods

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

**Monitor Codex CLI and Claude Code sessions across Herdr Spaces.** See which AI coding agents need a reply, then click a character to jump to its terminal. [Track token usage](#xp) per character, [resume a session](#history) by Git branch, or [locate a generated file](#file-location) from its preview.

[Download ZIP](https://github.com/SeongMyeong/herdr-mods/archive/refs/heads/main.zip) · [Quick start](#install) · [Agent Browser](#browser) · [File Path](#file-location) · [Troubleshooting](#troubleshooting)

![Herdr agent sidebar with two running agents, a request for input, task previews and searchable Codex session history](docs/images/herdr-preview-history.png)

*Luna is checking the checkout flow. Miru needs a color choice. Click Miru to answer in `design-kit`, or resume Nova’s release notes from history. This example combines two hover cards and the history window.*

Install any of these community mods and Agent Browser add-ons for [Herdr](https://github.com/herdrdev/herdr-app), use them together in one layout, or [add more later](#update).

| Menu | Feature | What it does |
|:---:|---|---|
| **1** | [Agent Browser](#browser) | Monitor agents and subagents, track token usage, customize avatars, and search session history. |
| **2** | [File Path](#file-location) | Find a generated file in Herdr Files, copy its absolute path, or reveal it in Finder or File Explorer. |
| **3** | [Run Configurations](#run-configs) | Save how each server starts, pin a JDK or Node version and a profile, then run or debug it. |
| **4** | [DB Browser](#db-browser) | Connect to MySQL, MariaDB, PostgreSQL, Oracle or SQLite, browse and edit tables, and run SQL. |
| **5** | [Agent Ports](#agent-ports) | Agent Browser add-on: the ports an agent's shells listen on, one click to open. |
| **6** | [Agent Conflicts](#agent-conflicts) | Agent Browser add-on: a warning when agents change the same file. |
| **7** | [Top Navigator](#top-nav) | Buttons in the tab bar: Run, DB and Git panels, agents waiting on you, and the servers your terminals run. |
| **8** | [Token Dashboard](#token-dashboard) | Tokens Claude Code and Codex used per project, and how much of each account's rate limits is left. |
| **0** | Install all | Install every feature included in this version. |

<a id="install"></a>
## Quick start on macOS, Linux and Windows

You need Herdr Desktop and Python 3.9 or later. Agent Browser also needs the `hc` CLI. Launch Herdr once to create its default layout and leave it running.

1. [Download the source ZIP](https://github.com/SeongMyeong/herdr-mods/archive/refs/heads/main.zip) and extract it.
2. On macOS, double-click **Herdr에 적용.command**. On Windows, double-click **install-windows.cmd**. On any platform, you can open a terminal in the extracted folder and run the command below.
3. Enter `1`, `2`, or `0` and press Enter. The installer checks the selected mods and switches to your custom layout.

```sh
python3 install.py --menu --activate   # macOS · Linux
py install.py --menu --activate        # Windows
```

<details>
<summary><strong>Windows requirements and differences</strong></summary>

- Install Python from [python.org](https://www.python.org/downloads/) with **Add python.exe to PATH** checked. Agent Browser runs `python` in the background, so the `py` launcher alone is not enough.
- The installer finds Herdr in `%LOCALAPPDATA%\Programs\herdr-app` and starts it if no window is open. In PowerShell, set another profile with `$env:HERDR_APP_HOME`.
- Claude Code session hooks run in Git Bash, which Claude Code for Windows already uses.
- In the process window, **종료** and **강제 종료** both end the process immediately. Detached jobs are not listed.
- Session details are not available for terminals that Herdr runs inside WSL.
- Windows support is new. If something behaves differently on your setup, please [open an issue](https://github.com/SeongMyeong/herdr-mods/issues).

</details>

The installer and most custom controls are in Korean. This guide keeps the actual button labels beside their translations. Enter `1,2` for just those two features, `0` or `all` for everything, or `q` to cancel.

> [!IMPORTANT]
> Selecting **Agent Browser** adds a `SessionStart` hook to Codex’s `hooks.json` by default. Review and trust the command in Codex with `/hooks` before starting a new session. To skip hook setup, append `--no-codex-hook`. [Automatic discovery](#sessions) can also link sessions that are already open. **File Path** alone leaves Codex configuration and the original sidebar untouched.

<a id="update"></a>
### Add features or update an installation

Run the new installer in the same Herdr profile. `[설치됨]` means installed. Only the features you select get installed or updated. For example, choosing `1` today and `2` later keeps both in one layout. Choose `0` to include everything in the new version.

<details>
<summary><strong>Command-line options, profiles and the original layout</strong></summary>

```sh
# List available features and see which ones are installed
python3 install.py --list

# Choose one of these commands
python3 install.py --features 1 --activate
python3 install.py --features 2 --activate
python3 install.py --features all --activate
```

- Feature IDs also work. Use `--features agent-browser`, `--features file-path` or `--features agent-browser,file-path`.
- [Add-ons](#addons) 5 and 6 need Agent Browser. On a first install pick them together, e.g. `--features agent-browser,agent-ports,agent-conflicts`.
- Top Navigator (7) works with any layout that has Herdr's tab bar. Its **서버** (servers) button needs [Agent Ports](#agent-ports).
- Omit `--activate` to install files and print the layout switch command. For automation, specify `--features` explicitly. With no selection and no interactive terminal, the installer updates installed features or installs Agent Browser on a fresh profile.
- If the current layout is incompatible, add `--layout main`. Agent Browser needs sibling Spaces and Agents blocks. File Path needs a compatible pane header or Files panel.
- A first install that includes Agent Browser creates the `agent-browser` layout. Starting with File Path alone creates `herdr-custom`. Later additions keep that name. Choose your previous layout in Herdr to switch back.
- The installer uses `HERDR_APP_HOME`, then `$XDG_CONFIG_HOME/herdr-app`, then `~/.config/herdr-app`. Override profiles with `--app-home` and `--codex-home`. Reuse your Herdr profile to keep characters and favorites.

[Herdr layout and mod guide](https://github.com/herdrdev/herdr-app/blob/master/docs/mods.md)

</details>

<a id="browser"></a>
## Agent Browser · AI agent monitor for Herdr

<p align="center">
  <img src="docs/images/herdr-banner.svg" width="100%" alt="Herdr Agent Browser for Codex, Claude Code and custom CLIs">
</p>

[Task previews](#preview) · [Session history](#history) · [Characters](#characters) · [Token usage](#xp) · [Session linking](#sessions) · [Adapters](#adapters)

**Spaces** starts with one row per project. Use ☆ to pin a Space, **트리** (Tree) to expand terminals and subtasks, and **간단히** (Compact) to collapse them. **Agents** keeps updating even for collapsed Spaces.

| Counter in the screenshot | Meaning |
|---|---|
| 🟡 **작업 중 2** | Two agents are working. Shells and idle agents do not count. |
| 🔴 **요청중 1** | One agent needs input or approval. |
| 🟣 **서브 2** | Two subagents are working. They have a separate count. |
| 🟡 **셸 1** | On a card or a tree row: the agent is running one shell command it started, such as `npm run dev` or a build. Spaces lists each one under the agent (hover for the full command); click it to open the profile, where it can be stopped. Git and agent CLI helpers are left out. |

Running agents come first, followed by requests, errors and parents with active subagents. **활동만** (Active only) keeps these visible. **전체** (All) also shows completed and idle agents across Spaces, most recent completion first. Opening a result keeps its position. Agents without a known completion time come last in this group.

<a id="preview"></a>
### Check progress and approval requests

Hover over a character to see its working directory, Git branch, level and XP. [Link its session](#sessions) for task details.

| Status | What the card shows |
|---|---|
| Working | Current request, elapsed time, progress and tool activity. |
| Approval needed | Available reason or tool name. Click the character to approve in its terminal. |
| Reply needed | The question the agent is waiting on. If the type is unclear, the card says **요청중**. |
| Done | Up to 220 characters from the last public reply, excluding code blocks. No extra AI call is made. |

Codex approval reasons are read only when visible in the linked terminal’s prompt. Details vary by CLI and connection. Previews and search results stay out of character storage.

<a id="history"></a>
### Search and resume Codex and Claude Code sessions

1. Open **Agents → 기록** (History) and choose a provider. The newest sessions load first, up to 50 per page.
2. Try a branch such as `feature/checkout`, a character name or a phrase from your first request. Search also covers titles, folders, Space names and session IDs.
3. Press Enter or **이전 기록 검색** (Search older sessions) to scan until the next matching page. **검색 중지** (Stop search) stops after the current page.

| Button | Result |
|---|---|
| **이동** (Jump) | Focus the terminal already linked to that session. |
| **재개** (Resume) | Continue in a new tab of a local Space with the same working directory. |
| **새 Space** (New Space) | Create a Space in the original directory if there is no match. |

Hover over a title for the full directory and session ID. Reconnecting restores the saved character and its [XP](#xp).

Codex lists unarchived local conversations for the current account. Claude Code lists every local conversation in `~/.claude/projects`, including ones started by hand in a terminal. Resume is unavailable if the original directory is missing or the session is known to be running elsewhere.

### 🔁 Resume after a restart

When Herdr or the computer starts again, the Codex and Claude Code sessions that were open are resumed in a new tab of their original Space. Only agents linked to a session are tracked, and an agent you close while Herdr is running is not reopened. Up to 8 sessions open within the last 7 days are resumed. Turn it off in **AI 관리 → 재시작 후 에이전트 자동 재개** (Resume agents after restart).

<a id="characters"></a>
### Give each agent a character

![Herdr sidebar and character editor showing Luna’s portrait, level and token total](docs/images/herdr-agent-party.png)

1. In **AI 관리** (Manage AI), choose **＋ 캐릭터** (New character), pick a name and portrait, then press **저장** (Save). For a running agent, use **⋯** on its card.
2. Click **＋** beside a local Space and choose a saved character. It opens in a new tab with its name and level intact.
3. To start fresh, choose an AI under **새 캐릭터로 실행** (Run as a new character). Resumed sessions prefer their previously saved character.

![Creating a character, configuring local token tracking and starting the character in another Space](docs/images/herdr-character-launch.png)

Choose a fox, owl, cat, sprout, rabbit or robot. **내 이미지 선택** (Choose my image) imports a PNG or JPEG up to 5 MB and 4,096 pixels on either side. Herdr stores a copy in `data/agent-browser/portraits/` under its app home. Edits to the same character appear in every tab that uses it.

<a id="xp"></a>
### Token usage and XP

Characters earn **1 XP per 1,000 tokens**. Open **⋯** to check the token total, XP to the next level and days together.

| Cumulative | Lv.1 | Lv.2 | Lv.3 | Lv.4 | Lv.5 |
|---|---:|---:|---:|---:|---:|
| XP | 0 | 100 | 400 | 900 | 1,600 |
| Tokens | 0 | 100,000 | 400,000 | 900,000 | 1,600,000 |

Luna’s 1,250,000 tokens give her 1,250 XP. She needs another 350 XP for level 5.

For each session the mod keeps the highest cumulative count seen. It sums those counts across the character’s sessions, so resuming a session does not double-count tokens. Claude Code counts each parent-session response once. Missing usage data leaves existing XP intact.

Days together start at the earliest known session start or first observation. Older characters appear first in the saved list.

<a id="weapons"></a>
### See each agent's model as a weapon

Each card, Space row and preview shows the model the agent is using as a weapon. A stronger model carries a rarer weapon, and the reasoning effort is its enhancement level: `Opus 5.5 +2` is an Opus 5.5 at medium effort. Hover over it for the exact model ID.

| Weapon | Rarity | Models |
| --- | --- | --- |
| 별빛 성검 (Star blade) | 전설 (Legendary) | Claude Fable, Mythos · GPT Astra |
| 룬 전투도끼 (Rune battle axe) | 영웅 (Epic) | Claude Opus · GPT Sol, Pro |
| 기사의 장검 (Knight's longsword) | 희귀 (Rare) | Claude Sonnet · GPT Terra and other GPT models |
| 강철 단검 (Steel dagger) | 고급 (Uncommon) | Claude Haiku · GPT Luna, Mini |
| 나무 몽둥이 (Wooden club) | 일반 (Common) | Any other model |

Effort maps to `+1` low, `+2` medium, `+3` high, `+4` xhigh and `+5` max. The model comes from the session's own log, so it appears after the agent's first reply and follows `/model` changes.

<a id="sessions"></a>
### Link Codex sessions and inspect subagents

While Herdr is visible, Agent Browser checks all local Spaces, including collapsed ones. It compares terminal titles and working directories with open conversations in the shared Codex daemon when a terminal appears and about every 20 seconds. Only a unique one-to-one match links automatically. Discovery sends no terminal input and respects manual links.

If a title is missing or duplicated in the same directory, connect manually.

1. Run `/status` in the **parent** Codex terminal.
2. Copy the entire **Session** ID, including hyphens.
3. In **트리** (Tree), choose the terminal’s **연결** (Link) button, select **Codex**, paste the ID into **세션 ID** and press **연결**. Use **⋯** to change an existing link.

![Subagent tree and the dialog for linking a parent terminal by Codex session ID](docs/images/herdr-session-tree.png)

| Control | Action |
|---|---|
| **＋** next to Spaces | Create a Space. |
| **＋** beside a Space | Launch an AI or saved character there. |
| Terminal name | Focus it or preview a child terminal without a pane. |
| Subagent name | Inspect recent public messages and tool activity. |
| **정보** (Profile), or the portrait on a card | Open the agent's profile: its level and model weapon, the shells it is running now with their PIDs and run time (stop one from there), and the shell commands it ran last with whether they succeeded. **작업한 파일** (Changed files) lists the files it created or edited, newest first, Click a name or **열기** to open it in that tab’s Herdr editor; **복사** copies the path, **Finder**/**탐색기** (Explorer) selects the file and **폴더 열기** (Open folder) opens its folder. |

<details>
<summary><strong>Process controls and refresh intervals</strong></summary>

The process window identifies the machine. On macOS and Linux, **종료** sends `SIGTERM` and **강제 종료** sends `SIGKILL`. On confirmation, the mod checks the PID and ownership again. Detached tasks can appear if they retain the launch identifier. Jobs on remote machines or managed by separate daemons are outside this view.

While Herdr is visible, the mod polls linked local sessions and open detail views in batches of up to three about every four seconds. Usage is checked on first load, on status changes, then roughly every 30 seconds while working or every two minutes otherwise. Many Spaces can extend this interval. Reply detection uses Korean and English questions in the final public response and can miss some requests.

</details>

<a id="file-location"></a>
## File Path · Find files made by Codex and Claude Code

When a link opens **inside the Codex terminal preview**, click **파일 위치 P** beside **Codex** in the terminal header or press `p`. The right pane shows **File path**. The header now offers **Files**, **복사** (Copy) and, for local files, **Finder** on macOS or **탐색기** (File Explorer) on Windows. Press `c` to copy the path or `p` again to return to the content.

**Claude Code** has no preview of its own, so File Path shows the files the agent created or edited instead. With Agent Browser installed, a Claude terminal header and the Files panel title show **작업 파일 N** (Changed files). Click it to open the **changed-files browser**, a separate window rather than buttons over the terminal. Pick an agent (Claude Code or Codex) on the left and a file in the middle; the right side previews its contents and offers **편집기에서 열기** (open in the editor), **경로 복사** (copy path), **Finder에서 보기**/**탐색기에서 보기** (reveal) and **폴더 열기** (open folder). The window can be dragged and stays beside your terminals until you close it. **브라우저로 보기** in an agent's profile opens it too.

- **Files** opens the containing folder with the file highlighted at the top. If Files is already open, press **파일 위치 P** there.
- **복사** copies the absolute path, including the filename. **Finder** selects the local file in macOS Finder. On Windows, **탐색기** selects it in File Explorer.
- **작업 폴더** (Working folder) brings back the project tree. **파일 위치** (File location) follows the open document again.

Codex exposes the path only while **File path** is visible. The **Herdr editor** shares its path directly. Hover over the header to read a long path.

File Path creates private copies of compatible panels under `agent-browser-pane` or `agent-browser-sheet-pane` and `agent-browser-files`. If a Herdr update changes a panel’s structure, the installer keeps the original panel where it cannot apply the integration.

<a id="run-configs"></a>
## Run Configurations · Save and start your servers

Choose **실행 구성 열기** (Open Run Configurations) in the command palette. In a layout with a side panel the mod is also a panel tab, and **패널에 고정** in the window moves you to that tab. The interface is in Korean.

| To do this | Do this |
| --- | --- |
| Create a configuration | Press **+ 추가** (Add) and pick a type: shell command, Gradle, Maven, Java (JAR or main class), Node script, npm script, or a compound that starts several configurations together. |
| Import from the project | The panel reads the project the focused terminal works in, up to its root with `.idea` or `.git`, whenever that changes. IntelliJ's own run configurations come first (Spring Boot, Gradle and npm, from `.idea/workspace.xml`, `.idea/runConfigurations` and `.run`): a Spring Boot one becomes the module's `bootRun` (or `spring-boot:run`) with its main class, profiles, VM options (as `JAVA_TOOL_OPTIONS`), environment and JDK. Below them, folded, are the `package.json` scripts and Spring Boot and Quarkus tasks the build files offer. ▶ saves one and runs it, **추가** (Add) only saves it, and either pins the installed JDK or Node version the project asks for (IntelliJ's project SDK, `.java-version`, `.nvmrc`, …). **다시 찾기** reads the project again. |
| Pick a runtime version | JDKs come from `JAVA_HOME`, SDKMAN, IntelliJ (`~/.jdks`), asdf, mise, Homebrew and the system locations. Node versions come from nvm, Volta, fnm, asdf and mise. With nothing picked, your shell's default is used. |
| Set profiles and environment | Profiles become `SPRING_PROFILES_ACTIVE` for Java types and `NODE_ENV` for Node types. Write environment variables as one `KEY=value` per line, or name a `.env` file. A value you typed wins over the file. |
| Run or debug | ▶ runs and 🐞 debugs. Debug opens the JVM for a debugger on port 5005 and adds `--inspect` for Node. A shell configuration uses the debug command you saved for it. |

Each run is a Herdr terminal, so it keeps going after you close the window. It shows in the Spaces list under the Space you started it from, beneath that Space's focused terminal, and the lower half shows the recent output of the selected configuration. Configurations are saved in `run-configs.json` in the Herdr app home; those whose folder is outside the open project fold under **다른 프로젝트** (other projects). Older entries with only `name`, `cwd` and `command` are read as shell configurations. Python 3 is required.

<a id="db-browser"></a>
## DB Browser · Connect and query

Choose **DB 브라우저 열기** (Open DB Browser) in the command palette. **+ 새 연결** (New connection) asks for the engine, host, port, user and database. SQLite needs only a file. In a project that uses IntelliJ **IntelliJ에서 가져오기** imports the connections in `.idea/dataSources.xml`.

| Database | Program you need |
| --- | --- |
| MySQL, MariaDB | The `mysql` or `mariadb` command-line client |
| PostgreSQL | `psql` |
| Oracle | `sqlplus` or SQLcl (`sql`) |
| SQLite | Nothing. It is part of Python. |

- Expand a connection, a schema and then a table in the tree. A table opens 200 rows at a time.
- In a table with a primary key, double-click a cell to edit it. Edits, deletes and new rows are only marked until you press **적용** (Apply), which sends them as one transaction. If one statement fails, none is applied.
- In the **콘솔** (Console) tab, write SQL and run it with <kbd>⌘</kbd><kbd>Enter</kbd> or <kbd>Ctrl</kbd><kbd>Enter</kbd>. Results show up to 5,000 rows.
- The password is asked for when you connect. After a successful connection it is kept in the macOS Keychain, in a file encrypted for your Windows account (DPAPI), or with `secret-tool` on Linux. It is never written to the connection list or passed as a command argument. On Linux without `secret-tool` you are asked again each time Herdr restarts.

Oracle connections and Windows have been checked by automated tests only. Please open an issue if a real server behaves differently.

<a id="top-nav"></a>
## Top Navigator · buttons in the tab bar

Adds buttons beside **Files** and **Changes** in the tab bar. Herdr's tab bar stays as it is: the layout points at a copy in `mods/top-nav-<bar>` with the buttons added.

| Button | What it does |
| --- | --- |
| **Run** · **DB** | Opens or closes the [Run Configurations](#run-configs) or [DB Browser](#db-browser) panel. Each shows only when that feature is installed. |
| **Git** | Herdr's own Git panel (branch graph, fetch, pull, push, commit), which no layout showed. Installing Top Navigator docks it in the side panel. |
| **토큰** | Opens or closes the [Token Dashboard](#token-dashboard) panel, when it is installed. With it, the agent-usage tab bar drops its **Usage** button: the dashboard shows the same limits. |
| **● 응답 N** · **● 완료 N** | Agents asking for an answer or approval (red), and agents that finished while you weren't looking. Hover for the list, longest wait first. Click to go to each in turn. Hidden when none. |
| **서버 N** | With [Agent Ports](#agent-ports): the TCP ports Herdr's terminals and the programs under them listen on. Hover for the list. Click a row to open it in the browser, or **터미널** to go to the terminal running it. The agent CLIs' own ports are left out. Checked every 10 seconds. |

If a Herdr update changes the tab bar so that the buttons no longer fit in, the installer keeps Herdr's original bar and says so.

<a id="token-dashboard"></a>
## Token Dashboard · tokens per project and what is left

A side-panel view (and **토큰 대시보드 열기** in the command palette) of how many tokens your AI CLIs used, grouped by project.

| Part | What it shows |
| --- | --- |
| **잔여량** (left) | Each signed-in account's rate-limit windows (for example Claude's 5 hours and 7 days): the percentage left and when it resets. These come from Herdr's Agent Usage helper (`usagebar`); without it this part says so. The providers publish a percentage, not a token count. |
| **프로젝트별 사용량** (by project) | For **오늘** (today), **7일** or **30일**: new input (IN), output (OUT), cached input read and written, and the number of responses, per project and in total. Hover a row for its folder and which CLI used it. |

- A project is the git repository a session's folder belongs to. Subfolders and worktrees count toward their repository; a folder outside any repository is its own project.
- Read from the transcripts Claude Code (`~/.claude/projects`) and Codex (`~/.codex/sessions`) keep on this computer. Nothing is sent anywhere. Refreshed every minute, or with **새로고침**.
- With [Top Navigator](#top-nav) installed, a **토큰** button opens it, and Herdr's **Usage** button leaves the tab bar. Herdr's Usage panel itself is untouched. Python 3 is required.

<a id="addons"></a>
## Agent Browser add-ons

The next two features are **add-ons to Agent Browser**. Install them together with it (for example `--features agent-browser,agent-ports`), or add just the add-on when Agent Browser is already installed. An add-on installs only a Python helper in `mods/<name>`; it changes neither the layout nor Agent Browser's files. Agent Browser finds the folder within 30 seconds and turns on its views, so Herdr needs no restart. Delete the folder to remove it.

<a id="agent-ports"></a>
### 🔌 Agent Ports · open the ports an agent's shells listen on

For each shell an agent started (`npm run dev`, `./gradlew bootRun`, …) and the processes under it, the listening TCP ports appear as chips such as **:5173** on the shell's row in Spaces and on the agent's card. Click one to open `http://localhost:5173` in your default browser.

- Checked every 5 seconds with the shell list, using `lsof` (or `ss`) on macOS and Linux and `netstat` on Windows.
- Only agents running on this computer.

<a id="agent-conflicts"></a>
### ⚠️ Agent Conflicts · warn when agents change the same file

When several agents work at once, it finds **files that two or more agents changed within the last 12 hours**.

- Their cards show **⚠ 충돌 N** (conflicts) and their Spaces rows **⚠ N**; hover to see the files and the other agents.
- A new conflict posts one warning. Conflicts that already existed when Herdr opened only get the badges.
- The changed-files browser marks those files with ⚠ and names the other agents when you select one.
- Checked every 15 seconds from the local Claude Code and Codex session logs. Files changed only through shell commands are not counted.

<a id="troubleshooting"></a>
## Troubleshooting

**Why is my Codex token count empty?** Check the [session link](#sessions) first. Under **AI 관리 → Codex 로컬 토큰 집계**, switch **꺼짐** (Off) to **켜짐** (On). This opt-in fallback reads the linked session ID and latest cumulative token count from local logs only when the normal usage query returns no data.

**Why do I see HTML tags in the preview?** Codex can show the source of a Markdown file. Tags such as `<h1>` and `<img>` belong to the document. Press `p` to display the path.

**Why is a remote session missing details?** Remote Spaces show terminals and parent-child relationships provided by Herdr. Internal thread inspection and session hooks run locally.

<a id="adapters"></a>
## CLI support and custom adapters

Codex is registered by default. To add another tool, go to **AI 관리 → ＋ AI 추가** (Add AI). Save a display name, a launch command and an adapter. Commands accept quoted arguments such as `codex --model "MODEL"` or a JSON array of strings. Use a wrapper script for shell expansion.

| Adapter | Behavior |
|---|---|
| **Codex** | Use the same CLI and `CODEX_HOME`. The experimental App Server supplies descendants of the linked parent thread. Without a shared daemon the mod uses the last turn, which may lag after a crash. |
| **Claude Code** | Enter `claude` and choose the Claude Code adapter. Only sessions launched from the sidebar load its plugin. A `claude` you start yourself in a terminal is linked within about 20 seconds, so its token usage still counts. Existing settings and arguments are preserved. Events are saved under `data/agent-browser/claude/` in Herdr’s app home. |
| **터미널만** (Terminal only) | Shows the registered CLI and child terminals created by `hc run`. |
| **외부 어댑터** (External adapter) | A local executable supplies task relationships, status, activity and optional XP data. |

<details>
<summary><strong>External adapter JSON protocol</strong></summary>

Register an absolute path to an executable and link a session with **연결**. The adapter runs with your user permissions. Each invocation reads one JSON object from standard input.

```json
{"version":1,"session":"root-session","detail":null}
```

Return one JSON object on standard output.

```json
{
  "nodes": [
    {"id":"worker-1","parent":"root-session","title":"Investigate failing tests","status":"working"},
    {"id":"worker-2","parent":"worker-1","title":"Check regressions","status":"done"}
  ],
  "detail": [],
  "rootStatus": "blocked",
  "preview": {
    "task": "Investigate failing tests",
    "branch": "feature/checkout",
    "activity": "Regression tests complete",
    "wait": "input",
    "reason": "Which branch should receive the fix?"
  },
  "totalTokens": 1250000
}
```

- Clicking a child sends its ID in `detail`. Verify that it descends from the requested session and return its activity as an array of strings in `detail`.
- A node’s `task` appears on the second line. Supported states are `working`, `blocked`, `idle`, `done`, `error` and `unknown`.
- Set `"rootStatus": "blocked"` only while the parent awaits a reply. Exit with a nonzero code on failure.
- Optional `totalTokens` is a cumulative integer. `startedAt` is the session start in Unix milliseconds. Omit unknown values.
- The optional `preview` accepts `task`, `update`, `activity`, `result`, `branch` and `turnAt` (turn start in Unix milliseconds). For a pending request, set `wait` to `approval` or `input` and put the prompt or reason in `reason`. Include only information suitable for display.

</details>

<details>
<summary><strong>Add a feature, test and package a release</strong></summary>

1. Put the feature in `mods/<feature-id>/`, for example `mods/clock/`.
2. In `install.py`, follow `add_browser` and `add_file_locations` to connect the feature to the layout. A mod that only needs a palette entry and an optional side-panel tab can reuse `add_panel`. Add files to `files` only when `update` is true. Keep the layout connection when other features are updated.
3. Append `"clock": Feature("Clock", "Clock display", ("clock",), add_clock)` to `FEATURES`. Appending preserves existing IDs and numbers. The new entry becomes option 5 and joins the all-features selection.
4. Update each README and the installer tests. The packager includes Python, JS, JSON and SVG files under `mods/`. Register other formats in `scripts/package.py`.

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.mjs
python3 scripts/package.py
```

The archive is `dist/herdr-mods.zip`. [GitHub Actions](https://github.com/SeongMyeong/herdr-mods/actions/workflows/release.yml) runs tests and packaging on pushes and pull requests. Version tags like `v0.1.0` attach the verified ZIP to [GitHub Releases](https://github.com/SeongMyeong/herdr-mods/releases).

</details>

If Herdr Mods saves you a trip through your tabs, consider starring the project. When [reporting an issue](https://github.com/SeongMyeong/herdr-mods/issues), include your OS, layout and steps to reproduce. Remove private paths and prompts before sharing screenshots.
