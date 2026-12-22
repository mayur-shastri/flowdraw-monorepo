import { createHash, randomUUID } from "node:crypto";
import {
  applyBatch, applyDiagramChange, captureDiagramChange, commitPatch, connectionKey, elementKey, hierarchyKey, isJson, staleDependencies,
  type CommitEvent, type DiagramDocument, type DiagramRole, type JoinResult, type LiveSnapshot,
  type MutationFailure, type MutationReply, type MutationRequest, type Revision, type SavedRevision,
} from "@flowdraw/core";
import type { HistoryEntry, LiveState, LiveStore, Stream } from "./store";

const MAX_STREAMS = 24;
const STREAM_TTL = 12 * 60 * 60 * 1000;
const MAX_REPLIES = 32;
const MAX_HISTORY = 50;
const MAX_HISTORY_BYTES = 256 * 1024;
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
const MAX_RETIRED = 50_000;
const MAX_CHECKPOINTS = 256;

export class CollaborationError extends Error {
  constructor(readonly code: MutationFailure, message: string) { super(message); }
}
export interface CollaborationRepository {
  read(actor: string, id: string): Promise<{ load(): Promise<DiagramDocument>; title: string; role: DiagramRole; saved: SavedRevision | null } | null>;
  write(actor: string, id: string, snapshot: LiveSnapshot, saved: SavedRevision): Promise<boolean>;
}
type Event = { type: "commit"; value: CommitEvent } | { type: "saved"; value: SavedRevision };
const revision = ({ generation, revision, token }: Revision): Revision => ({ generation, revision, token });
const snapshot = (state: LiveState): LiveSnapshot => ({
  ...revision(state), document: state.document, saved: state.saved,
});
const failure = (code: MutationFailure, message: string): MutationReply => ({ ok: false, code, message });
const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);
const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

class Serial {
  private queues = new Map<string, { tail: Promise<unknown>; count: number }>();
  async run<T>(id: string, work: () => Promise<T>): Promise<T> {
    const queue = this.queues.get(id) ?? { tail: Promise.resolve(), count: 0 };
    if (queue.count >= 64) throw new CollaborationError("unavailable", "Diagram is busy. Try again shortly.");
    queue.count++;
    this.queues.set(id, queue);
    const result = queue.tail.then(work);
    queue.tail = result.catch(() => undefined);
    try { return await result; }
    finally { if (--queue.count === 0) this.queues.delete(id); }
  }
}

export function validateMutation(input: unknown): input is MutationRequest {
  if (!input || typeof input !== "object") return false;
  const r = input as MutationRequest;
  const identifier = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
  if (!identifier(r.diagramId) || !identifier(r.stream) || !Number.isSafeInteger(r.sequence) || r.sequence < 1 ||
      !r.base || !identifier(r.base.generation) || !identifier(r.base.token) ||
      !Number.isSafeInteger(r.base.revision) || r.base.revision < 0 || !r.command || typeof r.command !== "object") return false;
  if ("operations" in r.command) return Array.isArray(r.command.operations) &&
    r.command.operations.length > 0 && r.command.operations.length <= 1000 &&
    (r.command.predecessors === undefined || Array.isArray(r.command.predecessors) &&
      r.command.predecessors.length <= MAX_REPLIES && r.command.predecessors.every(seq =>
        Number.isSafeInteger(seq) && seq > 0 && seq < r.sequence));
  return r.command.direction === "undo" || r.command.direction === "redo";
}

export class MutationCoordinator {
  private readonly queue = new Serial();
  private readonly saves = new Serial();
  constructor(private readonly store: LiveStore, private readonly repository: CollaborationRepository,
    private readonly emit: (id: string, event: Event) => void = () => undefined) {}

  lifecycle<T>(id: string, work: () => Promise<T>) { return this.queue.run(id, work); }
  async delete(id: string) { await this.store.remove(id); }

  private async access(actor: string, id: string, write = false) {
    const result = await this.repository.read(actor, id);
    if (!result || write && result.role === "VIEW") throw new CollaborationError("forbidden", "Diagram access denied.");
    return result;
  }

  private async persist(id: string, state: LiveState, expected: string | null) {
    state.stamp = randomUUID();
    if (!await this.store.put(id, expected, state)) {
      throw new CollaborationError("unavailable", "Live state changed. Synchronize and retry.");
    }
  }

  private async state(id: string, durable: Awaited<ReturnType<MutationCoordinator["access"]>>) {
    const current = await this.store.get(id);
    const saved = durable.saved;
    if (current) {
      if (!saved) return current;
      if (current.generation === saved.generation && current.revision >= saved.revision) {
        const known = current.checkpoints.find(([number]) => number === saved.revision);
        if (!known || known[1] === saved.token) return { ...current, saved };
      }
      // A new generation may have been initialized from a save in a prior generation.
      if (current.generation !== saved.generation && current.saved?.token === saved.token) return current;
    }
    const token = randomUUID();
    const state: LiveState = { generation: randomUUID(), revision: 0, token, stamp: "", document: await durable.load(),
      saved, checkpoints: [[0, token]], modified: {}, retired: {}, streams: {} };
    await this.persist(id, state, current?.stamp ?? null);
    return state;
  }

  join(actor: string, id: string, resume: string | undefined, subscribe: () => Promise<void> | void = () => {}, witness?: Revision) {
    return this.queue.run(id, async (): Promise<JoinResult> => {
      const durable = await this.access(actor, id);
      const state = await this.state(id, durable);
      const expected = state.stamp;
      const now = Date.now();
      let stream = resume && own(state.streams, resume) ? state.streams[resume] : undefined;
      let streamId = resume;
      if (!stream || stream.expiresAt <= now || stream.actor !== actor) {
        streamId = randomUUID();
        if (durable.role !== "VIEW") {
          for (const [key, entry] of Object.entries(state.streams)) if (entry.expiresAt <= now) delete state.streams[key];
          if (Object.keys(state.streams).length >= MAX_STREAMS) {
            throw new CollaborationError("unavailable", "Too many active editor sessions for this diagram.");
          }
          stream = { actor, expiresAt: now + STREAM_TTL, sequence: 0, replies: [], undo: [], redo: [] };
          state.streams[streamId] = stream;
          await this.persist(id, state, expected);
        } else stream = undefined;
      }
      await subscribe();
      return { ...snapshot(state), continuity: witness === undefined ? undefined :
        witness.generation === state.generation && state.checkpoints.some(([rev, token]) =>
          rev === witness.revision && token === witness.token), role: durable.role, title: durable.title, stream: streamId!,
        sequence: stream?.sequence ?? 0, undo: stream?.undo.length ?? 0, redo: stream?.redo.length ?? 0 };
    });
  }

  probe(actor: string, id: string) {
    return this.queue.run(id, async () => {
      const durable = await this.access(actor, id);
      const head = await this.store.peek?.(id);
      const saved = durable.saved;
      const consistent = head && (!saved || (saved.generation === head.generation
        ? saved.revision < head.revision || saved.revision === head.revision && saved.token === head.token
        : head.saved?.token === saved.token));
      const state = consistent ? head : await this.state(id, durable);
      return { ...revision(state), saved, role: durable.role, title: durable.title };
    });
  }

  async mutate(actor: string, input: unknown): Promise<MutationReply> {
    if (!isJson(input) || !validateMutation(input) || size(input) > 512 * 1024) return failure("invalid", "Invalid or oversized mutation.");
    try {
      return await this.queue.run(input.diagramId, async () => this.execute(actor, input));
    } catch (error) {
      return error instanceof CollaborationError ? failure(error.code, error.message) :
        failure("unavailable", "Live editing is temporarily unavailable.");
    }
  }

  private async execute(actor: string, request: MutationRequest): Promise<MutationReply> {
    const { diagramId, base, command } = request;
    const durable = await this.access(actor, diagramId, true);
    const state = await this.state(diagramId, durable);
    const expected = state.stamp;
    if (base.generation !== state.generation) return failure("generation", "This live copy has changed. Review recovery edits.");
    const stream = own(state.streams, request.stream) ? state.streams[request.stream] : undefined;
    if (!stream || stream.actor !== actor || stream.expiresAt <= Date.now()) {
      return failure("outcome_unknown", "The editor session expired. Review pending edits before retrying.");
    }
    const input = createHash("sha256").update(JSON.stringify(request)).digest("hex");
    if (request.sequence <= stream.sequence) {
      const prior = stream.replies.find(r => r.sequence === request.sequence);
      return prior?.input === input ? { ...prior.reply, duplicate: true } : failure("outcome_unknown", "The original edit outcome cannot be verified.");
    }
    if (request.sequence !== stream.sequence + 1) return failure("invalid", "Mutation sequence is out of order.");

    const finish = async (reply: MutationReply) => {
      stream.sequence = request.sequence;
      stream.expiresAt = Date.now() + STREAM_TTL;
      stream.replies = [...stream.replies.slice(1 - MAX_REPLIES), { sequence: request.sequence, input, reply }];
      await this.persist(diagramId, state, expected);
      return reply;
    };
    if (!state.checkpoints.some(([number, token]) => number === base.revision && token === base.token)) {
      // An unknown lineage must leave deduplication state untouched. A Redis rollback may
      // have removed the previous successful request and its receipt together.
      return failure("outcome_unknown", "The edit's original revision cannot be verified.");
    }

    const conflict = () => failure("conflict", "This edit conflicts with newer changes. Review the latest drawing.");
    let previous: HistoryEntry | undefined;
    if ("direction" in command) {
      previous = stream[command.direction].slice(-1)[0];
      if (!previous) return finish(failure("invalid", "No retained change is available."));
      if (previous.keys.some(key => (state.modified[key] ?? 0) > previous!.checkedAt)) return finish(conflict());
    }
    if ("operations" in command && command.predecessors?.some(seq =>
      !stream.replies.some(prior => prior.sequence === seq && prior.reply.ok))) return finish(conflict());
    const result = "operations" in command ? applyBatch(state.document, command.operations) :
      applyDiagramChange(state.document, previous!.receipt, command.direction);
    const stale = base.revision !== state.revision;
    const dependencies = stale && "operations" in command && result.ok
      ? staleDependencies(state.document, command.operations) : null;
    if (stale && "operations" in command) {
      const permitted = new Set(stream.replies.filter(r => command.predecessors?.includes(r.sequence) &&
        r.reply.ok && r.reply.changed && r.reply.revision.generation === base.generation)
        .flatMap(r => r.reply.ok ? [r.reply.revision.revision] : []));
      // Projected exact-base edits can proceed only if the server verifies that
      // every intervening revision is one of their own accepted predecessors.
      const entirelyLocal = state.checkpoints.filter(([rev]) => rev > base.revision)
        .every(([rev]) => permitted.has(rev));
      if (!entirelyLocal) {
        if (!dependencies || !result.ok) return finish(conflict());
        for (const id of result.changes.elementIds) dependencies.add(elementKey(id));
        for (const id of result.changes.connectionIds) dependencies.add(connectionKey(id));
        for (const key of dependencies) {
          const last = state.modified[key] ?? 0;
          if (last > base.revision && !permitted.has(last)) return finish(conflict());
        }
      }
    }
    if (!result.ok) return finish(failure("invalid", result.errors[0].message));
    const change = captureDiagramChange(state.document, result.document, result.legacyIssues);
    const changed = Boolean(change.elements.length || change.connections.length);
    if (changed) {
      if (size(result.document) > MAX_DOCUMENT_BYTES) return finish(failure("invalid", "Live diagram size limit reached."));
      const items = [
        ...change.elements.map(entry => ({ entry, key: elementKey(entry.id) })),
        ...change.connections.map(entry => ({ entry, key: connectionKey(entry.id) })),
      ];
      if ("operations" in command && items.some(({ entry, key }) =>
        !entry.before && entry.after && own(state.retired, key))) {
        return finish(failure("invalid", "A retired entity ID cannot be reused."));
      }
      if (Object.keys(state.retired).length + items.filter(({ entry, key }) =>
        !entry.after && !own(state.retired, key)).length > MAX_RETIRED) {
        return finish(failure("invalid", "Diagram deletion history limit reached."));
      }
      const keys = new Set(items.map(item => item.key));
      const written = new Set(keys);
      const footprint = staleDependencies(state.document, "operations" in command ? command.operations : []);
      if (footprint) for (const key of footprint) keys.add(key);
      if (items.some(({ entry }) => entry.orderChanged)) { keys.add("order"); written.add("order"); }
      for (const entry of change.elements) {
        if (entry.before?.type === "frame" || entry.after?.type === "frame") {
          const before = entry.before?.type === "frame" ? entry.before.children : [];
          const after = entry.after?.type === "frame" ? entry.after.children : [];
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            for (const id of new Set([...before, ...after])) { keys.add(hierarchyKey(id)); written.add(hierarchyKey(id)); }
          }
        }
      }
      const priorVersions = Object.fromEntries([...written].map(key => [key, state.modified[key] ?? 0]));
      state.document = result.document;
      state.revision++;
      state.token = randomUUID();
      state.checkpoints = [...state.checkpoints.slice(1 - MAX_CHECKPOINTS), [state.revision, state.token]];
      for (const key of written) state.modified[key] = state.revision;
      for (const { entry, key } of items) if (!entry.after) state.retired[key] = true;
      if ("direction" in command) {
        stream[command.direction].pop();
        const target = command.direction === "undo" ? "redo" : "undo";
        stream[target].push({ ...previous!, checkedAt: state.revision, priorVersions });
        // Earlier local entries may be undone after this stream restores their expected state.
        const next = stream[command.direction].slice(-1)[0];
        if (next && next.keys.every(key => (state.modified[key] ?? 0) <= next.checkedAt || written.has(key) && (previous!.priorVersions[key] ?? Infinity) <= next.checkedAt)) {
          const verified = applyDiagramChange(state.document, next.receipt, command.direction);
          if (verified.ok) next.checkedAt = state.revision;
        }
      } else {
        stream.redo = [];
        stream.undo.push({ receipt: change, keys: [...keys], checkedAt: state.revision, priorVersions });
      }
      while (stream.undo.length + stream.redo.length > MAX_HISTORY ||
          size(stream.undo) + size(stream.redo) > MAX_HISTORY_BYTES) {
        (stream.undo.length ? stream.undo : stream.redo).shift();
      }
    }
    const reply = await finish({ ok: true, changed, revision: revision(state), undo: stream.undo.length, redo: stream.redo.length });
    if (changed) this.emit(diagramId, { type: "commit", value: {
      ...revision(state), stream: request.stream, sequence: request.sequence, patch: commitPatch(change),
    } });
    return reply;
  }

  save(actor: string, id: string, basis: Revision) {
    return this.saves.run(id, async () => {
      const captured = await this.queue.run(id, async () => {
        const durable = await this.access(actor, id, true);
        const state = await this.state(id, durable);
        if (state.generation !== basis.generation ||
          !state.checkpoints.some(([number, token]) => number === basis.revision && token === basis.token)) {
          throw new CollaborationError("conflict", "Synchronize the drawing before saving.");
        }
        return snapshot(state);
      });
      const saved = { ...revision(captured), savedAt: new Date().toISOString(), savedBy: actor };
      if (!await this.repository.write(actor, id, captured, saved)) {
        throw new CollaborationError("forbidden", "Diagram save is no longer authorized.");
      }
      await this.queue.run(id, async () => {
        try {
          const state = await this.store.get(id);
          if (state?.generation === saved.generation) await this.persist(id, { ...state, saved }, state.stamp);
        } catch {
          // PostgreSQL succeeded. Status probes reconcile the durable marker.
        }
        this.emit(id, { type: "saved", value: saved });
      });
      return saved;
    });
  }
}
