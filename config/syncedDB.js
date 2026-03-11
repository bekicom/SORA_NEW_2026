// config/syncedDB.js
const mongoose = require("mongoose");

const connectSyncedDB = async () => {
  try {
    const conn = await mongoose.createConnection(
      "mongodb+srv://bekicomdev_db_user:i1awxnFqp3Pwcksu@cluster0.wqmsu9l.mongodb.net/global_orders",
      {
        useNewUrlParser: true,
        useUnifiedTopology: true,
      }
    );

    console.log("🌍 Global MongoDB bilan ulandi!");

    return conn; // 🔑 Muhim: connection obyektini qaytaramiz
  } catch (err) {
    console.error("❌ Global MongoDB ulanmagan:", err.message);
  }
};

module.exports = connectSyncedDB;
