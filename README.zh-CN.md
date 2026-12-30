# Herdr Mods

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **简体中文**

**在 Herdr 侧边栏集中查看各个 Space 中的 Codex CLI 和 Claude Code 会话。** 点击正在等待回复的 AI 编程智能体，即可跳转到对应的终端。你还可以查看每个角色的 [Token 用量](#xp)，按 Git 分支名[恢复历史会话](#history)，或从预览中[定位生成的文件](#file-location)。

[下载 ZIP](https://github.com/SeongMyeong/herdr-mods/archive/refs/heads/main.zip) · [快速安装](#install) · [Agent Browser](#browser) · [File Path](#file-location) · [常见问题](#troubleshooting)

![Herdr 侧边栏中有两个智能体正在工作，一个正在等待回复。中间是任务预览，右侧是可搜索的会话历史](docs/images/herdr-preview-history.png)

*Luna 正在检查结账流程，Miru 在等你选定按钮颜色。点击 Miru 就能在 `design-kit` 中回复。你也可以从右侧的历史记录中恢复 Nova 的会话，继续撰写版本说明。示例图将两张悬浮卡片和历史记录窗口并排展示。*

这里有四个为 [Herdr](https://github.com/herdrdev/herdr-app) 开发的社区扩展和两个 Agent Browser 附加组件。可以在同一个布局中一起使用，也可以先安装一部分，[以后再添加其他的](#update)。

| 编号 | 功能 | 用途 |
|:---:|---|---|
| **1** | [Agent Browser](#browser) | 监控智能体和子智能体的进度，统计 Token 用量，自定义头像，搜索历史会话。 |
| **2** | [File Path](#file-location) | 在 Herdr 的 Files 中定位生成的文件，复制绝对路径，或在 Finder、文件资源管理器中选中文件。 |
| **3** | [Run Configurations](#run-configs) | 保存各个服务的启动方式，指定 JDK 或 Node 版本和 Profile，然后运行或调试。 |
| **4** | [DB Browser](#db-browser) | 连接 MySQL、MariaDB、PostgreSQL、Oracle 或 SQLite，查看和修改表数据，执行 SQL。 |
| **5** | [Agent Ports](#agent-ports) | Agent Browser 附加组件：显示智能体 Shell 监听的端口，一键在浏览器中打开。 |
| **6** | [Agent Conflicts](#agent-conflicts) | Agent Browser 附加组件：多个智能体修改同一文件时发出提醒。 |
| **7** | [Top Navigator](#top-nav) | 标签栏按钮：Run/DB/Git 面板、等待你回复的智能体、终端里运行的服务器。 |
| **8** | [Token Dashboard](#token-dashboard) | 按项目统计 Claude Code 和 Codex 的 Token 用量，并显示各账号的剩余额度。 |
| **0** | 全部安装 | 安装当前版本包含的所有功能。 |

<a id="install"></a>
## 在 macOS、Linux 和 Windows 上快速安装

请准备好 Herdr 桌面版和 Python 3.9 或更高版本。使用 Agent Browser 还需要 `hc` 命令行工具。首次使用时，先启动 Herdr，让它创建默认布局，并保持运行。

1. [下载源码 ZIP](https://github.com/SeongMyeong/herdr-mods/archive/refs/heads/main.zip) 并解压。
2. 在 macOS 上可以双击 **Herdr에 적용.command**，在 Windows 上可以双击 **install-windows.cmd**。各系统都可以在解压后的文件夹中打开终端，执行下方命令。
3. 输入 `1`、`2` 或 `0` 并按回车键。安装程序将检查选中的扩展并切换到自定义布局。

```sh
python3 install.py --menu --activate   # macOS · Linux
py install.py --menu --activate        # Windows
```

<details>
<summary><strong>Windows 的准备事项和差异</strong></summary>

- 请使用 [python.org](https://www.python.org/downloads/) 的安装程序，并勾选 **Add python.exe to PATH**。Agent Browser 在后台运行 `python` 命令，只有 `py` 启动器是不够的。
- 安装程序会在 `%LOCALAPPDATA%\Programs\herdr-app` 中查找 Herdr，没有打开的窗口时会自动启动。在 PowerShell 中可用 `$env:HERDR_APP_HOME` 指定其他配置目录。
- Claude Code 的会话钩子在 Git Bash 中运行，Windows 版 Claude Code 本身就使用它。
- 进程窗口中的 **종료** 和 **강제 종료** 都会立即结束进程。与父进程分离的任务不会列出。
- Herdr 在 WSL 中运行的终端不支持查看会话详情。
- Windows 支持是新增功能。如果在你的环境中表现不同，请[提交问题](https://github.com/SeongMyeong/herdr-mods/issues)。

</details>

安装程序和大部分新增按钮使用韩语。本指南保留界面上的韩文名称，并附上中文说明。输入 `1,2` 只安装指定的两项，输入 `0` 或 `all` 安装所有功能，输入 `q` 取消。

> [!IMPORTANT]
> 选择 **Agent Browser** 时，安装程序默认会在 Codex 的 `hooks.json` 中添加 `SessionStart` 钩子。启动新会话前，请在 Codex 中运行 `/hooks`，检查命令并将其设为可信。如果不需要安装钩子，请在安装命令后加上 `--no-codex-hook`。已经打开的会话也可以通过[自动发现](#sessions)关联。单独安装 **File Path** 会保留原有侧边栏和 Codex 配置。

<a id="update"></a>
### 添加功能和更新版本

在同一个 Herdr 配置环境中运行新版安装程序。`[설치됨]` 表示已安装。安装程序只会添加或更新你选中的功能。例如，第一次选 `1`，下次选 `2`，两个功能就能在同一个布局中使用。如果希望一并安装新版增加的功能，请选 `0`。

<details>
<summary><strong>命令行选项、配置目录和恢复原布局的方法</strong></summary>

```sh
# 查看可选功能和安装状态
python3 install.py --list

# 从以下命令中选择一条执行
python3 install.py --features 1 --activate
python3 install.py --features 2 --activate
python3 install.py --features all --activate
```

- 也可以用功能 ID 指定安装项，例如 `--features agent-browser`、`--features file-path` 或 `--features agent-browser,file-path`。
- 5～6 号[附加组件](#addons)需要 Agent Browser。首次安装请一起选择，例如 `--features agent-browser,agent-ports,agent-conflicts`。
- 7 号 Top Navigator 适用于带有 Herdr 默认标签栏的布局。**서버**（服务器）按钮需要 [Agent Ports](#agent-ports)。
- 省略 `--activate` 会安装文件并打印布局切换命令。自动化脚本应显式传入 `--features`。如果没有交互式终端且未指定功能，安装程序会更新已安装的功能，首次安装时只安装 Agent Browser。
- 如果当前布局不兼容，请加上 `--layout main`。Agent Browser 需要同级的 Spaces 和 Agents 区块。File Path 需要兼容的终端标题栏或 Files 面板。
- 首次安装时，如果选中了 Agent Browser，布局名为 `agent-browser`。如果只选 File Path，布局名为 `herdr-custom`。后续添加功能时名称保持不变。在 Herdr 中选回之前的布局即可恢复原界面。
- 安装目录按 `HERDR_APP_HOME`、`$XDG_CONFIG_HOME/herdr-app`、`~/.config/herdr-app` 的顺序确定。可用 `--app-home` 和 `--codex-home` 指定其他配置目录。沿用同一份 Herdr 配置即可保留角色和收藏。

[Herdr 布局和扩展指南](https://github.com/herdrdev/herdr-app/blob/master/docs/mods.md)

</details>

<a id="browser"></a>
## 用 Agent Browser 监控 AI 编程智能体

<p align="center">
  <img src="docs/images/herdr-banner.svg" width="100%" alt="支持 Codex、Claude Code 和自定义命令行工具的 Herdr Agent Browser">
</p>

[任务预览](#preview) · [会话历史](#history) · [自定义角色](#characters) · [Token 用量](#xp) · [关联会话](#sessions) · [适配器](#adapters)

**Spaces** 默认每个项目占一行。用 ☆ 置顶常用的 Space，点击 **트리**（树状视图）展开终端和子任务。点击 **간단히**（精简视图）折叠后，**Agents** 仍会持续更新。

| 示例图中的计数 | 含义 |
|---|---|
| 🟡 **작업 중 2** | 两个智能体正在工作。普通 Shell 和空闲的智能体不计入。 |
| 🔴 **요청중 1** | 一个智能体在等待回复或审批。 |
| 🟣 **서브 2** | 两个子智能体正在工作，与父智能体分开计数。 |
| 🟡 **셸 1** | 显示在卡片和树状行上：智能体启动且仍在运行的 Shell 命令（如 `npm run dev` 或构建）有一个。Spaces 会在智能体下方逐条列出（悬停查看完整命令），点击可在资料中查看并结束。git 和智能体 CLI 的辅助进程不计入。 |

正在工作的智能体排在最前面，接下来依次是等待回复、出现错误、仍有子智能体在工作的父智能体。选择 **활동만**（仅看活跃项）只显示这些卡片。选择 **전체**（全部）还会显示所有 Space 中已完成和空闲的智能体，最近完成任务的排在前面。打开结果不会改变顺序，完成时间未知的卡片排在末尾。

<a id="preview"></a>
### 查看任务进度和审批请求

将鼠标悬停在角色上即可查看工作目录、Git 分支、等级和经验值。[关联会话](#sessions)后还可以查看任务详情。

| 状态 | 卡片内容 |
|---|---|
| 工作中 | 当前请求、已用时间、进度和工具调用情况。 |
| 等待审批 | 可获取的审批原因或工具名称。点击角色可跳转到终端进行审批。 |
| 等待回复 | 智能体正在等你回答的问题。无法判断类型时显示 **요청중**。 |
| 已完成 | 最后一条公开回复中除代码块外的最多 220 个字符。不会额外调用 AI。 |

只有当关联终端的确认提示中显示审批原因时，才能读取 Codex 的审批原因。具体内容取决于命令行工具和连接状态。预览和搜索结果不会写入角色数据。

<a id="history"></a>
### 搜索和恢复 Codex 与 Claude Code 会话

1. 打开 **Agents → 기록**（历史记录），选择对应的 AI。会话从新到旧加载，每页最多 50 条。
2. 尝试输入 `feature/checkout` 这样的分支名、角色名或首次请求中的短语。也可以搜索标题、文件夹、Space 名称和会话 ID。
3. 按回车键或点击 **이전 기록 검색**（搜索更早的记录），搜索会在找到下一页匹配结果时暂停。点击 **검색 중지**（停止搜索）后，读完当前页就会停止。

| 按钮 | 操作 |
|---|---|
| **이동**（跳转） | 切换到已关联该会话的终端。 |
| **재개**（恢复） | 在工作目录相同的本地 Space 中新建标签页，继续会话。 |
| **새 Space**（新建 Space） | 没有匹配的 Space 时，在原工作目录创建 Space 并继续会话。 |

将鼠标悬停在标题上可以查看完整目录和会话 ID。重新关联后会恢复之前的角色和[经验值](#xp)。

Codex 列出当前账号下未归档的本地会话。Claude Code 列出 `~/.claude/projects` 中的全部本地会话，包括在终端中直接启动的会话。如果原始目录已不存在，或已确认会话正在其他位置运行，则无法恢复。

### 🔁 重启后自动恢复

Herdr 或电脑重新启动后，会在原 Space 的新标签页中恢复上次打开的 Codex 和 Claude Code 会话。仅跟踪已关联会话的智能体，Herdr 运行期间手动关闭的智能体不会被重新打开。最多恢复 8 个最近 7 天内打开过的会话。可在 **AI 관리 → 재시작 후 에이전트 자동 재개**（重启后自动恢复智能体）中关闭。

<a id="characters"></a>
### 为智能体自定义角色和头像

![Herdr 侧边栏与角色编辑器，显示 Luna 的头像、等级和累计 Token 用量](docs/images/herdr-agent-party.png)

1. 打开 **AI 관리**（AI 管理），点击 **＋ 캐릭터**（添加角色），设置名字和头像，再点击 **저장**（保存）。对于已启动的智能体，可从卡片的 **⋯** 进入编辑。
2. 点击本地 Space 旁边的 **＋**，选择已保存的角色。新标签页会沿用该角色的名字和等级。
3. 想创建新角色时，从 **새 캐릭터로 실행**（以新角色启动）中选择 AI。恢复会话时优先使用之前保存的角色。

![创建角色、设置本地 Token 统计并在另一个 Space 中启动已保存的角色](docs/images/herdr-character-launch.png)

内置头像包括狐狸、猫头鹰、猫、嫩芽、兔子和机器人。点击 **내 이미지 선택**（选择自己的图片）可以导入大小不超过 5 MB、宽高均不超过 4,096 像素的 PNG 或 JPEG。图片副本保存在 Herdr 应用目录的 `data/agent-browser/portraits/` 中。修改会同步到使用同一角色的所有标签页。

<a id="xp"></a>
### Token 用量统计与角色经验值

每使用 **1,000 个 Token 可获得 1 XP**。点击 **⋯** 查看累计 Token 用量、升级还需多少 XP，以及与角色相伴的天数。

| 累计 | Lv.1 | Lv.2 | Lv.3 | Lv.4 | Lv.5 |
|---|---:|---:|---:|---:|---:|
| XP | 0 | 100 | 400 | 900 | 1,600 |
| Token | 0 | 10 万 | 40 万 | 90 万 | 160 万 |

例如，Luna 累计使用了 125 万个 Token，获得 1,250 XP，再获得 350 XP 就能升到 Lv.5。

扩展会记录每个会话中观察到的最高累计值，再按角色汇总。恢复同一会话不会重复计算用量。Claude Code 的父会话中每条回复只计一次。暂时无法获取用量时，原有 XP 会保留。

相伴天数从已知的最早会话开始日期和首次检测日期中较早的一天算起。保存的角色按相伴时间从长到短排列。

<a id="weapons"></a>
### 用武器查看智能体使用的模型

卡片、Space 列表和预览中会以武器的形式显示智能体当前使用的模型。模型越强，武器等级越高，推理强度显示为强化值。例如 `Opus 5.5 +2` 表示推理强度为 medium 的 Opus 5.5。将鼠标悬停在上面可以查看完整的模型 ID。

| 武器 | 等级 | 模型 |
| --- | --- | --- |
| 별빛 성검（星光圣剑） | 传说 | Claude Fable、Mythos · GPT Astra |
| 룬 전투도끼（符文战斧） | 英雄 | Claude Opus · GPT Sol、Pro |
| 기사의 장검（骑士长剑） | 稀有 | Claude Sonnet · GPT Terra 及其他 GPT |
| 강철 단검（钢制短剑） | 精良 | Claude Haiku · GPT Luna、Mini |
| 나무 몽둥이（木棍） | 普通 | 其他模型 |

强化值对应 low `+1`、medium `+2`、high `+3`、xhigh `+4`、max `+5`。模型信息读取自会话记录，因此会在智能体第一次回复后显示，并随 `/model` 切换而更新。

<a id="sessions"></a>
### 关联 Codex 会话并查看子智能体

只要 Herdr 窗口可见，Agent Browser 就会检查所有本地 Space，包括已折叠的 Space。发现新终端时以及之后大约每 20 秒，扩展会将终端标题和工作目录与共享 Codex 守护进程中打开的会话进行比对。只有唯一且一一对应时才自动关联。扩展不会向终端输入命令，也不会覆盖手动关联。

如果会话没有标题，或同一目录下有多个同名会话，请手动关联。

1. 在**父会话**的 Codex 终端中运行 `/status`。
2. 完整复制 **Session** ID，包括连字符。
3. 打开 **트리**（树状视图），点击对应终端的 **연결**（关联），选择 **Codex**。将 ID 粘贴到 **세션 ID**（会话 ID）中，再点击 **연결**。通过 **⋯** 可以更改已有的关联。

![子智能体树状视图和使用 Codex 会话 ID 关联父终端的对话框](docs/images/herdr-session-tree.png)

| 控件 | 操作 |
|---|---|
| Spaces 标题旁的 **＋** | 新建 Space。 |
| 单个 Space 旁的 **＋** | 在该 Space 中启动 AI 或已保存的角色。 |
| 终端名称 | 切换到对应终端。如果子终端没有独立窗格，则打开预览。 |
| 子智能体名称 | 查看最近的公开消息和工具调用记录。 |
| **정보**（资料）、卡片上的角色头像 | 打开智能体资料：等级和武器（模型）、正在运行的 Shell 及其 PID 和运行时长（可在此结束），以及最近执行的 Shell 命令和是否成功。**작업한 파일**（改动的文件）按时间倒序列出它创建或修改的文件，点击文件名或 **열기** 会在该标签页的 Herdr 编辑器中打开，也可用 **복사**（复制路径）、**Finder**/**탐색기**（资源管理器）和 **폴더 열기**（打开所在文件夹）定位。 |

<details>
<summary><strong>进程管理和刷新间隔</strong></summary>

进程窗口会显示运行进程的主机。在 macOS 和 Linux 上，**종료**（终止）发送 `SIGTERM`，**강제 종료**（强制终止）发送 `SIGKILL`。确认操作时，扩展会再次检查 PID 和归属关系。与父进程分离的任务如果保留了启动标识，也可能出现在列表中。远程主机或独立守护进程管理的任务不在此范围内。

Herdr 窗口可见时，扩展大约每 4 秒轮询一次已关联的本地会话和打开的详情页，每批最多 3 个。首次加载和状态变化时都会查询用量。工作中约每 30 秒刷新一次，其他状态约每 2 分钟刷新一次。Space 较多时可能需要更长时间。扩展通过最后一条公开回复中的韩语和英语问题来判断是否需要回复，因此可能漏掉部分请求。

</details>

<a id="file-location"></a>
## 用 File Path 定位 Codex 和 Claude Code 生成的文件

如果点击链接后文件在 **Codex 终端预览**中打开，请点击终端标题栏 **Codex** 旁边的 **파일 위치 P**（文件位置），或在预览中按 `p`。右侧会显示 **File path** 和完整路径，标题栏会出现 **Files** 和 **복사**（复制）。如果是本地文件，在 macOS 上还会显示 **Finder**，在 Windows 上显示 **탐색기**（文件资源管理器）。按 `c` 复制路径，再按 `p` 返回文件内容。

**Claude Code** 没有预览界面，因此 File Path 会单独显示智能体创建或修改的文件。同时安装了 Agent Browser 时，Claude 终端标题栏和 Files 面板标题旁会显示 **작업 파일 N**（改动的文件）。点击后会打开独立的 **改动文件浏览器** 窗口，而不是在终端上方放按钮。在左侧选择智能体（Claude Code·Codex），在中间选择文件，右侧会显示内容预览以及 **편집기에서 열기**（在编辑器中打开）、**경로 복사**（复制路径）、**Finder에서 보기**/**탐색기에서 보기** 和 **폴더 열기**（打开文件夹）。窗口可以拖动，关闭前一直停留在终端旁。也可以通过智能体资料中的 **브라우저로 보기** 打开。

- 点击 **Files** 会打开文件所在的目录，并在列表顶部高亮显示目标文件。如果已打开 Files 面板，请在面板中点击 **파일 위치 P**。
- **복사** 会复制包含文件名的绝对路径。**Finder** 会在 macOS 的 Finder 中选中该文件，**탐색기** 会在 Windows 的文件资源管理器中选中它。
- 点击 **작업 폴더**（工作目录）返回项目目录树。点击 **파일 위치**（文件位置）可再次跟随当前打开的文件。

只有 **File path** 可见时，扩展才能从 Codex 获取路径。**Herdr 编辑器**会直接提供文件路径。路径过长时，可将鼠标悬停在标题栏上查看完整内容。

File Path 会将兼容的面板复制为 `agent-browser-pane` 或 `agent-browser-sheet-pane`，以及 `agent-browser-files`。如果 Herdr 更新后面板结构发生变化，安装程序会保留无法集成的原始面板。

<a id="run-configs"></a>
## 用 Run Configurations 保存并启动服务

在命令面板中选择 **실행 구성 열기**（打开运行配置）。如果布局带有侧边面板，它也会成为面板中的一个标签页，点击窗口里的 **패널에 고정** 即可切换到该标签页。界面文字为韩语。

| 要做的事 | 操作 |
| --- | --- |
| 新建配置 | 点击 **+ 추가**（添加）并选择类型：Shell 命令、Gradle、Maven、Java（JAR 或主类）、Node 脚本、npm 脚本，或者一次启动多个配置的组合。 |
| 从项目导入 | 每当聚焦终端所在的项目（向上直到含 `.idea` 或 `.git` 的根目录）变化时自动读取。先列出 IntelliJ 的运行配置（`.idea/workspace.xml`、`.idea/runConfigurations`、`.run` 中的 Spring Boot、Gradle、npm）：Spring Boot 配置会变成该模块的 `bootRun`（Maven 为 `spring-boot:run`），并带上主类、Profile、VM 选项（作为 `JAVA_TOOL_OPTIONS`）、环境变量和 JDK。下面折叠的是 `package.json` 脚本和构建文件中的 Spring Boot、Quarkus 任务。▶ 保存并立即运行，**추가**（添加）只保存，两者都会选中项目要求的已安装版本（IntelliJ 项目 SDK、`.java-version`、`.nvmrc` 等）。**다시 찾기** 重新读取。 |
| 选择运行时版本 | JDK 从 `JAVA_HOME`、SDKMAN、IntelliJ（`~/.jdks`）、asdf、mise、Homebrew 和系统安装位置查找，Node 从 nvm、Volta、fnm、asdf、mise 查找。不选择时使用 Shell 的默认版本。 |
| 设置 Profile 和环境变量 | Profile 在 Java 类型中会成为 `SPRING_PROFILES_ACTIVE`，在 Node 类型中会成为 `NODE_ENV`。环境变量每行写一个 `KEY=值`，或者指定一个 `.env` 文件。两者重复时，以直接填写的值为准。 |
| 运行和调试 | ▶ 是运行，🐞 是调试。调试时 JVM 会在 5005 端口等待调试器，Node 会加上 `--inspect`。Shell 配置使用你为它保存的调试命令。 |

每次运行都是一个 Herdr 终端，所以关闭窗口后进程仍会继续，并在 Spaces 列表中显示在启动它的 Space 里当前选中的终端下方；窗口下半部分显示所选配置的最近输出。配置保存在 Herdr 应用主目录的 `run-configs.json` 中，工作目录不在当前项目内的配置会折叠到 **다른 프로젝트**（其他项目）下。只有 `name`、`cwd`、`command` 的旧条目会按 Shell 配置读取。需要 Python 3。

<a id="db-browser"></a>
## 用 DB Browser 连接数据库并查询

在命令面板中选择 **DB 브라우저 열기**（打开 DB 浏览器）。在 **+ 새 연결**（新建连接）中选择类型，填写主机、端口、用户和数据库。SQLite 只需选择文件。使用 IntelliJ 的项目可以用 **IntelliJ에서 가져오기** 导入 `.idea/dataSources.xml` 中的连接。

| 数据库 | 需要的程序 |
| --- | --- |
| MySQL、MariaDB | 命令行客户端 `mysql` 或 `mariadb` |
| PostgreSQL | `psql` |
| Oracle | `sqlplus` 或 SQLcl（`sql`） |
| SQLite | 不需要，Python 已自带。 |

- 在树中依次展开连接、Schema 和表。表每次显示 200 行。
- 有主键的表可以双击单元格修改。修改、删除和新增的行只是先做标记，点击 **적용**（应用）时才作为一个事务提交。只要有一条失败，就全部撤销。
- 在 **콘솔**（控制台）标签页中编写 SQL，按 <kbd>⌘</kbd><kbd>Enter</kbd> 或 <kbd>Ctrl</kbd><kbd>Enter</kbd> 执行。结果最多显示 5,000 行。
- 连接时会询问密码。连接成功后，密码保存在 macOS 钥匙串、为你的 Windows 账户加密的文件（DPAPI）或 Linux 的 `secret-tool` 中。密码不会写入连接列表，也不会作为命令行参数传递。在没有 `secret-tool` 的 Linux 上，每次重新打开 Herdr 都会再次询问。

Oracle 连接和 Windows 上的运行只通过了自动测试。如果在真实服务器上表现不同，请提交 Issue。

<a id="top-nav"></a>
## Top Navigator · 标签栏按钮

在标签栏的 **Files**、**Changes** 旁添加按钮。不改动 Herdr 原有的标签栏，而是让布局使用加了按钮的副本（`mods/top-nav-<标签栏>`）。

| 按钮 | 作用 |
| --- | --- |
| **Run** · **DB** | 打开或关闭 [Run Configurations](#run-configs) 或 [DB Browser](#db-browser) 面板。仅在安装了该功能时显示。 |
| **Git** | 原本没有任何布局显示的 Herdr 内置 Git 面板（分支图 · Fetch · Pull · Push · 提交）。安装 Top Navigator 后放入侧边面板。 |
| **토큰** | 安装了 [Token Dashboard](#token-dashboard) 时，打开或关闭该面板。此时 agent-usage 标签栏的 **Usage** 按钮会被去掉，因为仪表盘显示同样的剩余额度。 |
| **● 응답 N** · **● 완료 N** | 等待回复或批准的智能体（红色），以及在你没看时完成的智能体。悬停按等待时间从长到短列出，每次点击跳到下一个。没有时隐藏。 |
| **서버 N** | 安装 [Agent Ports](#agent-ports) 后，列出 Herdr 终端及其下程序监听的 TCP 端口。悬停后点击某行在浏览器中打开，点击 **터미널** 跳到运行它的终端。不包括智能体 CLI 自己的端口。每 10 秒检查一次。 |

如果 Herdr 更新后标签栏变化、找不到放按钮的位置，安装程序会保留原标签栏并给出提示。

<a id="token-dashboard"></a>
## Token Dashboard · 按项目查看 Token 用量和剩余额度

在侧边面板中按项目汇总 AI 命令行工具用掉的 Token。也可以在命令面板中用 **토큰 대시보드 열기** 打开。

| 区域 | 内容 |
| --- | --- |
| **잔여량**（剩余额度） | 每个已登录账号的限额窗口（例如 Claude 的 5 小时和 7 天）还剩百分之多少，以及多久后重置。数据来自 Herdr Agent Usage 的辅助程序（`usagebar`）；没有它时会给出提示。各服务只提供百分比，不提供 Token 数量。 |
| **프로젝트별 사용량**（按项目） | 按 **오늘**（今天）、**7일**、**30일** 显示新输入（IN）、输出（OUT）、缓存读取/写入和响应次数，分项目并给出合计。把鼠标悬停在某一行上可以看到文件夹和所用的工具。 |

- 项目指会话工作目录所属的 git 仓库。子目录和 worktree 计入该仓库；不在任何仓库中的文件夹自成一个项目。
- 只读取 Claude Code（`~/.claude/projects`）和 Codex（`~/.codex/sessions`）保存在本机的记录，不向外发送任何内容。每分钟刷新一次，也可以点 **새로고침**。
- 安装了 [Top Navigator](#top-nav) 时，用 **토큰** 按钮打开，标签栏上 Herdr 的 **Usage** 按钮会被去掉。Herdr 的 Usage 面板本身不变。需要 Python 3。

<a id="addons"></a>
## Agent Browser 附加组件

下面两项是 **Agent Browser 的附加组件**。请与它一起安装（例如 `--features agent-browser,agent-ports`），或在已安装 Agent Browser 时只添加附加组件。附加组件只会在 `mods/<名称>` 中安装 Python 辅助脚本，不修改布局和 Agent Browser 的文件。Agent Browser 会在 30 秒内发现该文件夹并启用对应界面，无需重启 Herdr。删除该文件夹即可卸载。

<a id="agent-ports"></a>
### 🔌 Agent Ports · 直接打开智能体开启的端口

找出智能体启动的 Shell（`npm run dev`、`./gradlew bootRun` 等）及其子进程监听的 TCP 端口，以 **:5173** 这样的标签显示在 Spaces 的 Shell 行和智能体卡片上。点击即可在默认浏览器中打开 `http://localhost:5173`。

- 每 5 秒随 Shell 列表一起检查。macOS 和 Linux 使用 `lsof`（没有时用 `ss`），Windows 使用 `netstat`。
- 只针对在本机运行的智能体。

<a id="agent-conflicts"></a>
### ⚠️ Agent Conflicts · 多个智能体修改同一文件时提醒

同时运行多个智能体时，找出**最近 12 小时内被两个及以上智能体修改的文件**。

- 相关智能体的卡片显示 **⚠ 충돌 N**（冲突），Spaces 行显示 **⚠ N**；悬停可查看文件和其他智能体。
- 新冲突只提醒一次。打开 Herdr 时已存在的冲突只显示标记。
- 改动文件浏览器会在这些文件旁标出 ⚠，选中后显示其他智能体的名称。
- 每 15 秒从本机的 Claude Code 和 Codex 会话记录检查。仅通过 Shell 命令修改的文件不计入。

<a id="troubleshooting"></a>
## 常见问题

**为什么 Codex 的 Token 用量是空的？** 先检查[会话关联](#sessions)。打开 **AI 관리 → Codex 로컬 토큰 집계**（Codex 本地 Token 统计），将 **꺼짐**（关闭）切换为 **켜짐**（开启）。此选项默认关闭。启用后，只有常规查询没有返回用量时，才会从本地日志读取已关联的会话 ID 和最新的累计 Token 数。

**为什么预览中出现了 HTML 标签？** Codex 可能会显示 Markdown 源文件。`<h1>` 和 `<img>` 等标签属于文档内容。按 `p` 即可查看文件路径。

**为什么远程会话缺少详情？** 远程 Space 可以显示 Herdr 提供的终端和父子关系。内部线程查询和会话钩子在本地运行。

<a id="adapters"></a>
## 支持的命令行工具和自定义适配器

Codex 已默认注册。要添加其他工具，请打开 **AI 관리 → ＋ AI 추가**（添加 AI），保存显示名称、启动命令和适配器。命令支持带引号的参数，例如 `codex --model "MODEL"`，也支持 JSON 字符串数组。如果需要 Shell 展开，请使用包装脚本。

| 适配器 | 使用方法和范围 |
|---|---|
| **Codex** | 使用相同的 CLI 和 `CODEX_HOME`。扩展通过实验性的 App Server 查询已关联父线程下的各级子线程。如果没有共享守护进程，就会使用最后一轮记录，异常退出后状态可能会延迟更新。 |
| **Claude Code** | 输入命令 `claude` 并选择 Claude Code 适配器。只有从侧边栏启动的会话会加载专用插件。在终端中直接启动的 `claude` 也会在约 20 秒内自动关联，并统计 Token 用量。原有设置和参数会保留，会话事件存放在 Herdr 应用目录的 `data/agent-browser/claude/` 下。 |
| **터미널만**（仅终端） | 显示已注册的 CLI 和通过 `hc run` 创建的子终端。 |
| **외부 어댑터**（外部适配器） | 通过本地可执行文件提供任务关系、状态、活动记录以及可选的 XP 数据。 |

<details>
<summary><strong>外部适配器的 JSON 协议</strong></summary>

注册可执行文件的绝对路径，然后通过 **연결**（关联）指定会话。适配器以当前用户的权限运行，每次调用从标准输入读取一个 JSON 对象。

```json
{"version":1,"session":"root-session","detail":null}
```

将一个 JSON 对象写入标准输出。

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

- 点击子节点时，请求的 `detail` 字段会包含该节点的 ID。验证节点属于指定会话后，在响应的 `detail` 中以字符串数组返回活动记录。
- 节点的 `task` 显示在第二行。支持的状态有 `working`、`blocked`、`idle`、`done`、`error` 和 `unknown`。
- 仅在父会话等待回复时设置 `"rootStatus": "blocked"`。失败时请返回非零退出码。
- 可选的 `totalTokens` 是累计 Token 数，类型为整数。`startedAt` 是会话开始时间，使用 Unix 毫秒时间戳。请省略未知值。
- 可选的 `preview` 支持 `task`、`update`、`activity`、`result`、`branch` 和 `turnAt`（本轮开始时间，Unix 毫秒时间戳）。等待审批时将 `wait` 设为 `approval`，等待输入时设为 `input`，并在 `reason` 中提供原因或问题。请只包含适合展示的内容。

</details>

<details>
<summary><strong>添加功能、运行测试和打包发布</strong></summary>

1. 将文件放在 `mods/<feature-id>/` 目录中，例如 `mods/clock/`。
2. 参考 `install.py` 中的 `add_browser` 和 `add_file_locations`，将功能接入布局。仅在 `update` 为真时向 `files` 添加文件。更新其他功能时也要保留已有的布局连接。
3. 在 `FEATURES` 末尾追加 `"clock": Feature("Clock", "Clock display", ("clock",), add_clock)`。现有 ID 和编号保持不变，新功能会成为第 5 项，并自动包含在全部安装选项中。
4. 更新各语言版本的 README 和安装程序测试。打包脚本会自动包含 `mods/` 下的 Python、JS、JSON 和 SVG 文件。如需其他格式，请在 `scripts/package.py` 中注册。

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.mjs
python3 scripts/package.py
```

打包结果位于 `dist/herdr-mods.zip`。[GitHub Actions](https://github.com/SeongMyeong/herdr-mods/actions/workflows/release.yml) 会在推送和拉取请求时运行测试并打包。推送 `v0.1.0` 这样的版本标签后，验证过的 ZIP 会附加到 [GitHub Releases](https://github.com/SeongMyeong/herdr-mods/releases)。

</details>

如果 Herdr Mods 能帮你更轻松地管理多个智能体，欢迎在 GitHub 上点个 Star。[提交问题](https://github.com/SeongMyeong/herdr-mods/issues)时请附上操作系统、布局和复现步骤。分享截图前，请遮盖私人路径和提示词。
