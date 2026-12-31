import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

function productCollection() {
  return getDB().collection("products");
}

export function createProductInDB(productData) {
  return productCollection().insertOne(productData);
}

export function getApprovedProductsFromDB(filter = {}) {
  return productCollection()
    .find({ ...filter, status: "approved" }, { projection: { storageKey: 0 } })
    .sort({ createdAt: -1 })
    .toArray();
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

export function updateProductInDB(id, updateData) {
  return productCollection().updateOne(
    { _id: new ObjectId(id) },
    { $set: updateData }
  );
}

export function deleteProductFromDB(id) {
  return productCollection().deleteOne({ _id: new ObjectId(id) });
}
