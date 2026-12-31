import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

function productCollection() {
  return getDB().collection("products");
}

function reviewsCollection() {
  return getDB().collection("reviews");
}

function usersCollection() {
  return getDB().collection("user");
}

export function createProductInDB(productData) {
  return productCollection().insertOne(productData);
}

export function getApprovedProductsFromDB(filter = {}, sort = { createdAt: -1 }, skip = 0, limit = 12) {
  return productCollection()
    .find({ ...filter, status: "approved" }, { projection: { storageKey: 0 } })
    .sort(sort)
    .skip(skip)
    .limit(limit)
    .toArray();
}

export function countApprovedProductsInDB(filter = {}) {
  return productCollection().countDocuments({ ...filter, status: "approved" });
}

export function getApprovedProductByIdFromDB(id) {
  return productCollection().findOne(
    { _id: new ObjectId(id), status: "approved" },
    { projection: { storageKey: 0 } }
  );
}

export function getProductByIdFromDB(id) {
  return productCollection().findOne({ _id: new ObjectId(id) });
}

export function getProductReviewsFromDB(productId, limit = 10) {
  return reviewsCollection()
    .find({ productId, removed: { $ne: true } })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
}

export function getProductRatingBreakdownAgg(productId) {
  return reviewsCollection()
    .aggregate([
      { $match: { productId, removed: { $ne: true } } },
      {
        $group: {
          _id: "$rating",
          count: { $sum: 1 },
        },
      },
    ])
    .toArray();
}

export function getPublicSellerFromDB(sellerId) {
  const query = ObjectId.isValid(sellerId)
    ? { _id: new ObjectId(sellerId) }
    : { _id: sellerId };
  return usersCollection().findOne(query, {
    projection: {
      name: 1,
      image: 1,
      storeName: 1,
      bio: 1,
      createdAt: 1,
    },
  });
}

export function updateProductInDB(id, updateData) {
  return productCollection().updateOne(
    { _id: new ObjectId(id) },
    { $set: updateData }
  );
}

export function deleteProductFromDB(id) {
  return productCollection().deleteOne({ _id: new ObjectId(id) });
}
