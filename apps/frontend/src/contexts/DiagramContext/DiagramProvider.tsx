import { ReactNode, useState } from "react"
import { useLocation } from "react-router-dom";
import { DiagramContext } from "./DiagramContext"
import { getItemLocalStorage, removeItemLocalStorage, setItemLocalStorage } from "../../utils/localStorage";

export const DiagramProvider = ({children} : {children : ReactNode})=>{

    const initializeCurrentDiagramId = ()=>{
        const storedDiagramId = getItemLocalStorage('currentDiagramId');
        return typeof storedDiagramId === "string" ? storedDiagramId : null;
    }

    const [storedDiagramId, setCurrentDiagramId] = useState<string | null>(initializeCurrentDiagramId);
    const { pathname, search } = useLocation();
    const currentDiagramId = (pathname === "/draw" ? new URLSearchParams(search).get("id") : null) || storedDiagramId;

    const setCurrentDiagramIdPersistently = (diagramId: string | null | ((prev: string | null) => string | null)) => {
        setCurrentDiagramId((prev) => {
            const newDiagramId = typeof diagramId === "function" ? (diagramId as (prev: string | null) => string | null)(prev) : diagramId;
            try {
                if (newDiagramId) {
                    setItemLocalStorage('currentDiagramId', newDiagramId);
                } else {
                    removeItemLocalStorage('currentDiagramId');
                }
            } catch {
                // The editor URL carries the selection even when browser storage is unavailable.
            }
            return newDiagramId;
        });
    }

    return (
        <DiagramContext.Provider value={{ currentDiagramId, setCurrentDiagramIdPersistently }}>
            {children}
        </DiagramContext.Provider>
    )
}
