# Flowboard

A desktop app with a Figma-style canvas for building and running multi-step AI agent workflows: research agents, scrapers, reviewers, and steps that pause for you to pick or paste something, all on one board, with every output kept in a Library.

## What it does
- **Canvas:** step cards (Start, Agent, Your input, Tool, Output, Note, Section), drag to connect, "+" to add the next step, undo/redo, tidy up, find a step (Cmd/Ctrl+F), live status colours while a run goes.
- **Agents:** each step has its own instructions, input template (`{{steps.<key>.text}}`, `{{trigger.<field>}}`), AI and model, skills and tools. Everything is editable in the right-hand inspector, and you can test one step on its own.
- **Your turn:** a run pauses at "Your input" steps until you pick, paste or fill something in, then carries on.
- **Build with AI:** describe a workflow or a change; the AI proposes it on the canvas and you Apply or Discard. It can also explain a workflow or fix a failed step.
- **Library:** every file and result from every run, by type, with previews and a link back to the step that made it.
- **Tools:** web search, fetch a page, read/save files, download video (yt-dlp), extract frames (ffmpeg), voiceover (macOS `say`), your own command or web tools, and MCP servers (paste your Claude Code `.mcp.json`).
- **Skills:** Claude Code skill folders (`SKILL.md`), import from `~/.claude/skills`, plus built-in skills for reels.
- **Runs:** Dry run (no AI, no cost), Stop, retry a step, run history, compare runs, version history with restore.
- **Schedules and webhooks:** start a workflow on a schedule or from a link, with a menu-bar/tray mode.
- **Templates:** Honix reels, Viral reels to scripts, plus a gallery of other starters.

## Honix reels
Press Run, then Start, and get a finished vertical reel with its cover and caption in `~/Honix reels`, for you to upload. It needs:
- Claude Code, signed in.
- A Reel Engine automation key, added in Settings (or `FLOWBOARD_REEL_ENGINE_KEY` for headless runs). The narrator, and a second character for the friend, need locked voices in Reel Engine, and the end card needs a startup name.
- `yt-dlp` or `uvx` to read TikTok, and `ffmpeg` to check one frame of every shot.

## Run it
```bash
npm install
npm run dev
```

`npm install` also downloads Electron itself (about 100 MB), and `npm run dev` checks it's there first. If you ever see "Electron failed to install" or "Electron uninstall", run `rm -rf node_modules/electron && npm install`.

Agents run through your own installed [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude` on your PATH, already logged in), Codex (`codex`), or an Anthropic API key you add in Settings. Optional for the reels template: `ffmpeg` (frames) and `yt-dlp` (downloads); without them those steps are skipped and the run carries on.

## Build the app (unsigned)
On your own computer:
```bash
npm run dist:mac   # or dist:win
```
The installer lands in `release/`. Because it isn't signed, macOS asks you to right-click > Open the first time.

Or on GitHub: Actions > "Build apps (unsigned)" > Run workflow, then download the Mac and Windows builds from the run.

## Develop
`npm run typecheck && npm run lint && npm test`, and `npm run build && npx playwright test` for the end-to-end tests. See `CLAUDE.md` for the code layout and contributor rules.
