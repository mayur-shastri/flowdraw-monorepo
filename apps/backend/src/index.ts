import dotenv from 'dotenv';
dotenv.config();
import cors from 'cors';
import express from 'express';
import userRouter from './routes/user.route';
import diagramRouter from './routes/diagram.route';
import invitationRouter from './routes/collabInvite.route';
import turnRouter from './routes/turn.route';
import { errorMiddleware } from './middleware.ts/error.middleware';
import prisma from './utils/prismaClient';
import http from 'http';
import {Server} from 'socket.io';
import socketHandlerInstance from './webrtc-signaling/SocketHandler';

const app = express();

const server = http.createServer(app);
const io = new Server(server, {cors: { origin: '*' }});

void socketHandlerInstance.initialize(io).catch((error) => {
  console.error("Could not initialize signaling:", error.message);
  process.exitCode = 1;
  server.close();
});

const PORT = process.env.PORT || 5000;

const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)
  : [
    "https://flowdraw.bytebuilderz.xyz",
    "https://www.flowdraw.bytebuilderz.xyz"
  ];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
  credentials: true
}));

app.use(express.json());

app.get('/', (req, res)=>{
  res.send('Hello World');
});

app.get('/health/ready', async (_req, res) => {
  try {
    const [redisReady] = await Promise.all([socketHandlerInstance.ready(), prisma.$queryRaw`SELECT 1`]);
    if (redisReady) {
      res.json({ status: "ok" });
      return;
    }
  } catch {
    // Readiness responses contain no connection details.
  }
  res.status(503).json({ status: "unavailable" });
});

app.use('/invitations', invitationRouter);
app.use('/users', userRouter);
app.use('/diagrams', diagramRouter);
app.use('/turn', turnRouter);
app.use(errorMiddleware);

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
