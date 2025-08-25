const mongoose = require("mongoose");

const ChatGroupSchema = new mongoose.Schema(
  {
    name: { type: String },
    users: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],
    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    isGroup: { type: Boolean, default: false },
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
  },
  { timestamps: true }
);

const ChatGroup = mongoose.model("ChatGroup", ChatGroupSchema);
module.exports = ChatGroup;
