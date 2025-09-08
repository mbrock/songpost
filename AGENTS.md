# Repository Guidelines

## Project Structure & Module Organization
- Root contains Zig (`*.zig`) and TypeScript/JS sources. Key modules: `spectrum.zig`, `canvas*.zig`, `metapacket*.zig`, browser code in `index.html`, `index.ts`.
- Build outputs: `dist/` (browser bundle), `zig-out/` (WASM artifacts), `.zig-cache/` (Zig cache).
- Utilities and scripts: `build.zig`, `build.js`, `server.ts`, `audio-player.js`.
- Reference docs: `ARCHITECTURE.md` for the pipeline overview.

## Build, Test, and Development Commands
- Build all: `zig build` (or `bun run build`). Produces WASM and bundles to `dist/`.
- Dev server: `bun run dev` (builds then serves) or `bun run serve` to serve `dist/` at `http://localhost:3000`.
- Targeted steps: `zig build wasm` (WASM only), `zig build bundle` (browser bundle), `zig build dev` (experimental watch server).
- Clean: `bun run clean` (removes `dist/`, `zig-out/`, `.zig-cache/`).
- Adapters: requires Zig and Bun installed; run from repo root.

## Coding Style & Naming Conventions
- TypeScript/JS: Prettier enforced (`.prettierrc.json`): 2 spaces, no semicolons, trailing commas, width 78. Format with `bun x prettier -w .`.
- Zig: use `zig fmt` before committing. Prefer snake_case file names (`canvas_cmd.zig`), lowerCamelCase functions.
- Filenames: TS/JS kebab-case (`audio-player.js`, `base64-loader.ts`). Keep modules small and focused.

## Testing Guidelines
- No formal runner yet. Use native drivers:
  - `zig run test_spectrum_native.zig 3>spectrum_test.bin`
  - `zig run test_canvas_native.zig 3>canvas_output.bin`
- Add minimal reproducible fixtures and keep binaries out of Git (see `.gitignore`).

## Commit & Pull Request Guidelines
- Commits: short, imperative, scoped; emojis welcome but optional (e.g., "Fix gradient stops in WASM export").
- PRs: include purpose, approach, key files touched, and manual test notes (`zig build` output, server URL). Add screenshots or short clips for visual changes.
- Keep diffs focused; link issues; note any follow-ups.

## Security & Configuration Tips
- Serve WASM from `zig-out/bin` (the dev server handles MIME/CORS). Avoid hardcoding secrets. Large media stays local or in Git LFS.
