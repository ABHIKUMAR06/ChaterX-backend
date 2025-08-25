const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const mongoose = require("mongoose");
const cors = require("cors");
require("dotenv").config();

const userRouter = require("./routers/UserRoutes.js");
const messageRoutes = require("./routers/MessageRoutes.js");

const registerChatSocket = require("./sockets/chatSocket");

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

const io = new Server(server, {
  cors: {
    origin: [
      process.env.CLIENT_URL, 
      process.env.CLIENT_URL,   
      process.env.CLIENT_URL 
    ],
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true
  },
  transports: ['websocket', 'polling']
});

app.use(cors({
  origin: [
    "http://localhost:3000", 
    "http://127.0.0.1:3000",
    process.env.CLIENT_URL 
  ],
  credentials: true
}));

app.use(express.json());

app.get('/', (req, res) => {
  res.json({ message: 'Server is running!', socketIO: 'Available' });
});

app.use("/api/user", userRouter);
app.use("/api/message", messageRoutes);

app.set("io", io);

io.on("connection", (socket) => {
  console.log(`New connection: ${socket.id}`);
  registerChatSocket(io, socket);
});

mongoose.connect(process.env.DB_STRING)
    .then(() => console.log("Database connected"))
    .catch((err) => console.log("Database connection error:", err.message));

server.listen(PORT, () => {
  console.log(` Server running on http://localhost:${PORT}`);
  console.log(` Socket.IO available at http://localhost:${PORT}/socket.io/`);
});