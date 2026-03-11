const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema(
  {
    food_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Food",
      required: true,
    },
    name: { type: String, required: true },
    price: { type: Number, required: true },
    quantity: { type: Number, default: 1 },
    category_name: String,
    printer_id: mongoose.Schema.Types.ObjectId,
    printer_ip: String,
    printer_name: String,
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    daily_order_number: { type: Number,  },
    order_date: { type: String},
    table_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Table",
      required: true,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    items: [orderItemSchema],
    status: {
      type: String,
      enum: [
        "pending",
        "preparing",
        "ready",
        "served",
        "completed",
        "paid",
        "cancelled",
      ],
      default: "pending",
    },
    total_price: { type: Number, required: true },
    waiter_percentage: { type: Number, default: 0, min: 0, max: 100 },
    service_amount: { type: Number, default: 0 },
    tax_amount: { type: Number, default: 0 },
    final_total: { type: Number, default: 0 },
    close_reason: { type: String, default: null },
    cancelled_items: [
      {
        food_id: { type: mongoose.Schema.Types.ObjectId, ref: "Food" },
        name: String,
        cancelled_quantity: Number,
        cancelled_amount: Number,
        reason: String,
        notes: String,
        cancelled_by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        cancelled_by_name: String,
        cancelled_at: Date,
      },
    ],
    cancelled_items_count: { type: Number, default: 0 },
    cancelled_total_amount: { type: Number, default: 0 },
    completedAt: Date,
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    paidAt: Date,
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    paymentMethod: {
      type: String,
      enum: ["cash", "card", "click", "transfer", "mixed"],
    },
    paymentAmount: { type: Number, default: 0 },
    changeAmount: { type: Number, default: 0 },
    mixedPaymentDetails: {
      cashAmount: { type: Number, default: 0 },
      cardAmount: { type: Number, default: 0 },
      totalAmount: { type: Number, default: 0 },
      changeAmount: { type: Number, default: 0 },
      breakdown: {
        cash_percentage: { type: String, default: "0.0" },
        card_percentage: { type: String, default: "0.0" },
      },
      timestamp: { type: Date, default: Date.now },
    },
    receiptPrinted: { type: Boolean, default: false },
    receiptPrintedAt: Date,
    receiptPrintedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    kassirNotes: String,
    closedAt: Date,
    table_number: String,
    waiter_name: String,
    synced: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// ❌ Unikal index olib tashlandi
// oldingi qator: orderSchema.index({ order_date: 1, daily_order_number: 1 }, { unique: true });

// qolgan indexlar qoldirilmagan (agar kerak bo‘lsa qo‘shasiz)

// Pre-save middleware
orderSchema.pre("save", async function (next) {
  if (this.isNew && !this.daily_order_number) {
    const today = new Date().toISOString().split("T")[0];
    this.order_date = today;
    const lastOrder = await this.constructor
      .findOne({ order_date: today })
      .sort({ daily_order_number: -1 });
    this.daily_order_number = lastOrder ? lastOrder.daily_order_number + 1 : 1;
  }

  if (this.isModified("status")) {
    const now = new Date();
    if (this.status === "completed" && !this.completedAt) {
      this.completedAt = now;
      this.closedAt = now;
    }
    if (this.status === "paid" && !this.paidAt) this.paidAt = now;
  }

  // Mixed payment validation
  if (this.paymentMethod === "mixed" && this.mixedPaymentDetails) {
    const { cashAmount, cardAmount, totalAmount } = this.mixedPaymentDetails;
    if (cashAmount < 0 || cardAmount < 0)
      return next(
        new Error("Naqd yoki karta summasi manfiy bo'lishi mumkin emas")
      );
    if (Math.abs(totalAmount - (cashAmount + cardAmount)) > 0.01) {
      return next(
        new Error(
          "Naqd va karta summalari jami totalAmount ga teng bo'lishi kerak"
        )
      );
    }
    this.paymentAmount = totalAmount;
    this.mixedPaymentDetails.breakdown.cash_percentage = (
      (cashAmount / totalAmount) *
      100
    ).toFixed(1);
    this.mixedPaymentDetails.breakdown.card_percentage = (
      (cardAmount / totalAmount) *
      100
    ).toFixed(1);
  }
  next();
});

// Static methods
orderSchema.statics.getPendingPayments = async function () {
  return await this.find({ status: "completed" })
    .populate("user_id", "first_name last_name")
    .populate("table_id", "name number")
    .sort({ completedAt: 1 });
};

orderSchema.statics.getDailySalesSummary = async function (date) {
  const targetDate = date || new Date().toISOString().split("T")[0];
  const result = await this.aggregate([
    {
      $match: {
        order_date: targetDate,
        status: { $in: ["completed", "paid"] },
      },
    },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        totalRevenue: { $sum: "$final_total" },
        cashOrders: {
          $sum: { $cond: [{ $eq: ["$paymentMethod", "cash"] }, 1, 0] },
        },
        cardOrders: {
          $sum: { $cond: [{ $eq: ["$paymentMethod", "card"] }, 1, 0] },
        },
        clickOrders: {
          $sum: { $cond: [{ $eq: ["$paymentMethod", "click"] }, 1, 0] },
        },
        transferOrders: {
          $sum: { $cond: [{ $eq: ["$paymentMethod", "transfer"] }, 1, 0] },
        },
        mixedOrders: {
          $sum: { $cond: [{ $eq: ["$paymentMethod", "mixed"] }, 1, 0] },
        },
      },
    },
  ]);
  return (
    result[0] || {
      totalOrders: 0,
      totalRevenue: 0,
      cashOrders: 0,
      cardOrders: 0,
      clickOrders: 0,
      transferOrders: 0,
      mixedOrders: 0,
    }
  );
};

// processPayment method
orderSchema.methods.processPayment = async function (
  paidBy,
  paymentMethod,
  notes,
  paymentData = {}
) {
  console.log("🔍 processPayment called with:", {
    paidBy,
    paymentMethod,
    notes,
    paymentData,
    orderFinalTotal: this.final_total,
    orderNumber: this.daily_order_number,
  });

  if (!["completed", "pending_payment"].includes(this.status)) {
    throw new Error("Faqat yopilgan yoki qayta ochildi zakaz'lar uchun to'lov qabul qilinadi");
  }

  const validMethods = ["cash", "card", "click", "transfer", "mixed"];
  if (!validMethods.includes(paymentMethod)) {
    throw new Error(`Noto'g'ri to'lov usuli: ${paymentMethod}`);
  }

  this.status = "paid";
  this.paidAt = new Date();
  this.paidBy = paidBy;
  this.paymentMethod = paymentMethod;
  if (notes) this.kassirNotes = notes;

  if (paymentMethod === "mixed") {
    if (!paymentData.mixedPayment) {
      throw new Error("Mixed payment ma'lumotlari talab qilinadi");
    }

    const { cashAmount, cardAmount, totalAmount, changeAmount } =
      paymentData.mixedPayment;

    if (cashAmount < 0 || cardAmount < 0) {
      throw new Error("Naqd yoki karta summasi manfiy bo'lishi mumkin emas");
    }
    if (!totalAmount || totalAmount <= 0) {
      throw new Error("Mixed payment: TotalAmount noto'g'ri");
    }
    if (Math.abs(totalAmount - (cashAmount + cardAmount)) > 0.01) {
      throw new Error("Naqd va karta summalari jami totalAmount ga teng bo'lishi kerak!");
    }
    if (totalAmount < this.final_total) {
      throw new Error(`Mixed payment: To'lov summasi yetarli emas! Kerak: ${this.final_total}, Kiritildi: ${totalAmount}`);
    }

    this.mixedPaymentDetails = {
      cashAmount: Number(cashAmount),
      cardAmount: Number(cardAmount),
      totalAmount: Number(totalAmount),
      changeAmount: Number(changeAmount) || 0,
      timestamp: new Date(),
      breakdown: {
        cash_percentage: ((Number(cashAmount) / Number(totalAmount)) * 100).toFixed(1),
        card_percentage: ((Number(cardAmount) / Number(totalAmount)) * 100).toFixed(1),
      },
    };
    this.paymentAmount = Number(totalAmount);
    this.changeAmount = Number(changeAmount) || 0;
  } else {
    let amount = 0;
    let change = 0;

    if (paymentData.paymentAmount !== undefined && paymentData.paymentAmount !== null) {
      amount = Number(paymentData.paymentAmount);
    } else if (paymentData.amount !== undefined && paymentData.amount !== null) {
      amount = Number(paymentData.amount);
    } else {
      amount = Number(paymentData) || 0;
    }

    if (paymentData.changeAmount !== undefined && paymentData.changeAmount !== null) {
      change = Number(paymentData.changeAmount);
    } else if (paymentData.change !== undefined && paymentData.change !== null) {
      change = Number(paymentData.change);
    }

    if (isNaN(amount) || amount <= 0) {
      throw new Error(`To'lov summasi noto'g'ri: ${amount} (${typeof amount})`);
    }

    if (paymentMethod === "cash") {
      if (amount < this.final_total) {
        throw new Error(`Naqd to'lov summasi yetarli emas! Kerak: ${this.final_total}, Kiritildi: ${amount}`);
      }
      this.paymentAmount = amount;
      this.changeAmount = isNaN(change) ? 0 : change;
    } else if (["card", "click", "transfer"].includes(paymentMethod)) {
      this.paymentAmount = this.final_total;
      this.changeAmount = 0;
    }

    this.mixedPaymentDetails = null;
  }

  if (!this.paymentAmount || this.paymentAmount <= 0) {
    throw new Error(`Final validation: To'lov summasi noto'g'ri - ${this.paymentAmount}`);
  }

  return await this.save();
};

orderSchema.methods.markReceiptPrinted = async function (printedBy) {
  this.receiptPrinted = true;
  this.receiptPrintedAt = new Date();
  this.receiptPrintedBy = printedBy;
  return await this.save();
};

orderSchema.set("toJSON", { virtuals: true });
module.exports = mongoose.model("Order", orderSchema);
