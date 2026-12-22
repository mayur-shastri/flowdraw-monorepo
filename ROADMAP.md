# FlowDraw engineering roadmap

| Phase | Objective | Status and dependencies |
| --- | --- | --- |
| 1 | Audit the monorepo and the legacy applications | Complete and accepted |
| 2A | Stabilize authorization, packaging, CI, and release preparation | Implemented locally. Verification and release blockers are recorded in [HANDOFF.md](HANDOFF.md) |
| 2A.1 | Redesign the product shell and complete account and workspace workflows | Implementation on a dedicated branch. Hosted authentication is a release gate. See [Phase 2A.1](docs/PHASE-2A1.md) |
| 2B | Consolidate the shared diagram domain and compatible serialization | Implemented on the Phase 2B branch. See [Phase 2B](docs/PHASE-2B.md) for scope and rollout gates |
| 2B.1 | Unify committed editor mutations and reversible history | Implemented on the dedicated branch. See [Phase 2B.1](docs/PHASE-2B1.md) |
| 2C | Replace WebRTC editing with authoritative Socket.IO and Redis state | Local implementation. Reviewed Redis maintenance and authoritative activation are pending. See [Phase 2C](docs/PHASE-2C.md). |
| 2D | Verify the approved production target and migrate by digest | Requires a release decision, completed rehearsal, and explicit approval. The selected release determines whether it includes 2C |
| 3 | Deliver the embedded harness, reusable MCP tools, and replaceable baseline memory | Depends on shared domain and mutation interfaces. Production agent commits depend on 2C |
| 4 | Build standalone evaluation infrastructure | Depends on harness, tool, and memory contracts. Can develop alongside Phase 3 once those contracts stabilize |
| 5 | Deliver collaborative chat and `@Flow` integration | Depends on collaboration and the agent harness |
| 6 | Improve memory through controlled experiments | Depends on baseline measurements. Hold reasoning-loop changes until memory experiments are well characterized |
| 7 | Refine the interface, icons, and light and dark modes | Design audit and approval precede redesign. Verify representative diagrams and existing editing workflows |
