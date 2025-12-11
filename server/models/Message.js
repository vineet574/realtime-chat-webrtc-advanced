import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: "Room", required: true },
    sender: { type: String, required: true },
    text: { type: String },
    type: { type: String, enum: ["text", "file"], default: "text" },
    fileName: { type: String },
    fileData: { type: String },
    readBy: [{ type: String }]
  },
  { timestamps: true }
);

export default mongoose.model("Message", messageSchema);
