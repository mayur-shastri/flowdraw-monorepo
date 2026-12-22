import { encodeElement, normalizeElement } from "@flowdraw/core/diagram";
import { useCallback, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { supabase } from "../utils/supabaseClient";
import { getItemLocalStorage } from "../utils/localStorage";
import { useDiagramContext } from "../contexts/DiagramContext/DiagramContext";

/**
 * Shared diagram-save operation. Extracted so both the header Save action
 * and the overflow menu use one identical code path (previously inline in
 * ButtonGroup). Returns true only when the server confirms the save.
 */
export function useDiagramSave() {
  const { currentDiagramId } = useDiagramContext();
  const [saving, setSaving] = useState(false);

  const save = useCallback(
    async (title: string): Promise<boolean> => {
      if (!currentDiagramId) return false;
      const trimmed = title.trim();
      if (!trimmed) {
        toast.error("Please enter a name for the diagram.");
        return false;
      }
      setSaving(true);
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();
        if (sessionError || !session) {
          toast.error(sessionError?.message || "User not authenticated");
          return false;
        }
        axios.defaults.headers.common["Authorization"] =
          `Bearer ${session.access_token}`;
        const cachedElements = getItemLocalStorage(`${currentDiagramId}_elements`);
        const updatedElements = Array.isArray(cachedElements) ? cachedElements.map(value => {
          const element = normalizeElement(value);
          return element ? encodeElement(element) : value;
        }) : cachedElements;
        const response = await axios.patch(
          `${import.meta.env.VITE_BACKEND_URL}/diagrams/${currentDiagramId}/update`,
          {
            updatedElements,
            updatedConnections: getItemLocalStorage(
              `${currentDiagramId}_connections`
            ),
            updatedTitle: trimmed,
          }
        );
        if (response.status !== 200) {
          toast.error("Failed to save diagram");
          return false;
        }
        toast.success("Diagram saved successfully");
        return true;
      } catch (err: unknown) {
        const message =
          (err as { response?: { data?: { message?: string; error?: string } } })?.response
            ?.data?.message || "Failed to save diagram";
        toast.error(message);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [currentDiagramId]
  );

  return { save, saving };
}
