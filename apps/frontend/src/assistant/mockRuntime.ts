import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { AssistantMessage, AssistantRuntime } from "../assistant/types";
import { createMessageId } from "../assistant/types";

/**
 * DEV-only stand-in runtime. Demonstrates panel states (streaming, tool
 * execution, proposals, errors) with canned fixtures so the UI can be built
 * and reviewed before the agent harness exists. Never used in production.
 */
export function createMockRuntime(
  onEvent: (mutate: (messages: AssistantMessage[]) => AssistantMessage[]) => void
): AssistantRuntime {
  let stopped = false;
  let timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, fn: () => void) => {
    timers.push(setTimeout(() => {
      if (!stopped) fn();
    }, ms));
  };

  return {
    connected: true,
    send: async (text: string) => {
      stopped = false;
      // Deterministic failure demo: any prompt containing "fail" errors.
      if (/fail/i.test(text)) {
        const id = createMessageId();
        later(300, () => {
          onEvent((prev) => [
            ...prev,
            {
              id,
              role: "assistant",
              text: "",
              error: "Mock run failed: tool timed out. Nothing was changed.",
            },
          ]);
        });
        return;
      }
      const id = createMessageId();
      onEvent((prev) => [
        ...prev,
        { id, role: "assistant", text: "", streaming: true },
      ]);
      const full = `Mock plan for "${text.slice(0, 80)}": inspect the selection, propose a layout pass, then apply on approval.`;
      const words = full.split(" ");
      words.forEach((_, i) => {
        later(40 * (i + 1), () => {
          onEvent((prev) =>
            prev.map((m) =>
              m.id === id
                ? { ...m, text: words.slice(0, i + 1).join(" ") }
                : m
            )
          );
        });
      });
      later(40 * words.length + 120, () => {
        onEvent((prev) =>
          prev.map((m) =>
            m.id === id
              ? {
                  ...m,
                  streaming: false,
                  toolCalls: [
                    { id: "t1", label: "Inspect selection", status: "succeeded" },
                    { id: "t2", label: "Draft layout pass", status: "awaiting-approval" },
                  ],
                  proposal: {
                    id: "p1",
                    title: "Align selected nodes in a row",
                    summary: "Distributes the attached nodes horizontally with 24px gaps.",
                    status: "pending",
                  },
                }
              : m
          )
        );
      });
    },
    stop: () => {
      stopped = true;
      timers.forEach(clearTimeout);
      timers = [];
      onEvent((prev) => prev.map((m) => ({ ...m, streaming: false })));
    },
  };
}

/** Production runtime: connected only when a harness is provided. */
export function createDisconnectedRuntime(): AssistantRuntime {
  return {
    connected: false,
    send: async () => {
      toast.info("The assistant runtime is not connected yet.");
    },
    stop: () => {},
  };
}

const STORAGE_KEY = "flowdraw.assistant.conversation.v1";

export function loadConversation(): AssistantMessage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useAssistantConversation() {
  const [messages, setMessages] = useState<AssistantMessage[]>(loadConversation);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      /* ignore */
    }
  }, [messages]);

  const clear = () => {
    setMessages([]);
  };

  return { messages, setMessages, clear };
}

export function useAutoScroll(dep: unknown) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [dep]);
  return ref;
}
