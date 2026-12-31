import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  createStripeCheckout,
  downloadPrivateProductFile,
  getPaymentOrderSummary,
  getSignedProductDownloadLink,
  verifyStripePayment,
} from "./controller.js";

const router = express.Router();

router.post("/checkout", verifyToken, createStripeCheckout);
router.post("/verify-stripe", verifyToken, verifyStripePayment);
router.get("/order/:orderId", verifyToken, getPaymentOrderSummary);
router.get("/download/:productId", verifyToken, getSignedProductDownloadLink);
router.get("/file", downloadPrivateProductFile);

export default router;
