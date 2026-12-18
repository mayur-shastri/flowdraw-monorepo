import axios from "axios";

export const createPeerConnection = async () => {

  const res = await axios.get(`${import.meta.env.VITE_BACKEND_URL}/turn/get-credentials`);

  const config: RTCConfiguration = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      res.data,
    ],
  };

  const connection = new RTCPeerConnection(config);
  return connection;
};