# Real-Time Chat Application with Video Calling (Advanced)

Tech stack:
- React.js (Vite)
- Node.js
- Express.js
- Socket.io
- WebRTC
- MongoDB
- JWT Authentication

## Features

- User registration and login with JWT auth
- Direct messages (1-to-1) and group chats
- Room list with last updated ordering
- Online users list / presence
- Real-time messaging using Socket.io
- Typing indicators per room
- Read receipts (single check = sent, double check = read)
- File sharing (small files/images stored as base64 in MongoDB)
- Peer-to-peer video calling using WebRTC
- Call controls: start/end call, mute/unmute mic, camera on/off
- Basic, responsive UI

> Note: This is a rich, advanced demo – not literally "every feature in the world", but it captures many modern chat app capabilities.

## How to Run

### 1. Backend

```bash
cd server
cp .env.example .env   # edit if needed
npm install
npm run dev
```

### 2. Frontend

```bash
cd client
npm install
npm run dev
```

Open the URL shown by Vite (usually http://localhost:5173).

Then:

1. Register/login a couple of test users.
2. Create a direct message room or group.
3. Open the same room in two different browsers/windows.
4. Send messages, share small files, watch typing indicators & read receipts.
5. Start a video call from one side and answer from the other.
