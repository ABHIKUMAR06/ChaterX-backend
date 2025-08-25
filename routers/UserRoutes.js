const express = require("express")
const router = express.Router()
const {createUser, getUser, loginUser,searchUsers} = require("../controllers/UserController")
const authMiddleware = require("../middlewares/auth")

router.post("/register",createUser)
router.get("/search",authMiddleware,searchUsers)
router.post("/login",loginUser)
router.get("/",authMiddleware,getUser)


module.exports = router

