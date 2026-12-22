import { decodeDiagram } from "@flowdraw/core/diagram";
import { supabase } from "./supabaseClient";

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
    const { document, diagnostics } = decodeDiagram({ elements, connections });
    return { elements: [...document.elements], connections: [...document.connections], diagnostics };
}
