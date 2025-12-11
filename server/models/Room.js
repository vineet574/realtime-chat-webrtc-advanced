import mongoose from "mongoose";

const roomSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    isGroup: { type: Boolean, default: false },
    members: [{ type: String, required: true }]
  },
  { timestamps: true }
);

export default mongoose.model("Room", roomSchema);
