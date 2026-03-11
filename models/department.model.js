const mongoose = require("mongoose");

const departmentSchema = new mongoose.Schema(
  {
    title: {
      type: String,
  
      trim: true,
    },
    warehouse: {
      type: String,
    
      trim: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Department", departmentSchema);
