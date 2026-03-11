const mongoose = require("mongoose");

const foodSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
    },
    price: {
      type: Number,
      min: [0, "Narx manfiy bo‘lishi mumkin emas"],
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      trim: true,
    },
    subcategory: {
      type: String, // Subkategoriya nomi matn bo‘lib keladi
      default: "",
    },
    // department_id: {
    //   type: mongoose.Schema.Types.ObjectId,
    //   ref: "Department",
    //   required: false,
    // },
    warehouse: {
      type: String,
    },
    unit: {
      type: String,
      enum: [
        "dona",
        "kg",
        "litr",
        "metr",
        "gramm",
        "sm",
        "quti",
        "ta",
        "kg",
        "g",
        "l",
        "ml",
        "m",
        "sm",
        "m2",
        "m3",
        "qop",
        "quti",
      ],
    },

    // 🟢 1. Skladdagi mavjud soni
    soni: {
      type: Number,
      min: [0, "Soni manfiy bo‘lishi mumkin emas"],
      default: 0,
    },

    // 🟢 2. Yaroqlilik muddati (sana formatida)
    expiration: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

module.exports = mongoose.model("Food", foodSchema);
