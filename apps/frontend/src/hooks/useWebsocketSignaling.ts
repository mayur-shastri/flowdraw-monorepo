import { useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import { createPeerConnection } from '../webrtc/peerConnection';
import { getSocket, disconnectSocket } from '../webrtc/socket';
import { useDiagramContext } from '../contexts/DiagramContext/DiagramContext';
import { toast } from 'sonner';
import { supabase } from '../utils/supabaseClient';
import { useNavigate } from 'react-router-dom';

export const useWebsocketSignaling = () => {

    const { currentDiagramId } = useDiagramContext();

    const socketRef = useRef<Socket>();
    const peerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({});
    const peerCanEditRef = useRef<Record<string, boolean>>({});
    const [channelVersion, setChannelVersion] = useState(0);
    const peerIdRef = useRef<string | null>(null);
    const dataChannelsRef = useRef<Record<string, RTCDataChannel>>({});
    const peerColorRef = useRef<string>("");
    const peerNameRef = useRef<string>("");

    // --- FIX: Add a ref to queue incoming ICE candidates ---
    const iceCandidateQueuesRef = useRef<Record<string, RTCIceCandidateInit[]>>({});

    const navigate = useNavigate();

    useEffect(() => {

        let active = true;
        const run = () => {
            const socket = getSocket();

            if (!currentDiagramId || !socket) return;

            socketRef.current = socket;

            const getSupabaseToken = async () => {
                let { data: { session }, error } = await supabase.auth.getSession();

                if (!session || error) {
                    const { data: refreshedData, error: refreshError } = await supabase.auth.refreshSession();
                    if (refreshError || !refreshedData.session) {
                        toast.error("You are not logged in!");
                        return null;
                    }
                    session = refreshedData.session;
                }

                return session.access_token;
            }

            const join = async () => {
                const token = await getSupabaseToken();
                if (active && token && socket.connected) socket.emit("join", { diagramId: currentDiagramId, token });
            };
            socket.on("connect", () => { void join(); });

            socket.on('auth-error', () => {
                toast.warning("Authorization failed");
                disconnectSocket();
                navigate('/dashboard');
            });

            socket.on('joined', async ({ peerId, peers, peerName, peerColor }) => {
                console.log("Joined:", { peerId, peers, peerName, peerColor });
                peerIdRef.current = peerId;
                peerNameRef.current = peerName;
                peerColorRef.current = peerColor;

                for (const remotePeerId of peers) {
                    await createOffer(remotePeerId);
                }
            });

            socket.on('new-peer', async ({ peerId: newPeerId }) => {
                getOrCreateConnection(newPeerId);
            });

            socket.on('signal', async ({ from, canEdit, signalType, data }) => {
                peerCanEditRef.current[from] = canEdit === true;
                const conn = await getOrCreateConnection(from);

                if (signalType === 'offer') {
                    await conn.setRemoteDescription(new RTCSessionDescription(data));
                    
                    // --- FIX: Process queued candidates after setting description ---
                    await processIceCandidateQueue(from);

                    const answer = await conn.createAnswer();
                    await conn.setLocalDescription(answer);

                    socket.emit('signal', {
                        to: from,
                        from: peerIdRef.current,
                        signalType: 'answer',
                        data: answer,
                    });
                }

                if (signalType === 'answer') {
                    if (conn.signalingState !== 'have-local-offer') {
                        console.warn(`Unexpected signaling state (${conn.signalingState}) when receiving answer from ${from}. Skipping setRemoteDescription.`);
                        return;
                    }
                    await conn.setRemoteDescription(new RTCSessionDescription(data));

                    // --- FIX: Process queued candidates after setting description ---
                    await processIceCandidateQueue(from);
                }

                if (signalType === 'ice-candidate') {
                    // --- FIX: Buffer candidate if remote description is not yet set ---
                    if (!conn.remoteDescription) {
                        // Initialize queue if it doesn't exist
                        if (!iceCandidateQueuesRef.current[from]) {
                            iceCandidateQueuesRef.current[from] = [];
                        }
                        iceCandidateQueuesRef.current[from].push(data);
                        return;
                    }
                    // --- End of Fix ---

                    try {
                        await conn.addIceCandidate(new RTCIceCandidate(data));
                    } catch (err) {
                        // This error is now less likely, but good to keep for debugging
                        toast.error('Failed to add ICE candidate:' + (err as Error).message);
                    }
                }
            });

            socket.on('peer-left', ({ peerId }) => {
                peerConnectionsRef.current[peerId]?.close();
                delete peerConnectionsRef.current[peerId];
                delete dataChannelsRef.current[peerId];
                delete peerCanEditRef.current[peerId];
                delete iceCandidateQueuesRef.current[peerId]; // Clean up queue
            });
            if (socket.connected) void join();
        };

        run();

        return () => {
            active = false;
            socketRef.current?.removeAllListeners();
            disconnectSocket();
            Object.values(peerConnectionsRef.current).forEach(conn => conn.close());
            peerConnectionsRef.current = {};
            dataChannelsRef.current = {};
            peerCanEditRef.current = {};
            iceCandidateQueuesRef.current = {}; // Clean up queue on unmount
        };
    }, [currentDiagramId]);

    // --- FIX: New helper function to process the queue ---
    const processIceCandidateQueue = async (remotePeerId: string) => {
        const conn = peerConnectionsRef.current[remotePeerId];
        const queue = iceCandidateQueuesRef.current[remotePeerId];

        if (conn && queue && queue.length > 0) {
            for (const candidate of queue) {
                try {
                    await conn.addIceCandidate(new RTCIceCandidate(candidate));
                } catch (err) {
                    console.error("Error processing queued ICE candidate:", err);
                }
            }
            // Clear the queue after processing
            iceCandidateQueuesRef.current[remotePeerId] = [];
        }
    };

    const getOrCreateConnection = async (remotePeerId: string): Promise<RTCPeerConnection> => {
        if (peerConnectionsRef.current[remotePeerId]) return peerConnectionsRef.current[remotePeerId];

        if (!currentDiagramId) throw new Error("Diagram is required for collaboration");
        const conn = await createPeerConnection(currentDiagramId);

        conn.ondatachannel = (event) => {
            const channel = event.channel;
            dataChannelsRef.current[remotePeerId] = channel;
            channel.onopen = () => setChannelVersion((version) => version + 1);
        };

        conn.onicecandidate = (event) => {
            if (event.candidate && socketRef.current) {
                socketRef.current.emit('signal', {
                    to: remotePeerId,
                    from: peerIdRef.current,
                    signalType: 'ice-candidate',
                    data: event.candidate,
                });
            }
        };

        peerConnectionsRef.current[remotePeerId] = conn;
        return conn;
    };

    const createOffer = async (remotePeerId: string) => {
        const conn = await getOrCreateConnection(remotePeerId);

        if (conn.signalingState !== "stable") {
            console.log(`Connection with ${remotePeerId} not stable, skipping offer.`);
            return;
        }

        if (dataChannelsRef.current[remotePeerId]) {
            console.log(`Data channel with ${remotePeerId} already exists.`);
            return;
        }

        const dataChannel = conn.createDataChannel("canvas-sync");
        dataChannelsRef.current[remotePeerId] = dataChannel;
        dataChannel.onopen = () => setChannelVersion((version) => version + 1);

        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);

        socketRef.current?.emit('signal', {
            to: remotePeerId,
            from: peerIdRef.current,
            signalType: 'offer',
            data: offer,
        });
    };

    return { peerConnectionsRef, peerIdRef, dataChannelsRef, peerColorRef, peerNameRef, peerCanEditRef, channelVersion };

};