import dotenv from 'dotenv';
dotenv.config();
import cors from 'cors';
import express from 'express';
import userRouter from './routes/user.route';
import diagramRouter from './routes/diagram.route';
import workspaceRouter from './routes/workspace.route';
import invitationRouter from './routes/collabInvite.route';
import { createClient, type RedisClientType } from 'redis';
import { errorMiddleware } from './middleware.ts/error.middleware';
import prisma from './utils/prismaClient';
import http from 'http';
import {Server} from 'socket.io';
import { collaborationRepository } from './collaboration/repository';
import { MutationCoordinator } from './collaboration/coordinator';
import { collaborationRoom, attachCollaboration, revokeSockets } from './collaboration/socket';
import { redisStore } from './collaboration/store';
import { collaborationRouter } from './collaboration/http';

const app = express();

const server = http.createServer(app);
const allowedOrigins = process.env.CORS_ORIGINS?.split(",").map(origin => origin.trim()).filter(Boolean) ?? [];
const io = new Server(server, {
  cors: { origin: allowedOrigins },
  allowRequest: (request, done) => done(null, !request.headers.origin || allowedOrigins.includes(request.headers.origin)),
  maxHttpBufferSize: 600 * 1024,
});
const redis: RedisClientType = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true,
  socket: { connectTimeout: 3000 } });
redis.on("error", () => console.error("Live collaboration Redis unavailable"));
void redis.connect().catch(() => console.error("Could not connect live collaboration Redis"));
const collaboration = new MutationCoordinator(redisStore(redis), collaborationRepository, (id, event) => {
  io.to(collaborationRoom(id)).emit("collab:" + event.type, event.value);
});
attachCollaboration(io, collaboration);
app.locals.collaboration = {
  coordinator: collaboration,
  revoke: (id: string, actor?: string) => revokeSockets(io, id, actor),
};

const PORT = process.env.PORT || 5000;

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
    const [redisReady] = await Promise.all([redis.isReady ? redis.ping().then(value => value === "PONG") : Promise.resolve(false), prisma.$queryRaw`SELECT 1`]);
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
app.use('/diagrams', collaborationRouter(collaboration), diagramRouter);
app.use('/diagrams', workspaceRouter);
app.get('/turn/get-credentials', (_request, response) => response.status(410).json({ error: "WebRTC support has been retired." }));
app.use(errorMiddleware);

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
