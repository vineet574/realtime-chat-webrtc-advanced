import express from "express";
import http from "http";
import { Server } from "socket.io";
import mongoose from "mongoose";
import dotenv from "dotenv";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import User from "./models/User.js";
import Room from "./models/Room.js";
import Message from "./models/Message.js";
import { authMiddleware } from "./authMiddleware.js";

dotenv.config();

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL,
    methods: ["GET", "POST"],
    credentials: true
  }
});

app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use(express.json({ limit: "5mb" }));

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch((err) => console.error("Mongo error", err));

app.get("/", (req, res) => {
  res.send("Realtime Chat WebRTC Advanced API");
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ message: "Missing fields" });

    const existing = await User.findOne({ username });
    if (existing)
      return res.status(400).json({ message: "Username already exists" });

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ username, passwordHash });

    const token = jwt.sign(
      { id: user._id, username },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({ token, username });
  } catch (e) {
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username });
    if (!user)
      return res.status(400).json({ message: "Invalid credentials" });

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid)
      return res.status(400).json({ message: "Invalid credentials" });

    const token = jwt.sign(
      { id: user._id, username },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({ token, username });
  } catch (e) {
    res.status(500).json({ message: "Server error" });
  }
});

app.get("/api/users", authMiddleware, async (req, res) => {
  try {
    const users = await User.find({}, "username").sort({ username: 1 });
    res.json(users);
  } catch (e) {
    res.status(500).json({ message: "Server error" });
  }
});

app.get("/api/rooms", authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const rooms = await Room.find({ members: username }).sort({ updatedAt: -1 });
    res.json(rooms);
  } catch (e) {
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/api/rooms", authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const { name, members, isGroup } = req.body;

    const uniqueMembers = Array.from(new Set([username, ...(members || [])]));

    const room = await Room.create({
      name: name || uniqueMembers.join(", "),
      isGroup: !!isGroup,
      members: uniqueMembers
    });

    res.json(room);
  } catch (e) {
    res.status(500).json({ message: "Server error" });
  }
});

app.get("/api/messages/:roomId", authMiddleware, async (req, res) => {
  try {
    const { username } = req.user;
    const { roomId } = req.params;

    const room = await Room.findById(roomId);
    if (!room || !room.members.includes(username)) {
      return res.status(403).json({ message: "Not a member of this room" });
    }

    const messages = await Message.find({ roomId }).sort({ createdAt: 1 });
    res.json(messages);
  } catch (e) {
    res.status(500).json({ message: "Server error" });
  }
});

const onlineUsers = new Map();

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error("No token"));

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    socket.user = payload;
    next();
  } catch (e) {
    next(new Error("Invalid token"));
  }
});

function broadcastOnlineUsers() {
  const list = Array.from(onlineUsers.values()).map((u) => ({
    username: u.username
  }));
  io.emit("onlineUsers", list);
}

io.on("connection", (socket) => {
  const { username } = socket.user || {};

  if (username) {
    const existing = onlineUsers.get(username) || { username, sockets: new Set() };
    existing.sockets.add(socket.id);
    onlineUsers.set(username, existing);
    broadcastOnlineUsers();
  }

  socket.on("joinRoom", (roomId) => {
    socket.join(roomId);
    socket.to(roomId).emit("userJoined", { username });
  });

  socket.on("chatMessage", async ({ roomId, text, type, fileName, fileData }) => {
    if (!username) return;

    const messageDoc = await Message.create({
      roomId,
      sender: username,
      text: text || "",
      type: type || "text",
      fileName: fileName || null,
      fileData: fileData || null,
      readBy: [username]
    });

    io.to(roomId).emit("chatMessage", {
      _id: messageDoc._id,
      roomId: messageDoc.roomId,
      sender: messageDoc.sender,
      text: messageDoc.text,
      type: messageDoc.type,
      fileName: messageDoc.fileName,
      fileData: messageDoc.fileData,
      readBy: messageDoc.readBy,
      createdAt: messageDoc.createdAt
    });
  });

  socket.on("typing", ({ roomId, isTyping }) => {
    socket.to(roomId).emit("typing", { username, isTyping });
  });

  socket.on("messageRead", async ({ roomId, messageId }) => {
    if (!username) return;
    try {
      const msg = await Message.findById(messageId);
      if (!msg) return;
      if (!msg.readBy.includes(username)) {
        msg.readBy.push(username);
        await msg.save();
      }
      io.to(roomId).emit("messageRead", {
        messageId: msg._id,
        readBy: msg.readBy
      });
    } catch (e) {
      console.error("messageRead error", e);
    }
  });

  socket.on("webrtc-offer", ({ roomId, offer }) => {
    socket.to(roomId).emit("webrtc-offer", { username, offer });
  });

  socket.on("webrtc-answer", ({ roomId, answer }) => {
    socket.to(roomId).emit("webrtc-answer", { username, answer });
  });

  socket.on("webrtc-ice-candidate", ({ roomId, candidate }) => {
    socket.to(roomId).emit("webrtc-ice-candidate", { username, candidate });
  });

  socket.on("disconnect", () => {
    if (username) {
      const entry = onlineUsers.get(username);
      if (entry) {
        entry.sockets.delete(socket.id);
        if (entry.sockets.size === 0) {
          onlineUsers.delete(username);
        } else {
          onlineUsers.set(username, entry);
        }
      }
      broadcastOnlineUsers();
    }
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server listening on ${PORT}`));
