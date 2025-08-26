const jwt = require("jsonwebtoken");
const Message = require("../models/MessageModel");
const Status = require("../models/StatusModel");
const Chat = require("../models/ChatGroupModel");
const { default: mongoose } = require("mongoose");

const statusOrder = {
  sent: 1,
  delivered: 2,
  read: 3,
};

const registerChatSocket = (io, socket) => {
  console.log(`New socket connection: ${socket.id}`);

  socket.on("authenticate", (token, callback) => {
    try {
      const decoded = jwt.verify(token, process.env.jwt_secret_key);
      socket.userId = decoded.userId;
      socket.user = decoded;
      socket.authenticated = true;

      console.log(`User authenticated: ${socket.userId}`);

      if (callback) {
        callback({ success: true, userId: decoded.userId });
      } else {
        socket.emit("authenticated", { success: true, userId: decoded.userId });
      }
    } catch (error) {
      console.error("Authentication failed:", error.message);

      if (callback) {
        callback({ success: false, error: "Invalid token" });
      } else {
        socket.emit("authenticated", { success: false, error: "Invalid token" });
      }
    }
  });

  socket.on("joinDashboard", async (userId, callback) => {
    if (!socket.authenticated) {
      if (callback) callback({ success: false, error: "Please authenticate first" });
      return;
    }

    socket.join(userId);
    socket.emit("dashboardJoined", { userId });

    socket.to(userId).emit("userJoined", {
      userId: socket.userId,
      message: `User joined the Dashboard`
    });

    await updateMessagesToDeliveredOnDashboard(userId);

    if (callback) callback({ success: true, userId });
  });

  socket.on("createGroup", async (data, callback) => {
    try {
      if (!socket.authenticated) {
        return callback({ success: false, error: "Please authenticate first" });
      }

      const { name, users, admin, isGroup } = data;

      if (!Array.isArray(users) || users.length < 2) {
        return callback({ success: false, error: "At least two users required" });
      }

      if (!users.includes(socket.userId)) {
        return callback({ success: false, error: "You must be a participant" });
      }

      if (name) {
        const group = await Chat.create({
          name,
          users,
          admin,
          isGroup: true,
        });

        const populatedGroup = await Chat.findById(group._id)
          .populate("users", "_id name email")
          .populate("admin", "_id name email");

        users.forEach(userId => {
          io.to(userId).emit("newChat", populatedGroup);
        });

        return callback({ success: true, group: populatedGroup });
      } else {
        const existingChat = await Chat.findOne({
          isGroup: false,
          users: { $all: users, $size: 2 },
        });

        if (existingChat) {
          return callback({ success: true, One_On_One: existingChat });
        }

        const oneOnOne = await Chat.create({
          users,
          admin: null,
          isGroup: false,
          name: null,
        });

        const populatedOneOnOne = await Chat.findById(oneOnOne._id)
          .populate("users", "_id name email");

        users.forEach(userId => {
          io.to(userId).emit("newChat", populatedOneOnOne);
        });

        return callback({ success: true, One_On_One: populatedOneOnOne });
      }
    } catch (err) {
      callback({ success: false, error: err.message });
    }
  });

  socket.on("getUserChats", async (userId, callback) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return callback({ success: false, message: "Invalid userId" });
      }

      const chats = await Chat.find({ users: userId })
        .populate("users", "_id name email")
        .populate("admin", "_id name email")
        .populate({
          path: "lastMessage",
          populate: [
            { path: "sender", select: "_id name" },
            { path: "receiver", select: "_id name" },
            { path: "status", select: "name" },
          ],
        })
        .sort({ updatedAt: -1 })
        .lean();

      const messagesToUpdate = [];

      chats.forEach((chat) => {
        const lastMsg = chat.lastMessage;

        if (
          lastMsg &&
          lastMsg.receiver &&
          typeof lastMsg.receiver === "object" &&
          "_id" in lastMsg.receiver &&
          lastMsg.receiver._id.toString() === userId &&
          lastMsg.status &&
          lastMsg.status.name === "sent"
        ) {
          messagesToUpdate.push(lastMsg._id);
        }
      });

      if (messagesToUpdate.length > 0) {
        const newStatus = await Status.findOne({ name: "delivered" });
        if (newStatus) {
          await Message.updateMany(
            { _id: { $in: messagesToUpdate } },
            { $set: { status: newStatus._id } }
          );
        }
      }

      callback({ success: true, chats });
    } catch (error) {
      console.error("Error fetching chats:", error);
      callback({ success: false, message: error.message });
    }
  });

  socket.on("joinChat", async (chatId, callback) => {
    if (!socket.authenticated) {
      if (callback) callback({ success: false, error: "Please authenticate first" });
      return;
    }

    if (socket.currentChatId && socket.currentChatId !== chatId) {
      socket.leave(socket.currentChatId);
      await updateMessagesToDeliveredOnChatLeave(socket.userId, socket.currentChatId);
    }

    socket.join(chatId);
    socket.currentChatId = chatId;

    socket.emit("joinedChat", { chatId });

    socket.to(chatId).emit("userJoined", {
      userId: socket.userId,
      message: `User joined the chat`
    });

    if (callback) callback({ success: true, chatId });
  });

  socket.on("leaveChat", async (chatId) => {
    if (!socket.authenticated) return;

    socket.leave(chatId);

    if (socket.userId) {
      await updateMessagesToDeliveredOnChatLeave(socket.userId, chatId);
    }

    socket.currentChatId = null;
    console.log(`User ${socket.userId} left chat: ${chatId}`);
    socket.to(chatId).emit("userLeft", {
      userId: socket.userId,
      message: `User left the chat`
    });
  });

  socket.on("newMessage", async ({ chat, messageData, content }, callback) => {
    try {
      if (!socket.authenticated) {
        return callback({ success: false, error: "Please authenticate first" });
      }

      if (!chat || !content?.trim()) {
        return callback({ success: false, error: "Chat ID and content are required" });
      }

      const chatDoc = await Chat.findById(chat).populate("users", "_id name email");
      if (!chatDoc) {
        return callback({ success: false, error: "Chat not found" });
      }

      const isUserInChat = chatDoc.users.some(u => u._id.toString() === socket.userId);
      if (!isUserInChat) {
        return callback({ success: false, error: "Unauthorized: User not in chat" });
      }

      const [defaultStatus, deliveredStatus] = await Promise.all([
        Status.findOne({ name: "sent" }),
        Status.findOne({ name: "delivered" })
      ]);

      if (!defaultStatus || !deliveredStatus) {
        return callback({ success: false, error: "Required status documents not found" });
      }

      const messagePayload = {
        sender: socket.userId,
        userModel: "User",
        chat,
        isReply: !!messageData,
        parentComment: messageData ? messageData._id : null,
        content: content.trim(),
        status: defaultStatus._id,
      };

      const message = await Message.create(messagePayload);

      await Chat.findByIdAndUpdate(chat, {
        lastMessage: message._id,
        updatedAt: new Date()
      });

      const populatedMessage = await Message.findById(message._id)
        .populate("sender", "name email")
        .populate("status", "name")
        .populate("parentComment")
        .populate({path:"parentComment",
          populate:{
            path:"sender",
            select:"_id name email"
          }
        })
        .populate({
          path: "chat",
          populate: {
            path: "users",
            select: "_id name email"
          }
        });
              console.log(JSON.stringify(populatedMessage));
              
      io.to(chat).emit("newMessage", populatedMessage);

      chatDoc.users.forEach(user => {
        io.to(user._id.toString()).emit("newMessage", populatedMessage);
      });

      chatDoc.users.forEach(user => {
        if (user._id.toString() !== socket.userId) {
          io.to(user._id.toString()).emit("newNotification", {
            type: "message",
            chatId: chat,
            fromUser: populatedMessage.sender.name,
            message: `${populatedMessage.sender.name} sent you a message`,
            timestamp: new Date(),
          });
        }
      });

      await checkAndUpdateDeliveryStatus(
        io,
        chatDoc.users,
        socket.userId,
        chat,
        message._id,
        deliveredStatus
      );

      callback({ success: true, message: populatedMessage });

    } catch (err) {
      console.error("Error in newMessage:", err);
      callback({ success: false, error: err.message });
    }
  });


  socket.on("fetchSentMessages", async ({ chatId }, callback) => {
    try {
      if (!socket.authenticated) {
        return callback([]);
      }

      const newstatus = await Status.findOne({ name: "sent" });
      const messages = await Message.find({
        chat: chatId,
        status: newstatus._id,
        sender: { $ne: socket.userId },
      }).select("_id sender");

      callback(messages);
    } catch (err) {
      console.error("Error fetching sent messages:", err);
      callback([]);
    }
  });

  socket.on("messageStatusUpdate", async ({ messageId, chatId, statusName }) => {
    if (!socket.authenticated) return;

    try {
      const statusDoc = await Status.findOne({ name: statusName });
      if (!statusDoc) {
        console.error("Status not found:", statusName);
        return;
      }

      const message = await Message.findById(messageId).populate("status", "name");
      if (!message) {
        console.error("Message not found:", messageId);
        return;
      }

      const currentStatusRank = statusOrder[message.status.name] || 0;
      const newStatusRank = statusOrder[statusName] || 0;

      if (newStatusRank <= currentStatusRank) {
        console.log(`Ignoring status change: ${message.status.name} → ${statusName}`);
        return;
      }

      message.status = statusDoc._id;
      message.updatedAt = new Date();
      await message.save();

      const updatedMessage = await Message.findById(messageId)
        .populate("sender", "name email")
        .populate("status", "name");

      const chatDoc = await Chat.findById(chatId).populate("users", "_id");
      if (chatDoc) {
        io.to(chatId).emit("messageStatusUpdated", {
          messageId,
          status: updatedMessage.status.name,
          updatedAt: updatedMessage.updatedAt,
          chatId,
        });

        chatDoc.users.forEach(user => {
          io.to(user._id.toString()).emit("messageStatusUpdated", {
            messageId,
            status: updatedMessage.status.name,
            updatedAt: updatedMessage.updatedAt,
            chatId,
          });
        });
      }

      console.log(`Message ${messageId} status updated to ${statusName}`);
    } catch (err) {
      console.error("Failed to update message status:", err);
    }
  });


  socket.on("disconnect", (reason) => {
    console.log(`User ${socket.userId || socket.id} disconnected: ${reason}`);

    if (socket.authenticated && socket.currentChatId) {
      socket.to(socket.currentChatId).emit("userLeft", {
        userId: socket.userId,
        message: `User went offline`
      });
    }
  });

  socket.on("connect_error", (error) => {
    console.error("Socket connection error:", error);
  });
};

async function updateMessagesToDeliveredOnDashboard(userId) {
  try {
    const deliveredStatus = await Status.findOne({ name: "delivered" });
    const sentStatus = await Status.findOne({ name: "sent" });

    if (!deliveredStatus || !sentStatus) return;

    const userChats = await Chat.find({ users: userId }).select("_id");
    const chatIds = userChats.map(chat => chat._id);

    const messagesToUpdate = await Message.find({
      chat: { $in: chatIds },
      sender: { $ne: userId },
      status: sentStatus._id
    }).populate("chat", "_id users");

    if (messagesToUpdate.length > 0) {
      const messageIds = messagesToUpdate.map(msg => msg._id);

      await Message.updateMany(
        { _id: { $in: messageIds } },
        {
          status: deliveredStatus._id,
          updatedAt: new Date()
        }
      );

      const messagesByChatId = {};
      messagesToUpdate.forEach(msg => {
        const chatId = msg.chat._id.toString();
        if (!messagesByChatId[chatId]) {
          messagesByChatId[chatId] = [];
        }
        messagesByChatId[chatId].push(msg._id.toString());
      });

      Object.entries(messagesByChatId).forEach(([chatId, messageIds]) => {
        messageIds.forEach(messageId => {
          const chatDoc = messagesToUpdate.find(msg =>
            msg.chat._id.toString() === chatId
          ).chat;

          if (chatDoc && chatDoc.users) {
            io.to(chatId).emit("messageStatusUpdated", {
              messageId,
              status: "delivered",
              updatedAt: new Date(),
              chatId,
            });

            chatDoc.users.forEach(user => {
              io.to(user.toString()).emit("messageStatusUpdated", {
                messageId,
                status: "delivered",
                updatedAt: new Date(),
                chatId,
              });
            });
          }
        });
      });

      console.log(`Marked ${messagesToUpdate.length} messages as delivered for user ${userId} on dashboard`);
    }
  } catch (error) {
    console.error("Error updating messages to delivered on dashboard:", error);
  }
}

async function updateMessagesToDeliveredOnChatLeave(userId, chatId) {
  try {
    const deliveredStatus = await Status.findOne({ name: "delivered" });
    const sentStatus = await Status.findOne({ name: "sent" });

    if (!deliveredStatus || !sentStatus) return;

    const messagesToUpdate = await Message.find({
      chat: chatId,
      sender: { $ne: userId },
      status: sentStatus._id
    });

    if (messagesToUpdate.length > 0) {
      const messageIds = messagesToUpdate.map(msg => msg._id);

      await Message.updateMany(
        { _id: { $in: messageIds } },
        {
          status: deliveredStatus._id,
          updatedAt: new Date()
        }
      );

      const chatDoc = await Chat.findById(chatId).populate("users", "_id");

      messageIds.forEach(messageId => {
        io.to(chatId).emit("messageStatusUpdated", {
          messageId: messageId.toString(),
          status: "delivered",
          updatedAt: new Date(),
          chatId,
        });

        if (chatDoc && chatDoc.users) {
          chatDoc.users.forEach(user => {
            io.to(user._id.toString()).emit("messageStatusUpdated", {
              messageId: messageId.toString(),
              status: "delivered",
              updatedAt: new Date(),
              chatId,
            });
          });
        }
      });

      console.log(`Marked ${messagesToUpdate.length} messages as delivered when user ${userId} left chat ${chatId}`);
    }
  } catch (error) {
    console.error("Error updating messages to delivered on chat leave:", error);
  }
}

async function checkAndUpdateDeliveryStatus(io, chatUsers, senderId, chatId, messageId, deliveredStatus) {
  try {
    const otherUserIds = chatUsers
      .map(u => u._id.toString())
      .filter(id => id !== senderId);

    let shouldUpdateToDelivered = false;

    for (const userId of otherUserIds) {
      const userRoom = io.sockets.adapter.rooms.get(userId);

      if (userRoom && userRoom.size > 0) {
        let isUserInChatRoom = false;

        for (const socketId of userRoom) {
          const userSocket = io.sockets.sockets.get(socketId);
          if (userSocket && userSocket.rooms.has(chatId)) {
            isUserInChatRoom = true;
            break;
          }
        }

        if (!isUserInChatRoom) {
          shouldUpdateToDelivered = true;
          break;
        }
      }
    }

    if (shouldUpdateToDelivered) {
      await Message.findByIdAndUpdate(messageId, {
        status: deliveredStatus._id,
        updatedAt: new Date()
      });

      io.to(chatId).emit("messageStatusUpdated", {
        messageId: messageId.toString(),
        status: "delivered",
        updatedAt: new Date(),
        chatId,
      });

      chatUsers.forEach(user => {
        io.to(user._id.toString()).emit("messageStatusUpdated", {
          messageId: messageId.toString(),
          status: "delivered",
          updatedAt: new Date(),
          chatId,
        });
      });

      console.log(`Message ${messageId} marked as delivered`);
    }
  } catch (error) {
    console.error("Error updating delivery status:", error);
  }
}

module.exports = registerChatSocket;