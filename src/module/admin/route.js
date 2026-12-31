import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import {
  deleteAdminProduct,
  deleteAdminUser,
  getAdminOrderDetail,
  getAdminOrders,
  getAdminOverview,
  getAdminPayments,
  getAdminProductDetail,
  getAdminProducts,
  getAdminReviews,
  getAdminSellerApplications,
  getAdminUserDetails,
  getAdminUsers,
  removeAdminReview,
  reviewSellerApplication,
  toggleAdminUserBlock,
  updateAdminProductStatus,
  updateAdminUserRole,
} from "./controller.js";

const router = express.Router();

router.use(verifyToken, verifyAdmin);

router.get("/overview", getAdminOverview);

// Seller Applications
router.get("/sellers", getAdminSellerApplications);
router.patch("/sellers/:id", reviewSellerApplication);

// Products Moderation
router.get("/products", getAdminProducts);
router.get("/products/:id", getAdminProductDetail);
router.patch("/products/:id/status", updateAdminProductStatus);
router.delete("/products/:id", deleteAdminProduct);

// Users Management
router.get("/users", getAdminUsers);
router.get("/users/:id", getAdminUserDetails);
router.patch("/users/:id/role", updateAdminUserRole);
router.patch("/users/:id/block", toggleAdminUserBlock);
router.delete("/users/:id", deleteAdminUser);

// Orders & Payments (read-only for admins; payments are verified server-side only)
router.get("/orders", getAdminOrders);
router.get("/orders/:id", getAdminOrderDetail);
router.get("/payments", getAdminPayments);

// Reviews Moderation
router.get("/reviews", getAdminReviews);
router.delete("/reviews/:id", removeAdminReview);

export default router;

