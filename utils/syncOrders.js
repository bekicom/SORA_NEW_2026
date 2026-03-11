// utils/syncOrders.js
const Order = require("../models/Order");
const GlobalOrder = require("../models/GlobalOrder");

const syncOrders = async () => {
  try {
    console.log("🔄 Sync boshlandi...");

    // Sync qilinmagan orderlarni topamiz
    const unsyncedOrders = await Order.find({ synced: { $ne: true } });

    if (!unsyncedOrders.length) {
      console.log("✅ Yangi orderlar yo‘q, sync kerak emas");
      return;
    }

    // Global DB ga yozamiz
    await GlobalOrder.insertMany(unsyncedOrders);

    // Lokal DB dagilarni synced qilib belgilaymiz
    await Order.updateMany(
      { _id: { $in: unsyncedOrders.map((o) => o._id) } },
      { $set: { synced: true } }
    );

    console.log(`🌍 ${unsyncedOrders.length} ta order global DB ga sync qilindi!`);
  } catch (err) {
    console.error("❌ Sync xatolik:", err.message);
  }
};

module.exports = syncOrders;
