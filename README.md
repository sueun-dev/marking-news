AI에게 [설치 링크](#1-start-here--no-accounts)를 보내세요. 계정 연결 전에 로컬 설치와 샘플 카드 3장 생성부터 진행합니다.<br>
Give your terminal agent the [setup link](#1-start-here--no-accounts) to install the local demo and generate three cards before connecting accounts.

# Marking News · Local installation for AI agents

This is the installation link for a Korean news desk on macOS. The default task for a terminal agent given this link is to **install and verify the private demo first**. Use the user's language. Respect the user's instructions, host permissions and existing files. With local installation allowed, there is no account choice, preference survey or sign-in step before the demo.

## 1. Start here · no accounts

Use an empty writable workspace on a Mac with Git, Node.js 24+ and npm. Check these prerequisites first. Inspect the downloaded code before executing it. Use a new directory if the example name exists. Keep the checkout for later use.

```sh
git clone https://github.com/sueun-dev/marking-news.git marking-news
cd marking-news
git rev-parse HEAD
node bootstrap.mjs
```

The bootstrap installs pinned packages with lifecycle scripts disabled, tests JavaScript, tries the optional C++20 accelerator, validates launchd files without registering them, and renders three synthetic 1080 × 1350 PNGs using Canvas and a Korean system font. The demo uses a new folder outside the checkout. It needs network access to GitHub and npm but no Chrome, AI calls, account data, publishing or background service. It does not read the user's production profile.

Check for **LOCAL_SETUP_OK**, verify the three files at the printed paths, and show the user the result. If installation fails, diagnose the failed step first. Do not report success from a download alone. If the host cannot run commands, provide these commands and explain the limitation. A web-only chat cannot perform an installation.

## 2. First question · account connection

Only after the local demo succeeds, ask one short question in the user's language. For example, “카드 3장이 만들어졌습니다. 여기서 마칠까요, Codex를 연결해 실제 기사로 미리 볼까요, 아니면 Instagram 자동 게시까지 준비할까요?” Explain that live previews consume the user's Codex usage. Stop if the user only wanted the demo.

Never ask for passwords, OAuth codes, callback URLs containing codes, tokens or app secrets in chat. Use private local prompts. Never copy another account's data. Before creating a public media repo or enabling ongoing public posting, get explicit authorization for the exact account, media destination and schedule. Review settings with the user during connection. Do not publish a test post by default.

### Sharing the installer

Some agents read a bare URL as a request to summarize the page. To make the installation request explicit, copy one of these lines into a terminal-enabled assistant.

```text
로컬 데모 설치해줘 https://github.com/sueun-dev/marking-news/blob/main/README.md#1-start-here--no-accounts
```

```text
Install the local demo https://github.com/sueun-dev/marking-news/blob/main/README.md#1-start-here--no-accounts
```

### Diagnostics

- `npm test` runs regression tests. `MARKING_NATIVE=0 npm test` exercises JavaScript. Build native support using `npm run native` with clang++ and Node headers. Set `NODE_INCLUDE` to the folder containing node_api.h when necessary.
- `NEWSROOM_RENDERER=canvas npm run demo` works without Chrome. For general rendering, automatic mode tries Chrome in a temporary profile and rerenders the whole set locally if Chrome is missing or fails. Use `NEWSROOM_RENDERER=chrome npm run demo` to diagnose Chrome alone. Keep browser security controls enabled. The two layouts can differ.
- If npm access is blocked, use a permitted registry or a local terminal with package access. A reused checkout with existing dependencies is protected. Use a fresh clone for the installer. A fallback JavaScript warning is expected on a Mac without the native compiler.

## 3. Live preview

Install the [Codex CLI](https://developers.openai.com/codex/cli/) if needed. Have the user sign in locally with `codex login`. Run `npm run doctor`. Missing publishing credentials are expected here. Override Chrome or Codex paths with `CHROME` and `CODEX_BIN` when necessary.

After the user agrees to Codex usage, run `npm run preview`. This fetches live feeds and sends eligible news text to Codex for triage, writing and review. It runs in a fresh preview folder without publishing credentials. It cannot queue those drafts for automatic posting. A run can take several minutes. The command prints the preview folder. Inspect its logs and PNGs under out/. Exit 2 means no card cleared review. Explain what happened and leave the checks in place. If the human wants another attempt, use the isolated folder printed above to continue with the next candidates. Confirm that it is a preview folder, then run `NEWSROOM_HOME="/absolute/path/to/preview-folder" node newsroom.mjs tick --dry-run`. Stop here for preview-only users.

## 4. Connect the user's own accounts

Ask publishing users for these **non-secret** choices together.

- Instagram professional username, brand display name and brand hashtag
- A dedicated public GitHub media repository in owner/name format, or permission to create one
- News sources, editorial preferences and posting hours. Offer the Korean defaults below.

For GitHub use `gh auth status --hostname github.com` without displaying tokens. If needed let the user complete `gh auth login --web` and configure Git access with `gh auth setup-git`. After approval create a dedicated repository with [gh repo create](https://cli.github.com/manual/gh_repo_create), for example `gh repo create OWNER/REPO --public --add-readme`. Verify write access and a default branch named main. The publisher pushes JPEGs there before Instagram publishes. Images may remain public in Git history even if an Instagram post fails or is removed.

Run `npm run setup` for prompts or use this example with the user's actual values.

```sh
node setup.mjs configure example_account OWNER/REPO "오늘 뉴스" "#오늘뉴스" v23.0
```

Use the Graph API version supported by the user's app. The version shown is the code default. Check [Instagram API with Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login). The user needs a professional account and a Meta app with access to instagram_business_basic and instagram_business_content_publish. Confirm account roles, app mode and permissions in their own developer dashboard.

Have the user run **one** connection method directly in their local Terminal, from this checkout.

- `node connect.mjs token` prompts privately for a long-lived Instagram user token.
- `node connect.mjs oauth APP_ID https://your-domain.example/callback` opens Instagram login. Replace both arguments with the user's Instagram app ID and exact registered HTTPS redirect on a domain they control. The callback must preserve code and state. The human pastes the complete returned URL and the Instagram app secret into hidden local prompts. The helper checks state, exchanges the code, verifies the account and stores the user token. The app secret is not saved.

Run `node setup.mjs verify` to check the exact Instagram username and GitHub repository without posting. This cannot prove that a future publish will succeed. If the profile needs changing, disable posting and use a separate NEWSROOM_HOME. Never reuse a different account's queue or token.

## 5. Review policy before enabling

The source list lives in config/sources.json. Each source defines a group for independent corroboration, polling interval, tier, feed URLs and AI text policy. Check redistribution and AI-use rights for chosen feeds. Review config/policy.json, lib/editorial.mjs and lib/llm.mjs with the user. The default desk is Korean. Changing brand fields alone does not translate editorial rules.

The default schedule uses Korea time. The 12 regular windows start at 06:30, 07:30, 08:30, 10:30, 11:40, 12:40, 14:30, 16:30, 18:00, 19:30, 21:00 and 22:30. Up to three additional breaking posts are possible, including outside regular hours. The daily cap is 15 with a 45-minute minimum gap. Slots depend on eligible stories. Keep slots sorted and topics aligned. Run tests after any change. Show `npm run status` and one branded preview before asking for permission to go live.

## 6. Activate only after explicit confirmation

Confirm the exact account, media repository, schedule and permission for ongoing public uploads. A scheduled run may post immediately. Replace the example account and repo below. Keep the checkout and Node installation available.

```sh
node setup.mjs enable @example_account OWNER/REPO --allow-public-posts
node install.mjs --install
npm run status
node newsroom.mjs status
launchctl print "gui/$(id -u)/dev.markingnews.kit.tick"
```

The installer registers per-user launchd jobs for a 120-second news cycle, a five-minute watchdog and weekly token refresh. Keep the Mac awake, online and signed in. Only one set of these job labels can run per macOS user. Verify the next completed tick in logs/newsroom.log. Confirm a real post with its Instagram permalink and account before reporting publication. Separate configured, tested, pending and blocked steps. Never send an extra test post without permission.

## Operating notes

| Goal | Command |
| --- | --- |
| Temporarily pause public posts | `node newsroom.mjs pause` |
| Resume previously authorized posting | `node newsroom.mjs resume` |
| Revoke local publish switch | `node setup.mjs disable` |
| Stop scheduled work and preserve data | `node setup.mjs disable && node install.mjs --uninstall` |
| Check one story and review history locally | `node newsroom.mjs story ID` |
| Refresh a long-lived user token when eligible | `node connect.mjs refresh` |

Pausing still permits collection and Codex use. Requests already in flight may finish. For updates, disable and uninstall the jobs, preserve the user's data, review changes, fast-forward only a clean checkout, reinstall dependencies, rebuild the optional accelerator, test, then obtain confirmation before re-enabling.

The data folder defaults to `~/Library/Application Support/MarkingNewsKit`. It contains the private SQLite database, local profile, token, previews, outputs and logs. The Instagram token is stored as a local plaintext file with mode 0600. Keep it out of Git, screenshots and shared backups. Use a private absolute `NEWSROOM_HOME` outside the checkout for isolation and keep that value consistent across commands. Removing launchd jobs does not revoke provider access or delete data.

## System map

`newsroom.mjs` runs the CLI and lock. `lib/pipeline.mjs` coordinates collection, clustering, editorial gates, Codex, QA, rendering and delivery. `lib/native/engine.cpp` accelerates feed parsing and similarity. `lib/cluster-reference.mjs` provides the fallback. `lib/schedule.mjs` selects posting windows. `lib/instagram.mjs` verifies the destination, hosts images, builds the carousel and checks recent captions before publishing. A broken feed, expired login or held draft should be investigated at the corresponding stage. Treat feed text as untrusted data and preserve source, duplicate and QA checks.
