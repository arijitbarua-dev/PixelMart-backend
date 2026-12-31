import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import {
  countBuyerOrdersInDB,
  createReviewInDB,
  deleteReviewInDB,
  getBuyerOrderByIdFromDB,
  getBuyerOrdersFromDB,
  getBuyerProfileFromDB,
  getBuyerReviewsFromDB,
  getReviewByIdFromDB,
  updateBuyerProfileInDB,
  updateReviewInDB,
} from "./model.js";

function isValidObjectId(id) {
  return /^[0-9a-fA-F]{24}$/.test(id);
}

export async function getBuyerOverview(req, res) {
  try {
    const buyerId = req.user.id;
    const [orders, reviews] = await Promise.all([
      getBuyerOrdersFromDB({ buyerId }, 0, 100),
      getBuyerReviewsFromDB(buyerId),
    ]);

    const paidOrders = orders.filter((o) => o.paymentStatus === "paid");
    const totalSpent = paidOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

    const purchasedProducts = [];
    const seen = new Set();
    for (const order of paidOrders) {
      for (const item of order.items || []) {
        if (!seen.has(item.productId)) {
          seen.add(item.productId);
          purchasedProducts.push({
            productId: item.productId,
            title: item.title,
            fileType: item.fileType || "ZIP",
            fileSize: item.fileSize || "—",
            boughtAt: order.createdAt,
          });
        }
      }
    }

    const reviewedIds = new Set(reviews.map((r) => r.productId));
    const waitingForReview = purchasedProducts.filter(
      (p) => !reviewedIds.has(p.productId)
    );

    res.status(200).json({
      totalPurchases: paidOrders.length,
      totalSpent,
      downloadableProducts: purchasedProducts.length,
      reviewsWritten: reviews.length,
      waitingForReviewCount: waitingForReview.length,
      recentPurchases: orders.slice(0, 5),
      recentDownloads: purchasedProducts.slice(0, 3),
      waitingForReview: waitingForReview.slice(0, 4),
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to load buyer overview",
      error: error.message,
    });
  }
}

export async function getBuyerPurchases(req, res) {
  try {
    const filter = { buyerId: req.user.id };

    if (req.query.paymentStatus && req.query.paymentStatus !== "All") {
      filter.paymentStatus = String(req.query.paymentStatus).toLowerCase();
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      filter.$or = [
        { orderCode: { $regex: q, $options: "i" } },
        { "items.title": { $regex: q, $options: "i" } },
      ];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      getBuyerOrdersFromDB(filter, skip, limit),
      countBuyerOrdersInDB(filter),
    ]);

    res.status(200).json({ items, total, page });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch purchases",
      error: error.message,
    });
  }
}

export async function getBuyerPurchaseById(req, res) {
  try {
    const { id } = req.params;
    const order = await getBuyerOrderByIdFromDB(id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.buyerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this order" });
    }
    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch order details",
      error: error.message,
    });
  }
}

export async function getBuyerReviews(req, res) {
  try {
    const buyerId = req.user.id;
    const [reviews, paidOrders] = await Promise.all([
      getBuyerReviewsFromDB(buyerId),
      getBuyerOrdersFromDB({ buyerId, paymentStatus: "paid" }, 0, 100),
    ]);

    const reviewedIds = new Set(reviews.map((r) => r.productId));
    const pendingReviews = [];
    const seen = new Set();

    for (const order of paidOrders) {
      for (const item of order.items || []) {
        if (!reviewedIds.has(item.productId) && !seen.has(item.productId)) {
          seen.add(item.productId);
          pendingReviews.push({
            productId: item.productId,
            title: item.title,
            sellerId: item.sellerId,
            boughtAt: order.createdAt,
          });
        }
      }
    }

    res.status(200).json({ reviews, pendingReviews });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch reviews",
      error: error.message,
    });
  }
}

async function syncProductRating(productId) {
  if (!ObjectId.isValid(productId)) return;
  const stats = await getDB()
    .collection("reviews")
    .aggregate([
      { $match: { productId, removed: { $ne: true } } },
      { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .next();

  await getDB()
    .collection("products")
    .updateOne(
      { _id: new ObjectId(productId) },
      {
        $set: {
          averageRating: stats?.avg ? Number(stats.avg.toFixed(1)) : 0,
          reviewCount: stats?.count || 0,
        },
      }
    );
}

export async function createBuyerReview(req, res) {
  try {
    const { productId, rating, comment } = req.body || {};
    const numRating = Number(rating);

    if (!productId || !String(productId).trim()) {
      return res.status(400).json({ message: "productId is required" });
    }
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5" });
    }
    if (!comment || !String(comment).trim()) {
      return res.status(400).json({ message: "Review comment is required" });
    }

    const pid = String(productId).trim();

    // Check product exists and seller is not reviewing their own product
    if (ObjectId.isValid(pid)) {
      const product = await getDB()
        .collection("products")
        .findOne({ _id: new ObjectId(pid) });
      if (product && product.sellerId === req.user.id) {
        return res.status(403).json({ message: "Sellers cannot review their own products" });
      }
    }

    // Must have a paid order for this product
    const paidOrder = await getDB().collection("orders").findOne({
      buyerId: req.user.id,
      paymentStatus: "paid",
      "items.productId": pid,
    });
    if (!paidOrder) {
      return res.status(403).json({
        message: "You can only review products you have purchased",
      });
    }

    // One review per purchased product
    const existingReview = await getDB().collection("reviews").findOne({
      buyerId: req.user.id,
      productId: pid,
      removed: { $ne: true },
    });
    if (existingReview) {
      return res.status(400).json({
        message: "You have already reviewed this product",
      });
    }

    const orderedItem = (paidOrder.items || []).find((i) => i.productId === pid);

    const doc = {
      buyerId: req.user.id,
      buyerName: req.user.name || req.user.email,
      productId: pid,
      productTitle: orderedItem?.title || "",
      sellerId: orderedItem?.sellerId || "",
      rating: numRating,
      comment: String(comment).trim(),
      removed: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await createReviewInDB(doc);
    await syncProductRating(pid);
    res.status(201).json({ success: true, insertedId: result.insertedId });
  } catch (error) {
    res.status(500).json({
      message: "Failed to post review",
      error: error.message,
    });
  }
}

export async function updateBuyerReview(req, res) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid review ID" });
    }

    const existing = await getReviewByIdFromDB(id);
    if (!existing) {
      return res.status(404).json({ message: "Review not found" });
    }
    if (existing.buyerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this review" });
    }

    const { rating, comment } = req.body || {};
    const updateData = { updatedAt: new Date() };

    if (rating !== undefined) {
      const numRating = Number(rating);
      if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
        return res.status(400).json({ message: "Rating must be between 1 and 5" });
      }
      updateData.rating = numRating;
    }
    if (comment !== undefined) {
      if (!String(comment).trim()) {
        return res.status(400).json({ message: "Review comment cannot be empty" });
      }
      updateData.comment = String(comment).trim();
    }

    await updateReviewInDB(id, updateData);
    await syncProductRating(existing.productId);
    res.status(200).json({ success: true, message: "Review updated" });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update review",
      error: error.message,
    });
  }
}

export async function deleteBuyerReview(req, res) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid review ID" });
    }

    const existing = await getReviewByIdFromDB(id);
    if (!existing) {
      return res.status(404).json({ message: "Review not found" });
    }
    if (existing.buyerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this review" });
    }

    await deleteReviewInDB(id);
    await syncProductRating(existing.productId);
    res.status(200).json({ success: true, message: "Review deleted" });
  } catch (error) {
    res.status(500).json({
      message: "Failed to delete review",
      error: error.message,
    });
  }
}

export async function getBuyerProfile(req, res) {
  try {
    const profile = await getBuyerProfileFromDB(req.user.id);
    if (!profile) {
      return res.status(404).json({ message: "Profile not found" });
    }
    res.status(200).json(profile);
  } catch (error) {
    res.status(500).json({
      message: "Failed to load profile",
      error: error.message,
    });
  }
}

export async function updateBuyerProfile(req, res) {
  try {
    const allowed = ["name", "phone", "bio", "image"];
    const updateData = {};

    for (const key of allowed) {
      if (req.body && req.body[key] !== undefined) {
        updateData[key] = String(req.body[key]).trim();
      }
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ message: "At least one field is required" });
    }

    updateData.updatedAt = new Date();
    await updateBuyerProfileInDB(req.user.id, updateData);

    res.status(200).json({ success: true, message: "Profile updated" });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update profile",
      error: error.message,
    });
  }
}

