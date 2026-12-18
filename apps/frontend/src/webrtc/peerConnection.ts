import axios from "axios";

import { getSupabase } from "../utils/supabaseClient";

export const createPeerConnection = async (diagramId: string) => {
  const { data: { session } } = await getSupabase().auth.getSession();
  if (!session) throw new Error("Collaboration requires a session");

  const res = await axios.get(`${import.meta.env.VITE_BACKEND_URL}/turn/get-credentials`, {
    params: { diagramId },
    headers: { Authorization: "Bearer " + session.access_token },
  });

  const config: RTCConfiguration = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      res.data,
    ],
  };

  const connection = new RTCPeerConnection(config);
  return connection;
};