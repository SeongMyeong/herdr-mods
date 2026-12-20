# Herdr Mods

[English](README.md) · [한국어](README.ko.md) · **日本語** · [简体中文](README.zh-CN.md)

**Herdr の複数の Space で動く Codex CLI と Claude Code のセッションを一覧できます。** 返答待ちの AI コーディングエージェントをクリックすると、そのターミナルに移動します。キャラクターごとの[トークン使用量](#xp)を確認したり、Git ブランチ名で[過去のセッションを再開](#history)したり、プレビューから[生成したファイルの場所](#file-location)を調べたりできます。

[ZIP をダウンロード](https://github.com/SeongMyeong/herdr-mods/archive/refs/heads/main.zip) · [インストール](#install) · [Agent Browser](#browser) · [File Path](#file-location) · [よくある質問](#troubleshooting)

![Herdr のサイドバーに作業中のエージェントが2件、返答待ちが1件。中央に作業のプレビュー、右にセッション履歴](docs/images/herdr-preview-history.png)

*ルナは決済処理を確認中で、ミルはボタンの色について質問しています。ミルをクリックすると `design-kit` で返答できます。右の履歴からはノヴァのリリースノート作成を再開できます。画面例では比較のために2枚のプレビューと履歴を並べています。*

[Herdr](https://github.com/herdrdev/herdr-app) 向けのコミュニティ製 Mod です。すべてを同じレイアウトで使うことも、必要な機能だけを選んで[後から追加](#update)することもできます。

| 番号 | 機能 | できること |
|:---:|---|---|
| **1** | [Agent Browser](#browser) | エージェントとサブエージェントの進捗確認、トークン使用量の集計、アバターの変更、セッション履歴の検索 |
| **2** | [File Path](#file-location) | 生成したファイルを Herdr の Files で表示、絶対パスをコピー、Finder やエクスプローラーで選択 |
| **3** | [Run Configurations](#run-configs) | サーバーの起動方法を保存し、JDK や Node のバージョンとプロファイルを指定して実行、デバッグ |
| **4** | [DB Browser](#db-browser) | MySQL、MariaDB、PostgreSQL、Oracle、SQLite に接続し、テーブルの閲覧と編集、SQL の実行 |
| **0** | すべて | 今回の配布版に含まれる機能をすべてインストール |

<a id="install"></a>
## macOS、Linux、Windows でのインストール

Herdr デスクトップ版と Python 3.9 以降が必要です。Agent Browser を使う場合は `hc` CLI も用意してください。初回は Herdr を起動して標準レイアウトを作成し、そのまま開いておきます。

1. [ソース ZIP](https://github.com/SeongMyeong/herdr-mods/archive/refs/heads/main.zip) をダウンロードして展開します。
2. macOS では **Herdr에 적용.command**、Windows では **install-windows.cmd** をダブルクリックします。どの OS でも、展開したフォルダでターミナルを開き、次のコマンドを実行できます。
3. `1`、`2`、`0` のいずれかを入力して Enter キーを押します。インストーラーが選んだ Mod を確認し、専用レイアウトに切り替えます。

```sh
python3 install.py --menu --activate   # macOS · Linux
py install.py --menu --activate        # Windows
```

<details>
<summary><strong>Windows での準備と違い</strong></summary>

- [python.org](https://www.python.org/downloads/) のインストーラーで **Add python.exe to PATH** にチェックを入れてください。Agent Browser はバックグラウンドで `python` を実行するため、`py` ランチャーだけでは動作しません。
- インストーラーは `%LOCALAPPDATA%\Programs\herdr-app` から Herdr を探し、ウィンドウが開いていなければ起動します。PowerShell で別のプロファイルを使うには `$env:HERDR_APP_HOME` を設定します。
- Claude Code のセッションフックは、Windows 版 Claude Code が使う Git Bash で実行されます。
- プロセス画面の **종료** と **강제 종료** は、どちらもプロセスをすぐに終了します。親から切り離された処理は表示されません。
- Herdr が WSL 内で実行するターミナルでは、セッションの詳細を表示できません。
- Windows 対応は追加されたばかりです。お使いの環境で動作が異なる場合は [Issue でお知らせください](https://github.com/SeongMyeong/herdr-mods/issues)。

</details>

インストーラーと追加のボタンは主に韓国語で表示されます。このガイドでは画面上の表記に日本語訳を添えています。`1,2` は指定した2つ、`0` または `all` は全機能を選択します。`q` でキャンセルできます。

> [!IMPORTANT]
> **Agent Browser** を選ぶと、既定で Codex の `hooks.json` に `SessionStart` フックが追加されます。新しいセッションを始める前に Codex で `/hooks` を開き、コマンドを確認して信頼済みに設定してください。追加を省くには `--no-codex-hook` を付けます。すでに開いているセッションも[自動検出](#sessions)の対象です。**File Path** だけを選んだ場合、Codex の設定と既存のサイドバーはそのままです。

<a id="update"></a>
### 機能の追加とアップデート

同じ Herdr プロファイルで新版のインストーラーを実行します。`[설치됨]` はインストール済みを示します。選択した機能だけが追加または更新されます。初回に `1`、次回に `2` を選べば両方を使えます。新機能も含めてすべて更新するには `0` を選びます。

<details>
<summary><strong>コマンドラインのオプション、プロファイル、元のレイアウトへの戻し方</strong></summary>

```sh
# 選択できる機能とインストール状況を表示
python3 install.py --list

# 以下のコマンドから1つ選んで実行
python3 install.py --features 1 --activate
python3 install.py --features 2 --activate
python3 install.py --features all --activate
```

- 番号の代わりに `--features agent-browser`、`--features file-path`、`--features agent-browser,file-path` も使えます。
- `--activate` を省略すると、ファイルのインストール後にレイアウト切り替え用のコマンドが表示されます。自動化する場合は `--features` を明示してください。対話できない環境で選択を省略すると、インストール済みの機能が更新されます。初回は Agent Browser のみが入ります。
- 現在のレイアウトが対応していない場合は `--layout main` を追加します。Agent Browser には同じ階層の Spaces と Agents ブロック、File Path には対応するターミナルヘッダーまたは Files パネルが必要です。
- 初回に Agent Browser を含めると `agent-browser`、File Path のみの場合は `herdr-custom` というレイアウトが作られます。機能を追加しても名前は変わりません。元に戻すには Herdr で以前のレイアウトを選びます。
- インストール先は `HERDR_APP_HOME`、`$XDG_CONFIG_HOME/herdr-app`、`~/.config/herdr-app` の順に決まります。別のプロファイルは `--app-home` と `--codex-home` で指定します。同じ Herdr プロファイルを使えばキャラクターとお気に入りを引き継げます。

[Herdr のレイアウトと Mod のガイド](https://github.com/herdrdev/herdr-app/blob/master/docs/mods.md)

</details>

<a id="browser"></a>
## Agent Browser で AI エージェントの稼働状況を確認する

<p align="center">
  <img src="docs/images/herdr-banner.svg" width="100%" alt="Codex、Claude Code、独自の CLI に対応する Herdr Agent Browser">
</p>

[作業のプレビュー](#preview) · [セッション履歴](#history) · [キャラクター](#characters) · [トークン使用量](#xp) · [セッションの接続](#sessions) · [アダプター](#adapters)

**Spaces** にはプロジェクトが1行ずつ並びます。☆ でよく使う Space を固定し、**트리**（ツリー）でターミナルとサブタスクを展開します。**간단히**（簡易表示）で折りたたんでも **Agents** は更新されます。

| 画面例の表示 | 意味 |
|---|---|
| 🟡 **작업 중 2** | 2体が作業中。通常のシェルと待機中の AI は含みません。 |
| 🔴 **요청중 1** | 1体が返答または承認を待っています。 |
| 🟣 **서브 2** | サブエージェントが2体稼働中。親とは別に数えます。 |

作業中のエージェントを先頭に、返答待ち、エラー、サブエージェントが作業中の親が続きます。**활동만**（アクティブのみ）でこれらに絞れます。**전체**（すべて）では完了・待機中のカードも全 Space から集め、最後に作業を終えた順に表示します。結果を開いても順番は変わりません。完了時刻が不明なカードは末尾に並びます。

<a id="preview"></a>
### 進捗と承認リクエストを確認する

キャラクターにポインターを合わせると、作業ディレクトリ、Git ブランチ、レベル、XP が表示されます。[セッションを接続](#sessions)すると作業の詳細も確認できます。

| 状態 | カードに表示される内容 |
|---|---|
| 作業中 | 現在の依頼、経過時間、進捗、ツールの実行状況 |
| 承認待ち | 取得できた理由やツール名。キャラクターをクリックしてターミナルで承認できます。 |
| 返答待ち | 返答が必要な質問。種類を判別できない場合は **요청중** と表示されます。 |
| 完了 | 最後の公開回答からコードブロックを除いた最大220文字。追加の AI 呼び出しはありません。 |

Codex の承認理由は、接続したターミナルの確認画面に表示された場合に限り取得します。詳細は CLI と接続状況により異なります。プレビューと検索結果はキャラクターのデータに保存されません。

<a id="history"></a>
### Codex と Claude Code のセッションを検索して再開する

1. **Agents → 기록**（履歴）を開き、対象の AI を選びます。新しい順に1ページあたり最大50件が読み込まれます。
2. `feature/checkout` などのブランチ名、キャラクター名、最初の依頼の一部を入力します。タイトル、フォルダ、Space 名、セッション ID でも検索できます。
3. Enter キーか **이전 기록 검색**（過去の履歴を検索）で一致する履歴をさらに探します。**검색 중지**（検索を停止）を押すと、現在のページを読み終えたところで止まります。

| ボタン | 動作 |
|---|---|
| **이동**（移動） | 接続済みのターミナルに移動します。 |
| **재개**（再開） | 作業ディレクトリが同じローカル Space の新しいタブで再開します。 |
| **새 Space**（新規 Space） | 一致する Space がない場合、元のディレクトリに Space を作ります。 |

タイトルにポインターを合わせると、ディレクトリのフルパスとセッション ID が表示されます。再接続すると以前のキャラクターと [XP](#xp) が復元されます。

Codex では現在のアカウントでアーカイブしていないローカルの会話が対象です。Claude Code では `~/.claude/projects` のローカルセッションをすべて表示し、ターミナルで直接起動した会話も含みます。元のディレクトリがない場合や、別の場所で実行中とわかっている場合は再開できません。

### 🔁 再起動後の自動再開

Herdr やコンピューターを再起動すると、最後に開いていた Codex と Claude Code のセッションを元の Space の新しいタブで再開します。セッションが接続されたエージェントだけが対象で、Herdr の起動中に自分で閉じたエージェントは再開しません。直近7日以内に開いていたセッションを最大8件まで再開します。**AI 관리 → 재시작 후 에이전트 자동 재개**（再起動後にエージェントを自動再開）でオフにできます。

<a id="characters"></a>
### エージェントのキャラクターを作る

![Herdr サイドバーと、ルナのアイコン、レベル、累計トークンを表示したキャラクター編集画面](docs/images/herdr-agent-party.png)

1. **AI 관리**（AI 管理）で **＋ 캐릭터**（キャラクター追加）を選び、名前と画像を決めて **저장**（保存）を押します。起動済みのエージェントはカードの **⋯** から編集できます。
2. ローカル Space の横の **＋** から保存したキャラクターを選びます。名前とレベルを引き継いで新しいタブで起動します。
3. 新しく作る場合は **새 캐릭터로 실행**（新しいキャラクターで起動）から AI を選びます。セッションの再開時は以前のキャラクターが優先されます。

![キャラクターの作成、ローカルでのトークン集計の設定、別の Space での起動](docs/images/herdr-character-launch.png)

キツネ、フクロウ、ネコ、芽、ウサギ、ロボットから選べます。**내 이미지 선택**（自分の画像を選択）では縦横ともに4,096ピクセル以内、5 MB 以下の PNG または JPEG を取り込めます。画像は Herdr のアプリホームの `data/agent-browser/portraits/` にコピーされます。編集内容は同じキャラクターを使うすべてのタブに反映されます。

<a id="xp"></a>
### トークン使用量と経験値

**1,000トークンごとに 1 XP** がたまります。**⋯** で累計トークン数、次のレベルまでの XP、一緒に過ごした日数を確認できます。

| 累計 | Lv.1 | Lv.2 | Lv.3 | Lv.4 | Lv.5 |
|---|---:|---:|---:|---:|---:|
| XP | 0 | 100 | 400 | 900 | 1,600 |
| トークン | 0 | 10万 | 40万 | 90万 | 160万 |

たとえば、ルナは125万トークンで 1,250 XP を獲得しています。あと 350 XP で Lv.5 です。

セッションごとに記録した累計の最大値をキャラクター単位で合算します。同じセッションを再開しても使用量は重複しません。Claude Code では親セッションの応答を1回ずつ数えます。使用量を取得できない間も既存の XP は保持されます。

一緒に過ごした日数は、確認できた最初のセッション開始日と初回検出日の早い方から数えます。保存したキャラクターは付き合いの長い順に並びます。

<a id="weapons"></a>
### モデルを武器で確認する

カード、Space の一覧、プレビューに、エージェントが使っているモデルが武器として表示されます。性能の高いモデルほど等級の高い武器を持ち、推論の強さは強化値として付きます。たとえば `Opus 5.5 +2` は推論 medium の Opus 5.5 です。マウスを重ねると正確なモデル ID を確認できます。

| 武器 | 等級 | モデル |
| --- | --- | --- |
| 별빛 성검(星の聖剣) | 伝説 | Claude Fable、Mythos · GPT Astra |
| 룬 전투도끼(ルーンの戦斧) | 英雄 | Claude Opus · GPT Sol、Pro |
| 기사의 장검(騎士の長剣) | 希少 | Claude Sonnet · GPT Terra とその他の GPT |
| 강철 단검(鋼の短剣) | 高級 | Claude Haiku · GPT Luna、Mini |
| 나무 몽둥이(木の棍棒) | 一般 | その他のモデル |

強化値は low `+1`、medium `+2`、high `+3`、xhigh `+4`、max `+5` です。モデルはセッションの記録から読むため、エージェントが最初に応答した後に表示され、`/model` で切り替えると追従します。

<a id="sessions"></a>
### Codex セッションを接続してサブエージェントを確認する

Herdr のウィンドウが表示されている間は、折りたたんだ Space を含むすべてのローカル Space が対象です。新しいターミナルを検出したときと約20秒ごとに、タイトルと作業ディレクトリを共有 Codex デーモン上の会話と照合します。1対1で一致した場合だけ自動接続します。ターミナルへの入力は行わず、手動で接続したセッションは維持します。

タイトルがない場合や同じフォルダに同名の会話が複数ある場合は、手動で接続します。

1. **親**の Codex ターミナルで `/status` を実行します。
2. **Session** の ID をハイフンも含めてすべてコピーします。
3. **트리**（ツリー）で対象ターミナルの **연결**（接続）を押し、**Codex** を選びます。**세션 ID**（セッション ID）に貼り付け、**연결** を押します。接続先の変更には **⋯** を使います。

![サブエージェントのツリーと、Codex のセッション ID で親ターミナルを接続するダイアログ](docs/images/herdr-session-tree.png)

| 操作 | 動作 |
|---|---|
| Spaces 見出しの **＋** | 新しい Space を作ります。 |
| 各 Space の **＋** | AI または保存したキャラクターを起動します。 |
| ターミナル名 | そのターミナルに移動します。ペインのない子ターミナルはプレビューで開きます。 |
| サブエージェント名 | 直近の公開メッセージとツールの実行状況を表示します。 |
| **정보**（プロフィール）、カードのキャラクター画像 | エージェントのプロフィールを開きます。レベルと武器（モデル）、実行中のシェルと PID・実行時間（ここから終了も可能）、最近実行したシェルコマンドと成否を表示します。**작업한 파일**（作業したファイル）には作成・編集したファイルが新しい順に並び、**열기**（そのタブの Herdr エディターで開く）、**복사**（パスをコピー）、**Finder**/**탐색기**（エクスプローラー）で場所を確認できます。 |

<details>
<summary><strong>プロセスの終了と更新間隔</strong></summary>

プロセス画面で実行先のマシンを確認できます。macOS と Linux では、**종료**（終了）は `SIGTERM`、**강제 종료**（強制終了）は `SIGKILL` を送信します。確認時に PID と所有関係を再チェックします。親から切り離された処理も起動時の識別子が残っていれば表示されます。別のデーモンやリモートマシンに任せた処理は対象外です。

Herdr の表示中は接続済みのローカルセッションと開いている詳細画面を約4秒ごとに最大3件ずつ確認します。使用量は初回と状態変化時のほか、作業中は約30秒、それ以外は約2分ごとに取得します。Space が多いと時間がかかる場合があります。返答待ちの判定には最後の公開回答に含まれる韓国語と英語の質問を使うため、検出できない場合があります。

</details>

<a id="file-location"></a>
## File Path で Codex と Claude Code が作ったファイルの場所を調べる

リンク先が **Codex ターミナル内のプレビュー**で開いたら、上部の **Codex** の隣にある **파일 위치 P**（ファイルの場所）をクリックするか、`p` を押します。右側に **File path** が表示され、上部に **Files** と **복사**（コピー）、ローカルファイルでは macOS の **Finder** または Windows の **탐색기**（エクスプローラー）も表示されます。`c` でパスをコピーし、もう一度 `p` を押すとファイルの内容に戻ります。

**Claude Code** にはプレビュー画面がないため、エージェントが作成・編集したファイルをたどります。Agent Browser も入っていれば、Claude ターミナルの上部に **작업 파일 N**（作業したファイル）が表示されます。クリックすると最新のファイルが選ばれ、<kbd>‹</kbd> <kbd>›</kbd> で変更したファイルだけを順に移動できます。選んだファイルには **열기**（このタブのエディターで開く）、**Files**、**복사**（コピー）、**Finder**/**탐색기** が付き、Files パネルもその場所に移動して強調表示します。<kbd>✕</kbd> で元の作業フォルダーに戻ります。

- **Files** を押すとファイルがあるフォルダが開き、先頭に対象ファイルが強調表示されます。Files を先に開いた場合は、そこで **파일 위치 P** を押してください。
- **복사** はファイル名を含む絶対パスをコピーします。**Finder** は macOS の Finder で、**탐색기** は Windows のエクスプローラーでファイルを選択します。
- **작업 폴더**（作業フォルダ）でプロジェクトのツリーに戻り、**파일 위치**（ファイルの場所）で開いているファイルを再び追跡します。

Codex からパスを取得できるのは **File path** の表示中のみです。**Herdr エディター**はパスを直接提供します。長いパスはヘッダーにポインターを合わせて確認できます。

File Path は対応するパネルを `agent-browser-pane` または `agent-browser-sheet-pane` と `agent-browser-files` に複製します。Herdr の更新で構造が変わり、連携できないパネルは元のまま残ります。

<a id="run-configs"></a>
## Run Configurations でサーバーの起動方法を保存する

コマンドパレットで **실행 구성 열기**(実行構成を開く)を選びます。サイドパネルのあるレイアウトではパネルのタブにもなり、ウィンドウの **패널에 고정** を押すとそのタブに移ります。画面の表示は韓国語です。

| やりたいこと | 操作 |
| --- | --- |
| 構成を作る | **+ 추가**(追加)を押して種類を選びます。シェルコマンド、Gradle、Maven、Java(JAR またはメインクラス)、Node スクリプト、npm スクリプト、複数の構成をまとめて起動するグループがあります。 |
| プロジェクトから取り込む | **감지**(検出)を押すと、Space のフォルダとその直下のフォルダから `package.json` のスクリプトと、Gradle、Maven の Spring Boot、Quarkus タスクを探します。**추가**(追加)を押すと、`.nvmrc` や `.java-version` に合うインストール済みのバージョンも指定されます。 |
| ランタイムのバージョンを選ぶ | JDK は `JAVA_HOME`、SDKMAN、IntelliJ(`~/.jdks`)、asdf、mise、Homebrew、システムの場所から、Node は nvm、Volta、fnm、asdf、mise から探します。選ばなければシェルの既定のバージョンを使います。 |
| プロファイルと環境変数 | プロファイルは Java 系では `SPRING_PROFILES_ACTIVE`、Node 系では `NODE_ENV` になります。環境変数は `KEY=値` を 1 行に 1 つ書くか、`.env` ファイルを指定します。重なった場合は直接書いた値を使います。 |
| 実行とデバッグ | ▶ は実行、🐞 はデバッグです。デバッグでは JVM をポート 5005 で待ち受けさせ、Node には `--inspect` を付けます。シェル構成では保存しておいたデバッグ用コマンドを使います。 |

起動したプロセスは Herdr のターミナルなので、ウィンドウを閉じても動き続けます。下半分には選んだ構成の最近の出力が表示されます。構成は Herdr アプリホームの `run-configs.json` に保存します。`name`、`cwd`、`command` だけの古い項目はシェル構成として読み込みます。Python 3 が必要です。

<a id="db-browser"></a>
## DB Browser でデータベースに接続する

コマンドパレットで **DB 브라우저 열기**(DB ブラウザを開く)を選びます。**+ 새 연결**(新しい接続)で種類、ホスト、ポート、ユーザー、データベースを入力します。SQLite はファイルを選ぶだけです。IntelliJ を使うプロジェクトでは `.idea/dataSources.xml` の接続を **IntelliJ에서 가져오기** で取り込めます。

| データベース | 必要なプログラム |
| --- | --- |
| MySQL、MariaDB | コマンドラインクライアントの `mysql` または `mariadb` |
| PostgreSQL | `psql` |
| Oracle | `sqlplus` または SQLcl(`sql`) |
| SQLite | 不要です。Python に含まれています。 |

- ツリーで接続、スキーマ、テーブルの順に開きます。テーブルは 200 行ずつ表示します。
- 主キーのあるテーブルでは、セルをダブルクリックして編集できます。編集、削除、行の追加は印を付けるだけで、**적용**(適用)を押したときに 1 つのトランザクションとして送ります。1 つでも失敗するとすべて取り消されます。
- **콘솔**(コンソール)タブで SQL を書き、<kbd>⌘</kbd><kbd>Enter</kbd> または <kbd>Ctrl</kbd><kbd>Enter</kbd> で実行します。結果は 5,000 行まで表示します。
- パスワードは接続するときに尋ねます。接続に成功すると、macOS のキーチェーン、Windows アカウント用に暗号化したファイル(DPAPI)、Linux の `secret-tool` のいずれかに保存します。接続一覧のファイルには書かず、コマンドの引数としても渡しません。`secret-tool` のない Linux では、Herdr を開き直すたびに尋ねます。

Oracle への接続と Windows での動作は、自動テストでのみ確認しています。実際のサーバーで動作が違う場合は Issue でお知らせください。

<a id="troubleshooting"></a>
## よくある質問

**Codex のトークン使用量が空のままです。** まず[セッションの接続](#sessions)を確認します。**AI 관리 → Codex 로컬 토큰 집계**（Codex のローカルトークン集計）で **꺼짐**（オフ）を **켜짐**（オン）に切り替えます。既定では無効です。有効にすると、通常の照会で使用量が取得できないときだけ、ローカルのログから接続したセッションの ID と最新の累計を読み取ります。

**プレビューに HTML タグが表示されます。** Codex では Markdown の原文が表示される場合があります。`<h1>` や `<img>` は文書に含まれるタグです。`p` でパスを表示できます。

**リモートのセッションで詳細が表示されません。** リモート Space には Herdr が提供するターミナルと親子関係が表示されます。内部スレッドの照会とセッションフックはローカルで動作します。

<a id="adapters"></a>
## 対応 CLI とカスタムアダプター

Codex は登録済みです。ほかのツールは **AI 관리 → ＋ AI 추가**（AI を追加）で表示名、起動コマンド、アダプターを保存します。コマンドは `codex --model "MODEL"` のように引用符を使った引数や JSON の文字列配列に対応します。シェル展開が必要な場合はラッパースクリプトを登録してください。

| アダプター | 動作 |
|---|---|
| **Codex** | 同じ CLI と `CODEX_HOME` を使います。実験的な App Server を通して接続先の親スレッド配下を照会します。共有デーモンがない場合は最後のターンを参照するため、異常終了の直後は反映が遅れることがあります。 |
| **Claude Code** | コマンドに `claude` を入力して Claude Code アダプターを選びます。サイドバーから起動したセッションだけが専用プラグインを読み込みます。ターミナルで直接起動した `claude` も 20 秒ほどで自動的に接続され、トークン使用量が集計されます。既存の設定と引数を維持し、イベントは Herdr のアプリホームの `data/agent-browser/claude/` に保存します。 |
| **터미널만**（ターミナルのみ） | 登録した CLI と `hc run` で作成した子ターミナルを表示します。 |
| **외부 어댑터**（外部アダプター） | ローカルの実行ファイルからタスクの親子関係、状態、活動履歴、任意の XP データを取得します。 |

<details>
<summary><strong>外部アダプターの JSON 仕様</strong></summary>

実行ファイルの絶対パスを登録し、**연결**（接続）でセッションを接続します。アダプターはユーザーの権限で動作し、呼び出しごとに標準入力から JSON オブジェクトを1つ読み取ります。

```json
{"version":1,"session":"root-session","detail":null}
```

標準出力に JSON オブジェクトを1つ返します。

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

- 子をクリックすると `detail` にその ID が渡されます。指定されたセッション配下であることを検証し、活動履歴を文字列配列で `detail` に返します。
- 各ノードの `task` は2行目に表示されます。状態は `working`、`blocked`、`idle`、`done`、`error`、`unknown` に対応します。
- 親が返答待ちの間だけ `"rootStatus": "blocked"` を設定します。失敗時はゼロ以外の終了コードを返します。
- 任意の `totalTokens` は累計トークン数を整数で指定します。`startedAt` はセッション開始時刻を Unix 時間のミリ秒で指定します。不明な値は省略します。
- 任意の `preview` には `task`、`update`、`activity`、`result`、`branch`、`turnAt`（ターン開始時刻、Unix 時間のミリ秒）を指定できます。承認待ちなら `wait` を `approval`、入力待ちなら `input` にし、`reason` に理由や質問を入れます。画面に表示してよい情報だけを含めてください。

</details>

<details>
<summary><strong>機能の追加、テスト、リリースの準備</strong></summary>

1. `mods/clock/` などの `mods/<feature-id>/` にファイルを配置します。
2. `install.py` の `add_browser` と `add_file_locations` を参考にレイアウトと連携させます。`update` が真のときだけ `files` にファイルを追加し、他の機能の更新中もレイアウトとの連携を維持します。
3. `FEATURES` の末尾に `"clock": Feature("Clock", "Clock display", ("clock",), add_clock)` を追加します。既存の ID と番号は維持され、新しい機能は5番と全機能の選択肢に入ります。
4. 各言語の README とインストーラーのテストを更新します。`mods/` 配下の Python、JS、JSON、SVG は自動で同梱されます。他の形式は `scripts/package.py` に追加します。

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.mjs
python3 scripts/package.py
```

出力先は `dist/herdr-mods.zip` です。[GitHub Actions](https://github.com/SeongMyeong/herdr-mods/actions/workflows/release.yml) がプッシュとプルリクエストでテストとパッケージ作成を実行します。`v0.1.0` などのバージョンタグをプッシュすると、検証済みの ZIP が [GitHub Releases](https://github.com/SeongMyeong/herdr-mods/releases) に添付されます。

</details>

Herdr Mods が役に立ったら、GitHub で Star を付けていただけるとうれしいです。[不具合の報告](https://github.com/SeongMyeong/herdr-mods/issues)には OS、レイアウト、再現手順を添えてください。スクリーンショットを共有する前に、個人のパスやプロンプトを隠してください。
