# FlowDraw repository instructions

- Use Node 22 and the root version of pnpm. Run `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck`, and `pnpm test` from the workspace root.
- Keep browser rendering and React state in the frontend. Use `@flowdraw/core` for portable contracts and its `@flowdraw/core/diagram` entry for validated diagram operations. Keep database, framework, and network concerns out of the shared domain.
- Treat neighboring legacy repositories as read-only references. Preserve existing worktree edits and stage only files belonging to the task. Keep local commits independently reviewable.
- Route every committed editor content change through typed operations and shared validation. Keep previews separate from committed state and capture scoped reversible history.
- Register new technologies in the shared component catalog and keep their stable IDs. Keep artwork and rendering in the frontend.
- Keep existing diagram JSON readable. Validate new writes at the server boundary. Test permissions and meaningful state transitions. Keep TypeScript strict.
- Keep explicit Save as the PostgreSQL persistence boundary. Use the backend mutation coordinator for authoritative writes, keep browser recovery separate, and preserve the deployment compatibility floor once activated.
- Keep credentials outside source, build contexts, logs and command output. Public frontend configuration is embedded at build time. The retired Gemini app must start without a provider key.
- Work on the phase assigned. Production access, deployment, production data changes, remote configuration, and inference spending require the scope and approvals specified by the user.
- Use [ROADMAP.md](ROADMAP.md) for phase dependencies and [HANDOFF.md](HANDOFF.md) for current verification and outstanding work.
