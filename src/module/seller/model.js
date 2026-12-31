import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

function applicationsCollection() {
  return getDB().collection("sellerApplications");
}

function productsCollection() {
  return getDB().collection("products");
}

function ordersCollection() {
  return getDB().collection("orders");
}

function reviewsCollection() {
  return getDB().collection("reviews");
}

function usersCollection() {
  return getDB().collection("user");
}

export function createSellerApplicationInDB(data) {
  return applicationsCollection().insertOne(data);
}

export function getLatestSellerApplicationByUserInDB(userId) {
  return applicationsCollection()
    .find({ userId })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
}

export function getPendingSellerApplicationByUserInDB(userId) {
  return applicationsCollection().findOne({ userId, status: "pending" });
}

export function getSellerProductStatsAgg(sellerId) {
  return productsCollection()
    .aggregate([
      { $match: { sellerId } },
      {
        $group: {
          _id: null,
          totalProducts: { $sum: 1 },
          approvedProducts: {
            $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] },
          },
          pendingProducts: {
            $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
          },
          rejectedProducts: {
            $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
          },
        },
      },
    ])
    .next();
}

export function getSellerPaidSalesAgg(sellerId) {
  return ordersCollection()
    .aggregate([
      { $match: { paymentStatus: "paid" } },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: null,
          totalSales: { $sum: { $ifNull: ["$items.quantity", 1] } },
          grossSales: {
            $sum: {
              $multiply: [
                "$items.price",
                { $ifNull: ["$items.quantity", 1] },
              ],
            },
          },
        },
      },
    ])
    .next();
}

export function getSellerMonthlySalesAgg(sellerId, year) {
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));

  return ordersCollection()
    .aggregate([
      {
        $match: {
          paymentStatus: "paid",
          createdAt: { $gte: start, $lt: end },
        },
      },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: { $month: "$createdAt" },
          sales: { $sum: { $ifNull: ["$items.quantity", 1] } },
          gross: {
            $sum: {
              $multiply: [
                "$items.price",
                { $ifNull: ["$items.quantity", 1] },
              ],
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ])
    .toArray();
}

export function getSellerBestSellingAgg(sellerId) {
  return ordersCollection()
    .aggregate([
      { $match: { paymentStatus: "paid" } },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: "$items.productId",
          title: { $first: "$items.title" },
          price: { $first: "$items.price" },
          sold: { $sum: { $ifNull: ["$items.quantity", 1] } },
          gross: {
            $sum: {
              $multiply: [
                "$items.price",
                { $ifNull: ["$items.quantity", 1] },
              ],
            },
          },
        },
      },
      { $sort: { sold: -1 } },
      { $limit: 5 },
    ])
    .toArray();
}

export function getSellerRatingAgg(sellerId) {
  return reviewsCollection()
    .aggregate([
      { $match: { sellerId, removed: { $ne: true } } },
      {
        $group: {
          _id: null,
          avgRating: { $avg: "$rating" },
          totalReviews: { $sum: 1 },
        },
      },
    ])
    .next();
}

export function getSellerProductsFromDB(filter, skip = 0, limit = 20) {
  return productsCollection()
    .find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();
}

export function countSellerProductsInDB(filter) {
  return productsCollection().countDocuments(filter);
}

export function getSellerSalesListAgg(sellerId, matchExtras = {}, skip = 0, limit = 20) {
  return ordersCollection()
    .aggregate([
      { $match: { paymentStatus: "paid", ...matchExtras } },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $project: {
          orderId: { $ifNull: ["$orderCode", { $toString: "$_id" }] },
          product: "$items.title",
          productId: "$items.productId",
          purchaseDate: "$createdAt",
          quantity: { $ifNull: ["$items.quantity", 1] },
          grossSale: {
            $multiply: ["$items.price", { $ifNull: ["$items.quantity", 1] }],
          },
        },
      },
    ])
    .toArray();
}

export function getSellerReviewsFromDB(filter) {
  return reviewsCollection().find(filter).sort({ createdAt: -1 }).toArray();
}

export function getSellerProfileFromDB(userId) {
  const query = ObjectId.isValid(userId) ? { _id: new ObjectId(userId) } : { _id: userId };
  return usersCollection().findOne(query, {
    projection: {
      name: 1,
      email: 1,
      image: 1,
      role: 1,
      blocked: 1,
      storeName: 1,
      bio: 1,
      phone: 1,
      contactEmail: 1,
      website: 1,
      createdAt: 1,
    },
  });
}

export function updateSellerProfileInDB(userId, updateData) {
  const query = ObjectId.isValid(userId) ? { _id: new ObjectId(userId) } : { _id: userId };
  return usersCollection().updateOne(query, { $set: updateData });
}

