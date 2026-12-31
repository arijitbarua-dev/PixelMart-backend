import {
  getApprovedProductsFromDB,
  getApprovedProductByIdFromDB,
} from "./model.js";

function isValidProductId(id) {
  return /^[0-9a-fA-F]{24}$/.test(id);
}

export async function getAllProducts(req, res) {
  try {
    const filter = {};
    if (req.query.category && req.query.category !== "All") {
      filter.category = String(req.query.category);
    }
    if (req.query.q) {
      const q = String(req.query.q).trim();
      filter.$or = [
        { name: { $regex: q, $options: "i" } },
        { sellerName: { $regex: q, $options: "i" } },
        { category: { $regex: q, $options: "i" } },
      ];
    }

    const products = await getApprovedProductsFromDB(filter);
    res.status(200).json(products);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch products", error: error.message });
  }
}

export async function getProductById(req, res) {
  try {
    const { id } = req.params;

    if (!isValidProductId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const product = await getApprovedProductByIdFromDB(id);

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch product", error: error.message });
  }
}
