AI에게 이 README 링크를 주고 읽게 하세요. AI가 시스템을 다운로드하고 필요한 연결을 도와줍니다.<br>
Give this README link to your AI agent. It will download the system, understand how it works, and guide you through setup.

# Marking News · AI setup guide

A Korean news desk for macOS. An agent with terminal access can install this project and run a private preview. Reading this page alone cannot install software. If you have no terminal, give the human the exact commands below and tell them which results you need. Speak the user's language.

## 1. Ask only what you need

Start by asking **“Would you like a local preview or automatic Instagram publishing? May I use your signed-in Codex CLI for a live preview? This consumes account usage.”** Respect answers already given. Default to local tests if undecided. No Instagram login or GitHub account is needed to try the renderer.

Before any public action explain the intended account, public image hosting, schedule and limits. Get explicit permission before creating a public repository or enabling public posts. Have the human perform logins and enter secrets locally. Never ask for passwords, OAuth codes, callback URLs, tokens or app secrets in chat. Never read or print credential files, copy another user's settings or upload a runtime directory.

## 2. Download and test

Use a Mac with Git, Node.js 24, npm and Google Chrome. Inspect the host and repository first. Use the user's existing package manager for missing tools with permission. If another checkout exists, check its remote and local changes before updating. Keep the checkout in a permanent location accessible to launchd.

```sh
git clone https://github.com/sueun-dev/marking-news.git "$HOME/Library/Application Support/MarkingNewsCode"
cd "$HOME/Library/Application Support/MarkingNewsCode"
git remote get-url origin
git rev-parse HEAD
npm ci --ignore-scripts
npm test
node install.mjs --check
```

The optional C++20 accelerator needs clang++ and Node headers. Run `npm run native && npm test` when available. Set `NODE_INCLUDE` to the folder containing node_api.h if needed. JavaScript works without the binary. Test that path with `MARKING_NATIVE=0 npm test`. A missing optional binary may print a fallback warning.

Run `npm run demo` for a synthetic three-card example without AI or publishing. Chrome may fetch a web font. Open the generated files and check headline fit, facts, closing line and source credit.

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
