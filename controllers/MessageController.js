const Message = require("../models/MessageModel");
const Status = require("../models/StatusModel");
const Chat = require("../models/ChatGroupModel")

exports.getMessagesByChat = async (req, res) => {
  try {
    const { chatId } = req.params;

    const messages = await Message.find({ chat: chatId })
      .populate("sender", "name email")
      .populate("receiver", "name email")
      .populate("status", "name")
      .populate("chat", "users")
      .populate("parentComment")
      .populate({
        path: "parentComment",
        populate: {
          path: "sender",
          select: "_id name email"
        }
      })
      .sort({ createdAt: 1 });

    return res.status(200).json({ messages });
  } catch (err) {
    console.error("Error fetching messages:", err);
    return res.status(500).json({ message: "Server error" });
  }
};





