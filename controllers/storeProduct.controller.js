const Food = require("../models/Food");
// agar model nomi boshqacha bo‘lsa shuni yozasan

exports.getAllProductsSimple = async (req, res) => {
  try {
    const products = await Food.find({})
      .select("name quantity unit") // faqat kerakli fieldlar
      .sort({ name: 1 });

    res.status(200).json({
      success: true,
      count: products.length,
      data: products,
    });
  } catch (error) {
    console.error("❌ getAllProductsSimple error:", error.message);
    res.status(500).json({
      success: false,
      message: "Productlarni olishda xatolik",
      error: error.message,
    });
  }
};
