const mongoose = require("mongoose");

const StatusSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      enum: ["sent","delivered", "read"], 
      required: true,
      unique: true
    }
  },
  { timestamps: true }
);

const Status = mongoose.model("Status", StatusSchema);

module.exports = Status;
