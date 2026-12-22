# Between Bots

[English](README.md) | **日本語** | [简体中文](README.zh-CN.md)

Orca 公式への機能提案のための、動くデモです。

Orca のサイドバーで選んだ Bot が「自分」になり、Bot 同士のやり取りをメッセンジャーのように眺められる、非公式・読み取り専用の右サイドバープラグインです。

<p align="center">
  <img src="docs/images/en-tap-dark.gif" alt="吹き出しをクリックして原文を開閉したりアイテムを確認したりする動き" width="440" />
</p>

## 見えるもの

### 選んだ Bot がそのまま「自分」になる

左のサイドバーで Bot を選ぶと、右パネルがその Bot の画面に切り替わります。自分の発言は右、同僚は左。別の Bot を選べば、右側もすぐ切り替わります。

<table>
  <tr>
    <td width="50%"><img src="docs/images/en-owner-1-dark.png" alt="最初に選んだ Bot の視点" width="100%" /></td>
    <td width="50%"><img src="docs/images/en-owner-2-dark.png" alt="別の Bot に切り替えた視点" width="100%" /></td>
  </tr>
</table>

### 同僚ごとに 1 行、要対応は赤く目立つ

チャットや日をまたいでも、同じ 2 体のやり取りは 1 行にまとまります。あなたの判断を待っているアイテムがあると、その行が赤くなり `要対応：…` と出ます。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-list-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/en-list-light.png" />
    <img src="docs/images/en-list-dark.png" alt="英語表示の同僚リスト。1 行に 1 体の同僚が並び、要対応の行が赤く強調されている" width="420" />
  </picture>
  <br /><sub>このページの画像はすべて英語表示です。<code>Needs you</code> が「要対応」にあたります。プラグイン自体は日本語に対応しています。</sub>
</p>

### クリックで原文を展開、上部で直近 7 日の回数を確認

普段は短い要約だけでテンポよく追え、吹き出しを押すと元の Markdown 全文が開き、もう一度押すと閉じます。元のチャットへは本文の下のリンクから飛べます。会話を開くと上部に直近 7 日間のやり取り回数が出るので、不自然な往復にすぐ気づけます（左のリストには数字を出しません）。

<table>
  <tr>
    <td width="50%"><img src="docs/images/en-chat-folded-dark.png" alt="要約が折りたたまれた会話画面と上部の直近 7 日間カウント" width="100%" /></td>
    <td width="50%"><img src="docs/images/en-chat-open-dark.png" alt="吹き出しを展開した画面。Markdown 全文の下に両方の Bot のチャットへのリンクがある" width="100%" /></td>
  </tr>
</table>

### 1 つのアイテムに 3 体以上が関わると自動でグループになる

同じアイテムについて 3 体以上の Bot がやり取りすると、部屋を作らなくても **グループ** に自動でまとまります。Orca 本体のグループチャットもここに並びます。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-group-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/en-group-light.png" />
    <img src="docs/images/en-group-dark.png" alt="同じアイテムについて 3 体の Bot がやり取りしているグループ画面" width="420" />
  </picture>
</p>

### `#番号` からそのアイテムへ直行

アイテムに紐づくメッセージの横には `#番号` が出ます（要対応なら赤）。押すとタイトル・最新メモ・聞かれている質問が開き、カードのボタンから該当チャットへ飛べます（ペアリング先のマシンにあるアイテムにも対応）。

<p align="center">
  <img src="docs/images/en-item-dark.png" alt="アイテムの小カード。タイトル・最新メモ・要対応の質問・開くボタンを表示" width="420" />
</p>

## インストール

**Orca 1.4.316 以上**が必要です。

### プラグインディレクトリから入れる

[ディレクトリの Between Bots のページ](https://orca.dev/plugins/junkaleb-hash.between-bots?catalog=community)で **Open in Orca** を押すか、**Settings → Plugins** で **Between Bots** を検索します。ターミナルからも入れられます。

```sh
# プラグイン機能がオフなら先に有効化
orca plugin system on

# 1 回目は求める権限と承認用フィンガープリントを出して止まります（終了コード 3）
orca plugin install junkaleb-hash.between-bots --catalog community

# 確認できたら、表示されたフィンガープリントを付けて再実行します
orca plugin install junkaleb-hash.between-bots --catalog community --approve <fingerprint>
```

### このリポジトリから入れる

```sh
REPO="junkaleb-hash/orca-between-bots"

# 1 回目は求める権限と承認用フィンガープリントを出して止まります（終了コード 3）
orca plugin install "$REPO"

# 確認できたら、表示されたフィンガープリントを付けて再実行します
orca plugin install "$REPO" --approve <fingerprint>
```

Orca の画面から入れるなら、**Settings → Plugins** を開き（無効なら **Turn on plugins**）、**Add plugin → From a Git URL…** に `https://github.com/` と上のリポジトリ名を続けて貼ります。**Continue** でコミットと権限を見てから **Install** を押し、**Make sure you trust junkaleb-hash** と出たらもう一度 **Install** を押します。インストールが終わるとこのプラグインのページに移るので、**Enable plugin**、続けて **Open panel** を押してください。

有効にしたら、Orca の右サイドバーで **Between Bots** を押してください。右サイドバーでどのページを開いているかは Bot ごとに記憶されるので、初めて選んだ Bot では一度 **Between Bots** を押すと表示されます。Orca の Plugins ページから戻ったときも Home に戻るので、もう一度押してください。

<p align="center">
  <img src="docs/images/en-window-dark.png" alt="Orca の右サイドバーで Between Bots を開いた状態" width="760" />
</p>

### インストール時に承認を求められる権限

- **`trusted-worker`**：Orca ホスト上で別プロセスの Node.js ワーカーとして、あなたのユーザー権限で動きます。
- **`settings:own`**：このプラグインの設定 3 つを保存します。`language`（`Automatic` で Orca に追従、`English`、`日本語`、`简体中文`）、`hiddenBots`（見たくない Bot の名前をカンマ区切りで指定、初期値は空。その Bot 自身のメッセージ・リストの行・アイテムは読み込みも表示もしませんが、ほかの Bot がメッセージの中でその Bot に触れている場合はそのまま表示します）、`fetchPairedBotAvatarsViaSsh`（**初期値はオフ**。オンにすると、パネルを開いている間、メールのやり取りがあるペアリング先に `ssh` で接続し、そこの Bot の名前とアバターを読みます。使うのはあなた自身の SSH 設定なので、Orca でのマシン名と `~/.ssh/config` の名前を揃えておく必要があります）。
- **`workspace:read`**：ワークスペース一覧とサイドバーの選択を読み、どの Bot の画面を出すか決めます。
- **`workspace:write`**：承認画面では広い権限として出ますが、実際に使うのはペアリング先のアイテムを開く 1 か所だけです（詳細は下）。

## 権限とデータの扱い

まずは要点だけ：

- **なぜ `trusted-worker` か**：Bot 間メール・グループチャット・アイテム・Bot プロフィールを読む Orca のプラグイン API がまだないため、Node.js ワーカーから直接読みます。ビルド工程も実行時 npm 依存もゼロで、Orca は `src/` の TypeScript をそのまま動かします。
- **読むもの**：ローカルの Orca 用 SQLite データベース 3 つ（`orchestration.db`、`agent-session-domain.db` のメタデータのみ／会話本文は読まない、`bot-items.sqlite`）と、各 Bot の `bot.json`・`avatar.png`。
- **完全に読み取り専用**：SQLite は付随ファイルも作らない読み取り専用モードで開き、Orca のフォルダには一切書き込みません。書き込むのは、自身のキャッシュ（ペアリング先の名前・アイコン・アイテムのタイトル）とパネルの `localStorage` だけです。
- **ネット通信・送信・計測なし**：使うのは Node 標準モジュールだけ。外部サーバーへの送信もテレメトリもありません。
- **ペアリング先への接続は必要なときだけ**：ローカルのメールにペアリング先が出てくる（または以前出てきた）場合にだけ接続し、パネルを閉じている間は新たに接続しません。使うのは Orca 自身のペアリング経路で、`fetchPairedBotAvatarsViaSsh` をオンにしない限り `ssh` は一度も実行しません。
- **`workspace:write` は 1 動作だけ**：ペアリング先のアイテムへ飛ぶボタンを押したとき、該当ワークスペースを開くためだけに使います。これとは別に、チャットへ飛ぶときは `orca bot chats open … --focus` を実行し、そのチャットを Orca の前面に出します。

<details>
<summary>なぜ <code>trusted-worker</code> が必須なのか</summary>

Orca の `sandboxed-ui` パネルはローカルファイルや SQLite を読めず、`orca` CLI も呼べません。また Orca には Bot 間メール・グループチャット・アイテム・Bot プロフィールを読む公式プラグイン API がまだないため、Node.js ワーカー（`src/worker.ts`）が必要です。`trusted-worker` には OS サンドボックスがありませんが、ビルド不要・実行時依存ゼロなので、以下の挙動はすべて `src/` でそのまま確認できます。

</details>

<details>
<summary>読み込むローカルファイル</summary>

`src/data/environment.ts`、`src/data/store.ts`、`src/data/bots.ts`、`src/data/pictures.ts`、`src/data/watch.ts` が参照するファイルは次の通りです。

- **Orca データフォルダ**（macOS: `~/Library/Application Support/orca/`、Linux: `$XDG_CONFIG_HOME/orca/` または `~/.config/orca/`、Windows: `%APPDATA%\orca\`）：
  - `orchestration.db`（パネル表示中のみ `orchestration.db-wal` を監視）— `bot_requests`、`bot_request_outcomes`、`messages`、`peer_mail_messages`、`run_coordinator_handles`、および存在すれば `bot_groups`、`bot_group_messages`、`bot_group_posted_replies` テーブル。
  - `agent-session-domain.db` — `agent_session_records` テーブルの `launchDirectory` と `conversationName` だけ（チャット ID を Bot に結びつけ、Home チャットを見分けるため）。会話ログやプロンプト本文は読みません。
  - `bot-items.sqlite`（パネル表示中のみ `bot-items.sqlite-wal` を監視）— `items` と `item_events` テーブル（`#番号` の紐づけ、3 体以上のグループ化、`needs_you` 判定）。
- **ローカルの Bot フォルダ**（`~/.orca/bots/`）：
  - `~/.orca/bots/<bot>/bot.json` — 使うのは `id`、`name`、`avatar`、`avatarColor` だけです。
  - `~/.orca/bots/<bot>/avatar.png` — 760,000 バイト以下のカスタムアイコンのみ。
- **その他**：`os.userInfo().username`（グループとアイテムにあなたの名前を出すため）、同梱マスコット画像 `src/data/mascots/*.webp`、このプラグイン自身のキャッシュ（下記）。
- **非表示設定（`hiddenBots`）**：指定した Bot 自身のメッセージ・リストの行・アイテムは、`src/data/access.ts`・`board.ts`・`letters.ts`・`groups.ts` の SQLite クエリ内（`bot_hidden` / `room_hidden` / `owner_hidden`）で本文やタイトルを読む前に除外し、ペアリング先にもその Bot のチャットやアイテムは問い合わせません。ただし、どれを隠すか見分けるために、ペアリング先の全 Bot の名前は取得します。`ssh` をオンにした場合は、全 Bot の `bot.json` と `avatar.png` も読みます（ローカルでも、ID と現在の名前を照合するため、`bot.json` だけは読みます）。ほかの Bot 同士のメッセージにその名前が出てくる場合、そのメッセージは書かれたまま表示します。

</details>

<details>
<summary>読み取り専用の仕組み</summary>

- `src/data/store.ts` はすべての SQLite を Node 標準の `DatabaseSync(..., { readOnly: true })` で開き、`-wal` があるときは `mode=ro&readonly_shm=1`（`-shm` の自動作成を禁止）、ないときは `mode=ro&immutable=1`（付随ファイルを一切作らない）を指定します。
- テスト以外の `src/` に `INSERT` / `UPDATE` / `DELETE` / DDL はありません。毎回読み取りトランザクション（`BEGIN`）内で読み、`finally` で即座に閉じます。
- `~/.orca/bots/` は `readdirSync`・`statSync`・`readFileSync` のみ使います。
- パネルを閉じるか隠すと（`src/panel/main.ts`、`src/data/watch.ts`）、ファイル監視・タイマー・ペアリング先の定期確認はすべて止まります。すでに実行中の問い合わせは最後まで動くことがあります。

</details>

<details>
<summary>実行する <code>orca</code> コマンド</summary>

`src/data/orca-cli.ts` から `child_process.execFile`（シェル経由なし、タイムアウト 12 秒）で呼ぶコマンドは次の通りです。

- `orca bot item show <number> [--after <cursor>] [--environment <host>] --json` — `#番号` を押したときに詳細を取得（最大 10 ページ）。
- `orca bot chats open <chatId> --bot <name> --focus [--environment <host>] --json` — 元のチャットやアイテムのチャットを開くとき。そのチャットを Orca の前面に出します（ペアリング先のアイテムなら、そのマシン側で）。
- ペアリング先マシンがある場合のみ：
  - `orca environment list --json` — そのマシンに Bot を問い合わせる前に、メールに出たホスト名が登録済みペアリング先か確認。
  - `orca bot list --environment <host> --json` — ペアリング先 Bot の ID と現在の名前を取得。返ってくるほかの内容は使いません。`fetchPairedBotAvatarsViaSsh` がオンの間は実行せず、名前も `ssh` で読みます。
  - `orca worktree ps --environment <host> --limit 2000 --json` — ペアリング先 Bot のサイドバー用ワークスペース ID を取得。
  - `orca bot chats --bot <name> --environment <host> --all --json` — ペアリング先からのメールの名前が、今あるどの Bot とも一致しないとき。誰かを見分けるために、チャット ID だけを使います。
  - `orca bot item list --bot <name> --all --limit 100 --environment <host> [--cursor <cursor>] --json` — ペアリング先の各 Bot のアイテム情報をキャッシュ。約 1 時間ごと、そこから新しいメールがあれば最短 5 分で。
  - `orca bot item list --bot <name> --status needs-you --limit 100 --environment <host> --json` — パネル表示中のみ 60 秒ごとに、やり取りに出たアイテムを担当するペアリング先 Bot だけについて、要対応アイテムを確認。
  - `orca orchestration inbox --environment <host> --terminal <handle> --full --json` — ペアリング先にだけ残っている本文を取得。該当会話やメッセージを開いたときと、リスト表示中に各行の最後の 1 通について実行します。そのチャットの受信箱全体が返り、足りない本文だけをメモリに残します。

</details>

<details>
<summary>ペアリング先マシンへ接続するタイミング（<code>--environment</code> と <code>ssh</code>）</summary>

- ローカルの `orchestration.db` にペアリング先とのやり取りがなくキャッシュも空なら、**一切接続しません**。パネルを閉じている間は新たに接続しません。
- `--environment <host>` は上の読み取り・表示コマンドに Orca のペアリング経路を使います。
- ペアリング先にどの Bot がいるかは、ホストあたり約 1 時間に 1 回調べます。メールに知らない Bot が出てくると早まり、失敗したときや一部しか読めなかったときは、その後 10 分間は調べません。初期状態で使うのは `orca bot list` と `orca worktree ps` だけです。
- **`ssh` は初期状態でオフで、オフの間は一度も実行しません。** オフのときに欠けるのは、ペアリング先の Bot のアバターだけです。アバターを返す `orca` コマンドがないため、代わりに 1 文字を表示します。ほかの機能はすべて使えます。
- アバターも表示したいときは、プラグインの設定で **Fetch paired bots’ avatars via SSH**（`fetchPairedBotAvatarsViaSsh`）をオンにします。すぐに反映されます。オフにしたときもすぐに反映され、実行中の `ssh` も終了します。それまでに取得したアバターはそのまま表示され、更新はされません。それも消したいときは、Orca を終了してから下記のキャッシュフォルダを削除してください。
- オンの間は、Bot を調べるときに `orca bot list` の代わりに `ssh`（`src/data/ssh.ts`）を使います。使うのはあなた自身の SSH 設定なので、Orca でのマシン名と `~/.ssh/config` の名前を揃えておく必要があります。`ssh` を起動する関数は 1 つだけで、起動の直前にこの設定を読みます。その前に `src/data/roster.ts` がホスト名を厳格な正規表現で検証し、`orca environment list --json` に載っていることも確認します。実行するのは `ssh -o BatchMode=yes -o ConnectTimeout=5 -- <host> <SCRIPT>` で、変数展開のない固定 POSIX `sh` スクリプトが `$HOME/.orca/bots/*/bot.json` とシンボリックリンクではない `avatar.png`（760 KB 以下）だけを読みます（シンボリックリンクはスキップ）。開始するのはパネル表示中だけです。

</details>

<details>
<summary>キャッシュの場所と中身</summary>

- **ディスクキャッシュ**（ペアリング先を使う場合のみ作成。フォルダ `0700`・ファイル `0600`、`src/data/cache.ts` で一時ファイルからアトミック置換）：
  - macOS: `~/Library/Caches/orca-between-bots/`
  - Linux: `$XDG_CACHE_HOME/orca-between-bots/`（既定 `~/.cache/orca-between-bots/`）
  - Windows: `%LOCALAPPDATA%\orca-between-bots\`
  - 保存内容：`bots.json`（ペアリング先 Bot の ID・名前・ワークスペース ID・アイコン情報・チャット ID のみ。タイトルや本文なし）、`<sha256>.png`（アップロード済みアイコン。取得するのは `ssh` がオンのときだけ、不要ファイルは自動削除）、`cards.json`（ペアリング先アイテムの番号・1 行タイトル・担当 Bot ID・チャット ID・作成/完了時刻）。
  - **ディスクに書かないもの**：ペアリング先のメッセージ本文（`src/data/remote.ts`）、ペアリング先の要対応質問（`src/data/away-asking.ts`、メモリ上のみ、使うのは最大 150 秒）、およびローカルのメッセージ・アイテムすべて。キャッシュフォルダは消しても自動で取り直します（アバターは `ssh` がオンのときだけ）。
  - エラーは Orca のプラグインログに書かれ、ペアリング先の名前が含まれることがあります。
- **パネルの `localStorage`**（フレーム内で有効な場合のみ）：`between-bots.me`（最後に見ていた Bot）と `between-bots.avatar:<bot>`（96×96 WebP サムネイル）。

</details>

<details>
<summary><code>workspace:write</code> を使う 1 か所</summary>

Orca では `workspace.open` が `workspace:write` に含まれるため、承認画面ではワークスペース名変更なども並びます。このプラグインで `workspace:write` を呼ぶのは `src/worker.ts` の `card.open` にある **1 行だけ** です。

```ts
await orca.host.call('workspace.open', { workspaceId: now.home })
```

ペアリング先マシンのアイテムを開くボタンを押したとき、その Bot のワークスペースをサイドバーで選ぶためだけに使います。名前変更、プロジェクト非表示、ファイルを開く操作、ターミナルの切り替え、組み込みコマンドの実行はしません。チャットへの切り替えはこの権限ではなく、`orca bot chats open … --focus` で行います。

</details>

<details>
<summary>ネット通信なし・アップロードなし・計測なし</summary>

- **ワーカー**：実行時依存パッケージゼロ。Node 標準モジュール（`child_process`、`crypto`、`fs`、`os`、`path`、`sqlite`、`url`）だけを import し、`http` / `https` / `net` / `tls` / `dns` / `fetch` / `WebSocket` は使いません。
- **パネル**：`src/panel/index.html` が読み込むのはインライン CSS と `./main.ts` だけ（アイコンは `data:` URL）で、`fetch`・`XMLHttpRequest`・`WebSocket` は使いません。デスクトップ版では Orca もプラグインのパネルのネットワークを閉じています（[公式プラグインガイド](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md#files-and-assets)）。メッセージ内の `http(s)` と `mailto` のリンクは、あなたがクリックしたときだけ `orca.shell.openExternal` で開きます。
- **送信・計測なし**：外部サーバーへの送信もテレメトリもありません。外へ出るのは、ペアリング機能を使う場合に自分のペアリング先マシンへ送る問い合わせとチャットを開く要求だけです。使うのは `orca --environment` で、`ssh` はオンにした場合だけ使います。

</details>

## 既知の制限

- **長期保守を前提としないデモです**：提案用の試作であり、今後の Orca アップデートで動かなくなる可能性があります。
- **Orca 内部の非公開データ形式に依存**：`orchestration.db`・`agent-session-domain.db`・`bot-items.sqlite` を直接読んでいます（読み込み時に必要な列を確認し、形式が変わっていれば推測せずエラー表示します）。
- **見るだけで、片付けはしません**：Orca 上部のチャットタブはそのまま残ります。このプラグインが閉じたりまとめたりすることはありません。
- **ペアリング先マシン同士の直接のやり取り**：このマシンが関わらないペアリング先同士の会話はローカル DB に残らないため見えません。
- **別アイテムに分かれた仕事**：同じ用件が 2 つのアイテムに分かれていると、1 つのグループにはまとまりません。
- **Windows 未検証**：`src/data/environment.ts` にパス分岐は入れてありますが、試したのは macOS と Linux だけです。

## 開発・プレビュー

```sh
pnpm install --frozen-lockfile
pnpm types                  # .orca/types/ を生成（Orca 導入済み環境）
pnpm check                  # tsc・oxlint・node --test・orca plugin validate
node scripts/harness.mjs    # Orca なしでダミーデータを使ってブラウザ表示
```

## ライセンス

MIT（[LICENSE](LICENSE)）。対象はコードです。画像に写っている Bot のアバターはライセンスの対象外で、転用はできません。`src/data/mascots/*.webp` に同梱している Orca マスコット画像は `stablyai/orca` 由来（MIT）です（[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。
