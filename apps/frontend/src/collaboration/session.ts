import { io, type Socket } from "socket.io-client";
import {
  applyBatch, applyCommitPatch, collaborationVersion, connectionKey, elementKey, staleDependencies, type ApplyResult, type CommitEvent,
  type DiagramDocument, type DiagramOperation, type JoinResult, type LiveSnapshot, type MutationReply,
  type MutationRequest, type Revision, type SavedRevision,
} from "@flowdraw/core/diagram";
import { supabase } from "../utils/supabaseClient";
import { workspaceApi } from "../utils/workspaceApi";
import { readRecovery, writeRecovery, type Recovery } from "./recovery";

export type Presence = { id: string; name: string; color: string; x?: number; y?: number };
type Joined = { ok: true; value: JoinResult; peers: Presence[] } | { ok: false; message: string };
type Probe = { ok: true; value: Revision & { saved: SavedRevision | null; role: JoinResult["role"]; title: string } } |
  { ok: false; code: string; message: string };
const sameRevision = (a: Revision, b: Revision) => a.generation === b.generation && a.revision === b.revision && a.token === b.token;
const basis = ({ generation, revision, token }: Revision): Revision => ({ generation, revision, token });
export interface CollaborationView {
  document?: DiagramDocument;
  connection: "joining" | "ready" | "offline" | "revoked";
  role?: JoinResult["role"];
  title?: string;
  issue?: string;
  peers: Presence[];
  pending: number;
  held: number;
  dirty: boolean;
  undo: number;
  redo: number;
}

export class CollaborationSession {
  private socket?: Socket;
  private authToken?: string;
  private disposed = false;
  private live?: LiveSnapshot;
  private pending: MutationRequest[] = [];
  private held: MutationRequest[] = [];
  private recoveryBase?: LiveSnapshot;
  private persisted = Promise.resolve();
  private key?: string;
  private legacy?: { elements: unknown; connections: unknown };
  private tabLock?: () => void;
  private stream?: string;
  private sequence = 0;
  private inFlight?: MutationRequest;
  private ownEvent?: number;
  private readonly affected = new Map<number, Set<string>>();
  private joining = false;
  private deferred: CommitEvent[] = [];
  private branchBase?: LiveSnapshot;
  private probing = false;
  private lastSend = 0;
  private timer?: ReturnType<typeof setInterval>;
  private unsubscribe?: () => void;
  private view: CollaborationView = { connection: "joining", peers: [], pending: 0, held: 0, dirty: false, undo: 0, redo: 0 };
  constructor(private readonly id: string, private readonly render: (view: CollaborationView) => void) {}

  async start() {
    const { data } = await supabase.auth.getSession();
    if (this.disposed) return;
    if (!data.session) {
      this.publish({ connection: "revoked", issue: "Sign in to open this diagram." });
      return;
    }
    const user = data.session.user.id;
    const tabKey = "flowdraw-collaboration-tab:" + user;
    let tab = sessionStorage.getItem(tabKey) ?? crypto.randomUUID();
    if (navigator.locks) {
      const acquire = (id: string) => new Promise<boolean>(resolve => {
        void navigator.locks.request("flowdraw-tab:" + id, { ifAvailable: true }, lock => {
          resolve(!!lock);
          if (lock) return new Promise<void>(release => { this.tabLock = release; });
        }).catch(() => resolve(false));
      });
      if (!await acquire(tab)) {
        tab = crypto.randomUUID();
        await acquire(tab);
      }
    } else {
      // A fresh editor stream avoids cloned-tab sequence reuse without Web Locks.
      tab = crypto.randomUUID();
    }
    if (this.disposed) { this.tabLock?.(); return; }
    sessionStorage.setItem(tabKey, tab);
    this.key = [user, this.id, tab].join(":");
    try {
      const recovery = await readRecovery(this.key);
      if (recovery) {
        this.live = recovery.base;
        this.pending = recovery.pending;
        this.held = recovery.held;
        this.recoveryBase = recovery.recoveryBase;
        this.stream = this.pending[0]?.stream ?? recovery.stream;
      }
    } catch { this.publish({ issue: "Browser recovery storage is unavailable." }); }
    if (this.disposed) return;
    this.publish({});
    this.socket = io(import.meta.env.VITE_BACKEND_URL || window.location.origin, {
      transports: ["websocket"],
      auth: { version: collaborationVersion, token: data.session.access_token },
    });
    this.socket.on("connect", () => void this.join());
    this.socket.on("connect_error", (error: Error) => this.publish({ connection: "offline", issue: error.message }));
    this.socket.on("disconnect", (reason) => {
      this.inFlight = undefined;
      if (this.view.connection !== "revoked") {
        this.publish({ connection: "offline", peers: [] });
        if (reason === "io server disconnect") this.socket?.connect();
      }
    });
    this.socket.on("collab:commit", (event: CommitEvent) => this.accept(event));
    this.socket.on("collab:saved", (saved: SavedRevision) => this.saved(saved));
    this.socket.on("collab:presence", (peer: Presence) => this.publish({
      peers: [...this.view.peers.filter(other => other.id !== peer.id), peer],
    }, false));
    this.socket.on("collab:left", (id: string) => this.publish({ peers: this.view.peers.filter(peer => peer.id !== id) }, false));
    this.socket.on("collab:revoked", () => this.publish({
      connection: "revoked", role: undefined, issue: "Your diagram access has been removed.",
    }));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session || session.user.id !== user) {
        this.publish({ connection: "revoked", role: undefined, issue: "Sign in to continue." });
        this.socket?.disconnect();
      } else if (this.socket && session.access_token !== this.authToken) {
        this.socket.auth = { version: collaborationVersion, token: session.access_token };
        this.authToken = session.access_token;
        if (!this.socket.active) this.socket.connect();
      }
    });
    this.authToken = data.session.access_token;
    this.unsubscribe = () => listener.subscription.unsubscribe();
    this.timer = setInterval(() => void this.probe(), 5000);
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.timer);
    this.unsubscribe?.();
    this.tabLock?.();
    this.socket?.disconnect();
  }

  private projected(): DiagramDocument | undefined {
    let doc = this.live?.document;
    for (const request of this.pending) {
      if (!doc || this.ownEvent === request.sequence || !("operations" in request.command)) continue;
      const applied = applyBatch(doc, request.command.operations);
      if (applied.ok) doc = applied.document;
    }
    return doc;
  }

  private publish(update: Partial<CollaborationView>, recompute = true) {
    if (this.disposed) return;
    const doc = update.document ?? (recompute ? this.projected() : this.view.document);
    this.view = { ...this.view, ...update, document: doc, pending: this.pending.length, held: this.held.length,
      dirty: this.pending.length > 0 || !!this.live && (this.live.saved?.generation === this.live.generation
        ? this.live.saved.revision !== this.live.revision : this.live.revision > 0) };
    this.render(this.view);
  }

  private persist() {
    if (!this.key || !this.live) return this.persisted;
    const key = this.key;
    const recovery: Recovery = { base: this.live, pending: [...this.pending], held: [...this.held],
      recoveryBase: this.recoveryBase, stream: this.stream };
    this.persisted = this.persisted.then(() => writeRecovery(key, recovery)).catch(() => {
      this.publish({ issue: "Browser recovery storage is unavailable. Keep this tab open." }, false);
    });
    return this.persisted;
  }

  private preserve(requests: MutationRequest[]) {
    if (!requests.length) return;
    this.recoveryBase ??= this.branchBase ?? this.live;
    this.held.push(...requests);
  }

  async join() {
    if (this.joining || !this.socket?.connected || this.view.connection === "revoked") return;
    this.joining = true;
    const previous = this.live;
    const stream = this.stream;
    try {
      const reply: Joined = await this.socket.timeout(5000).emitWithAck("collab:join",
        { diagramId: this.id, stream, witness: previous && basis(previous) });
      if (!reply.ok) { this.publish({ connection: "offline", issue: reply.message }); return; }
      const next = reply.value;
      const sameStream = next.stream === stream;
      const discontinuity = previous && (next.continuity === false || next.generation !== previous.generation ||
        next.revision < previous.revision || next.revision === previous.revision && next.token !== previous.token);
      if (discontinuity || !sameStream && this.pending.length) {
        if (previous) this.recoveryBase ??= previous;
        this.preserve(this.pending);
        this.pending = [];
      }
      this.live = next;
      if (!this.legacy) {
        try {
          const elements: unknown = JSON.parse(localStorage.getItem(this.id + "_elements") ?? "null");
          const connections: unknown = JSON.parse(localStorage.getItem(this.id + "_connections") ?? "null");
          if (Array.isArray(elements) && elements.length || Array.isArray(connections) && connections.length) {
            this.legacy = { elements, connections };
          }
        } catch { /* Legacy cache may be unreadable. Keep it untouched. */ }
      }
      this.stream = next.stream;
      this.sequence = Math.max(next.sequence, this.pending[this.pending.length - 1]?.sequence ?? 0);
      // The snapshot already includes all known completed requests. Retry the first
      // to distinguish accepted, rejected and lost outcomes without applying it twice.
      this.ownEvent = this.pending[0] && next.sequence >= this.pending[0].sequence ? this.pending[0].sequence : undefined;
      this.publish({ connection: "ready", role: next.role, title: next.title, peers: reply.peers,
        undo: next.undo, redo: next.redo,
        issue: discontinuity ? "Live state was recovered. Review the locally retained copy." : this.view.issue ?? (this.legacy ? "A pre-upgrade browser copy can be exported for review." : undefined) });
      await this.persist();
    } catch { this.publish({ connection: "offline", issue: "Waiting for live collaboration." }); }
    finally {
      this.joining = false;
      const deferred = this.deferred;
      this.deferred = [];
      for (const event of deferred) this.accept(event);
      void this.pump();
    }
  }

  private async probe() {
    if (this.probing || this.joining || !this.socket?.connected || this.view.connection === "revoked") return;
    if (this.view.connection !== "ready") return this.join();
    this.probing = true;
    try {
      const response: Probe = await this.socket.timeout(4000).emitWithAck("collab:probe");
      if (!response.ok) {
        this.publish({ connection: response.code === "forbidden" ? "revoked" : "offline", issue: response.message });
      } else if (this.live && !sameRevision(this.live, response.value)) {
        await this.join();
      } else if (this.live) {
        this.live = { ...this.live, saved: response.value.saved };
        this.publish({ role: response.value.role, title: response.value.title }, false);
      }
    } catch { this.publish({ connection: "offline", issue: "Waiting for live collaboration." }); }
    finally { this.probing = false; }
  }

  private saved(saved: SavedRevision) {
    if (!this.live || saved.generation !== this.live.generation) return;
    if (this.live.saved?.generation === saved.generation && this.live.saved.revision > saved.revision) return;
    this.live = { ...this.live, saved };
    this.publish({}, false);
    void this.persist();
  }

  private accept(event: CommitEvent) {
    if (this.joining) { if (this.deferred.length < 64) this.deferred.push(event); return; }
    if (!this.live) return;
    if (event.generation === this.live.generation && event.revision <= this.live.revision) return;
    if (event.generation !== this.live.generation || event.revision !== this.live.revision + 1) {
      void this.join();
      return;
    }
    if (event.stream === this.stream && event.sequence === this.pending[0]?.sequence) this.ownEvent = event.sequence;
    this.live = { ...this.live, ...basis(event), document: applyCommitPatch(this.live.document, event.patch) };
    this.publish({});
    void this.persist();
  }

  gestureBasis() {
    return this.live ? { base: basis(this.live), predecessors: this.pending.map(request => request.sequence).slice(-32) } : undefined;
  }

  dispatch(operations: readonly DiagramOperation[], initial = this.gestureBasis()): ApplyResult | undefined {
    const doc = this.view.document;
    if (!doc || !initial || !this.stream || this.view.role === "VIEW" || !this.view.role || this.pending.length >= 32) return;
    const result = applyBatch(doc, operations);
    if (!result.ok || !result.changes.elementIds.length && !result.changes.connectionIds.length) return result;
    const dependencies = staleDependencies(doc, operations);
    const predecessors = initial.predecessors.filter(seq => {
      const affected = this.affected.get(seq);
      return !dependencies || !affected || [...dependencies].some(key => affected.has(key));
    });
    const sequence = ++this.sequence;
    this.affected.set(sequence, new Set([...result.changes.elementIds.map(elementKey),
      ...result.changes.connectionIds.map(connectionKey)]));
    this.affected.delete(sequence - 64);
    if (!this.pending.length) this.branchBase = this.live;
    this.pending.push({ diagramId: this.id, stream: this.stream, sequence, base: initial.base,
      command: { operations: [...operations], predecessors } });
    this.publish({ document: result.document }, false);
    void this.persist().then(() => this.pump());
    return result;
  }

  history(direction: "undo" | "redo") {
    if (!this.live || !this.stream || this.pending.length || !this.view[direction] || this.view.connection !== "ready") return;
    this.pending.push({ diagramId: this.id, stream: this.stream, sequence: ++this.sequence, base: basis(this.live),
      command: { direction } });
    this.publish({});
    void this.persist().then(() => this.pump());
  }

  private async pump() {
    if (this.disposed || this.joining || this.inFlight || !this.pending.length || !this.socket?.connected ||
        this.view.connection !== "ready") return;
    const request = this.pending[0];
    this.inFlight = request;
    try {
      const response: MutationReply = await this.socket.timeout(5000).emitWithAck("collab:mutate", request);
      if (this.inFlight !== request) return;
      if (!response.ok && response.code === "unavailable") {
        this.publish({ connection: "offline", issue: response.message });
        return;
      }
      if (!response.ok && ["outcome_unknown", "generation", "forbidden"].includes(response.code)) {
        this.preserve(this.pending);
        this.pending = [];
        this.stream = undefined;
        this.publish({ issue: response.message }, true);
        await this.persist();
        await this.join();
        return;
      }
      this.pending.shift();
      this.ownEvent = undefined;
      if (response.ok) {
        this.publish({ undo: response.undo, redo: response.redo }, false);
        if (this.live && response.revision.revision > this.live.revision) await this.join();
        else this.publish({});
      } else {
        this.preserve([request]);
        this.publish({ issue: response.message });
        await this.join();
      }
      await this.persist();
    } catch { this.publish({ connection: "offline", issue: "Edit acknowledgement delayed. Waiting to reconnect." }); }
    finally {
      if (this.inFlight === request) this.inFlight = undefined;
      if (this.view.connection === "ready" && !this.joining && this.pending[0] !== request) void this.pump();
    }
  }

  async save() {
    if (!this.live || this.view.connection !== "ready" || this.view.role === "VIEW") return false;
    const deadline = Date.now() + 6000;
    while (this.pending.length && this.view.connection === "ready" && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (this.pending.length || this.view.connection !== "ready" || this.held.length) {
      this.publish({ issue: "Resolve pending or conflicted edits before saving." }, false);
      return false;
    }
    const saved = await workspaceApi<SavedRevision>("/diagrams/" + encodeURIComponent(this.id) + "/save",
      { method: "POST", data: basis(this.live) });
    this.saved(saved);
    return true;
  }

  cursor(x: number, y: number) {
    if (!this.socket?.connected || this.view.connection !== "ready" || performance.now() - this.lastSend < 50) return;
    this.lastSend = performance.now();
    this.socket.volatile.emit("collab:presence", { x, y });
  }

  exportRecovery() {
    if (!this.live) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ base: this.recoveryBase ?? this.live,
      pending: this.pending, held: this.held, legacy: this.legacy }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "flowdraw-recovery-" + this.id + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  clearRecovery() {
    this.recoveryBase = undefined;
    this.held = [];
    this.publish({ issue: undefined });
    void this.persist();
  }
}
