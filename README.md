# ScalerHub

A browser extension (Chrome / Edge, Manifest V3) that pushes your **accepted Scaler Academy solutions** to a GitHub repository, like [LeetHub](https://github.com/QasimWani/LeetHub) does for LeetCode.

## What it does

- **Live sync:** when you click **Submit** and the verdict is *Correct Answer*, the solution is committed to your repo automatically.
- **Backfill:** one click syncs every coding problem you have already solved (assignments and additional problems).
- **One commit per solution** (Git Data API). LeetHub makes one commit per file.
- **No duplicate commits:** a solution is pushed again only when its code changed.
- **Offline queue:** if GitHub is unreachable, the extension keeps the solution and retries every 5 minutes.
- **Auto index:** the root `README.md` lists all problems by module and day, with difficulty and language stats. `index.json` holds the same data as JSON.

## Repository layout

```
<module>/day-<NNN>-<class>/<problemId>-<slug>/
  Solution.<ext>   # the accepted code
  README.md        # problem statement + class, topic, difficulty, runtime, score
README.md          # generated index
index.json         # generated index data
```

## Install (unpacked)

1. Clone this repo.
2. Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click **Load unpacked**, and select the repo folder.
3. Create a **private** repository for your solutions, for example `scaler-solutions`.
4. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new):
   - Repository access: **Only select repositories** → your solutions repo
   - Permissions: **Contents → Read and write**
5. Open the extension's **Settings**, enter the token, owner, repo and branch, and click **Save and test**.

## Use

- Solve and submit on Scaler as usual. A green toast confirms the push.
- Popup → **Sync this problem**: pushes the latest accepted submission of the problem page you are on.
- Popup → **Sync all solved problems**: backfill. Keep the Scaler tab open while it runs.

## How it works

| Part | File | Job |
|---|---|---|
| Page hook | `src/page-hook.js` | Runs in the page at `document_start` and notices `POST /api/v2/tests/{test}/problems/{problem}/evaluate/` calls with `submission_type: "submit"`. |
| Content script | `src/content.js` | Polls `.../user_submissions` until the verdict is final, then reads the accepted code, class and problem data from Scaler's API with your session. |
| Service worker | `src/background.js` | Queue, de-duplication (SHA-256 of the code), commits through `src/github.js`. |
| Helpers | `src/paths.js` | Folder names, file extensions, README and index generation (unit tested). |

The code that is pushed always comes from Scaler's server response, not from the page message.

## Privacy and honour code

- The extension talks only to `www.scaler.com` (your existing session) and `api.github.com`. There is no backend.
- The token is stored in `chrome.storage.local` of your browser profile.
- **Keep the solutions repository private.** Scaler assignments are graded, so check Scaler's rules before you make solutions public.

## Development

```sh
npm test   # node --test, no dependencies
```

## License

MIT
