import { ObjectId } from "mongodb";
import { getClient, getDB } from "../../config/db.js";

function usersCol() {
  return getDB().collection("user");
}

function appsCol() {
  return getDB().collection("sellerApplications");
}

function productsCol() {
  return getDB().collection("products");
}

function ordersCol() {
  return getDB().collection("orders");
}

function paymentsCol() {
  return getDB().collection("payments");
}

function reviewsCol() {
  return getDB().collection("reviews");
}

export function buildUserQuery(id) {
  return ObjectId.isValid(id) ? { _id: new ObjectId(id) } : { _id: id };
}

export async function getAdminOverviewAgg(year) {
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));

  const [
    userCounts,
    productCounts,
    orderCounts,
    monthlyOrdersAgg,
    monthlyUsersAgg,
    categoriesAgg,
  ] = await Promise.all([
    usersCol()
      .aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            buyers: {
              $sum: {
                $cond: [{ $eq: [{ $toLower: { $ifNull: ["$role", "buyer"] } }, "buyer"] }, 1, 0],
              },
            },
            sellers: {
              $sum: {
                $cond: [{ $eq: [{ $toLower: { $ifNull: ["$role", "buyer"] } }, "seller"] }, 1, 0],
              },
            },
          },
        },
      ])
      .next(),
    productsCol()
      .aggregate([
        {
          $group: {
            _id: null,
            totalProducts: { $sum: 1 },
            pendingApprovals: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
          },
        },
      ])
      .next(),
    ordersCol()
      .aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            verifiedGrossRevenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
              },
            },
          },
        },
      ])
      .next(),
    ordersCol()
      .aggregate([
        { $match: { createdAt: { $gte: start, $lt: end } } },
        {
          $group: {
            _id: { $month: "$createdAt" },
            orders: { $sum: 1 },
            revenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
              },
            },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    usersCol()
      .aggregate([
        { $match: { createdAt: { $gte: start, $lt: end } } },
        {
          $group: {
            _id: { $month: "$createdAt" },
            registrations: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    productsCol()
      .aggregate([
        { $group: { _id: "$category", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ])
      .toArray(),
  ]);

  return {
    userCounts,
    productCounts,
    orderCounts,
    monthlyOrdersAgg,
    monthlyUsersAgg,
    categoriesAgg,
  };
}

export function getSellerApplicationsFromDB(filter = {}, skip = 0, limit = 20) {
  return appsCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
}

export function countSellerApplicationsInDB(filter = {}) {
  return appsCol().countDocuments(filter);
}

export function getSellerApplicationByIdFromDB(id) {
  return appsCol().findOne({ _id: new ObjectId(id) });
}

export async function approveSellerApplicationAtomic(application, adminId) {
  const session = getClient().startSession();
  try {
    await session.withTransaction(async () => {
      await appsCol().updateOne(
        { _id: application._id, status: "pending" },
        {
          $set: {
            status: "approved",
            reviewedBy: adminId,
            reviewedAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { session }
      );

      await usersCol().updateOne(
        buildUserQuery(application.userId),
        {
          $set: {
            role: "seller",
            storeName: application.storeName,
            bio: application.storeDescription,
            phone: application.phone,
            updatedAt: new Date(),
          },
        },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
}

export function rejectSellerApplicationInDB(id, reason, adminId) {
  return appsCol().updateOne(
    { _id: new ObjectId(id), status: "pending" },
    {
      $set: {
        status: "rejected",
        rejectionReason: reason,
        reviewedBy: adminId,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      },
    }
  );
}

export function getAdminProductsFromDB(filter = {}, skip = 0, limit = 20) {
  return productsCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
}

export function countAdminProductsInDB(filter = {}) {
  return productsCol().countDocuments(filter);
}

export function getAdminUsersFromDB(filter = {}, skip = 0, limit = 20) {
  return usersCol()
    .find(filter, { projection: { password: 0 } })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();
}

export function countAdminUsersInDB(filter = {}) {
  return usersCol().countDocuments(filter);
}

export function getAdminUserByIdFromDB(id) {
  return usersCol().findOne(buildUserQuery(id), { projection: { password: 0 } });
}

export function countActiveAdminsInDB() {
  return usersCol().countDocuments({
    role: { $regex: /^admin$/i },
    blocked: { $ne: true },
  });
}

export function getUserOrderSummaryAgg(userId) {
  return ordersCol()
    .aggregate([
      { $match: { buyerId: userId, paymentStatus: "paid" } },
      {
        $group: {
          _id: null,
          paidOrders: { $sum: 1 },
          totalSpent: { $sum: "$totalAmount" },
        },
      },
    ])
    .next();
}

export function getUserPaidOrdersFromDB(userId) {
  return ordersCol()
    .find({ buyerId: userId, paymentStatus: "paid" })
    .sort({ createdAt: -1 })
    .toArray();
}

export function countUserReviewsInDB(userId) {
  return reviewsCol().countDocuments({ buyerId: userId, removed: { $ne: true } });
}

export function updateUserRoleInDB(id, role) {
  return usersCol().updateOne(buildUserQuery(id), {
    $set: { role, updatedAt: new Date() },
  });
}

export function updateUserBlockInDB(id, blocked) {
  return usersCol().updateOne(buildUserQuery(id), {
    $set: {
      blocked,
      status: blocked ? "blocked" : "active",
      updatedAt: new Date(),
    },
  });
}

export function deleteUserFromDB(id) {
  return usersCol().deleteOne(buildUserQuery(id));
}

export function getAdminOrdersFromDB(filter = {}, skip = 0, limit = 20) {
  return ordersCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
}

export function countAdminOrdersInDB(filter = {}) {
  return ordersCol().countDocuments(filter);
}

export function getAdminOrderByIdFromDB(id) {
  if (ObjectId.isValid(id)) {
    return ordersCol().findOne({ _id: new ObjectId(id) });
  }
  return ordersCol().findOne({ orderCode: id });
}

const SAFE_PAYMENT_PROJECTION = {
  cardNumber: 0,
  maskedCard: 0,
  walletNumber: 0,
  accountNumber: 0,
  cvv: 0,
  rawGatewayPayload: 0,
};

export function getAdminPaymentsFromDB(filter = {}, skip = 0, limit = 20) {
  return paymentsCol()
    .find(filter, { projection: SAFE_PAYMENT_PROJECTION })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();
}

export function countAdminPaymentsInDB(filter = {}) {
  return paymentsCol().countDocuments(filter);
}

export function getAdminReviewsFromDB(filter = {}, skip = 0, limit = 20) {
  return reviewsCol().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
}

export function removeReviewInDB(id, reason, adminId) {
  return reviewsCol().updateOne(
    { _id: new ObjectId(id) },
    {
      $set: {
        removed: true,
        removalReason: reason,
        removedBy: adminId,
        removedAt: new Date(),
      },
    }
  );
}

