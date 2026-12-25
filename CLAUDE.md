# Flowboard (working name)

Desktop app: a Figma-style canvas for building, editing and running multi-step AI agent workflows.
Electron 45 + electron-vite 6 + React 19 + TypeScript + Tailwind 4 + @xyflow/react 13 + Zustand 5 + zod 4.

## Commands

- `npm run dev` — run the app
- `npm run typecheck && npm run lint && npm test` — must pass before every PR
- `npm run build && xvfb-run -a npx playwright test` — e2e smoke (drop xvfb-run on a Mac)
- `npm run dist:mac` / `dist:win` — unsigned installers in `release/`

## Layout and ownership (one owner per folder; ask the owner via PR description for changes elsewhere)

| Folder                                                                                                  | Owner               |
| ------------------------------------------------------------------------------------------------------- | ------------------- |
| `src/shared/**` (types, schema, template, graph, patch, factory, templates)                             | core / integration  |
| `src/main/index.ts`, `ipc.ts`, `api-handlers.ts`, `create-services.ts`, `services.ts`, `src/preload/**` | core / integration  |
| `src/renderer/src/app/**`, `components/ui/**`, `lib/**`, `store/workflow-store.ts`, `store/ui-store.ts` | core / integration  |
| `src/main/engine/**`                                                                                    | engine              |
| `src/main/ai/**`                                                                                        | AI providers        |
| `src/main/builder/**`, `src/renderer/src/builder/**`                                                    | AI builder          |
| `src/main/tools/**`, `src/main/skills/**`, `src/renderer/src/settings/**`                               | tools and skills    |
| `src/main/storage/**`, `src/renderer/src/library/**`                                                    | storage and library |
| `src/renderer/src/canvas/**`                                                                            | canvas              |
| `src/renderer/src/inspector/**`                                                                         | inspector           |
| `src/renderer/src/run/**`, `store/run-store.ts`                                                         | run UI              |

## Rules

- Contracts live in `src/shared/types` and `src/main/services.ts`. Don't change them in a feature PR; open a small separate PR that says "interface change" so others can rebase.
- The renderer talks to main only through `api` from `@/lib/api` (typed `AppApi`). New IPC = add to `AppApi` + `API_CHANNELS` + `api-handlers.ts`.
- Templates syntax: `{{input}}`, `{{steps.<key>.text|json.path}}`, `{{trigger.<field>}}` (see `src/shared/template.ts`).
- Tests never call real AI or spend money: use `MockProvider` (`src/main/ai/providers/mock.ts`) or fakes.
- Only widely used npm packages. No native modules without a strong reason (storage is JSON files on purpose).
- @xyflow/react is v13: `useStore` → granular hooks (`useNodesStore`, `useEdgesStore`), no `useHandleConnections` (use `getNodeConnections`), `paneClickDistance` → `paneDragThreshold`, `onConnectEnd` gets flow coords, `fitView` padding in px, no `colorMode` prop (theme via `data-theme` on `<html>`, set by ui-store). Don't use React Flow Pro.
- Claude Code: run the user's own installed `claude`; never handle Claude logins or offer a Claude sign-in. API key goes through `safeStorage` in main only.
- Agents run in app-owned work folders (`<data>/work/<runId>/<nodeKey>/`), never inside a git repo.
- Plain words in UI copy ("Your turn", "Start", "Output"), sentence case, no jargon.
- PRs into `main`; no force-push; don't merge someone else's PR.
