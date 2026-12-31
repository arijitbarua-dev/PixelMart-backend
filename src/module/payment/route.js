import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyGatewayPayment } from "./controller.js";

const router = express.Router();

// Only a payment verified by the server can mark an order as paid
router.post("/verify", verifyToken, verifyGatewayPayment);

export default router;

