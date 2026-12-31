import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  createBuyerReview,
  deleteBuyerReview,
  getBuyerOverview,
  getBuyerProfile,
  getBuyerPurchaseById,
  getBuyerPurchases,
  getBuyerReviews,
  updateBuyerProfile,
  updateBuyerReview,
} from "./controller.js";

const router = express.Router();

router.use(verifyToken);

router.get("/overview", getBuyerOverview);
router.get("/purchases", getBuyerPurchases);
router.get("/purchases/:id", getBuyerPurchaseById);
router.get("/reviews", getBuyerReviews);
router.post("/reviews", createBuyerReview);
router.patch("/reviews/:id", updateBuyerReview);
router.delete("/reviews/:id", deleteBuyerReview);
router.get("/profile", getBuyerProfile);
router.put("/profile", updateBuyerProfile);

export default router;

