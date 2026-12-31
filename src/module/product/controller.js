import {
  countApprovedProductsInDB,
  getApprovedProductByIdFromDB,
  getApprovedProductsFromDB,
  getProductRatingBreakdownAgg,
  getProductReviewsFromDB,
  getPublicSellerFromDB,
} from "./model.js";

function isValidProductId(id) {
  return /^[0-9a-fA-F]{24}$/.test(id);
}

function buildSort(sortKey) {
  switch (sortKey) {
    case "price_asc":
      return { regularPrice: 1 };
    case "price_desc":
      return { regularPrice: -1 };
    case "rating":
      return { averageRating: -1, createdAt: -1 };
    case "popular":
      return { salesCount: -1, createdAt: -1 };
    case "recent":
    default:
      return { createdAt: -1 };
  }
}

export async function getAllProducts(req, res) {
  try {
    const filter = {};

    if (req.query.category) {
      const cats = String(req.query.category)
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (cats.length > 0 && !cats.includes("All")) {
        filter.category = { $in: cats };
      }
    }

    if (req.query.fileType) {
      const types = String(req.query.fileType)
        .split(",")
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean);
      if (types.length > 0) {
        filter.fileType = { $in: types };
      }
    }

    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
    if ((minPrice !== null && Number.isFinite(minPrice)) || (maxPrice !== null && Number.isFinite(maxPrice))) {
      filter.regularPrice = {};
      if (minPrice !== null && Number.isFinite(minPrice)) filter.regularPrice.$gte = minPrice;
      if (maxPrice !== null && Number.isFinite(maxPrice)) filter.regularPrice.$lte = maxPrice;
    }

    if (req.query.rating) {
      const minRating = Number(req.query.rating);
      if (Number.isFinite(minRating) && minRating > 0) {
        filter.averageRating = { $gte: minRating };
      }
    }

    if (req.query.q) {
      const q = String(req.query.q).trim();
      filter.$or = [
        { name: { $regex: q, $options: "i" } },
        { shortDescription: { $regex: q, $options: "i" } },
        { fullDescription: { $regex: q, $options: "i" } },
        { sellerName: { $regex: q, $options: "i" } },
        { tags: { $elemMatch: { $regex: q, $options: "i" } } },
      ];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 12));
    const skip = (page - 1) * limit;
    const sort = buildSort(String(req.query.sort || "recent"));

    const [items, total] = await Promise.all([
      getApprovedProductsFromDB(filter, sort, skip, limit),
      countApprovedProductsInDB(filter),
    ]);

    res.status(200).json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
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

    const [seller, reviews, breakdown, moreFromSeller] = await Promise.all([
      getPublicSellerFromDB(product.sellerId),
      getProductReviewsFromDB(id, 10),
      getProductRatingBreakdownAgg(id),
      getApprovedProductsFromDB(
        { sellerId: product.sellerId, _id: { $ne: product._id } },
        { createdAt: -1 },
        0,
        3
      ),
    ]);

    const ratingCounts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let totalReviews = 0;
    let sumRating = 0;
    for (const row of breakdown) {
      if (row._id >= 1 && row._id <= 5) {
        ratingCounts[row._id] = row.count;
        totalReviews += row.count;
        sumRating += row._id * row.count;
      }
    }
    const averageRating =
      totalReviews > 0
        ? Number((sumRating / totalReviews).toFixed(1))
        : product.averageRating || 0;

    res.status(200).json({
      product,
      seller: seller || { _id: product.sellerId, storeName: product.sellerName },
      reviews,
      ratingSummary: {
        averageRating,
        totalReviews,
        breakdown: ratingCounts,
      },
      moreFromSeller,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch product", error: error.message });
  }
}

export async function getPublicSellerProfile(req, res) {
  try {
    const { sellerId } = req.params;
    const seller = await getPublicSellerFromDB(sellerId);
    if (!seller) {
      return res.status(404).json({ message: "Seller not found" });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(24, Math.max(1, Number(req.query.limit) || 9));
    const skip = (page - 1) * limit;
    const sort = buildSort(String(req.query.sort || "popular"));

    const filter = { sellerId: String(seller._id) };
    const [products, total] = await Promise.all([
      getApprovedProductsFromDB(filter, sort, skip, limit),
      countApprovedProductsInDB(filter),
    ]);

    const ratedProducts = products.filter((p) => (p.averageRating || 0) > 0);
    const averageRating =
      ratedProducts.length > 0
        ? Number(
            (
              ratedProducts.reduce((s, p) => s + (p.averageRating || 0), 0) /
              ratedProducts.length
            ).toFixed(1)
          )
        : 0;

    res.status(200).json({
      seller: {
        ...seller,
        totalProducts: total,
        averageRating,
      },
      products,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to load seller profile",
      error: error.message,
    });
  }
}
