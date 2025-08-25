const User = require("../models/UserModel.js");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const hashedPassword = (password) => {
  return crypto.pbkdf2Sync(password, "8645dfg", 100, 32, "sha512").toString("hex");
};

const verifyPassword = (input, storedpass) => {
  const hashinput = hashedPassword(input);
  return hashinput === storedpass;
};

const createUser = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: "All fields Required" });
    }

    const existUser = await User.findOne({ email });
    if (existUser) {
      return res.status(400).json({ message: "User Already Exist" });
    }

    const hashPass = hashedPassword(password);

    const savedUser = await User.create({
      name,
      email,
      password: hashPass,
    });

    const userResponse = savedUser.toObject();
    delete userResponse.password;

    return res.status(201).json(userResponse);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    console.log(user);
    
    if (!user) {
      return res.status(404).json({ message: "User Not Found" });
    }

    const isValid = verifyPassword(password, user.password);
    if (!isValid) {
      return res.status(400).json({ message: "Password not Matched" });
    }

    const userToken = jwt.sign(
      { userId: user._id },
      process.env.JWT_SECRET_KEY,
      { expiresIn: "24h" }
    );

    user.tokens.push({userToken});
    
    await user.save()

    const userResponse = user.toObject();
    delete userResponse.password;

    return res.status(200).json({ userId: user._id,   token: userToken });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

const getUser = async (req, res) => {
  try {
    const userId = req.userId
    if(!userId) return res.status(401).json({message:' Login Required'})
    const userDetail = await User.findOne({_id:userId}).select("name email");
    return res.status(200).json(userDetail);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
const searchUsers = async (req, res) => {
  try {
    const { search } = req.query;
    const userId = req.userId; 

    const query = search
      ? {
          $or: [
            { name: { $regex: search, $options: "i" } },
            { email: { $regex: search, $options: "i" } },
          ],
        }
      : {};

    let users = await User.find(query).select("-password -tokens");

    users = users.filter(u => u._id.toString() !== userId.toString());

    users = users.map(u => u.toObject());

    return res.status(200).json({ users });
  } catch (err) {
    console.error("Error fetching users:", err);
    return res.status(500).json({ message: "Server error", error: err.message });
  }
};


module.exports = { createUser, loginUser, getUser,searchUsers };
