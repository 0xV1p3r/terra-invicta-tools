# Agent and developer entry points. `just` lists them. docs/DEVELOPMENT.md and CI are the spec.

set shell := ["bash", "-euo", "pipefail", "-c"]

app := "apps/tech-tree"

# Extracted game data shared by every worktree: the main checkout's data/ unless TI_SHARED_DATA is set.
shared_data := env("TI_SHARED_DATA", `git_common=$(git rev-parse --path-format=absolute --git-common-dir); echo "$(dirname "$git_common")/data"`)

default:
    @just --list

# Check tools, versions, game install and data
doctor:
    #!/usr/bin/env bash
    set -u; fail=0
    for t in cargo pnpm node; do command -v "$t" >/dev/null && echo "ok    $t" || { echo "MISS  $t"; fail=1; }; done
    [[ $(node -v) == v26* ]] && echo "ok    node 26 (CI)" || echo "WARN  node $(node -v), CI uses 26 (mise install)"
    command -v patchelf >/dev/null && echo "ok    patchelf" || echo "WARN  patchelf missing (sudo apt install patchelf; needed for AppImage)"
    command -v xvfb-run >/dev/null && echo "ok    xvfb-run" || echo "WARN  xvfb-run missing (needed for headless desktop runs)"
    cargo run -q --release -p ti-extract -- info >/dev/null 2>&1 && echo "ok    game install found" || echo "WARN  no Terra Invicta install found (set TI_GAME_DIR); game tests will skip"
    [[ -f data/index.json ]] && echo "ok    data/ ($(readlink -f data))" || echo "WARN  no data/: just setup links {{shared_data}}, or run just extract"
    exit $fail

# Prepare a fresh worktree: frontend deps, embedded build dir, shared game data link
setup:
    mkdir -p {{app}}/build
    pnpm -C {{app}} install --frozen-lockfile
    if [[ ! -e data && -f "{{shared_data}}/index.json" && "$(realpath "{{shared_data}}")" != "$(realpath .)/data" ]]; then ln -s "{{shared_data}}" data; echo "linked data -> {{shared_data}}"; fi
    just doctor

# Desktop app with hot reload
dev:
    pnpm -C {{app}} app:dev

# Browser UI against JSON fixtures (needs `just fixtures` once)
dev-ui:
    pnpm -C {{app}} dev

# fmt, clippy, svelte-check, prettier + eslint
check:
    mkdir -p {{app}}/build
    cargo fmt --all --check
    cargo clippy --workspace --all-targets -- -D warnings
    pnpm -C {{app}} check
    pnpm -C {{app}} lint

# Rust + frontend tests (game-data tests skip without data/)
test:
    mkdir -p {{app}}/build
    cargo test --workspace
    pnpm -C {{app}} test

# Generated TS bindings must match the Rust DTOs
check-bindings:
    mkdir -p {{app}}/build
    cargo test -p ti-tech-tree export_bindings
    git diff --exit-code -- {{app}}/src/lib/generated

# Tests against the real game install and extracted data (CI can't run these)
test-game:
    #!/usr/bin/env bash
    set -euo pipefail
    [[ -f data/index.json ]] || { echo "no data/: run just setup or just extract" >&2; exit 1; }
    cargo run -q --release -p ti-extract -- info >/dev/null || { echo "game install not found (TI_GAME_DIR)" >&2; exit 1; }
    mkdir -p {{app}}/build
    cargo test --workspace --release -- --include-ignored

# Extract the installed game's data into data/ (shared across worktrees when data is a link)
extract *args:
    cargo run --release -p ti-extract -- extract --data-dir data {{args}}

# Regenerate the browser-mode fixtures from local data
fixtures:
    mkdir -p {{app}}/build
    cargo test -p ti-tech-tree --release -- --ignored write_fixtures

build:
    mkdir -p {{app}}/build
    pnpm -C {{app}} build
    cargo build --workspace

# .deb / AppImage / Windows installer into dist/<version>/ (args: deb appimage exe)
package *args:
    scripts/release.sh {{args}}

check-actions:
    gh actions-lock --verify

# Same as CI
verify: check test check-bindings

# CI + real game data + actions lock
verify-full: verify test-game check-actions
