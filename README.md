# Ask-emil PR check

A reusable GitHub Actions workflow for one rule: before using any of [Emil Kowalski's skills](https://github.com/emilkowalski/skills), read `ask-emil` and follow its one recommended skill or sequence, then record that recommendation in the pull request body as an `Ask-emil:` line whenever the PR changes UI.

## What it checks

1. Lists the PR's changed files and classifies them with `ui-paths` and `ignore-paths` (ignore wins). No UI files: pass, with a "No UI files changed" notice. A bad `Ask-emil:` line on a non-UI PR only warns.
2. On a UI PR, the body needs at least one `Ask-emil:` line outside HTML comments, and every such line must:
   - start with the recommended skill or sequence, each skill present in the vendored map [`ask-emil/SKILL.md`](ask-emil/SKILL.md) (the backticked `` `/name` `` tokens in it, minus `ask-emil`, which is the router and not an answer);
   - name no unknown `/name`;
   - end with a why of at least 4 words;
   - not be the unchanged template placeholder (`/skill → /next-skill — one-sentence why`, or `<...>` placeholders).
3. Writes the result, the UI files matched, and the parsed skills to the job summary. Failures say exactly what to write.

### Line format

Matched per line with `^\s*[-*]?\s*Ask-emil\s*:\s*(.+)$` (case-insensitive; bold markers around the key are also accepted):

```
Ask-emil: <recommended skill(s)> — <why>
```

Sequences can use `→`, `->`, `then`, `,` or `+`. Examples:

```
Ask-emil: /ui-research → /prototype — new pricing section, no settled direction yet
Ask-emil: /prototype then /break-ui — the options were hard to settle in words
Ask-emil: /fix-layout-shift — the booking embed pushes the footer down when it loads
```

## Use it

```yaml
# .github/workflows/ask-emil.yml in the calling repository
name: Ask-emil
on:
  pull_request:
    types: [opened, edited, synchronize, reopened, ready_for_review]
permissions:
  contents: read
  pull-requests: read
concurrency:
  group: ask-emil-${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  ask-emil:
    name: Ask-emil
    uses: thehavenpilates/.github/.github/workflows/ask-emil.yml@v1
    # with:
    #   ui-paths: |
    #     src/**/*.astro
    #     **/*.{css,scss}
    #     src/components/**
    #     /^src\/.*(motion|animat|transition|gesture|scroll)/i
```

The caller must grant `permissions: { contents: read, pull-requests: read }` (the called job cannot have more than its caller). No secrets are needed: the check is fetched from this public repository and the changed files are read with the caller's `GITHUB_TOKEN`. Keep `edited` in the trigger types so fixing the PR body re-runs the check. Don't put a `paths:` filter on the trigger: a skipped workflow never reports, so it can't satisfy a required check; the script decides UI-ness itself.

The `v1` tag is created after the first version is merged into `main`; until then `@v1` does not resolve.

### Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `ui-paths` | `**/*.{astro,css,scss,sass,less,tsx,jsx,vue,svelte,html}`, `**/components/**`, `**/layouts/**`, `**/pages/**`, `**/styles/**`, `/motion\|animat\|transition\|gesture/i` | Newline-separated globs (`*`, `**`, `?`, `{a,b}`) or `/regex/flags` against the full path. `#` lines are comments. |
| `ignore-paths` | `**/node_modules/**`, `docs/**`, `**/*.md`, `**/tests/**`, `**/test/**`, `**/__tests__/**`, `**/*.{test,spec}.*`, `.github/**` | Same syntax; a match here is never UI. |
| `tool-repo` | `thehavenpilates/.github` | Where `ask-emil/check.mjs` lives. |
| `tool-ref` | `v1` | Ref of `tool-repo` to run; keep it equal to the `@ref` in `uses:`. |
| `docs-url` | this README | Link printed in failure messages. |

### Check name

With the caller job named `Ask-emil` as above, the status check shows as **`Ask-emil / Ask-emil`** (caller job / called job). That is the name to mark as required.

## Limits

CI proves only that an `Ask-emil:` line was written, that it names real skills from the map, and that it gives a reason. It cannot prove that `ask-emil` was read, that the named skill is the one `ask-emil` would recommend for this change, or that the skill was then followed. The line is a declaration that review can question. (Hooks inside an agent run could check which files were actually read; that is outside this check.)

The check blocks merges only when it is a required status check. On private repositories under GitHub Free, branch protection and rulesets are unavailable (the API answers "Upgrade to GitHub Pro or make this repository public"), so there it reports a red X but is advisory. Making it blocking needs GitHub Pro on the owning user account or Team on the organization, then `Ask-emil / Ask-emil` added as a required check. Organization rulesets and required workflows don't reach repositories owned by personal accounts.

## Development

```sh
node --test ask-emil/
```

No dependencies. Refresh the skill map by copying `skills/ask-emil/SKILL.md` from [emilkowalski/skills](https://github.com/emilkowalski/skills) over `ask-emil/SKILL.md` unchanged, then run the tests.

`ask-emil/SKILL.md` is © Emil Kowalski, MIT licence in [`ask-emil/LICENSE`](ask-emil/LICENSE).
