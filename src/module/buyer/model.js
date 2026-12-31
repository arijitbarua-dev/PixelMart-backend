import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

function ordersCol() {
  return getDB().collection("orders");
}

function reviewsCol() {
  return getDB().collection("reviews");
}

function usersCol() {
  return getDB().collection("user");
}

function buildUserQuery(id) {
  return ObjectId.isValid(id) ? { _id: new ObjectId(id) } : { _id: id };
}

export function getBuyerOrdersFromDB(filter, skip = 0, limit = 20) {
  return ordersCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
}

export function countBuyerOrdersInDB(filter) {
  return ordersCol().countDocuments(filter);
}

export function getBuyerOrderByIdFromDB(id) {
  if (ObjectId.isValid(id)) {
    return ordersCol().findOne({ _id: new ObjectId(id) });
  }
  return ordersCol().findOne({ orderCode: id });
}

export function getBuyerReviewsFromDB(buyerId) {
  return reviewsCol()
    .find({ buyerId, removed: { $ne: true } })
    .sort({ createdAt: -1 })
    .toArray();
}

export function getReviewByIdFromDB(id) {
  return reviewsCol().findOne({ _id: new ObjectId(id) });
}

export function createReviewInDB(data) {
  return reviewsCol().insertOne(data);
}

export function updateReviewInDB(id, data) {
  return reviewsCol().updateOne({ _id: new ObjectId(id) }, { $set: data });
}

export function deleteReviewInDB(id) {
  return reviewsCol().deleteOne({ _id: new ObjectId(id) });
}

export function getBuyerProfileFromDB(userId) {
  return usersCol().findOne(buildUserQuery(userId), {
    projection: {
      name: 1,
      email: 1,
      image: 1,
      role: 1,
      phone: 1,
      bio: 1,
      blocked: 1,
      createdAt: 1,
    },
  });
}

export function updateBuyerProfileInDB(userId, updateData) {
  return usersCol().updateOne(buildUserQuery(userId), { $set: updateData });
}

