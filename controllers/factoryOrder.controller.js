const axios = require("axios");
const Food = require("../models/Food");

exports.receiveFactoryOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const response = await axios.get(
      `${process.env.GLOBAL_API_URL}/api/global/shop-orders/${orderId}`,
    );

    const order = response.data?.data;

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order topilmadi",
      });
    }

    if (order.status !== "APPROVED") {
      return res.status(400).json({
        success: false,
        message: "Order hali APPROVED emas",
      });
    }

    if (!order.items || order.items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Orderda mahsulot yo‘q",
      });
    }

    /* ===============================
       🔥 HAR BIR ITEMNI QABUL QILAMIZ
    =============================== */
    for (const item of order.items) {
      const soni = Number(item.soni);

      if (!soni || isNaN(soni)) {
        return res.status(400).json({
          success: false,
          message: `${item.product_name} soni noto‘g‘ri`,
        });
      }

      const updated = await Food.findOneAndUpdate(
        { name: item.product_name },
        { $inc: { soni: soni } },
        { new: true },
      );

      if (!updated) {
        await Food.create({
          name: item.product_name,
          unit: item.unit || "dona",
          soni: soni,
        });
      }
    }

    /* ===============================
       🔥 GLOBAL STATUSNI RECEIVE QILAMIZ
    =============================== */
    await axios.patch(
      `${process.env.GLOBAL_API_URL}/api/global/shop-orders/${orderId}/receive`,
    );

    res.json({
      success: true,
      message: "Mahsulotlar qabul qilindi va omborga qo‘shildi ✅",
    });
  } catch (error) {
    console.error(
      "❌ receiveFactoryOrder:",
      error.response?.data || error.message,
    );

    res.status(500).json({
      success: false,
      message: "Receive jarayonida xatolik",
      error: error.response?.data || error.message,
    });
  }
};

exports.getApprovedOrdersForShop = async (req, res) => {
  try {
    const shopName = process.env.SHOP_NAME;

    const response = await axios.get(
      `${process.env.GLOBAL_API_URL}/api/global/shop-orders`,
    );

    const approvedOrders = response.data.data.filter(
      (o) => o.status === "APPROVED" && o.shop_name === shopName,
    );

    res.json({
      success: true,
      count: approvedOrders.length,
      data: approvedOrders,
    });
  } catch (error) {
    console.error("❌ getApprovedOrdersForShop:", error.message);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
