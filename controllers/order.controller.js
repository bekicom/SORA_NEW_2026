const Order = require("../models/Order");
const Food = require("../models/Food");
const User = require("../models/User");
const Settings = require("../models/Settings");
const Table = require("../models/Table");

// ✅ STOL STATUSINI YANGILASH FUNKSIYASI
const updateTableStatus = async (tableId, status) => {
  try {
    const table = await Table.findByIdAndUpdate(
      tableId,
      { status },
      { new: true }
    ).lean();

    if (!table) {
      return { success: false, error: `Stol topilmadi: ${tableId}` };
    }

    return {
      success: true,
      table,
      message: `Stol statusi yangilandi: ${table.name} -> ${status}`,
    };
  } catch (error) {
    return {
      success: false,
      error: `Stol statusini yangilashda xatolik: ${error.message}`,
    };
  }
};


const closeOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const userId = req.user?.id || req.user?._id || req.user || null;
    console.log("🔍 User info:", {
      req_user: req.user,
      userId: userId,
      headers: req.headers.authorization,
    });

    const order = await Order.findById(orderId)
      .populate("user_id")
      .populate("table_id")
      .populate("items.food_id");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Zakaz topilmadi",
      });
    }

    console.log("📋 Order debug:", {
      order_id: order._id,
      user_id: order.user_id,
      status: order.status,
      existing_service_amount: order.service_amount,
      existing_waiter_percentage: order.waiter_percentage,
      existing_final_total: order.final_total,
    });

    if (["completed", "paid", "cancelled"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Zakaz allaqachon ${order.status} holatida`,
      });
    }

    const settings = await Settings.findOne({ is_active: true }).populate(
      "kassir_printer_id"
    );

    // ✅ Authorization check
    if (
      userId &&
      order.user_id &&
      String(order.user_id._id || order.user_id) !== String(userId) &&
      req.user?.role !== "kassir"
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Faqat buyurtmani ochgan afitsant yoki kassir zakazni yopishi mumkin",
      });
    }

    // 🔒 Admin close uchun sabab talab qilinsin
    if (req.user?.role === "admin") {
      const closeReason = req.body?.close_reason || req.body?.reason;
      if (!closeReason) {
        return res.status(400).json({
          success: false,
          message: "Admin zakazni yopayotganda sababni (close_reason) kiritishi kerak",
        });
      }

      order.close_reason = closeReason;
    }

    const waiter = order.user_id || null;
    const table = order.table_id;

    console.log("📋 Order ma'lumotlari:", {
      order_id: order._id,
      daily_number: order.daily_order_number,
      formatted_number: order.formatted_order_number,
      current_status: order.status,
      table_name: table?.name,
      waiter_name: waiter?.first_name || "Noma'lum",
      items_count: order.items?.length,
    });

    // ✅ TUZATILDI: Order yaratishda hisoblangan ma'lumotlarni ishlatish
    const subtotal = order.total_price;
    let serviceAmount = 0;
    let waiterPercent = 0;
    let waiterAmount = 0;
    let taxAmount = 0;
    let totalAmount = 0;

    // ✅ Agar order yaratishda allaqachon hisoblangan bo'lsa, ularni ishlatish
    if (order.service_amount !== undefined && order.service_amount !== null) {
      serviceAmount = order.service_amount;
      console.log("✅ Mavjud service_amount ishlatildi:", serviceAmount);
    } else {
      // Faqat mavjud bo'lmasa qayta hisoblash
      const servicePercent = settings?.service_percent || 10;
      serviceAmount = Math.round((subtotal * servicePercent) / 100);
      console.log("⚠️ Service_amount qayta hisoblandi:", serviceAmount);
    }

    if (
      order.waiter_percentage !== undefined &&
      order.waiter_percentage !== null
    ) {
      waiterPercent = order.waiter_percentage;
      console.log("✅ Mavjud waiter_percentage ishlatildi:", waiterPercent);
    } else {
      // Faqat mavjud bo'lmasa qayta hisoblash
      waiterPercent = waiter ? Number(waiter.percent) || 0 : 0;
      console.log("⚠️ Waiter_percentage qayta hisoblandi:", waiterPercent);
    }

    // ✅ MUHIM: Waiter amount - bu order yaratishda allaqachon service_amount ga kiritilgan!
    // Alohida waiter_amount yo'q, chunki u service_amount ning bir qismi
    waiterAmount = Math.round((subtotal * waiterPercent) / 100);

    if (order.tax_amount !== undefined && order.tax_amount !== null) {
      taxAmount = order.tax_amount;
    } else {
      taxAmount = 0; // Hozircha soliq yo'q
    }

    if (order.final_total !== undefined && order.final_total !== null) {
      totalAmount = order.final_total;
      console.log("✅ Mavjud final_total ishlatildi:", totalAmount);
    } else {
      // ✅ TUZATILDI: To'g'ri hisoblash
      // Service amount allaqachon waiter percentage ni o'z ichiga oladi
      totalAmount = subtotal + serviceAmount + taxAmount;
      console.log("⚠️ Final_total qayta hisoblandi:", totalAmount);
    }

    console.log("💰 Financial breakdown:", {
      subtotal,
      serviceAmount: `${serviceAmount} (${waiterPercent}% afitsant foizi bilan)`,
      waiterPercent,
      waiterAmount: `${waiterAmount} (bu service_amount ning bir qismi)`,
      taxAmount,
      totalAmount,
      note: "Waiter amount service amount ga allaqachon kiritilgan",
    });

    // ✅ Order statusini yangilash
    order.status = "completed";
    order.completedAt = new Date();
    order.completedBy = userId || waiter?._id || "system";
    order.closedAt = order.completedAt;

    // ✅ Faqat mavjud bo'lmagan qiymatlarni saqlash
    if (order.service_amount === undefined || order.service_amount === null) {
      order.service_amount = serviceAmount;
    }
    if (order.tax_amount === undefined || order.tax_amount === null) {
      order.tax_amount = taxAmount;
    }
    if (
      order.waiter_percentage === undefined ||
      order.waiter_percentage === null
    ) {
      order.waiter_percentage = waiterPercent;
    }
    if (order.final_total === undefined || order.final_total === null) {
      order.final_total = totalAmount;
    }

    await order.save();

    console.log("💾 Order saved with values:", {
      waiter_percentage: order.waiter_percentage,
      service_amount: order.service_amount,
      final_total: order.final_total,
      completedBy: order.completedBy,
    });

    // ✅ Stol statusini bo'sh qilish
    if (order.table_id) {
      const tableUpdateResult = await updateTableStatus(
        order.table_id,
        "bo'sh"
      );
      console.log("📋 Stol statusi yangilash natijasi:", tableUpdateResult);
    }

    // ✅ Table info
    const tableDisplayInfo = table
      ? {
          id: table._id,
          name: table.name,
          number: table.number || table.name,
          display_name: table.display_name || table.name,
          status: "bo'sh",
        }
      : {
          id: order.table_id,
          name: order.table_number || "Noma'lum",
          number: order.table_number || "Noma'lum",
          display_name: order.table_number || "Noma'lum",
          status: "bo'sh",
        };

    // ✅ TUZATILDI: To'g'ri response structure
    const response = {
      success: true,
      message: "Zakaz yopildi, kassir bo'limiga yuborildi va stol bo'shatildi",

      order: {
        id: order._id,
        daily_order_number: order.daily_order_number,
        formatted_order_number: order.formatted_order_number,
        status: order.status,
        completed_at: order.completedAt,
        completed_by: waiter?.first_name || "System",
        service_amount: order.service_amount,
        tax_amount: order.tax_amount,
        waiter_percentage: order.waiter_percentage,
        final_total: order.final_total,
        order_date: order.order_date,
      },

      table: tableDisplayInfo,

      waiter: {
        id: waiter?._id || null,
        name: waiter?.first_name || "Noma'lum",
        percent: order.waiter_percentage || 0,
        earned_amount: waiterAmount,
        note:
          order.waiter_percentage > 0
            ? `Afitsant ${order.waiter_percentage}% oladi (service_amount ga kiritilgan)`
            : "Afitsant foizi belgilanmagan",
      },

      kassir_workflow: {
        enabled: true,
        status: "pending_payment",
        next_step: "Kassir to'lov qabul qilishi kerak",
        receipt_printed: false,
        auto_print_disabled: true,
      },

      table_status: {
        updated: true,
        previous_status: "band",
        current_status: "bo'sh",
        message: "Stol avtomatik ravishda bo'shatildi",
      },

      totals: {
        subtotal,
        service: `${order.waiter_percentage || 0}% = ${order.service_amount}`,
        tax: `0% = ${order.tax_amount}`,
        waiter_info: `Afitsant foizi service_amount ga kiritilgan`,
        total: order.final_total,
        currency: settings?.currency || "UZS",
        breakdown: {
          food_cost: subtotal,
          service_fee: order.service_amount,
          tax_fee: order.tax_amount,
          waiter_note: "Afitsant foizi service_fee ga kiritilgan",
          grand_total: order.final_total,
        },
      },

      // ✅ Consistency check
      consistency_check: {
        create_time_totals: {
          service_amount: order.service_amount,
          waiter_percentage: order.waiter_percentage,
          final_total: order.final_total,
        },
        close_time_totals: {
          service_amount: serviceAmount,
          waiter_percentage: waiterPercent,
          final_total: totalAmount,
        },
        is_consistent:
          order.service_amount === serviceAmount &&
          order.final_total === totalAmount &&
          order.waiter_percentage === waiterPercent,
        note: "Create va close vaqtidagi hisob-kitoblar bir xil bo'lishi kerak",
      },

      debug: {
        workflow: "using_existing_order_calculations",
        auto_print: false,
        table_status_updated: true,
        calculation_source: "from_order_creation_time",
        user_info: {
          userId: userId,
          req_user_exists: !!req.user,
          waiter_exists: !!waiter,
          waiter_id: waiter?._id || null,
        },
        timestamp: new Date().toISOString(),
      },
    };

    res.status(200).json(response);
  } catch (err) {
    console.error("❌ Zakaz yopishda xatolik:", err);
    res.status(500).json({
      success: false,
      message: "Zakaz yopishda xatolik",
      error: err.message,
      debug: {
        orderId: req.params.orderId,
        user_info: {
          req_user: req.user,
          headers_auth: req.headers.authorization,
        },
        timestamp: new Date().toISOString(),
      },
    });
  }
};



const createOrder = async (req, res) => {
  try {
    const { table_id, user_id: requestedUserId, items, total_price, first_name, notes } = req.body;

    // 🔒 SECURITY: faqat token orqali aniqlangan afitsant yaratishi kerak
    // adminga ruxsat bersak, u requestda boshqa user_id yuborishi mumkin
    const tokenUserId = req.user?.id;
    const isAdmin = req.user?.role === "admin";
    const user_id = isAdmin && requestedUserId ? requestedUserId : tokenUserId;

    if (!user_id) throw new Error("Afitsant ID kerak (token bazasida topilmadi)");
    if (!table_id) throw new Error("Stol ID kerak");
    if (!items?.length) throw new Error("Kamida bitta taom kerak");
    if (!total_price || total_price <= 0) throw new Error("To‘g‘ri narx kiriting");

    /* =====================
       1️⃣ AFITSANT & STOL
    ===================== */
    const [waiter, table] = await Promise.all([
      User.findById(user_id).lean(),
      Table.findById(table_id).lean(),
    ]);

    if (!waiter) throw new Error("Afitsant topilmadi");
    if (!waiter.is_active) throw new Error("Afitsant faol emas");
    if (!table) throw new Error("Stol topilmadi");

    const waiterPercentage = Number(waiter.percent || 0);
    const tableNumber = table.number || table.name || req.body.table_number;

    /* =====================
       2️⃣ FOODLARNI OLISH
    ===================== */
    const foodIds = items.map((i) => i.food_id);

    const foods = await Food.find({ _id: { $in: foodIds } })
      .populate("category", "title")
      .lean();

    const foodMap = new Map(foods.map((f) => [String(f._id), f]));

    const updatedItems = [];
    const bulkOps = [];
    let calculatedTotal = 0;

    /* =====================
       3️⃣ HISOB & OMBOR
    ===================== */
    for (const { food_id, quantity } of items) {
      const parsedQty = Number(quantity);
      if (!parsedQty || parsedQty <= 0)
        throw new Error(`Noto‘g‘ri miqdor: ${quantity}`);

      const food = foodMap.get(String(food_id));
      if (!food) throw new Error(`Taom topilmadi: ${food_id}`);
      if (food.soni < parsedQty)
        throw new Error(
          `${food.name} yetarli emas. Mavjud: ${food.soni}, so‘ralgan: ${parsedQty}`
        );

      bulkOps.push({
        updateOne: {
          filter: { _id: food._id, soni: { $gte: parsedQty } },
          update: { $inc: { soni: -parsedQty } },
        },
      });

      const itemTotal = +(food.price * parsedQty).toFixed(2);
      calculatedTotal += itemTotal;

      updatedItems.push({
        food_id,
        name: food.name,
        price: food.price,
        quantity: parsedQty,
        unit: food.unit || "dona",
        total: itemTotal,
        category_name: food.category?.title,
      });
    }

    /* =====================
       4️⃣ OMBORNI KAMAYTIRISH
    ===================== */
    if (bulkOps.length) {
      const bulkResult = await Food.bulkWrite(bulkOps);
      if (bulkResult.modifiedCount !== bulkOps.length) {
        throw new Error("Ombor yangilashda xatolik");
      }
    }

    /* =====================
       5️⃣ NARX HISOBI
    ===================== */
    const serviceAmount = +((calculatedTotal * waiterPercentage) / 100).toFixed(2);
    const taxAmount = 0;
    const finalTotal = +(calculatedTotal + serviceAmount + taxAmount).toFixed(2);

    /* =====================
       6️⃣ ORDER YARATISH
    ===================== */
    const newOrder = await Order.create({
      table_id,
      user_id,
      items: updatedItems,
      table_number: tableNumber,
      total_price: calculatedTotal,
      status: "pending",
      waiter_name: first_name || `${waiter.first_name} ${waiter.last_name}`,
      waiter_percentage: waiterPercentage,
      service_amount: serviceAmount,
      tax_amount: taxAmount,
      final_total: finalTotal,
      created_at: new Date(),
      order_type: "dine_in",
      payment_status: "unpaid",
      notes: notes || null,
    });

    /* =====================
       7️⃣ STOL STATUS
    ===================== */
    updateTableStatus(table_id, "band").catch(console.error);

    return res.status(201).json({
      success: true,
      message: "Zakaz muvaffaqiyatli yaratildi",
      order: newOrder,
    });
  } catch (error) {
    console.error("❌ Zakaz yaratishda xatolik:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Zakaz yaratishda xatolik",
    });
  }
};


const processPayment = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { paymentMethod, paymentAmount, changeAmount, mixedPayment, notes } =
      req.body;
    const userId = req.user?.id;
    const userName = req.user?.first_name || "Kassir";

    console.log("💰 To'lov qabul qilish - req.body:", req.body);
    console.log("💰 Payment method received:", paymentMethod);

    const order = await Order.findById(orderId)
      .populate("user_id", "first_name last_name")
      .populate("table_id", "name number")
      .populate("completedBy", "first_name last_name");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Zakaz topilmadi",
      });
    }

    if (!["completed", "pending_payment"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message:
          "Faqat yopilgan yoki qayta ochilgan zakazlar uchun to'lov qabul qilish mumkin",
        current_status: order.status,
      });
    }

    // ✅ Payment method aniqlash
    let actualPaymentMethod = paymentMethod;
    if (req.body.paymentData?.paymentMethod) {
      actualPaymentMethod = req.body.paymentData.paymentMethod;
    }

    const validPaymentMethods = ["cash", "card", "click", "transfer", "mixed"];
    if (!validPaymentMethods.includes(actualPaymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Noto'g'ri to'lov usuli",
        received_method: actualPaymentMethod,
        valid_methods: validPaymentMethods,
      });
    }

    // ✅ Mixed payment validatsiyasi
    if (actualPaymentMethod === "mixed") {
      let mixedPaymentData =
        mixedPayment || req.body.paymentData?.mixedPayment;

      if (!mixedPaymentData) {
        return res.status(400).json({
          success: false,
          message: "Aralash to'lov uchun mixedPayment ma'lumotlari kerak",
        });
      }

      const { cashAmount = 0, cardAmount = 0 } = mixedPaymentData;
      const calculatedTotal = Number(cashAmount) + Number(cardAmount);

      if (calculatedTotal < order.final_total) {
        return res.status(400).json({
          success: false,
          message: `To'lov summasi yetarli emas! Kerak: ${order.final_total}, Kiritildi: ${calculatedTotal}`,
        });
      }
    } else {
      // ✅ Oddiy payment validatsiyasi
      let actualPaymentAmount =
        paymentAmount || req.body.paymentData?.paymentAmount;

      if (!actualPaymentAmount || Number(actualPaymentAmount) <= 0) {
        return res.status(400).json({
          success: false,
          message: "To'lov summasi noto'g'ri yoki kiritilmagan",
          received_amount: actualPaymentAmount,
        });
      }

      if (actualPaymentMethod === "cash") {
        if (Number(actualPaymentAmount) < order.final_total) {
          return res.status(400).json({
            success: false,
            message: `Naqd to'lov summasi yetarli emas! Kerak: ${order.final_total}, Kiritildi: ${actualPaymentAmount}`,
          });
        }
      } else {
        if (Math.abs(Number(actualPaymentAmount) - order.final_total) > 1) {
          return res.status(400).json({
            success: false,
            message: `${actualPaymentMethod} to'lov aniq summa bo'lishi kerak`,
            required: order.final_total,
            provided: actualPaymentAmount,
          });
        }
      }
    }

    // ✅ PaymentData tayyorlash
    const paymentData = {
      paymentMethod: actualPaymentMethod,
      notes: notes || req.body.paymentData?.notes,
    };

    if (actualPaymentMethod === "mixed") {
      const { cashAmount = 0, cardAmount = 0 } =
        mixedPayment || req.body.paymentData?.mixedPayment;
      const calculatedTotal = Number(cashAmount) + Number(cardAmount);

      paymentData.mixedPayment = {
        cashAmount: Number(cashAmount),
        cardAmount: Number(cardAmount),
        totalAmount: calculatedTotal,
        changeAmount:
          Number(changeAmount) ||
          Number(req.body.paymentData?.changeAmount) ||
          0,
      };
      paymentData.paymentAmount = calculatedTotal;
      paymentData.changeAmount =
        Number(changeAmount) || Number(req.body.paymentData?.changeAmount) || 0;
    } else {
      let actualPaymentAmount =
        paymentAmount || req.body.paymentData?.paymentAmount;
      let actualChangeAmount =
        changeAmount || req.body.paymentData?.changeAmount;

      paymentData.paymentAmount = Number(actualPaymentAmount);
      paymentData.changeAmount = Number(actualChangeAmount) || 0;
    }

    // ✅ 1. Order'ga to‘lovni yozish
    await order.processPayment(
      userId,
      actualPaymentMethod,
      paymentData.notes,
      paymentData
    );

    // 🔥 Yangi qo‘shildi: global sync uchun flag
    order.synced = false;
    await order.save();

    // ✅ 2. To‘lovni alohida jadvalga yozish
    let paymentRecord = null;
    try {
      const { savePaymentToDatabase } = require("./paymentController");
      paymentRecord = await savePaymentToDatabase(
        order,
        paymentData,
        userId,
        userName
      );
    } catch (paymentSaveError) {
      console.error(
        "❌ Payment jadvaliga saqlashda xatolik:",
        paymentSaveError
      );
    }

    // ✅ 3. Stolni bo‘shatish
    if (order.table_id) {
      await updateTableStatus(order.table_id, "bo'sh");
    }

    res.status(200).json({
      success: true,
      message: "To'lov muvaffaqiyatli qabul qilindi va stol bo'shatildi",
      order: {
        id: order._id,
        number: order.formatted_order_number,
        status: order.status,
        total: order.final_total,
        payment_method: order.paymentMethod,
        payment_amount: order.paymentAmount,
        change_amount: order.changeAmount,
        paid_at: order.paidAt,
        synced: order.synced, // qo‘shib qo‘ydim
      },
      payment: {
        id: paymentRecord?._id,
        method: actualPaymentMethod,
        amount: order.final_total,
        payment_amount: order.paymentAmount,
        change_amount: order.changeAmount,
        currency: "UZS",
        notes: paymentData.notes || null,
        processed_at: order.paidAt,
        processed_by: userId,
      },
      waiter: {
        name: order.user_id?.first_name,
        completed_by: order.completedBy?.first_name,
      },
      table: {
        number: order.table_id?.number || order.table_number,
        name: order.table_id?.name,
        status: "bo'sh",
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("❌ To'lov qabul qilishda xatolik:", err);
    res.status(500).json({
      success: false,
      message: "To'lov qabul qilishda xatolik",
      error: err.message,
    });
  }
};




const printReceiptForKassir = async (req, res) => {
  try {
    const { orderId } = req.params;
    const userId = req.user?.id;

    console.log("🧾 Kassir chek chiqarish:", orderId);

    const order = await Order.findById(orderId)
      .populate("user_id")
      .populate("table_id")
      .populate("completedBy", "first_name last_name");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Zakaz topilmadi",
      });
    }

    if (!["completed", "paid"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: "Faqat yopilgan zakaz'lar uchun chek chiqarish mumkin",
        current_status: order.status,
      });
    }

    const settings = await Settings.findOne({ is_active: true }).populate(
      "kassir_printer_id"
    );
    const waiter = order.user_id;
    const table = order.table_id;

    const tableDisplayInfo = table
      ? {
          number: table.number || table.name,
          display_name: table.display_name || table.name,
        }
      : {
          number: order.table_number || "Noma'lum",
          display_name: order.table_number || "Noma'lum",
        };

    const receiptData = {
      restaurant_name: settings?.restaurant_name || "SORA RESTAURANT",
      address: settings?.address || "",
      phone: settings?.phone || "",
      email: settings?.email || "",
      website: settings?.website || "",

      order_id: order._id.toString(),
      daily_order_number: order.daily_order_number,
      formatted_order_number: order.formatted_order_number,

      table_number: tableDisplayInfo.number,
      table_display: tableDisplayInfo.display_name,

      date: order.completedAt
        ? order.completedAt.toLocaleString("uz-UZ")
        : new Date().toLocaleString("uz-UZ"),
      waiter_name: waiter?.first_name || order.waiter_name || "Afitsant",

      items: (order.items || []).map((item) => ({
        name: item.name || "Unknown Item",
        quantity: item.quantity || 1,
        price: item.price || 0,
        total: (item.quantity || 1) * (item.price || 0),
      })),

      subtotal: order.total_price,
      service_amount: order.service_amount || 0,
      tax_amount: order.tax_amount || 0,
      total_amount: order.final_total || order.total_price,

      currency: settings?.currency || "UZS",
      footer_text: settings?.footer_text || "Rahmat!",
      show_qr: settings?.show_qr || false,
      type: "kassir_receipt",

      printed_by_kassir: true,
      print_time: new Date().toISOString(),
      kassir_printer_ip: settings?.kassir_printer_ip,
    };

    console.log("🖨️ Kassir chek chiqarish:", {
      order_number: receiptData.formatted_order_number,
      printer_ip: settings?.kassir_printer_ip,
      kassir_user: userId,
    });

    const receiptResult = await printReceiptToKassir(receiptData);

    if (receiptResult.success) {
      await order.markReceiptPrinted(userId);
      console.log("✅ Receipt printed status yangilandi");
    }

    const response = {
      success: receiptResult.success,
      message: receiptResult.success
        ? "Kassir cheki muvaffaqiyatli chiqarildi"
        : "Kassir cheki chiqarishda xatolik",
      error: receiptResult.error || null,

      order: {
        id: order._id,
        number: order.formatted_order_number,
        status: order.status,
        total: order.final_total,
        receipt_printed: receiptResult.success,
      },

      printer: {
        ip: receiptResult.printer_ip,
        name: settings?.kassir_printer_id?.name || "Kassir Printer",
      },

      timestamp: new Date().toISOString(),
    };

    res.status(200).json(response);
  } catch (err) {
    console.error("❌ Kassir chek chiqarishda xatolik:", err);
    res.status(500).json({
      success: false,
      message: "Kassir chek chiqarishda xatolik",
      error: err.message,
    });
  }
};

// ✅ COMPLETED ORDERS
const getCompletedOrders = async (req, res) => {
  try {
    const { date, startDate, endDate, paid, current_user_only } = req.query;
    const userId = req.user?.id;

    // 🔹 Sana diapazoni
    let queryStartDate, queryEndDate;
    if (date) {
      queryStartDate = date;
      queryEndDate = date;
    } else if (startDate && endDate) {
      queryStartDate = startDate;
      queryEndDate = endDate;
    } else {
      const today = new Date().toISOString().split("T")[0];
      queryStartDate = today;
      queryEndDate = today;
    }

    // 🔹 Query
    let query = {
      order_date: { $gte: queryStartDate, $lte: queryEndDate },
      status:
        paid !== undefined
          ? paid === "true"
            ? "paid"
            : "completed"
          : { $in: ["completed", "paid"] },
    };
    if (current_user_only === "true" && userId) {
      query.user_id = userId;
    }

    // 🔹 Asosiy so‘rov (faqat kerakli fieldlar)
    const orders = await Order.find(query)
      .select(
        "formatted_order_number table_number waiter_name items total_price service_amount tax_amount final_total completedAt paidAt status receiptPrinted paymentMethod order_date"
      )
      .populate("user_id", "first_name")
      .populate("table_id", "name number")
      .populate("completedBy", "first_name")
      .populate("paidBy", "first_name")
      .sort({ completedAt: -1 })
      .limit(200)
      .lean();

    // 🔹 Statistikalarni MongoDB tarafida tez olish
    const stats = await Order.aggregate([
      { $match: query },
      {
        $group: {
          _id: "$paymentMethod",
          totalAmount: { $sum: "$final_total" },
          count: { $sum: 1 },
        },
      },
    ]);

    // Statistikani formatlash
    const paymentStats = stats.reduce((acc, s) => {
      acc.by_method[s._id || "not_paid"] = s.count;
      if (s._id) {
        acc[`total_${s._id}`] = s.totalAmount;
      }
      return acc;
    }, { by_method: {} });

    // 🔹 Umumiy summani hisoblash
    const totalAmount = orders.reduce(
      (sum, o) => sum + (o.final_total || o.total_price || 0),
      0
    );

    res.status(200).json({
      success: true,
      orders: orders.map((o) => ({
        id: o._id,
        orderNumber: o.formatted_order_number,
        tableNumber: o.table_number,
        waiterName: o.waiter_name,
        itemsCount: o.items?.length || 0,
        subtotal: o.total_price,
        serviceAmount: o.service_amount || 0,
        taxAmount: o.tax_amount || 0,
        finalTotal: o.final_total || o.total_price,
        completedAt: o.completedAt,
        paidAt: o.paidAt,
        status: o.status,
        receiptPrinted: o.receiptPrinted || false,
        paymentMethod: o.paymentMethod,
        paidBy: o.paidBy?.first_name || "Kassir",
        completedBy: o.completedBy?.first_name || o.waiter_name,
        items: o.items || [],
        order_date: o.order_date,
      })),
      total_count: orders.length,
      total_amount: totalAmount,
      filter: {
        start_date: queryStartDate,
        end_date: queryEndDate,
        status:
          paid === "true" ? "paid" : paid === "false" ? "completed" : "all",
        current_user_only: current_user_only === "true",
        user_id: current_user_only === "true" ? userId : "all",
      },
      payment_stats: paymentStats,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("❌ Completed orders xatolik:", err.message);
    res.status(500).json({
      success: false,
      message: "Completed orders olishda xatolik",
      error: err.message,
    });
  }
};


const getPendingPayments = async (req, res) => {
  try {
    // 🔹 Query
    const query = { status: { $in: ["completed", "ready_for_payment"] } };

    // 🔹 Asosiy ma’lumotlarni olish (faqat kerakli fieldlar)
    const orders = await Order.find(query)
      .select(
        "formatted_order_number table_number waiter_name items total_price service_amount tax_amount final_total completedAt status receiptPrinted paymentMethod kassirNotes customerCount specialRequests createdAt order_date waiter_percentage"
      )
      .populate("user_id", "first_name")
      .populate("table_id", "name number")
      .populate("items.food_id", "name category price image")
      .sort({ completedAt: -1 })
      .lean();

    // 🔹 Statistikani Mongo tarafida olish
    const stats = await Order.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalItems: { $sum: { $size: "$items" } },
          totalAmount: { $sum: "$final_total" },
          avgOrderValue: { $avg: "$final_total" },
          oldestOrder: { $min: "$completedAt" },
        },
      },
    ]);

    const aggStats = stats[0] || {
      totalOrders: 0,
      totalItems: 0,
      totalAmount: 0,
      avgOrderValue: 0,
      oldestOrder: null,
    };

    const response = {
      success: true,
      pending_orders: orders.map((order) => ({
        id: order._id,
        orderNumber: order.formatted_order_number,
        tableNumber:
          order.table_number || order.table_id?.number || order.table_id?.name,
        waiterName: order.waiter_name || order.user_id?.first_name,
        itemsCount: order.items?.length || 0,

        // 🔹 Taomlar
        items: (order.items || []).map((item) => ({
          food_id: item.food_id?._id || item.food_id,
          name: item.name || item.food_id?.name || "Noma’lum taom",
          price: item.price || item.food_id?.price || 0,
          quantity: item.quantity || 1,
          total: item.total || (item.price || 0) * (item.quantity || 1),
          category_name: item.category_name || item.food_id?.category || "Kategoriya",
          image: item.food_id?.image || null,
          special_instructions: item.special_instructions || null,
        })),

        subtotal: order.total_price,
        serviceAmount: order.service_amount || 0,
        taxAmount: order.tax_amount || 0,
        finalTotal: order.final_total || order.total_price,
        completedAt: order.completedAt,
        status: order.status,
        receiptPrinted: order.receiptPrinted || false,
        paymentMethod: order.paymentMethod,
        kassirNotes: order.kassirNotes,

        customerCount: order.customerCount || 1,
        specialRequests: order.specialRequests || null,
        createdAt: order.createdAt,
        order_date: order.order_date,

        waiter: {
          id: order.user_id?._id,
          name: order.user_id?.first_name || order.waiter_name,
          percentage: order.waiter_percentage || 0,
        },

        table: {
          id: order.table_id?._id,
          name: order.table_id?.name || order.table_number,
          number: order.table_id?.number || order.table_number,
        },
      })),

      total_pending: aggStats.totalOrders,
      total_amount: aggStats.totalAmount,
      currency: "UZS",
      timestamp: new Date().toISOString(),

      statistics: {
        total_orders: aggStats.totalOrders,
        total_items: aggStats.totalItems,
        avg_order_value: Math.round(aggStats.avgOrderValue || 0),
        oldest_order: aggStats.oldestOrder,
      },
    };

    res.status(200).json(response);
  } catch (err) {
    console.error("❌ Pending payments xatolik:", err.message);
    res.status(500).json({
      success: false,
      message: "Pending payments olishda xatolik",
      error: err.message,
    });
  }
};


// ✅ DAILY SALES SUMMARY

// ===== DAILY SALES SUMMARY =====
const getDailySalesSummary = async (req, res) => {
  try {
    const { date } = req.query;
    const targetDate = date || new Date().toISOString().split("T")[0]; // YYYY-MM-DD

    console.log("📈 Daily sales summary:", targetDate);

    // 1. Umumiy tushum va to‘lov turlari
    const paymentStats = await Order.aggregate([
      {
        $match: {
          order_date: targetDate,
          status: { $in: ["completed", "paid"] },
        },
      },
      {
        $group: {
          _id: "$paymentMethod",
          totalAmount: { $sum: "$final_total" },
          count: { $sum: 1 },
        },
      },
    ]);

    const formattedPaymentStats = paymentStats.reduce(
      (acc, p) => {
        acc.methods[p._id || "unknown"] = {
          count: p.count,
          total: p.totalAmount,
        };
        acc.totalRevenue += p.totalAmount;
        acc.totalOrders += p.count;
        return acc;
      },
      { totalRevenue: 0, totalOrders: 0, methods: {} }
    );

    // 2. Afitsiantlar bo‘yicha statistikalar
    const waiterStats = await Order.aggregate([
      {
        $match: {
          order_date: targetDate,
          status: { $in: ["completed", "paid"] },
        },
      },
      {
        $group: {
          _id: "$user_id",
          totalOrders: { $sum: 1 },
          totalRevenue: { $sum: "$final_total" },
          waiterPercentage: { $avg: "$waiter_percentage" },
          serviceEarned: { $sum: "$service_amount" },
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "waiter",
        },
      },
      { $unwind: "$waiter" },
      {
        $project: {
          waiterId: "$waiter._id",
          waiterName: {
            $concat: ["$waiter.first_name", " ", "$waiter.last_name"],
          },
          totalOrders: 1,
          totalRevenue: 1,
          waiterPercentage: 1,
          serviceEarned: 1,
        },
      },
    ]);

    // 3. Taomlar bo‘yicha statistikalar
    const foodStats = await Order.aggregate([
      {
        $match: {
          order_date: targetDate,
          status: { $in: ["completed", "paid"] },
        },
      },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.food_id",
          name: { $first: "$items.name" },
          totalQuantity: { $sum: "$items.quantity" },
          totalRevenue: {
            $sum: { $multiply: ["$items.price", "$items.quantity"] },
          },
        },
      },
      { $sort: { totalQuantity: -1 } },
    ]);

    res.status(200).json({
      success: true,
      type: "daily",
      date: targetDate,
      payments: formattedPaymentStats,
      waiters: waiterStats,
      foods: foodStats,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("❌ Daily sales summary xatolik:", err);
    res.status(500).json({
      success: false,
      message: "Daily sales summary xatolik",
      error: err.message,
    });
  }
};

// ===== MONTHLY SALES SUMMARY =====
const getMonthlySalesSummary = async (req, res) => {
  try {
    const { month } = req.query; // Format: "YYYY-MM"
    const targetMonth = month || new Date().toISOString().slice(0, 7);

    console.log("📊 Monthly sales summary:", targetMonth);

    // 1. Umumiy tushum va to‘lov turlari
    const paymentStats = await Order.aggregate([
      {
        $match: {
          order_date: { $regex: `^${targetMonth}` }, // faqat shu oy
          status: { $in: ["completed", "paid"] },
        },
      },
      {
        $group: {
          _id: "$paymentMethod",
          totalAmount: { $sum: "$final_total" },
          count: { $sum: 1 },
        },
      },
    ]);

    const formattedPaymentStats = paymentStats.reduce(
      (acc, p) => {
        acc.methods[p._id || "unknown"] = {
          count: p.count,
          total: p.totalAmount,
        };
        acc.totalRevenue += p.totalAmount;
        acc.totalOrders += p.count;
        return acc;
      },
      { totalRevenue: 0, totalOrders: 0, methods: {} }
    );

    // 2. Afitsiantlar bo‘yicha
    const waiterStats = await Order.aggregate([
      {
        $match: {
          order_date: { $regex: `^${targetMonth}` },
          status: { $in: ["completed", "paid"] },
        },
      },
      {
        $group: {
          _id: "$user_id",
          totalOrders: { $sum: 1 },
          totalRevenue: { $sum: "$final_total" },
          waiterPercentage: { $avg: "$waiter_percentage" },
          serviceEarned: { $sum: "$service_amount" },
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "waiter",
        },
      },
      { $unwind: "$waiter" },
      {
        $project: {
          waiterId: "$waiter._id",
          waiterName: {
            $concat: ["$waiter.first_name", " ", "$waiter.last_name"],
          },
          totalOrders: 1,
          totalRevenue: 1,
          waiterPercentage: 1,
          serviceEarned: 1,
        },
      },
    ]);

    // 3. Taomlar bo‘yicha
    const foodStats = await Order.aggregate([
      {
        $match: {
          order_date: { $regex: `^${targetMonth}` },
          status: { $in: ["completed", "paid"] },
        },
      },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.food_id",
          name: { $first: "$items.name" },
          totalQuantity: { $sum: "$items.quantity" },
          totalRevenue: {
            $sum: { $multiply: ["$items.price", "$items.quantity"] },
          },
        },
      },
      { $sort: { totalQuantity: -1 } },
    ]);

    res.status(200).json({
      success: true,
      type: "monthly",
      month: targetMonth,
      payments: formattedPaymentStats,
      waiters: waiterStats,
      foods: foodStats,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("❌ Monthly sales summary xatolik:", err);
    res.status(500).json({
      success: false,
      message: "Monthly sales summary xatolik",
      error: err.message,
    });
  }
};

// controllers/order.controller.js
const getSalesSummary = async (req, res) => {
  try {
    const { type = "daily", date, month } = req.query;

    let matchFilter = { status: { $in: ["completed", "paid"] } };
    let label = "";

    if (type === "daily") {
      const targetDate = date || new Date().toISOString().split("T")[0]; // YYYY-MM-DD
      matchFilter.order_date = targetDate;
      label = targetDate;
    } else if (type === "monthly") {
      const targetMonth = month || new Date().toISOString().slice(0, 7); // YYYY-MM
      matchFilter.order_date = { $regex: `^${targetMonth}` };
      label = targetMonth;
    } else {
      return res.status(400).json({
        success: false,
        message: "Noto‘g‘ri type parametri. Faqat 'daily' yoki 'monthly'.",
      });
    }

    console.log(`📊 Sales summary (${type}):`, label);

    // 1️⃣ Umumiy tushum va to‘lovlar
    const paymentStats = await Order.aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: "$paymentMethod",
          totalAmount: { $sum: "$final_total" },
          count: { $sum: 1 },
        },
      },
    ]);

    const formattedPaymentStats = paymentStats.reduce(
      (acc, p) => {
        acc.methods[p._id || "unknown"] = {
          count: p.count,
          total: p.totalAmount,
        };
        acc.totalRevenue += p.totalAmount;
        acc.totalOrders += p.count;
        return acc;
      },
      { totalRevenue: 0, totalOrders: 0, methods: {} }
    );

    // 2️⃣ Afitsiantlar bo‘yicha
    const waiterStats = await Order.aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: "$user_id",
          totalOrders: { $sum: 1 },
          totalRevenue: { $sum: "$final_total" },
          waiterPercentage: { $avg: "$waiter_percentage" },
          serviceEarned: { $sum: "$service_amount" },
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "waiter",
        },
      },
      { $unwind: "$waiter" },
      {
        $project: {
          waiterId: "$waiter._id",
          waiterName: {
            $concat: ["$waiter.first_name", " ", "$waiter.last_name"],
          },
          totalOrders: 1,
          totalRevenue: 1,
          waiterPercentage: 1,
          serviceEarned: 1,
        },
      },
    ]);

    // 3️⃣ Taomlar bo‘yicha
    const foodStats = await Order.aggregate([
      { $match: matchFilter },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.food_id",
          name: { $first: "$items.name" },
          totalQuantity: { $sum: "$items.quantity" },
          totalRevenue: {
            $sum: { $multiply: ["$items.price", "$items.quantity"] },
          },
        },
      },
      { $sort: { totalQuantity: -1 } },
    ]);

    res.status(200).json({
      success: true,
      type,
      label, // agar daily bo‘lsa = "2025-09-21", agar monthly bo‘lsa = "2025-09"
      payments: formattedPaymentStats,
      waiters: waiterStats,
      foods: foodStats,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("❌ Sales summary xatolik:", err);
    res.status(500).json({
      success: false,
      message: "Sales summary xatolik",
      error: err.message,
    });
  }
};






// ✅ QOLGAN FUNKSIYALAR
const getOrdersByTable = async (req, res) => {
  try {
    const { tableId } = req.params;
    const orders = await Order.find({ table_id: tableId }).sort({
      createdAt: -1,
    });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: "Xatolik yuz berdi" });
  }
};

const updateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    // 🔹 Ruxsat etilgan statuslar
    const allowedStatuses = ["pending", "preparing", "ready", "served", "completed"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Noto'g'ri status kiritildi",
        allowed: allowedStatuses,
      });
    }

    // 🔹 Orderni yangilash
    const order = await Order.findByIdAndUpdate(
      orderId,
      { status, updatedAt: new Date() },
      { new: true, runValidators: true, projection: "formatted_order_number status final_total table_number waiter_name" }
    ).lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Zakaz topilmadi",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Status muvaffaqiyatli yangilandi",
      order,
    });
  } catch (err) {
    console.error("❌ Status yangilashda xatolik:", err.message);
    return res.status(500).json({
      success: false,
      message: "Status yangilanishida xatolik",
      error: err.message,
    });
  }
};


const deleteOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findById(orderId);
    if (order && order.table_id) {
      await updateTableStatus(order.table_id, "bo'sh");
      console.log("✅ Zakaz o'chirildi va stol bo'shatildi:", order.table_id);
    }

    await Order.findByIdAndDelete(orderId);
    res.json({
      message: "Zakaz o'chirildi va stol bo'shatildi",
      table_status_updated: true,
    });
  } catch (err) {
    res.status(500).json({ message: "Zakaz o'chirishda xatolik" });
  }
};

const getBusyTables = async (req, res) => {
  try {
    const orders = await Order.find({
      status: { $in: ["pending", "preparing"] },
    });
    const busyTableIds = orders.map((o) => o.table_id.toString());
    res.json(busyTableIds);
  } catch (err) {
    res.status(500).json({ message: "Stollarni olishda xatolik" });
  }
};

const getMyPendingOrders = async (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;

    let query = {};

    if (userRole === "kassir") {
      query = {
        status: { $in: ["pending", "preparing", "ready", "served"] },
      };
    } else {
      query = {
        user_id: userId,
        status: "pending",
      };
    }

    const orders = await Order.find(query)
      .populate("table_id", "name number")
      .populate("user_id", "first_name last_name")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      orders: orders,
      total_count: orders.length,
      user_role: userRole,
    });
  } catch (error) {
    console.error("Orders error:", error);
    res.status(500).json({
      success: false,
      message: "Serverda xatolik yuz berdi",
    });
  }
};

const printReceipt = async (req, res) => {
  return await printReceiptForKassir(req, res);
};

const addItemsToOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { items } = req.body; // [{ food_id, quantity }]
    const userId = req.user?.id;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Kamida bitta taom kerak",
      });
    }

    // 🔹 Orderni olish
    const order = await Order.findById(orderId)
      .populate("table_id", "name number")
      .populate("user_id", "first_name last_name role percent is_active");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Zakaz topilmadi",
      });
    }

    if (!["pending", "preparing", "ready", "served"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: "Bu zakazga qo‘shimcha kiritib bo‘lmaydi",
      });
    }

    // 🔹 Afitsant tekshiruvi
    if (
      String(order.user_id._id) !== String(userId) &&
      req.user?.role !== "kassir"
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Faqat buyurtmani bergan afitsant yoki kassir qo‘shimcha zakaz qo‘shishi mumkin",
      });
    }

    // 🔹 Foodlarni olish
    const foodIds = items.map(i => i.food_id);
    const foods = await Food.find({ _id: { $in: foodIds } })
      .populate("category", "title")
      .lean();

    const foodMap = new Map(foods.map(f => [String(f._id), f]));

    let addedTotal = 0;
    const newItems = [];
    const bulkOps = [];

    for (const { food_id, quantity } of items) {
      const qty = Number(quantity);
      if (!qty || qty <= 0) {
        return res.status(400).json({
          success: false,
          message: "Miqdor noto‘g‘ri",
        });
      }

      const food = foodMap.get(String(food_id));
      if (!food) {
        return res.status(400).json({
          success: false,
          message: `Taom topilmadi: ${food_id}`,
        });
      }

      if (food.soni < qty) {
        return res.status(400).json({
          success: false,
          message: `Taom yetarli emas: ${food.name}`,
        });
      }

      // 🔹 Ombordan kamaytirish (keyin bitta bulkda)
      bulkOps.push({
        updateOne: {
          filter: { _id: food._id },
          update: { $inc: { soni: -qty } },
        },
      });

      const itemTotal = food.price * qty;
      addedTotal += itemTotal;

      // 🔹 Order ichida bo‘lsa qo‘shish
      const existingItem = order.items.find(
        i => String(i.food_id) === String(food_id)
      );

      if (existingItem) {
        existingItem.quantity += qty;
        existingItem.total += itemTotal;
      } else {
        order.items.push({
          food_id,
          name: food.name,
          price: food.price,
          quantity: qty,
          total: itemTotal,
          unit: food.unit || "dona",
          category_name: food.category?.title,
        });
      }

      newItems.push({
        name: food.name,
        quantity: qty,
        price: food.price,
        total: itemTotal,
      });
    }

    // 🔹 Omborni kamaytirish
    if (bulkOps.length) {
      await Food.bulkWrite(bulkOps);
    }

    // 🔹 Summalarni yangilash
    order.total_price += addedTotal;
    order.service_amount = Math.round(
      order.total_price * (order.waiter_percentage / 100)
    );
    order.final_total =
      order.total_price + order.service_amount + (order.tax_amount || 0);

    await order.save();

    // 🔹 Socket xabar (ixtiyoriy)
    req.app.get("io")?.emit("order_items_added", {
      orderId: order._id,
      table: {
        id: order.table_id?._id,
        number: order.table_id?.number,
      },
      new_items: newItems,
    });

    return res.status(200).json({
      success: true,
      message: "Zakazga qo‘shimcha taomlar qo‘shildi",
      order_id: order._id,
      added_items: newItems,
      new_totals: {
        subtotal: order.total_price,
        service_amount: order.service_amount,
        final_total: order.final_total,
      },
    });
  } catch (err) {
    console.error("❌ Qo‘shimcha zakaz qo‘shishda xatolik:", err);
    return res.status(500).json({
      success: false,
      message: "Qo‘shimcha zakaz qo‘shishda xatolik",
      error: err.message,
    });
  }
};


const cancelOrderItem = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { food_id, cancel_quantity, reason, notes } = req.body;

    const userId = req.user?.id;
    const userName = req.user?.first_name || "Foydalanuvchi";
    const userRole = req.user?.role;

    /* =========================
       1️⃣ VALIDATION
    ========================= */
    const cancelQty = Number(cancel_quantity);
    if (!food_id || !cancelQty || cancelQty <= 0 || !reason) {
      return res.status(400).json({
        success: false,
        message: "food_id, miqdor va sabab majburiy",
      });
    }

    /* =========================
       2️⃣ ORDERNI OLISH
    ========================= */
    const order = await Order.findById(orderId)
      .populate("table_id", "name number")
      .populate("user_id", "first_name last_name");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Zakaz topilmadi",
      });
    }

    /* =========================
       3️⃣ STATUS & RUXSAT
    ========================= */
    const cancellableStatuses = ["pending", "preparing", "ready", "served"];
    if (!cancellableStatuses.includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Bu statusdagi zakaz bekor qilinmaydi: ${order.status}`,
      });
    }

    const isOwner =
      String(order.user_id?._id || order.user_id) === String(userId);
    const isCashier = userRole === "kassir";

    if (!isOwner && !isCashier) {
      return res.status(403).json({
        success: false,
        message: "Faqat afitsant yoki kassir bekor qila oladi",
      });
    }

    /* =========================
       4️⃣ ITEMNI TOPISH
    ========================= */
    const itemIndex = order.items.findIndex(
      (i) => String(i.food_id) === String(food_id)
    );

    if (itemIndex === -1) {
      return res.status(404).json({
        success: false,
        message: "Ushbu taom buyurtmada yo‘q",
      });
    }

    const item = order.items[itemIndex];

    if (cancelQty > item.quantity) {
      return res.status(400).json({
        success: false,
        message: `Bekor qilinadigan miqdor katta. Mavjud: ${item.quantity}`,
      });
    }

    /* =========================
       5️⃣ OMBORGA QAYTARISH
    ========================= */
    await Food.findByIdAndUpdate(food_id, {
      $inc: { soni: cancelQty },
    });

    /* =========================
       6️⃣ HISOB-KITOB
    ========================= */
    const cancelledAmount = item.price * cancelQty;

    order.total_price -= cancelledAmount;

    if (cancelQty === item.quantity) {
      order.items.splice(itemIndex, 1);
    } else {
      order.items[itemIndex].quantity -= cancelQty;
      order.items[itemIndex].total =
        order.items[itemIndex].quantity * item.price;
    }

    order.service_amount = Math.round(
      order.total_price * ((order.waiter_percentage || 0) / 100)
    );

    order.final_total =
      order.total_price + order.service_amount + (order.tax_amount || 0);

    /* =========================
       7️⃣ AGAR ITEM QOLMASA
    ========================= */
    if (order.items.length === 0) {
      order.status = "cancelled";

      if (order.table_id) {
        await Table.findByIdAndUpdate(order.table_id, {
          status: "bo'sh",
        });
      }
    }

    /* =========================
       8️⃣ CANCEL LOG
    ========================= */
    order.cancelled_items = order.cancelled_items || [];
    order.cancelled_items.push({
      food_id,
      name: item.name,
      cancelled_quantity: cancelQty,
      cancelled_amount: cancelledAmount,
      reason,
      notes: notes || null,
      cancelled_by: userId,
      cancelled_by_name: userName,
      cancelled_at: new Date(),
    });

    // ✅ Jami bekor qilingan summa + taomlar sonini yangilash
    order.cancelled_items_count = order.cancelled_items.length;
    order.cancelled_total_amount = order.cancelled_items.reduce(
      (sum, it) => sum + (it.cancelled_amount || 0),
      0,
    );

    await order.save();

    /* =========================
       9️⃣ RESPONSE
    ========================= */
    return res.status(200).json({
      success: true,
      message: "Taom muvaffaqiyatli bekor qilindi",
      order: {
        id: order._id,
        status: order.status,
        items_count: order.items.length,
        totals: {
          subtotal: order.total_price,
          service_amount: order.service_amount,
          final_total: order.final_total,
        },
      },
      cancelled_item: {
        food_id,
        name: item.name,
        quantity: cancelQty,
        amount: cancelledAmount,
        reason,
      },
      table_status:
        order.status === "cancelled"
          ? "Stol bo‘shatildi"
          : "Stol o‘zgarishsiz",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("❌ cancelOrderItem error:", err);
    return res.status(500).json({
      success: false,
      message: "Buyurtmani bekor qilishda xatolik",
      error: err.message,
    });
  }
};

// ✅ ZAKAZNI BOSHQA STOLGA KO‘CHIRISH
const moveOrderToAnotherTable = async (req, res) => {
  try {
    const { orderId, newTableId, force = false } = req.body;
    const userId = req.user?.id;
    const userRole = req.user?.role;

    if (!orderId || !newTableId) {
      return res.status(400).json({
        success: false,
        message: "orderId va newTableId majburiy",
      });
    }

    /* =========================
       1️⃣ ORDERNI OLISH
    ========================= */
    const order = await Order.findById(orderId)
      .populate("table_id", "name number")
      .populate("user_id", "first_name last_name");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Zakaz topilmadi",
      });
    }

    /* =========================
       2️⃣ RUXSAT TEKSHIRISH
    ========================= */
    const isOwner =
      String(order.user_id?._id || order.user_id) === String(userId);
    const isCashier = userRole === "kassir";

    if (!isOwner && !isCashier) {
      return res.status(403).json({
        success: false,
        message: "Faqat zakaz egasi yoki kassir ko‘chira oladi",
      });
    }

    /* =========================
       3️⃣ STATUS TEKSHIRISH
    ========================= */
    const movableStatuses = ["pending", "preparing", "ready", "served"];
    if (!movableStatuses.includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Bu statusdagi zakaz ko‘chirilmaydi: ${order.status}`,
      });
    }

    /* =========================
       4️⃣ STOLLAR
    ========================= */
    const oldTableId = String(order.table_id?._id || order.table_id);

    if (String(oldTableId) === String(newTableId)) {
      return res.status(400).json({
        success: false,
        message: "Zakaz allaqachon shu stolda",
      });
    }

    const newTable = await Table.findById(newTableId).select("name number status");
    if (!newTable) {
      return res.status(404).json({
        success: false,
        message: "Yangi stol topilmadi",
      });
    }

    /* =========================
       5️⃣ YANGI STOL BANDMI?
    ========================= */
    if (!force) {
      const activeOnNewTable = await Order.countDocuments({
        table_id: newTableId,
        status: { $in: movableStatuses },
      });

      if (activeOnNewTable > 0) {
        return res.status(400).json({
          success: false,
          message:
            "Yangi stol band. Majburan ko‘chirish uchun force=true yuboring",
        });
      }
    }

    /* =========================
       6️⃣ ORDERNI KO‘CHIRISH
       (asosiy atomik qadam)
    ========================= */
    const prevTableId = oldTableId;

    await Order.findByIdAndUpdate(orderId, {
      table_id: newTableId,
      table_number: newTable.number || newTable.name,
      updatedAt: new Date(),
    });

    /* =========================
       7️⃣ STOL STATUSLARINI YANGILASH
    ========================= */

    // yangi stolni band qilamiz
    await Table.findByIdAndUpdate(newTableId, { status: "band" });

    // eski stolda yana zakaz bormi?
    const remainingOnOldTable = await Order.countDocuments({
      table_id: prevTableId,
      status: { $in: movableStatuses },
    });

    if (remainingOnOldTable === 0) {
      await Table.findByIdAndUpdate(prevTableId, { status: "bo'sh" });
    }

    /* =========================
       8️⃣ SOCKET EVENT
    ========================= */
    req.app.get("io")?.emit("order_table_moved", {
      orderId,
      from_table: prevTableId,
      to_table: newTableId,
      moved_by: {
        id: userId,
        role: userRole,
      },
      timestamp: new Date().toISOString(),
    });

    /* =========================
       9️⃣ RESPONSE
    ========================= */
    return res.status(200).json({
      success: true,
      message: "Zakaz boshqa stolga ko‘chirildi",
      order: {
        id: orderId,
        status: order.status,
        table_number: newTable.number || newTable.name,
      },
      tables: {
        old: {
          id: prevTableId,
          status: remainingOnOldTable === 0 ? "bo'sh" : "band",
        },
        new: {
          id: newTableId,
          status: "band",
        },
      },
    });
  } catch (err) {
    console.error("❌ moveOrder error:", err);

    return res.status(500).json({
      success: false,
      message: "Zakazni ko‘chirishda server xatolik",
      error: err.message,
    });
  }
};


module.exports = {
  createOrder,
  getOrdersByTable,
  updateOrderStatus,
  deleteOrder,
  addItemsToOrder,
  getBusyTables,
  getMyPendingOrders,
  closeOrder,
  printReceipt,
  printReceiptForKassir,
  processPayment,
  getCompletedOrders,
  getPendingPayments,
  getDailySalesSummary,
  updateTableStatus,
  cancelOrderItem,
  moveOrderToAnotherTable,
  getMonthlySalesSummary,
  getSalesSummary
};
