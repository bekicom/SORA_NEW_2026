const Food = require("../models/Food");
const axios = require("axios");

/* =========================
   ➕ CREATE FOOD
========================= */
const createFood = async (req, res) => {
  try {
    const { name, price, category, subcategory, unit, soni, expiration } =
      req.body;

    if (!name || price == null || !category || !unit || soni == null) {
      return res.status(400).json({
        message: "Majburiy maydonlar to‘liq emas",
      });
    }

    const food = await Food.create({
      name,
      price,
      category,
      subcategory: subcategory || "",
      unit,
      soni,
      expiration: expiration || null,
    });

    res.status(201).json({
      message: "✅ Taom muvaffaqiyatli yaratildi",
      food,
    });
  } catch (error) {
    res.status(500).json({
      message: "Server xatoligi",
      error: error.message,
    });
  }
};

/* =========================
   📋 GET ALL FOODS
========================= */
const getAllFoods = async (req, res) => {
  try {
    const foods = await Food.find()
      .populate("category", "title")
      .sort({ createdAt: -1 });

    res.json({ foods });
  } catch (error) {
    res.status(500).json({
      message: "Server xatoligi",
      error: error.message,
    });
  }
};

/* =========================
   🔄 UPDATE FOOD
========================= */
const updateFood = async (req, res) => {
  try {
    const { name, price, category, subcategory, unit, soni, expiration } =
      req.body;

    if (!name || price == null || !category || !unit || soni == null) {
      return res.status(400).json({
        message: "Majburiy maydonlar to‘liq emas",
      });
    }

    const updated = await Food.findByIdAndUpdate(
      req.params.id,
      {
        name,
        price,
        category,
        subcategory: subcategory || "",
        unit,
        soni,
        expiration: expiration || null,
      },
      { new: true, runValidators: true },
    );

    if (!updated) {
      return res.status(404).json({ message: "Taom topilmadi" });
    }

    res.json({
      message: "✅ Taom yangilandi",
      food: updated,
    });
  } catch (error) {
    res.status(500).json({
      message: "Server xatoligi",
      error: error.message,
    });
  }
};

/* =========================
   ❌ DELETE FOOD
========================= */
const deleteFood = async (req, res) => {
  try {
    const deleted = await Food.findByIdAndDelete(req.params.id);

    if (!deleted) {
      return res.status(404).json({ message: "Taom topilmadi" });
    }

    res.json({ message: "🗑 Taom o‘chirildi" });
  } catch (error) {
    res.status(500).json({
      message: "Server xatoligi",
      error: error.message,
    });
  }
};

/* =========================
   🌍 SYNC FROM GLOBAL
========================= */
const syncFromGlobal = async (req, res) => {
  try {
    const branch_code = process.env.SHOP_NAME;

    if (!branch_code) {
      return res.status(400).json({
        success: false,
        message: "SHOP_NAME env ichida berilmagan",
      });
    }

    const response = await axios.get(
      `${process.env.GLOBAL_API_URL}/api/global/stock/${branch_code}`,
    );

    const products = response.data?.data || [];
    let created = 0;
    let skipped = 0;

    for (const p of products) {
      const priceFromGlobal = Number(p.narx ?? p.narxi ?? p.price ?? 0);

      const exists = await Food.findOne({ name: p.mahsulot });
      if (exists) {
        // Agar lokalda narx yo‘q bo‘lsa (yoki 0 bo‘lsa), global narx bilan to‘ldiramiz
        if ((exists.price == null || exists.price === 0) && priceFromGlobal > 0) {
          exists.price = priceFromGlobal;
          await exists.save();
        }

        skipped++;
        continue;
      }

      await Food.create({
        name: p.mahsulot,
        price: Number.isFinite(priceFromGlobal) ? priceFromGlobal : 0,
        category: null,
        subcategory: "",
        unit: p.birlik || "dona",
        soni: 0,
        expiration: null,
      });

      created++;
    }

    return res.json({
      success: true,
      message: "✅ Globaldan mahsulot nomlari dokonga tushdi",
      branch_code,
      created,
      skipped,
    });
  } catch (err) {
    console.error("syncFromGlobal error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Global sync xatosi",
      error: err.message,
    });
  }
};



/* ========================= */
module.exports = {
  createFood,
  getAllFoods,
  updateFood,
  deleteFood,
  syncFromGlobal,
};
