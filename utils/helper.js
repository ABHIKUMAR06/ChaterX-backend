const Chat = require("../models/ChatGroupModel");
const Message = require("../models/MessageModel");
const Status = require("../models/StatusModel");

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
module.exports = {
    updateMessagesToDeliveredOnDashboard,
    updateMessagesToDeliveredOnChatLeave,
    checkAndUpdateDeliveryStatus
};