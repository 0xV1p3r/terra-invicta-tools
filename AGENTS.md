# Agent guide: terra-invicta-tools

Rust crates that read Terra Invicta's Unity data and saves (`crates/`), and a Tauri + SvelteKit tech-tree app (`apps/tech-tree`). [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) is the spec. [docs/research/](docs/research/) covers game semantics.

## Commands

Run `just` to list them. `just setup` prepares a fresh worktree and links the main checkout's extracted `data/`.

| Command | Checks |
|---|---|
| `just verify` | Exactly what CI runs: fmt, clippy, svelte-check, prettier/eslint, Rust + frontend tests, generated-bindings drift |
| `just test-game` | The whole suite, including ignored tests, against the **real game install** and extracted data. CI skips these |
| `just verify-full` | `verify` + `test-game` + `actions.lock` |
| `just extract` | Re-extract game data, e.g. after a game update |
| `just dev-ui` | The UI in a browser against fixtures (`just fixtures` first) |

Run `just verify` for every change. Also run `just test-game` when you touch `ti-unity`, `ti-extract`, `ti-data`, `ti-save` or anything that reads game data. CI can't catch those regressions.

## Rules

- Extracted data and game files are copyrighted: never commit `data/`, extracted assets or save files.
- If you change a DTO, commit the regenerated bindings (`just check-bindings` shows the drift).
- `test-game` needs Node 26 for the frontend (`mise install`).

## Reporting

End with a verification block that lists each check as PASS, FAIL, SKIP (and why), or NOT RUN. Say whether game-data tests ran or skipped.
