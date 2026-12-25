# Flowboard

A desktop app with a Figma-style canvas for building and running multi-step AI agent workflows: research agents, scrapers, reviewers, and steps that pause for you to pick or paste something, all on one board, with every output kept in a library.

## Run it

```bash
npm install
npm run dev
```

Agents run through your own installed [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude` on your PATH, already logged in), Codex, or an Anthropic API key you add in Settings. Optional for the reels template: `ffmpeg` (frames) and `yt-dlp` (downloads).

## Build installers (unsigned)

```bash
npm run dist:mac   # or dist:win
```

See `CLAUDE.md` for the code layout and contributor rules.
