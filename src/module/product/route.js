import express from "express";
import { getAllProducts, getProductById } from "./controller.js";

const router = express.Router();

// Public product routes return only approved products without private storage keys
router.get("/", getAllProducts);
router.get("/:id", getProductById);

export default router;
