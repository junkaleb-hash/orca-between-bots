# Between Bots

[English](README.md) | [日本語](README.ja.md) | **简体中文**

这是给 Orca 官方提案的可运行演示。

一个非官方、只读的 Orca 右侧栏插件：左边选中哪只 Bot，右侧栏就是它的聊天软件，不改任何会话。

<p align="center">
  <img src="docs/images/en-tap-dark.gif" alt="在 Between Bots 里点击气泡展开收起原文并查看事项卡片" width="440" />
</p>

## 能看到什么

### 选中哪只 Bot，就是谁的聊天软件

在 Orca 左侧栏点选一只 Bot，右侧栏立刻切到它的视角：它自己发的在右边，同事在左边。换一只 Bot，整个列表马上跟着切。

<table>
  <tr>
    <td width="50%"><img src="docs/images/en-owner-1-dark.png" alt="选中第一只 Bot 时的聊天视角" width="100%" /></td>
    <td width="50%"><img src="docs/images/en-owner-2-dark.png" alt="切换选中另一只 Bot 后的聊天视角" width="100%" /></td>
  </tr>
</table>

### 一行一个同事，等你定的标红

同一对 Bot 之间说过的话，不管换了几个聊天、隔了几天，都收在同一行里。只要里面有事项卡在等你拍板，那一行就会标红并写上 `等你定：…`。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-list-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/en-list-light.png" />
    <img src="docs/images/en-list-dark.png" alt="英文界面的同事列表：一行一个同事，有事项等你定的行标红" width="420" />
  </picture>
  <br /><sub>本页截图都是英文界面，<code>Needs you</code> 就是「等你定」。插件本身有简体中文。</sub>
</p>

### 点开看原文，顶上看最近 7 天说了几次

消息默认收成一句简要，扫一眼就能跟上；点气泡展开完整 Markdown 原文，再点一下收起；原文下面的链接可以跳去原来的聊天。打开一段对话，顶上写着最近 7 天说了几次，一眼看出谁和谁来往得不合理；左边列表不显示数字。

<table>
  <tr>
    <td width="50%"><img src="docs/images/en-chat-folded-dark.png" alt="默认收起为一句简要的对话界面，顶部显示最近 7 天次数" width="100%" /></td>
    <td width="50%"><img src="docs/images/en-chat-open-dark.png" alt="点开气泡后的完整 Markdown 原文，下面是去两只 Bot 聊天的链接" width="100%" /></td>
  </tr>
</table>

### 一件事三只以上 Bot，自动凑成一个群

三只以上 Bot 围绕同一张事项来回说话时，不用提前建群，消息会自动聚进 **群聊** 栏里，和 Orca 原生群聊排在一起。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-group-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/en-group-light.png" />
    <img src="docs/images/en-group-dark.png" alt="群聊界面：三只 Bot 围绕同一事项的往来自动聚成一段对话" width="420" />
  </picture>
</p>

### 点 `#编号` 去到那张事项

提到某张事项的消息，旁边会标出 `#编号`（等你定时变红）。点一下就能看标题、最新一句进展和待定问题，点卡片上的按钮直接去到那张事项所在的聊天——在配对电脑上也一样。

<p align="center">
  <img src="docs/images/en-item-dark.png" alt="点开 #编号 后的事项小卡片，含标题、最新进展、待定问题和跳转按钮" width="420" />
</p>

## 安装

需要 **Orca 1.4.316 或更高版本**。

### 从插件目录安装

打开[目录里的 Between Bots 页面](https://orca.dev/plugins/junkaleb-hash.between-bots?catalog=community)，点 **Open in Orca**；也可以在 **Settings → Plugins** 里搜 **Between Bots**。用命令行装：

```sh
# 还没开过插件功能的话，先打开：
orca plugin system on

# 第一次会列出请求的权限和批准指纹，不会写入文件（退出码 3）：
orca plugin install junkaleb-hash.between-bots --catalog community

# 确认没问题后，带上 Orca 打印的指纹再跑一次即可：
orca plugin install junkaleb-hash.between-bots --catalog community --approve <fingerprint>
```

### 从这个仓库安装

```sh
REPO="junkaleb-hash/orca-between-bots"

# 第一次会列出请求的权限和批准指纹，不会写入文件（退出码 3）：
orca plugin install "$REPO"

# 确认没问题后，带上 Orca 打印的指纹再跑一次即可：
orca plugin install "$REPO" --approve <fingerprint>
```

也可以在 Orca 里装：打开 **Settings → Plugins**（没启用先点 **Turn on plugins**），选 **Add plugin → From a Git URL…**，贴入 `https://github.com/` 拼上上面的仓库名。点 **Continue** 核对提交号和权限提示，再点 **Install**；弹出 **Make sure you trust junkaleb-hash** 时再点一次 **Install**。装完会直接跳到这个插件自己的页，点 **Enable plugin**，再点 **Open panel**。

装好后，在 Orca 右侧栏点 **Between Bots** 即可。右侧栏停在哪一页，Orca 是按 Bot 分别记的，所以每只 Bot 第一次都要点一下 **Between Bots** 才看得到；从 Orca 的 Plugins 页回来，右侧栏也会回到 Home，再点一下就好。

<p align="center">
  <img src="docs/images/en-window-dark.png" alt="在 Orca 右侧栏打开 Between Bots 面板" width="760" />
</p>

### 安装时会让你批准这些权限

- **`trusted-worker`**：在 Orca 宿主机另起一个 Node.js 进程，权限和你当前系统账号一致。
- **`settings:own`**：存本插件自己的三项设置：`language`（`Automatic` 跟 Orca 走、`English`、`日本語`、`简体中文`）、`hiddenBots`（不想看的 Bot 名字，逗号隔开，默认为空；它们自己的信、列表里的那一行和事项卡片都不读也不显示，别的 Bot 在信里提到它们时照原样显示）和 `fetchPairedBotAvatarsViaSsh`（**默认关**；打开后，面板开着时会用 `ssh` 连有信件往来的配对电脑，读那边 Bot 的名字和头像。用的是你自己的 SSH 设置，所以 Orca 里的电脑名要和 `~/.ssh/config` 里的一致）。
- **`workspace:read`**：读工作区列表和侧栏选中项，知道你选了哪只 Bot。
- **`workspace:write`**：弹窗里列得比较宽，实际只用在一个动作上——点配对电脑事项时打开它的工作区（见下文）。

## 权限和数据

先说结论：

- **为什么必须是 `trusted-worker`**：Orca 还没有插件 API 提供 Bot 之间的消息、群聊、事项或 Bot 头像，只能用 Node.js 后台直接读。没有构建步骤，也没有任何运行时 npm 依赖，Orca 直接跑 `src/` 里的源码。
- **读哪些本地数据**：只读 Orca 的三个本地 SQLite 库（`orchestration.db`、`agent-session-domain.db` 只读元数据、不读聊天正文、`bot-items.sqlite`）以及每只 Bot 的 `bot.json` 和 `avatar.png`。
- **全部只读**：每个 SQLite 都以只读且不建旁文件的方式打开，插件从不往 Orca 的目录里写。它自己只写两处：自己的缓存（存配对电脑上的名字、头像和事项标题）和面板的 `localStorage`。
- **不联网、不上传、没有统计**：只用 Node 内置模块，不连外部服务器，没有埋点。
- **只在有往来时连配对电脑**：本机邮件里现在或以前有配对电脑才会连，面板关着时不会发起。走的是 Orca 自己的配对通道；除非你打开 `fetchPairedBotAvatarsViaSsh`，否则一次 `ssh` 都不会跑。
- **`workspace:write` 只做一件事**：点配对电脑的事项跳转时，用来打开那只 Bot 的工作区。另外，点击去聊天会跑 `orca bot chats open … --focus`，把那个聊天切到 Orca 前面，不走这个权限。

<details>
<summary>为什么必须是 <code>trusted-worker</code></summary>

Orca 的 `sandboxed-ui` 面板不能读本地文件、不能开 SQLite，也不能调 `orca` 命令行；同时 Orca 目前还没有公开插件 API 提供 Bot 间往来、群聊、事项或 Bot 头像。所以只能用 Node.js 后台（`src/worker.ts`）。`trusted-worker` 没有操作系统级沙盒；因为没有构建步骤、`package.json` 也没有任何运行时依赖，下面所有约束都可以直接在 `src/` 里逐行核对。

</details>

<details>
<summary>读取哪几个本地文件</summary>

路径与表名见 `src/data/environment.ts`、`src/data/store.ts`、`src/data/bots.ts`、`src/data/pictures.ts`、`src/data/watch.ts`：

- **Orca 数据目录**（macOS：`~/Library/Application Support/orca/`；Linux：`$XDG_CONFIG_HOME/orca/` 或 `~/.config/orca/`；Windows：`%APPDATA%\orca\`）：
  - `orchestration.db`（仅面板打开时监听 `orchestration.db-wal`）：读 `bot_requests`、`bot_request_outcomes`、`messages`、`peer_mail_messages`、`run_coordinator_handles`，以及存在时的 `bot_groups`、`bot_group_messages`、`bot_group_posted_replies`。
  - `agent-session-domain.db`：只读 `agent_session_records` 里的 `launchDirectory` 和 `conversationName`，把聊天 ID 对应到所属 Bot 并识别主聊；**不读**聊天正文或提示词。
  - `bot-items.sqlite`（仅面板打开时监听 `bot-items.sqlite-wal`）：读 `items` 与 `item_events`，用于匹配 `#编号`、把三只以上 Bot 的同一事项聚成群、标出 `needs_you` 事项。
- **本机 Bot 目录**（`~/.orca/bots/`）：
  - `~/.orca/bots/<bot>/bot.json`：只用其中的 `id`、`name`、`avatar`、`avatarColor`。
  - `~/.orca/bots/<bot>/avatar.png`：只读不超过 760,000 字节的自定义头像。
- **其他本地读取**：`os.userInfo().username`（在群聊和事项里显示你的名字）、插件自带的 Orca 吉祥物图 `src/data/mascots/*.webp`，以及插件自己的缓存（见下文）。
- **不显示的 Bot（`hiddenBots`）**：设进来的 Bot，它们自己的信、列表里的那一行和事项卡片会在 SQLite 查询里（`src/data/access.ts`、`board.ts`、`letters.ts`、`groups.ts` 中的 `bot_hidden`、`room_hidden`、`owner_hidden`）先滤掉，不读它们的正文、事项标题和问题，也不向配对电脑查它们的聊天和事项；但仍会列出那边所有 Bot 的名字，用来识别该滤掉谁；如果你打开了 `ssh`，它还会读那边每只 Bot 的 `bot.json` 和 `avatar.png`（本机也仍会读 `bot.json` 里的 `id` 和当前 `name`，用来识别该滤掉谁）。另外两只 Bot 之间的信里写到它们的名字，那封信照原样显示。

</details>

<details>
<summary>全部只读，怎么保证的</summary>

- `src/data/store.ts` 用 Node 内置 `DatabaseSync(..., { readOnly: true })` 打开每个 SQLite，并带只读 URI 参数：有 `-wal` 时用 `mode=ro&readonly_shm=1`（禁止 SQLite 创建 `-shm` 旁文件），没有 `-wal` 时用 `mode=ro&immutable=1`（不碰任何旁文件）。
- `src/` 下除了测试，没有任何 `INSERT`、`UPDATE`、`DELETE` 或建表语句；每次读取在只读事务（`BEGIN`）里完成后立刻在 `finally` 里关闭句柄，不长占连接。
- 读取 `~/.orca/bots/` 只调 `readdirSync`、`statSync`、`readFileSync`，从不写 Orca 目录。
- 面板关掉或切到后台时（`src/panel/main.ts`、`src/data/watch.ts`），文件监听、定时器和配对电脑轮询全部停掉；已经在跑的那次查询可能会跑完。

</details>

<details>
<summary>会跑哪些 <code>orca</code> 命令</summary>

全部通过 `src/data/orca-cli.ts` 里的 `child_process.execFile` 传参数数组执行（不走 shell，12 秒超时）：

- `orca bot item show <number> [--after <cursor>] [--environment <host>] --json`：点 `#编号` 时拉最新进展和待定问题（最多翻 10 页）。
- `orca bot chats open <chatId> --bot <name> --focus [--environment <host>] --json`：点跳去聊天或打开事项聊天时执行，会把那个聊天切到 Orca 前面；配对电脑的事项则是在那台电脑上切。
- 仅在有配对电脑往来时才会运行：
  - `orca environment list --json`：向那台电脑查 Bot 之前，先核对邮件里的主机名确实是你已配对的电脑。
  - `orca bot list --environment <host> --json`：查那边 Bot 的 ID 和当前名字，返回的其他内容都不用。打开 `fetchPairedBotAvatarsViaSsh` 后不跑这条，名字也改由 `ssh` 读。
  - `orca worktree ps --environment <host> --limit 2000 --json`：查配对电脑上 Bot 在侧栏里的工作区 ID。
  - `orca bot chats --bot <name> --environment <host> --all --json`：那边来信用的名字现在没有 Bot 叫时执行，只用其中的聊天 ID 来认出是谁。
  - `orca bot item list --bot <name> --all --limit 100 --environment <host> [--cursor <cursor>] --json`：缓存那边各只 Bot 的事项元数据，约每小时一次，那边有新信时最快隔 5 分钟。
  - `orca bot item list --bot <name> --status needs-you --limit 100 --environment <host> --json`：面板打开时每 60 秒问一次，只问往来涉及的事项所属的配对 Bot。
  - `orca orchestration inbox --environment <host> --terminal <handle> --full --json`：拉取只存在配对电脑上的原文，时机是点开那段对话或消息时，以及显示列表时为每行的最后一条去取。命令返回那个聊天的整个收件箱，只把缺的原文留在内存里。

</details>

<details>
<summary>什么时候会连配对的电脑（<code>--environment</code> 与 <code>ssh</code>）</summary>

- 本机 `orchestration.db` 里没有配对电脑往来（且缓存为空）时，**完全不会连**；面板关着时不会发起任何连接。
- `--environment <host>` 走 Orca 自己的配对通道执行上面的只读和打开命令。
- 每台配对电脑上有哪些 Bot，约每小时查一次；来信里出现不认识的 Bot 时会提前；失败或没读全后 10 分钟内不再查。默认只用 `orca bot list` 和 `orca worktree ps`。
- **`ssh` 默认关，关着时一次都不跑。** 关着时少的只有配对电脑上 Bot 的头像，会用一个字代替，因为目前没有 `orca` 命令能拿到头像；其他功能都在。
- 想看这些头像，就在插件设置里打开 **Fetch paired bots’ avatars via SSH**（`fetchPairedBotAvatarsViaSsh`）。打开当场生效；关掉也当场生效，还在跑的 `ssh` 会一并结束。之前取来的头像照旧显示，只是不再更新；想连它们一起清掉，先退出 Orca，再删掉下文的缓存目录。
- 打开后，查 Bot 时由 `ssh`（`src/data/ssh.ts`）代替 `orca bot list`。用的是你自己的 SSH 设置，所以 Orca 里的电脑名要和 `~/.ssh/config` 里的一致。只有一个函数会启动 `ssh`，它在启动前当场读一次这项设置。在那之前，`src/data/roster.ts` 先用严格正则校主机名，再核对它确实在 `orca environment list --json` 里。命令固定为 `ssh -o BatchMode=yes -o ConnectTimeout=5 -- <host> <SCRIPT>`，脚本是写死的 POSIX `sh`（不拼任何变量），只读 `$HOME/.orca/bots/*/bot.json` 和非软链 `avatar.png`（≤ 760 KB），明确跳过软链接。只在面板打开时发起。

</details>

<details>
<summary>缓存放哪、存什么</summary>

- **后台磁盘缓存**（只有用到配对电脑时才会创建；目录权限 `0700`、文件 `0600`，`src/data/cache.ts` 先写临时文件再原子改名）：
  - macOS：`~/Library/Caches/orca-between-bots/`
  - Linux：`$XDG_CACHE_HOME/orca-between-bots/`（默认 `~/.cache/orca-between-bots/`）
  - Windows：`%LOCALAPPDATA%\orca-between-bots\`
  - 里面只有：`bots.json`（配对 Bot 的 ID、名字、侧栏工作区 ID、头像信息、聊天 ID，不含聊天标题和消息正文）、`<sha256>.png`（配对 Bot 的上传头像，只有打开 `ssh` 才会取；不再使用的会自动删掉）、`cards.json`（配对电脑的事项编号、单行标题、所属 Bot ID、聊天 ID、创建与关闭时间）。
  - **绝不落盘**：配对电脑的消息原文（`src/data/remote.ts`）、配对电脑的待定问题（`src/data/away-asking.ts`，只在内存里，最多用 150 秒），以及所有本机消息和事项。整个缓存目录随时可以删，下次会自动重拉，其中头像要打开 `ssh` 才会重拉。
  - 出错信息会写进 Orca 的插件日志，里面可能有配对电脑的名字。
- **面板 `localStorage`**（可选，在 Orca 面板框内）：`between-bots.me`（上次选中的 Bot）和 `between-bots.avatar:<bot>`（96×96 WebP 缩略图）。

</details>

<details>
<summary><code>workspace:write</code> 只用在哪一个动作</summary>

Orca 把 `workspace.open` 归在 `workspace:write` 下，所以批准弹窗里会提到重命名工作区、运行内置命令等。在这个插件里，`workspace:write` **只用在一行代码**（`src/worker.ts` 的 `card.open` 里）：

```ts
await orca.host.call('workspace.open', { workspaceId: now.home })
```

只在你主动点击打开配对电脑上的某张事项时，用来在 Orca 侧栏切到那只 Bot 的工作区。不会重命名工作区、不会隐藏项目、不会打开文件、不会切终端，也不会跑内置命令。切到某个聊天不用这个权限，走的是 `orca bot chats open … --focus`。

</details>

<details>
<summary>不联网、不上传、没有统计</summary>

- **后台**：零运行时依赖，只 import Node 内置模块（`child_process`、`crypto`、`fs`、`os`、`path`、`sqlite`、`url`），没有 `http`、`https`、`net`、`tls`、`dns`、`fetch`、`WebSocket`。
- **面板**：`src/panel/index.html` 只加载内联样式和 `./main.ts`（头像都是 `data:` URL），没有任何 `fetch`、`XMLHttpRequest` 或 `WebSocket` 调用。在桌面版里，Orca 也关掉了插件面板的网络（见[官方插件文档](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md#files-and-assets)）。消息里的 `http(s)` 和 `mailto` 链接只在你点击时，才通过 `orca.shell.openExternal` 打开。
- **不上传、无统计**：没有埋点、没有遥测，不会往任何外部服务器发数据；唯一离开本机的，是你用配对电脑时发往那台电脑的查询和打开聊天的请求，走 `orca --environment`；只有你打开了 `ssh`，才会也走 `ssh`。

</details>

## 已知的限制

- **只是演示，不是长期维护的产品**：没有长期维护计划，Orca 更新后可能就不能用了。
- **读的是 Orca 的私有数据格式**：`orchestration.db`、`agent-session-domain.db`、`bot-items.sqlite` 都是 Orca 内部库（读取时会检查所需列，格式变了就直接提示，不瞎猜）。
- **只负责看，不负责收拾**：Orca 顶上的聊天标签仍然在，插件不会关，也不会合并。
- **看不到配对电脑之间的往来**：没经过本机的、另外两台配对电脑彼此之间的消息，本机数据库里没有记录。
- **同一件事开成两张事项凑不成一个群**：群聊按同一张事项聚合，拆成两张就会各算各的。
- **Windows 没试过**：`src/data/environment.ts` 里写了 Windows 路径，但只在 macOS 和 Linux 上跑过。

## 开发与本地预览

```sh
pnpm install --frozen-lockfile
pnpm types                  # 生成 .orca/types/（需已装 Orca）
pnpm check                  # 类型检查、oxlint、单测与清单校验
node scripts/harness.mjs    # 不开 Orca，用假数据在浏览器里预览面板
```

## 许可

MIT，见 [LICENSE](LICENSE)。代码按 MIT 授权，图片里的 Bot 头像不在授权范围内，请勿另作他用。内置于 `src/data/mascots/*.webp` 的 Orca Bot 吉祥物来自 `stablyai/orca`（MIT），见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
