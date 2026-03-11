// server.js
const express = require("express");
const dotenv = require("dotenv");
const cors = require("cors");
const cron = require("node-cron");

const connectDB = require("./config/db");
const mainRoutes = require("./routes");
const initPrinterServer = require("./utils/printerServer");
const Order = require("./models/Order");

// 🔥 Global DB model (ASYNC FACTORY)
const getGlobalOrderModel = require("./models/GlobalOrder");

dotenv.config();

const app = express();

/* =========================
   CORS
========================= */
const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:3000",
  "http://192.168.0.101:5173",
];

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("CORS bloklandi: " + origin));
      }
    },
    credentials: true,
  }),
);

app.use(express.json());

/* =========================
   Printer server
========================= */
initPrinterServer(app);

/* =========================
   MongoDB (LOCAL)
========================= */
connectDB();

/* =========================
   Routes
========================= */
app.use("/api", mainRoutes);

/* =========================
   Server start
========================= */
const PORT = process.env.PORT || 5034;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Server ishga tushdi: http://0.0.0.0:${PORT}`);
});

/* =========================
   CLEANUP JOB (10 kunda)
========================= */
cron.schedule("0 0 */10 * *", async () => {
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 10);

    const result = await Order.deleteMany({
      status: "completed",
      paidAt: { $lte: cutoffDate },
    });

    console.log(`🧹 Cleanup: ${result.deletedCount} ta eski order o‘chirildi`);
  } catch (err) {
    console.error("❌ Cleanup xatolik:", err.message);
  }
});

/* =========================
   GLOBAL SYNC JOB
========================= */
let isSyncRunning = false; // 🔒 overlap protection

cron.schedule("*/10 * * * *", async () => {
  if (isSyncRunning) {
    console.log("⏳ Sync allaqachon ishlamoqda, kutilyapti...");
    return;
  }

  isSyncRunning = true;
  try {
    console.log("⏰ Sync boshlandi...");

    const unsyncedOrders = await Order.find({
      synced: { $ne: true },
      status: "paid",
    });

    if (!unsyncedOrders.length) {
      console.log("✅ Sync kerak emas");
      return;
    }

    const GlobalOrder = await getGlobalOrderModel();

    // 1️⃣ Global DB ga yozamiz
    await GlobalOrder.insertMany(
      unsyncedOrders.map((o) => o.toObject()),
      { ordered: false },
    );

    // 2️⃣ Muvaffaqiyatli yozilgandan keyin LOCALdan o‘chiramiz
    await Order.deleteMany({
      _id: { $in: unsyncedOrders.map((o) => o._id) },
    });

    console.log(
      `🗑️ ${unsyncedOrders.length} ta zakaz local DB dan o‘chirildi va globalga yuborildi`,
    );
  } catch (err) {
    console.error("❌ Sync xatolik:", err.message);
  } finally {
    isSyncRunning = false;
  }
});
