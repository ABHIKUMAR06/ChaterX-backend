const mongoose = require("mongoose");

const MessageSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      refPath: "userModel",
    },
    userModel: {
      type: String,
      required: true,
      enum: ["User"],
    },
    receiver: [
      {
        type: mongoose.Schema.Types.ObjectId,
        required: true,
        ref: "User", 
      },
    ],
    chat: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "ChatGroup", 
    },
    status: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "Status",
    },
    isReply:{
      type: Boolean,
      default:false,
    },
    parentComment:{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
    },
    content: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true }
);

const Message = mongoose.model("Message", MessageSchema);
module.exports = Message;
