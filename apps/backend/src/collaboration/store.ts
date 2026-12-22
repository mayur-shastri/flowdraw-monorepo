import type { RedisClientType } from "redis";
import type { DiagramDocument, MutationReply, ReversibleDiagramChange, Revision, SavedRevision } from "@flowdraw/core";

export interface HistoryEntry {
  receipt: ReversibleDiagramChange;
  keys: string[];
  checkedAt: number;
  priorVersions: Record<string, number>;
}
export interface Stream {
  actor: string;
  expiresAt: number;
  sequence: number;
  replies: { sequence: number; input: string; reply: MutationReply }[];
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}
export interface LiveState extends Revision {
  document: DiagramDocument;
  saved: SavedRevision | null;
  checkpoints: [number, string][];
  modified: Record<string, number>;
  retired: Record<string, true>;
  streams: Record<string, Stream>;
  stamp: string;
}
export interface LiveStore {
  get(id: string): Promise<LiveState | null>;
  peek?(id: string): Promise<(Revision & { saved: SavedRevision | null }) | null>;
  put(id: string, expected: string | null, next: LiveState): Promise<boolean>;
  remove(id: string): Promise<void>;
}

// The stamp is separate so the atomic check does not decode the diagram in Lua.
const putScript = `
local old = redis.call('HGET', KEYS[1], 'stamp')
if (old or '') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'stamp', ARGV[2], 'state', ARGV[3], 'head', ARGV[4])
return 1`;

export function redisStore(redis: RedisClientType): LiveStore {
  const key = (id: string) => "flowdraw:live:v1:" + id;
  return {
    async get(id) {
      const value = await redis.hGet(key(id), "state");
      return value === null ? null : JSON.parse(value) as LiveState;
    },
    async peek(id) {
      const value = await redis.hGet(key(id), "head");
      return value === null ? null : JSON.parse(value) as Revision & { saved: SavedRevision | null };
    },
    async put(id, expected, next) {
      return await redis.eval(putScript, { keys: [key(id)], arguments: [
        expected ?? "", next.stamp, JSON.stringify(next),
        JSON.stringify({ generation: next.generation, revision: next.revision, token: next.token, saved: next.saved }),
      ] }) === 1;
    },
    async remove(id) { await redis.del(key(id)); },
  };
}
