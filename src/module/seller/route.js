import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import {
  applyToBecomeSeller,
  archiveSellerProduct,
  createSellerProduct,
  deleteSellerProduct,
  getMySellerApplicationStatus,
  getMySellerProductById,
  getMySellerProducts,
  getSellerEarnings,
  getSellerOverview,
  getSellerProfile,
  getSellerReviews,
  getSellerSales,
  updateSellerProduct,
  updateSellerProfile,
  uploadSellerProductFile,
} from "./controller.js";

const router = express.Router();

// Buyer -> Become a Seller application routes (requires logged-in user)
router.post("/apply", verifyToken, applyToBecomeSeller);
router.get("/application-status", verifyToken, getMySellerApplicationStatus);

// Seller Dashboard routes (requires verified seller role)
router.get("/overview", verifyToken, verifySeller, getSellerOverview);
router.post("/products/upload-file", verifyToken, verifySeller, uploadSellerProductFile);
router.post("/products", verifyToken, verifySeller, createSellerProduct);
router.get("/products", verifyToken, verifySeller, getMySellerProducts);
router.get("/products/:id", verifyToken, verifySeller, getMySellerProductById);
router.put("/products/:id", verifyToken, verifySeller, updateSellerProduct);
router.patch("/products/:id/archive", verifyToken, verifySeller, archiveSellerProduct);
router.delete("/products/:id", verifyToken, verifySeller, deleteSellerProduct);

router.get("/sales", verifyToken, verifySeller, getSellerSales);
router.get("/earnings", verifyToken, verifySeller, getSellerEarnings);
router.get("/reviews", verifyToken, verifySeller, getSellerReviews);

router.get("/profile", verifyToken, verifySeller, getSellerProfile);
router.put("/profile", verifyToken, verifySeller, updateSellerProfile);

export default router;

