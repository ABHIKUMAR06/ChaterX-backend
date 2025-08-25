const express = require("express");
const {
  getMessagesByChat,
} = require("../controllers/MessageController");
const authMiddleware = require("../middlewares/auth")

const router = express.Router();


router.get("/:chatId",authMiddleware, getMessagesByChat);


module.exports = router;
