const mongoose = require("mongoose");
const OrderSchema = require("./Order").schema;

let GlobalOrder; // 🔥 cache

// 🔥 async qilib export qilamiz
module.exports = async function getGlobalOrderModel() {
  if (GlobalOrder) return GlobalOrder;

  const globalConn = await mongoose
    .createConnection(
      "mongodb+srv://bekicomdev_db_user:XzdrEyutu8d0iBfa@cluster0.wqmsu9l.mongodb.net/global_orders",
      {
        useNewUrlParser: true,
        useUnifiedTopology: true,
      }
    )
    .asPromise(); // 🔥 ENG MUHIM JOY

  console.log("✅ Global MongoDB ulandi");

  GlobalOrder = globalConn.model("GlobalOrder", OrderSchema);
  return GlobalOrder;
};
