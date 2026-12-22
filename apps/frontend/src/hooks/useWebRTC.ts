import { useEffect, useState, type MutableRefObject } from "react";
import { Connection, DrawElement, PeerState } from "../types";
import { useCanvasContext } from "../contexts/CanvasContext/CanvasContext";
import { mergeElements } from "../webrtc/mergeElements";
import { useDiagramContext } from "../contexts/DiagramContext/DiagramContext";
import { mergeConnections } from "../webrtc/mergeConnections";

type PropType = {
    currentElement: DrawElement | null;
    committed: { elements: DrawElement[]; connections: Connection[] };
    isDrawing: boolean;
    canEdit: boolean;
    peerCanEditRef: MutableRefObject<Record<string, boolean>>;
    channelVersion: number;
    setPeerElements: React.Dispatch<React.SetStateAction<DrawElement[]>>;
    setPeerConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
}

export const useWebRTC = ({ currentElement, committed: { elements, connections }, isDrawing, canEdit, peerCanEditRef, channelVersion, setPeerElements, setPeerConnections }: PropType) => {

    const {
        dataChannelsRef,
        peerIdRef,
        lastMousePos,
        selectedElementIds,
        peerNameRef,
        peerColorRef,
    } = useCanvasContext();

    const { currentDiagramId } = useDiagramContext();

    const [peerStates, setPeerStates] = useState<PeerState[]>([]);
    const [myState, setMyState] = useState<PeerState | null>(null);

    useEffect(() => {
        if (!myState) return;

        const sendToAllPeers = (message: object) => {
            if (!dataChannelsRef.current) return;
            const messageStr = JSON.stringify(message);
            for (const channel of Object.values(dataChannelsRef.current)) {
                if (channel.readyState === 'open') {
                    channel.send(messageStr);
                }
            }
        };

        const broadcastPeerStateViaWebRTC = () => {
            const message = {
                type: "PEER_SYNC",
                payload: {
                    peerState: myState
                },
            };
            sendToAllPeers(message);
        };

        // Apply some throttling/frame dropping here
        broadcastPeerStateViaWebRTC();
    }, [myState, dataChannelsRef]);

    useEffect(() => {
        const peerId = peerIdRef.current;
        const peerName = peerNameRef.current;
        const peerColor = peerColorRef.current;

        const nextState: PeerState | null =
            peerId && peerName && peerColor
                ? {
                    peerId,
                    peerName,
                    peerColor,
                    cursorPosition: lastMousePos,
                    currentElement,
                    selectedElementIds,
                    isDrawing,
                    version: new Date(),
                }
                : null;

        setMyState(nextState);
    }, [
        peerIdRef,
        peerNameRef,
        peerColorRef,
        lastMousePos,
        currentElement,
        selectedElementIds,
        isDrawing,
        setMyState
    ]);

    useEffect(() => {
        if (!canEdit) return;

        const sendToAllPeers = (message: object) => {
            if (!dataChannelsRef.current) return;
            const messageStr = JSON.stringify(message);
            for (const [peerId, channel] of Object.entries(dataChannelsRef.current)) {
                if (peerId === peerIdRef.current) continue;
                if (channel.readyState === 'open') {
                    channel.send(messageStr);
                }
            }
        };

        const broadcastAppStateViaWebRTC = () => {
            const message = {
                type: "STATE_SYNC",
                payload: {
                    peerId: peerIdRef.current,
                    elements,        // Local diagram elements
                    connections,     // Local connections
                },
            };

            sendToAllPeers(message);
        };

        // Apply some throttling/frame dropping here
        broadcastAppStateViaWebRTC();
    }, [elements, connections, dataChannelsRef, peerIdRef, canEdit, channelVersion]);

    useEffect(() => {

        const applyIncomingStatesToMyState = () => {
            // handle listening to incoming messages from peers
            if (!dataChannelsRef.current) return;
            for (const [peerId, channel] of Object.entries(dataChannelsRef.current)) {
                channel.onmessage = (event) => {
                    let message;
                    try { message = JSON.parse(event.data); } catch { return; }
                    if (!message?.payload) return;
                    if (peerId === peerIdRef.current) return; //dont apply feedback broadcasts of your own state to yourself
                    switch (message.type) {
                        case "PEER_SYNC": {
                            const peerState = message.payload.peerState;
                            setPeerStates((prev) => {
                                const existingIndex = prev.findIndex(
                                    (p: PeerState) => p.peerId === peerState.peerId
                                );
                                if (existingIndex !== -1) {
                                    // Update existing peer
                                    const updatedPeers = [...prev];
                                    updatedPeers[existingIndex] = peerState;
                                    return updatedPeers;
                                } else {
                                    // Add new peer
                                    return [...prev, peerState];
                                }
                            });
                            break;
                        }
                        case "STATE_SYNC": {
                            if (peerCanEditRef.current[peerId] !== true || !Array.isArray(message.payload.elements) || !Array.isArray(message.payload.connections)) break;
                            const peerElements = message.payload.elements;
                            const peerConnections = message.payload.connections;
                            setPeerElements((prev) => {
                                const mergedElements = mergeElements(prev, peerElements, currentDiagramId);
                                return JSON.stringify(mergedElements) === JSON.stringify(prev) ? prev : mergedElements;
                            });
                            setPeerConnections((prev) => {
                                const mergedConnections = mergeConnections(prev, peerConnections, currentDiagramId);
                                return JSON.stringify(mergedConnections) === JSON.stringify(prev) ? prev : mergedConnections;
                            });
                        }
                    }
                }
            }
        }

        applyIncomingStatesToMyState();
    }, [currentDiagramId, dataChannelsRef, setPeerElements, setPeerConnections, peerIdRef, peerCanEditRef, channelVersion]);

    return { peerStates, setMyState, peerIdRef };

};