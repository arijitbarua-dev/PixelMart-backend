import express from "express";
import {
  getAllProducts,
  getProductById,
  getPublicSellerProfile,
} from "./controller.js";

const router = express.Router();

// Public product routes return only approved products without private storage keys
router.get("/", getAllProducts);
router.get("/seller/:sellerId", getPublicSellerProfile);
router.get("/:id", getProductById);

export default router;
