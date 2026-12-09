# general
always use caveman
use ponytail skill when writing code

## Developer tasks

Use `./mp.ps1 <command>` (PowerShell 7, repo root) for every common operation instead of calling npm, npx, vite, vitest, biome, ruff, pytest or tools/pack.py directly. `./mp.ps1 help` lists the commands.

- First time or after changing `mise.toml` / dependencies: `./mp.ps1 setup`. When a tool or version seems wrong: `./mp.ps1 doctor`.
- A husky pre-commit hook runs `./mp.ps1 precommit -Staged` (Biome on staged files via lint-staged, Ruff, tsc, vitest, pytest). Run `./mp.ps1 precommit -Full` yourself to include the Playwright e2e test. Fix formatting with `./mp.ps1 format`. Never skip the hook with `--no-verify`.
- Tool versions are pinned in `mise.toml`. Do not install other versions or create other venvs, except `tools/.venv-tts` (coqui-tts + CUDA torch for `tool script_render` and the editor's voice rendering), created by `./mp.ps1 setup -Tts` on the Admin's machine only; the tools venv and CI never get torch.
- This repo is the engine only and public: no song data, no production names or role lists in code. Songs live in a private production repo next to this one (`../<production>-content`, with its own CLAUDE.md); its `mp.ps1` forwards here with `-Content`, so `serve`, `pack` and `tool <name>` run with the production as working directory, and `dev` serves its songs (`tools/dev.mjs`). See ADR 0007.
- Packing content (in the production repo; its CI does this on push): `./mp.ps1 pack --out <dir> --strict` (packs the editor's `web/data/` as it is). Needs `PITCH_PASSWORD`; never write the password into files, commits, logs or memory.

- User docs exist twice: `README.md` / `README.de.md` and `docs/pipeline.en.md` / `docs/pipeline.md`. A change to one goes into both.

## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/<feature>/` in this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`, recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

# process

before every commit run, as subagent(s)
- claudy-code-detector
- simplify

and when the commit changes code also
- security-review
- code-review