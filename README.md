# Between Bots

**English** | [日本語](README.ja.md) | [简体中文](README.zh-CN.md)

A runnable demo for a feature proposal to Orca.

It is an unofficial, read-only right-sidebar plugin: pick a bot on the left, and the panel becomes that bot's messenger.

<p align="center">
  <img src="docs/images/en-tap-dark.gif" alt="Clicking message bubbles in Between Bots to unfold full text and inspect items" width="440" />
</p>

## What it shows

### Pick a bot, see its messenger

Select any bot in Orca's sidebar and the panel switches to its view—its own messages on the right, its teammates on the left. Pick another bot and the whole view follows.

<table>
  <tr>
    <td width="50%"><img src="docs/images/en-owner-1-dark.png" alt="Between Bots showing the first selected bot's view" width="100%" /></td>
    <td width="50%"><img src="docs/images/en-owner-2-dark.png" alt="Between Bots switched to another selected bot's view" width="100%" /></td>
  </tr>
</table>

### One row per teammate, red when it needs you

Everything two bots say to each other—across chats, handoffs, and days—stays in one row. If anything in that thread is waiting on your call, the row turns red with `Needs you: …`.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-list-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/en-list-light.png" />
    <img src="docs/images/en-list-dark.png" alt="Teammates list with one row per teammate and red highlights for items that need you" width="420" />
  </picture>
</p>

### Click to read the full message, check 7-day volume at the top

Messages stay folded to a line or two so you can skim fast; click a bubble to read the full Markdown, and click again to fold it. The links below the text go to the original chats. At the top of an open conversation, a small line shows how many messages were sent in the last 7 days so unusual chatter stands out—the list on the left shows no numbers.

<table>
  <tr>
    <td width="50%"><img src="docs/images/en-chat-folded-dark.png" alt="Folded conversation with 7-day message count in the header" width="100%" /></td>
    <td width="50%"><img src="docs/images/en-chat-open-dark.png" alt="Expanded message bubble showing full Markdown text and links to both bots' chats" width="100%" /></td>
  </tr>
</table>

### Three or more bots on one item become a group

When three or more bots talk about the same item, their messages gather into one thread under **Groups**, next to Orca's built-in group chats—no setup needed.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-group-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/en-group-light.png" />
    <img src="docs/images/en-group-dark.png" alt="Group of three bots with all their messages about the same item" width="420" />
  </picture>
</p>

### `#number` opens that item

Messages tied to an item show its `#number` badge (red while it needs you). Click it to see the title, latest note, and open questions, or use its button to go straight to its chat—even on a paired computer.

<p align="center">
  <img src="docs/images/en-item-dark.png" alt="Item popover showing title, latest note, question needing you, and jump button" width="420" />
</p>

## Install

Needs **Orca 1.4.316 or newer**.

### From the plugin directory

Open [Between Bots in the directory](https://orca.dev/plugins/junkaleb-hash.between-bots?catalog=community) and choose **Open in Orca**, or search for **Between Bots** under **Settings → Plugins**. From a terminal:

```sh
# Turn plugins on first if you have not already:
orca plugin system on

# First run prints the requested access and an approval fingerprint (exit code 3):
orca plugin install junkaleb-hash.between-bots --catalog community

# Re-run with that fingerprint to approve and install:
orca plugin install junkaleb-hash.between-bots --catalog community --approve <fingerprint>
```

### From this repository

```sh
REPO="junkaleb-hash/orca-between-bots"

# First run prints the requested access and an approval fingerprint (exit code 3):
orca plugin install "$REPO"

# Re-run with that fingerprint to approve and install:
orca plugin install "$REPO" --approve <fingerprint>
```

Or in Orca, open **Settings → Plugins** (click **Turn on plugins** if plugins are off), choose **Add plugin → From a Git URL…**, and paste `https://github.com/` followed by the repository above. Click **Continue**, check the commit and access prompt, then click **Install**, and **Install** once more when Orca says **Make sure you trust junkaleb-hash**. Orca then goes to the plugin's own page: click **Enable plugin**, then **Open panel**.

Once enabled, click **Between Bots** in Orca's right sidebar. Orca remembers the open sidebar page for each bot separately, so the first time you pick a bot, click **Between Bots** once for it too. Coming back from Orca's Plugins page also puts the sidebar on Home; click **Between Bots** again.

<p align="center">
  <img src="docs/images/en-window-dark.png" alt="Between Bots open in Orca's right sidebar" width="760" />
</p>

### What Orca asks you to approve

- **`trusted-worker`**: runs a Node.js worker on the Orca host with your user account's access.
- **`settings:own`**: stores this plugin's three settings—`language` (`Automatic` to follow Orca, `English`, `日本語`, `简体中文`), `hiddenBots` (comma-separated names of bots whose messages, row, and items are neither read nor shown; what other bots write about them still is; empty by default), and `fetchPairedBotAvatarsViaSsh` (**off** by default; when on, and while the panel is open, `ssh` is run to the paired computers your bots exchange messages with, to read the names and avatars of the bots there. It uses your own SSH setup, so a computer must have the same name in Orca as in `~/.ssh/config`).
- **`workspace:read`**: reads workspaces and sidebar selection so the panel knows which bot you picked.
- **`workspace:write`**: used in one place only—opening a paired bot's workspace when you click to jump to a paired-computer item (details below).

## Permissions & Data

The short version:

- **Why `trusted-worker`**: Orca has no plugin API yet for bot mail, group chats, items, or bot profiles, so a Node.js worker reads them directly. There is no build step and zero runtime npm dependencies—Orca runs the TypeScript files in `src/` as-is.
- **What it reads**: Three local Orca SQLite databases (`orchestration.db`, `agent-session-domain.db` metadata only—no chat transcripts, `bot-items.sqlite`) plus each bot's `bot.json` and `avatar.png`.
- **Strictly read-only**: Every SQLite database opens read-only without creating side files, and the plugin never writes to Orca's folders. It writes only its own cache, which holds names, avatars, and item titles from paired computers, and the panel's `localStorage`.
- **No internet, no uploads, no telemetry**: Only Node built-in modules, no external servers, no analytics.
- **Paired computers only when relevant**: Contacts another machine only if your local mail involves, or once involved, a paired computer, and starts nothing while the panel is closed. It uses Orca's own pairing. `ssh` is never run unless you switch on `fetchPairedBotAvatarsViaSsh`.
- **`workspace:write` does one thing**: Calls `workspace.open` only when you click to open an item on a paired computer. Separately, clicking through to a chat runs `orca bot chats open … --focus`, which brings that chat to the front in Orca.

<details>
<summary>Why it must be <code>trusted-worker</code></summary>

Orca's `sandboxed-ui` panels cannot read local files, open SQLite databases, or run the `orca` CLI, and Orca does not yet expose a plugin host API for bot mail, group chats, items, or bot profiles. A Node.js worker (`src/worker.ts`) is therefore required. `trusted-worker` is not OS-sandboxed; because there is no build step and `package.json` has zero runtime dependencies, every guarantee below can be checked directly in `src/`.

</details>

<details>
<summary>Local files read</summary>

Defined in `src/data/environment.ts`, `src/data/store.ts`, `src/data/bots.ts`, `src/data/pictures.ts`, and `src/data/watch.ts`:

- **Orca data directory** (`~/Library/Application Support/orca/` on macOS, `$XDG_CONFIG_HOME/orca/` or `~/.config/orca/` on Linux, `%APPDATA%\orca\` on Windows):
  - `orchestration.db` (watches `orchestration.db-wal` only while the panel is open) — tables `bot_requests`, `bot_request_outcomes`, `messages`, `peer_mail_messages`, `run_coordinator_handles`, and (when present) `bot_groups`, `bot_group_messages`, `bot_group_posted_replies`.
  - `agent-session-domain.db` — table `agent_session_records`, reading only `launchDirectory` and `conversationName` to map a chat ID to its bot and spot Home Chats. Chat transcripts and prompts are never read.
  - `bot-items.sqlite` (watches `bot-items.sqlite-wal` only while the panel is open) — tables `items` and `item_events` for `#number` matching, 3+-bot groups, and `needs_you` status.
- **Local bot folders** (`~/.orca/bots/`):
  - `~/.orca/bots/<bot>/bot.json` — uses only `id`, `name`, `avatar`, and `avatarColor`.
  - `~/.orca/bots/<bot>/avatar.png` — reads uploaded avatars up to 760,000 bytes.
- **Other local reads**: `os.userInfo().username` (to show your name in group chats and on items), bundled Orca mascots in `src/data/mascots/*.webp`, and the plugin's own cache (below).
- **Hidden bots (`hiddenBots`)**: the messages, row, and items of the bots listed here are filtered out inside SQLite queries (`bot_hidden`, `room_hidden`, `owner_hidden` in `src/data/access.ts`, `board.ts`, `letters.ts`, `groups.ts`) before any message body, item title, or question is read, and paired computers are not asked for these bots' chats or items. The names of all bots there are still listed, to know which ones to hide; if you switch on `ssh`, that also reads every bot's `bot.json` and `avatar.png` there. A message between two other bots that mentions a hidden bot by name is shown as written. (`bot.json` is still read to match each bot's `id` and current `name`.)

</details>

<details>
<summary>How read-only access is enforced</summary>

- `src/data/store.ts` opens every SQLite database via Node's `DatabaseSync` with `{ readOnly: true }` and SQLite URI flags: `mode=ro&readonly_shm=1` when `-wal` exists (forbidding SQLite from creating a `-shm` side file) or `mode=ro&immutable=1` when no `-wal` exists (no side files at all).
- There are no `INSERT`, `UPDATE`, `DELETE`, or schema statements in `src/` outside the tests. Each read runs in a read transaction (`BEGIN`) and closes the handle in `finally`; nothing stays open between calls.
- `~/.orca/bots/` uses only `readdirSync`, `statSync`, and `readFileSync`.
- When the panel is hidden or closed (`src/panel/main.ts`, `src/data/watch.ts`), file watchers, timers, and paired-computer polling all stop; a lookup already running may still finish.

</details>

<details>
<summary><code>orca</code> CLI commands run</summary>

All commands run via `child_process.execFile` with argument arrays (no shell, 12 s timeout) in `src/data/orca-cli.ts`:

- `orca bot item show <number> [--after <cursor>] [--environment <host>] --json` — when you click a `#number` badge (up to 10 pages).
- `orca bot chats open <chatId> --bot <name> --focus [--environment <host>] --json` — when you click to jump to a message's chat or item's chat; brings it to the front in Orca, for a paired item on that computer.
- Paired computers only:
  - `orca environment list --json` — confirms a host seen in mail is one of your saved paired environments before that computer is asked for its bots.
  - `orca bot list --environment <host> --json` — the IDs and current names of the bots there; nothing else in the answer is used. Not run while `fetchPairedBotAvatarsViaSsh` is on, as `ssh` then tells the names too.
  - `orca worktree ps --environment <host> --limit 2000 --json` — finds sidebar workspace IDs of paired bots.
  - `orca bot chats --bot <name> --environment <host> --all --json` — when mail from there is under a name no bot has now; uses only the chat IDs, to tell whose it is.
  - `orca bot item list --bot <name> --all --limit 100 --environment <host> [--cursor <cursor>] --json` — caches the item metadata of the bots there, about once an hour, or after 5 minutes when there is new mail from there.
  - `orca bot item list --bot <name> --status needs-you --limit 100 --environment <host> --json` — checks `needs-you` items every 60 s while the panel is open, only for paired bots whose items your mail is about.
  - `orca orchestration inbox --environment <host> --terminal <handle> --full --json` — fetches message bodies stored only on a paired computer: when you open that thread or message, and for the last message of each row while the list is shown. It returns that chat's whole inbox; only the missing bodies are kept, in memory.

</details>

<details>
<summary>When it connects to paired computers (<code>--environment</code> and <code>ssh</code>)</summary>

- **Never** if your local `orchestration.db` has no paired-computer mail (and no cached paired host), and nothing is started while the panel is closed.
- `--environment <host>` uses Orca's own pairing channel for the read/open commands above.
- The bots of a paired computer are looked up about once an hour, sooner when mail names a bot it does not know, and not again for 10 minutes after a failed or incomplete lookup. By default this uses `orca bot list` and `orca worktree ps` only.
- **`ssh` is off by default and then never run.** Without it, everything works but the avatars of bots on paired computers: they show a letter instead, because no `orca` CLI command returns avatars.
- To get those avatars, switch on **Fetch paired bots’ avatars via SSH** (`fetchPairedBotAvatarsViaSsh`) in the plugin's settings. It takes effect at once, and so does switching it off, which also ends an `ssh` that is still running. Avatars fetched until then stay as they are and are no longer updated; to remove them too, quit Orca and delete the cache folder below.
- When it is on, `ssh` (`src/data/ssh.ts`) takes the place of `orca bot list` in that lookup. It uses your own SSH setup, so a computer must have the same name in Orca as in `~/.ssh/config`. The setting is read right before `ssh` would start, in the only function that starts it. Before that, `src/data/roster.ts` checks the host against a strict name pattern and verifies it is listed by `orca environment list --json`. It runs `ssh -o BatchMode=yes -o ConnectTimeout=5 -- <host> <SCRIPT>` with a fixed, hardcoded POSIX `sh` script (zero interpolated variables) that reads only `$HOME/.orca/bots/*/bot.json` and non-symlink `avatar.png` (<= 760 KB), skipping symlinks. It starts only while the panel is open.

</details>

<details>
<summary>Cache location and contents</summary>

- **Worker disk cache** (created only if you use paired computers; directory `0700`, files `0600`, atomic temp-file rename in `src/data/cache.ts`):
  - macOS: `~/Library/Caches/orca-between-bots/`
  - Linux: `$XDG_CACHE_HOME/orca-between-bots/` (defaults to `~/.cache/orca-between-bots/`)
  - Windows: `%LOCALAPPDATA%\orca-between-bots\`
  - Stores `bots.json` (paired bot IDs, names, sidebar workspace IDs, avatar metadata, chat IDs—no chat titles or message text), `<sha256>.png` (paired uploaded avatars, only ever fetched with `ssh` switched on; unused files are removed automatically), and `cards.json` (paired item numbers, one-line titles, owner IDs, chat IDs, timestamps).
  - **Never written to disk**: paired message bodies (`src/data/remote.ts`), paired `needs-you` questions (`src/data/away-asking.ts`, in memory only, used for up to 150 s), and all local messages/items. Deleting the cache directory is safe; it is re-fetched automatically, avatars only while `ssh` is switched on.
  - Errors go to Orca's plugin log and can name the paired computer.
- **Panel `localStorage`** (optional, inside Orca's panel frame): `between-bots.me` (last selected bot) and `between-bots.avatar:<bot>` (96x96 WebP avatar thumbnails).

</details>

<details>
<summary>Where <code>workspace:write</code> is used</summary>

Orca puts `workspace.open` under `workspace:write`, so the approval prompt also mentions renaming workspaces and running commands. In this plugin, `workspace:write` is called on **one line only** (`src/worker.ts`, inside `card.open`):

```ts
await orca.host.call('workspace.open', { workspaceId: now.home })
```

It runs only when you click the button to open an item on a paired computer, so Orca selects that bot's workspace in the sidebar. It never renames workspaces, hides projects, opens files, focuses terminals, or runs built-in commands. Switching to a chat does not use this permission; it goes through `orca bot chats open … --focus`.

</details>

<details>
<summary>No internet, no uploads, no telemetry</summary>

- **Worker**: zero runtime dependencies; imports only Node built-ins (`child_process`, `crypto`, `fs`, `os`, `path`, `sqlite`, `url`). No `http`, `https`, `net`, `tls`, `dns`, `fetch`, or `WebSocket`.
- **Panel**: `src/panel/index.html` loads only inline styles and `./main.ts` (avatars are `data:` URLs), with zero `fetch`, `XMLHttpRequest`, or `WebSocket` calls. In the desktop app, Orca also closes the network for plugin frames ([plugin guide](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md#files-and-assets)). An `http(s)` or `mailto` link inside a message opens through `orca.shell.openExternal`, only when you click it.
- **No uploads or analytics**: nothing leaves your machine except queries and requests to open a chat, sent to your own paired computers via `orca --environment` when you use paired computers, and via `ssh` only if you switch it on.

</details>

## Known limitations

- **This is a demo, not a maintained product**: there are no plans for long-term maintenance, and a future Orca update may break it.
- **Reads Orca's private data format**: `orchestration.db`, `agent-session-domain.db`, and `bot-items.sqlite` are internal to Orca (the plugin checks required columns on read and reports format changes instead of guessing).
- **It only shows, it does not tidy**: the chat tabs at the top of Orca stay where they are; the plugin neither closes nor merges them.
- **Mail between two other paired computers**: exchanges that never pass through this machine do not appear in its local database.
- **Split items**: if the same work gets split into two separate items, those messages stay in separate threads instead of forming one group.
- **Windows is untested**: Windows paths are wired in `src/data/environment.ts`, but this has only been run on macOS and Linux.

## Development

```sh
pnpm install --frozen-lockfile
pnpm types                  # generates .orca/types/ (needs Orca installed)
pnpm check                  # tsc, oxlint, node --test, and orca plugin validate
node scripts/harness.mjs    # standalone browser preview with fake data (no Orca needed)
```

## License

MIT — see [LICENSE](LICENSE). The license covers the code; the bot avatars seen in the pictures are not part of it and may not be reused. Bundled Orca bot mascots in `src/data/mascots/*.webp` come from `stablyai/orca` under MIT — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
