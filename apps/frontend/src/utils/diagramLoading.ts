import { normalizeConnection, normalizeElement } from "./legacyNormalize";
import { supabase } from "./supabaseClient";
import type { Connection, DrawElement } from "../types";

export const diagramRequestTimeout = 8_000;

export async function withLoadTimeout<T>(request: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            request,
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error("Loading timed out")), diagramRequestTimeout);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

let pendingSession: ReturnType<typeof supabase.auth.getSession> | undefined;

export function getSessionForLoad() {
    pendingSession ??= withLoadTimeout(supabase.auth.getSession()).finally(() => {
        pendingSession = undefined;
    });
    return pendingSession;
}

export function readDiagramArrays(elements: unknown, connections: unknown) {
    if ((elements != null && !Array.isArray(elements)) || (connections != null && !Array.isArray(connections))) {
        throw new Error("Unexpected diagram payload");
    }
    return {
        elements: (elements ?? []).map(normalizeElement).filter((element): element is DrawElement => element !== null),
        connections: (connections ?? []).map(normalizeConnection).filter((connection): connection is Connection => connection !== null),
    };
}
