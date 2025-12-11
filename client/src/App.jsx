import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { api, setAuthToken } from "./api";

const SOCKET_URL = "http://localhost:5000";

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [username, setUsername] = useState(localStorage.getItem("username") || "");
  const [authMode, setAuthMode] = useState("login");
  const [password, setPassword] = useState("");

  const [rooms, setRooms] = useState([]);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [newDmUser, setNewDmUser] = useState("");
  const [roomName, setRoomName] = useState("");

  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState("");
  const [typingUsers, setTypingUsers] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);

  const socketRef = useRef(null);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const peerConnectionRef = useRef(null);
  const localStreamRef = useRef(null);

  const [inCall, setInCall] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  const [fileToSend, setFileToSend] = useState(null);

  useEffect(() => {
    if (!token) return;

    setAuthToken(token);

    const loadRooms = async () => {
      try {
        const res = await api.get("/api/rooms");
        setRooms(res.data);
        if (res.data.length > 0 && !selectedRoom) {
          setSelectedRoom(res.data[0]);
        }
      } catch (e) {
        console.error("rooms error", e);
      }
    };
    loadRooms();
  }, [token]);

  useEffect(() => {
    if (!token) return;

    const socket = io(SOCKET_URL, {
      auth: { token }
    });

    socketRef.current = socket;

    socket.on("connect_error", (err) => {
      console.error("Socket connect error", err.message);
    });

    socket.on("chatMessage", (msg) => {
      if (!selectedRoom || msg.roomId !== selectedRoom._id) return;
      setMessages((prev) => [...prev, msg]);
    });

    socket.on("typing", ({ username, isTyping }) => {
      setTypingUsers((prev) => {
        if (isTyping) {
          if (!prev.includes(username)) return [...prev, username];
          return prev;
        } else {
          return prev.filter((u) => u !== username);
        }
      });
    });

    socket.on("onlineUsers", (list) => {
      setOnlineUsers(list);
    });

    socket.on("messageRead", ({ messageId, readBy }) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, readBy } : m))
      );
    });

    socket.on("webrtc-offer", async ({ username: fromUser, offer }) => {
      await createPeerConnection();
      await peerConnectionRef.current.setRemoteDescription(offer);

      const answer = await peerConnectionRef.current.createAnswer();
      await peerConnectionRef.current.setLocalDescription(answer);

      socket.emit("webrtc-answer", { roomId: selectedRoom?._id, answer });
      setInCall(true);
    });

    socket.on("webrtc-answer", async ({ username: fromUser, answer }) => {
      if (!peerConnectionRef.current) return;
      await peerConnectionRef.current.setRemoteDescription(answer);
    });

    socket.on("webrtc-ice-candidate", async ({ candidate }) => {
      try {
        if (!peerConnectionRef.current) return;
        await peerConnectionRef.current.addIceCandidate(candidate);
      } catch (err) {
        console.error("Error adding ICE candidate", err);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [token, selectedRoom?._id]);

  useEffect(() => {
    if (!selectedRoom || !token || !socketRef.current) {
      setMessages([]);
      return;
    }

    const fetchMessages = async () => {
      try {
        const res = await api.get(`/api/messages/${selectedRoom._id}`);
        setMessages(res.data);
      } catch (e) {
        console.error(e);
      }
    };

    fetchMessages();

    socketRef.current.emit("joinRoom", selectedRoom._id);
  }, [token, selectedRoom?._id]);

  useEffect(() => {
    if (!selectedRoom || !socketRef.current) return;
    messages.forEach((m) => {
      if (m.sender !== username && (!m.readBy || !m.readBy.includes(username))) {
        socketRef.current.emit("messageRead", {
          roomId: selectedRoom._id,
          messageId: m._id
        });
      }
    });
  }, [messages, selectedRoom?._id, username]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const res = await api.post(endpoint, { username, password });

      setToken(res.data.token);
      setUsername(res.data.username);
      setAuthToken(res.data.token);
      localStorage.setItem("token", res.data.token);
      localStorage.setItem("username", res.data.username);
    } catch (e) {
      alert(e.response?.data?.message || "Auth error");
    }
  };

  const handleCreateDmRoom = async () => {
    if (!newDmUser.trim()) return;
    try {
      const res = await api.post("/api/rooms", {
        name: "",
        members: [newDmUser.trim()],
        isGroup: false
      });
      setRooms((prev) => [res.data, ...prev]);
      setSelectedRoom(res.data);
      setNewDmUser("");
    } catch (e) {
      alert(e.response?.data?.message || "Error creating DM");
    }
  };

  const handleCreateGroupRoom = async () => {
    if (!roomName.trim()) return;
    try {
      const res = await api.post("/api/rooms", {
        name: roomName.trim(),
        members: [],
        isGroup: true
      });
      setRooms((prev) => [res.data, ...prev]);
      setSelectedRoom(res.data);
      setRoomName("");
    } catch (e) {
      alert(e.response?.data?.message || "Error creating room");
    }
  };

  const handleSendMessage = async () => {
    if (!socketRef.current || !selectedRoom) return;
    if (!inputMessage.trim() && !fileToSend) return;

    let type = "text";
    let fileName = null;
    let fileData = null;

    if (fileToSend) {
      type = "file";
      fileName = fileToSend.name;
      fileData = await fileToSendToBase64(fileToSend);
    }

    socketRef.current.emit("chatMessage", {
      roomId: selectedRoom._id,
      text: inputMessage,
      type,
      fileName,
      fileData
    });

    setInputMessage("");
    setFileToSend(null);
    socketRef.current.emit("typing", { roomId: selectedRoom._id, isTyping: false });
  };

  const fileToSendToBase64 = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const handleTyping = (val) => {
    setInputMessage(val);
    if (!socketRef.current || !selectedRoom) return;

    socketRef.current.emit("typing", {
      roomId: selectedRoom._id,
      isTyping: val.length > 0
    });
  };

  const createPeerConnection = async () => {
    if (peerConnectionRef.current) return;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current.emit("webrtc-ice-candidate", {
          roomId: selectedRoom?._id,
          candidate: event.candidate
        });
      }
    };

    pc.ontrack = (event) => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
    };

    const localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true
    });
    localStreamRef.current = localStream;

    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }

    peerConnectionRef.current = pc;
  };

  const startCall = async () => {
    if (!socketRef.current || !selectedRoom) return;

    await createPeerConnection();

    const offer = await peerConnectionRef.current.createOffer();
    await peerConnectionRef.current.setLocalDescription(offer);

    socketRef.current.emit("webrtc-offer", {
      roomId: selectedRoom._id,
      offer
    });

    setInCall(true);
  };

  const endCall = () => {
    if (peerConnectionRef.current) {
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setInCall(false);
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = !t.enabled));
    setMicOn((m) => !m);
  };

  const toggleCam = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = !t.enabled));
    setCamOn((c) => !c);
  };

  const handleLogout = () => {
    setToken("");
    setUsername("");
    setPassword("");
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    setAuthToken(null);
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
  };

  const isUserOnline = (u) => {
    return onlineUsers.some((ou) => ou.username === u);
  };

  const formatTime = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleTimeString();
  };

  const downloadFile = (fileName, fileData) => {
    const a = document.createElement("a");
    a.href = fileData;
    a.download = fileName || "file";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (!token) {
    return (
      <div className="auth-container">
        <h2>Real-Time Chat + Video (Advanced)</h2>
        <div className="auth-tabs">
          <button
            onClick={() => setAuthMode("login")}
            className={authMode === "login" ? "active" : ""}
          >
            Login
          </button>
          <button
            onClick={() => setAuthMode("register")}
            className={authMode === "register" ? "active" : ""}
          >
            Register
          </button>
        </div>
        <form onSubmit={handleAuthSubmit} className="auth-form">
          <div>
            <label>Username</label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div>
            <label>Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit">
            {authMode === "login" ? "Login" : "Register"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app-root">
      <div className="sidebar">
        <div className="sidebar-header">
          <div>
            <div className="user-name">{username}</div>
            <div className="user-status">
              {isUserOnline(username) ? "Online" : "Offline"}
            </div>
          </div>
          <button onClick={handleLogout} className="logout-btn">
            Logout
          </button>
        </div>

        <div className="section">
          <h4>Direct Message</h4>
          <div className="inline-form">
            <input
              placeholder="Username..."
              value={newDmUser}
              onChange={(e) => setNewDmUser(e.target.value)}
            />
            <button onClick={handleCreateDmRoom}>Create</button>
          </div>
        </div>

        <div className="section">
          <h4>New Group</h4>
          <div className="inline-form">
            <input
              placeholder="Group name..."
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
            />
            <button onClick={handleCreateGroupRoom}>Create</button>
          </div>
        </div>

        <div className="section">
          <h4>Chats</h4>
          <div className="room-list">
            {rooms.map((r) => (
              <div
                key={r._id}
                className={
                  selectedRoom && selectedRoom._id === r._id
                    ? "room-item active"
                    : "room-item"
                }
                onClick={() => setSelectedRoom(r)}
              >
                <div className="room-name">{r.name}</div>
                <div className="room-meta">
                  {r.isGroup ? "Group" : "DM"} •{" "}
                  {r.members.join(", ")}
                </div>
              </div>
            ))}
            {rooms.length === 0 && <div>No rooms yet</div>}
          </div>
        </div>

        <div className="section">
          <h4>Online users</h4>
          <div className="online-list">
            {onlineUsers.map((u) => (
              <div key={u.username} className="online-user">
                <span className="online-dot" /> {u.username}
              </div>
            ))}
            {onlineUsers.length === 0 && <div>No one online</div>}
          </div>
        </div>
      </div>

      <div className="chat-panel">
        {selectedRoom ? (
          <>
            <div className="chat-header">
              <div>
                <div className="chat-title">{selectedRoom.name}</div>
                <div className="chat-subtitle">
                  {selectedRoom.isGroup ? "Group" : "Direct"} •{" "}
                  {selectedRoom.members.join(", ")}
                </div>
              </div>
              <div className="typing-info">
                {typingUsers.length > 0
                  ? `${typingUsers.join(", ")} typing...`
                  : ""}
              </div>
            </div>

            <div className="messages" id="messages">
              {messages.map((m) => {
                const isMine = m.sender === username;
                const readCount = (m.readBy || []).length;
                const hasBeenReadByOthers =
                  isMine && readCount > 1;
                return (
                  <div
                    key={m._id}
                    className={isMine ? "msg msg-mine" : "msg"}
                  >
                    <div className="msg-meta">
                      <span className="msg-sender">{m.sender}</span>
                      <span className="msg-time">
                        {formatTime(m.createdAt)}
                      </span>
                    </div>
                    {m.type === "text" && (
                      <div className="msg-text">{m.text}</div>
                    )}
                    {m.type === "file" && (
                      <div className="msg-file">
                        <span>{m.fileName || "File"}</span>
                        <button
                          onClick={() =>
                            downloadFile(m.fileName, m.fileData)
                          }
                        >
                          Download
                        </button>
                      </div>
                    )}
                    {isMine && (
                      <div className="msg-status">
                        {hasBeenReadByOthers ? "✓✓ Read" : "✓ Sent"}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="chat-input-bar">
              <input
                style={{ flex: 1 }}
                value={inputMessage}
                onChange={(e) => handleTyping(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSendMessage();
                }}
                placeholder="Type a message, use emojis 😊..."
              />
              <input
                type="file"
                onChange={(e) => setFileToSend(e.target.files[0])}
              />
              <button onClick={handleSendMessage}>Send</button>
            </div>
          </>
        ) : (
          <div className="no-room">Select or create a chat room</div>
        )}
      </div>

      <div className="video-panel">
        <h3>Video Call</h3>
        <div className="video-controls">
          {!inCall ? (
            <button
              onClick={startCall}
              disabled={!selectedRoom}
            >
              Start Call
            </button>
          ) : (
            <>
              <button onClick={endCall}>End</button>
              <button onClick={toggleMic}>
                {micOn ? "Mute" : "Unmute"}
              </button>
              <button onClick={toggleCam}>
                {camOn ? "Camera Off" : "Camera On"}
              </button>
            </>
          )}
        </div>
        <div className="video-wrapper">
          <div>
            <p>Local</p>
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="video-view"
            />
          </div>
          <div>
            <p>Remote</p>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="video-view"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
