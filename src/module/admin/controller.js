import {
  approveSellerApplicationAtomic,
  countActiveAdminsInDB,
  countAdminOrdersInDB,
  countAdminPaymentsInDB,
  countAdminProductsInDB,
  countAdminUsersInDB,
  countSellerApplicationsInDB,
  countUserReviewsInDB,
  deleteUserFromDB,
  getAdminOrderByIdFromDB,
  getAdminOrdersFromDB,
  getAdminOverviewAgg,
  getAdminPaymentsFromDB,
  getAdminProductsFromDB,
  getAdminReviewsFromDB,
  getAdminUserByIdFromDB,
  getAdminUsersFromDB,
  getSellerApplicationByIdFromDB,
  getSellerApplicationsFromDB,
  getUserOrderSummaryAgg,
  getUserPaidOrdersFromDB,
  rejectSellerApplicationInDB,
  removeReviewInDB,
  updateUserBlockInDB,
  updateUserRoleInDB,
} from "./model.js";
import {
  deleteProductFromDB,
  getProductByIdFromDB,
  updateProductInDB,
} from "../product/model.js";

function isValidObjectId(id) {
  return /^[0-9a-fA-F]{24}$/.test(id);
}

export async function getAdminOverview(req, res) {
  try {
    const year = Number(req.query.year) || new Date().getUTCFullYear();
    const {
      userCounts,
      productCounts,
      orderCounts,
      monthlyOrdersAgg,
      monthlyUsersAgg,
      categoriesAgg,
    } = await getAdminOverviewAgg(year);

    const monthNames = [
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    const orderMap = new Map(monthlyOrdersAgg.map((m) => [m._id, m]));
    const userMap = new Map(monthlyUsersAgg.map((m) => [m._id, m]));

    const monthlyCharts = monthNames.map((label, idx) => ({
      month: label,
      orders: orderMap.get(idx + 1)?.orders || 0,
      revenue: orderMap.get(idx + 1)?.revenue || 0,
      registrations: userMap.get(idx + 1)?.registrations || 0,
    }));

    res.status(200).json({
      totalUsers: userCounts?.totalUsers || 0,
      buyers: userCounts?.buyers || 0,
      sellers: userCounts?.sellers || 0,
      totalProducts: productCounts?.totalProducts || 0,
      pendingApprovals: productCounts?.pendingApprovals || 0,
      totalOrders: orderCounts?.totalOrders || 0,
      verifiedGrossRevenue: orderCounts?.verifiedGrossRevenue || 0,
      monthlyCharts,
      productsByCategory: categoriesAgg.map((c) => ({
        category: c._id || "Uncategorized",
        count: c.count,
      })),
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to load admin overview",
      error: error.message,
    });
  }
}

export async function getAdminSellerApplications(req, res) {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "All") {
      filter.status = String(req.query.status).toLowerCase();
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      filter.$or = [
        { storeName: { $regex: q, $options: "i" } },
        { userName: { $regex: q, $options: "i" } },
        { userEmail: { $regex: q, $options: "i" } },
      ];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      getSellerApplicationsFromDB(filter, skip, limit),
      countSellerApplicationsInDB(filter),
    ]);

    res.status(200).json({ items, total, page });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch seller applications",
      error: error.message,
    });
  }
}

export async function reviewSellerApplication(req, res) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid application ID" });
    }

    const { action, reason } = req.body || {};
    if (action !== "approve" && action !== "reject") {
      return res.status(400).json({
        message: "Action must be either 'approve' or 'reject'",
      });
    }

    const application = await getSellerApplicationByIdFromDB(id);
    if (!application) {
      return res.status(404).json({ message: "Seller application not found" });
    }

    if (application.status !== "pending") {
      return res.status(400).json({
        message: `Application is already ${application.status} and cannot be changed`,
      });
    }

    if (action === "approve") {
      await approveSellerApplicationAtomic(application, req.user.id);
      return res.status(200).json({
        success: true,
        message: "Application approved and user role updated to seller",
        status: "approved",
      });
    }

    if (!reason || !String(reason).trim()) {
      return res.status(400).json({
        message: "A rejection reason is required",
      });
    }

    await rejectSellerApplicationInDB(id, String(reason).trim(), req.user.id);
    return res.status(200).json({
      success: true,
      message: "Application rejected",
      status: "rejected",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to process seller application",
      error: error.message,
    });
  }
}

export async function getAdminProducts(req, res) {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "All") {
      filter.status = String(req.query.status).toLowerCase();
    }
    if (req.query.category && req.query.category !== "All") {
      filter.category = String(req.query.category);
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      filter.$or = [
        { name: { $regex: q, $options: "i" } },
        { sellerName: { $regex: q, $options: "i" } },
      ];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      getAdminProductsFromDB(filter, skip, limit),
      countAdminProductsInDB(filter),
    ]);

    res.status(200).json({ items, total, page });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch products",
      error: error.message,
    });
  }
}

export async function getAdminProductDetail(req, res) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const product = await getProductByIdFromDB(id);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch product detail",
      error: error.message,
    });
  }
}

export async function updateAdminProductStatus(req, res) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const { status, reason } = req.body || {};
    const normalized = String(status || "").toLowerCase();
    const allowedStatuses = ["approved", "rejected", "archived"];

    if (!allowedStatuses.includes(normalized)) {
      return res.status(400).json({
        message: `Invalid status. Allowed: ${allowedStatuses.join(", ")}`,
      });
    }

    const existing = await getProductByIdFromDB(id);
    if (!existing) {
      return res.status(404).json({ message: "Product not found" });
    }

    if (normalized === "rejected" && (!reason || !String(reason).trim())) {
      return res.status(400).json({
        message: "A reason is required when rejecting a product",
      });
    }

    const updateData = {
      status: normalized,
      rejectionReason: normalized === "rejected" ? String(reason).trim() : null,
      reviewedBy: req.user.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    };

    await updateProductInDB(id, updateData);

    res.status(200).json({
      success: true,
      message: `Product marked as ${normalized}`,
      status: normalized,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update product status",
      error: error.message,
    });
  }
}

export async function deleteAdminProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const result = await deleteProductFromDB(id);
    if (result.deletedCount === 0) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.status(200).json({
      success: true,
      message: "Product deleted",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to delete product",
      error: error.message,
    });
  }
}

export async function getAdminUsers(req, res) {
  try {
    const filter = {};
    if (req.query.role && req.query.role !== "All") {
      filter.role = { $regex: new RegExp(`^${String(req.query.role)}$`, "i") };
    }
    if (req.query.status && req.query.status !== "All") {
      const s = String(req.query.status).toLowerCase();
      filter.blocked = s === "blocked" ? true : { $ne: true };
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      filter.$or = [
        { name: { $regex: q, $options: "i" } },
        { email: { $regex: q, $options: "i" } },
      ];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      getAdminUsersFromDB(filter, skip, limit),
      countAdminUsersInDB(filter),
    ]);

    res.status(200).json({ items, total, page });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch users",
      error: error.message,
    });
  }
}

export async function getAdminUserDetails(req, res) {
  try {
    const { id } = req.params;
    const user = await getAdminUserByIdFromDB(id);

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const userId = String(user._id);
    const [orderSummary, paidOrders, reviewsWritten] = await Promise.all([
      getUserOrderSummaryAgg(userId),
      getUserPaidOrdersFromDB(userId),
      countUserReviewsInDB(userId),
    ]);

    res.status(200).json({
      user,
      stats: {
        paidOrders: orderSummary?.paidOrders || 0,
        totalSpent: orderSummary?.totalSpent || 0,
        reviewsWritten,
      },
      paidOrders,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch user details",
      error: error.message,
    });
  }
}

export async function updateAdminUserRole(req, res) {
  try {
    const { id } = req.params;
    const nextRole = String(req.body?.role || "").toLowerCase();
    const allowedRoles = ["buyer", "seller", "admin"];

    if (!allowedRoles.includes(nextRole)) {
      return res.status(400).json({
        message: `Invalid role. Allowed: ${allowedRoles.join(", ")}`,
      });
    }

    const target = await getAdminUserByIdFromDB(id);
    if (!target) {
      return res.status(404).json({ message: "User not found" });
    }

    const currentRole = String(target.role || "buyer").toLowerCase();
    if (currentRole === "admin" && nextRole !== "admin" && !target.blocked) {
      const activeAdmins = await countActiveAdminsInDB();
      if (activeAdmins <= 1) {
        return res.status(400).json({
          message: "The only active admin cannot be demoted",
        });
      }
    }

    await updateUserRoleInDB(id, nextRole);

    res.status(200).json({
      success: true,
      message: `User role updated to ${nextRole}`,
      role: nextRole,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update user role",
      error: error.message,
    });
  }
}

export async function toggleAdminUserBlock(req, res) {
  try {
    const { id } = req.params;
    const { blocked } = req.body || {};

    if (typeof blocked !== "boolean") {
      return res.status(400).json({ message: "blocked (boolean) is required" });
    }

    const target = await getAdminUserByIdFromDB(id);
    if (!target) {
      return res.status(404).json({ message: "User not found" });
    }

    const currentRole = String(target.role || "buyer").toLowerCase();
    if (currentRole === "admin" && blocked === true && !target.blocked) {
      const activeAdmins = await countActiveAdminsInDB();
      if (activeAdmins <= 1) {
        return res.status(400).json({
          message: "The only active admin cannot be blocked",
        });
      }
    }

    await updateUserBlockInDB(id, blocked);

    res.status(200).json({
      success: true,
      message: blocked ? "User account blocked" : "User account unblocked",
      blocked,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update account block status",
      error: error.message,
    });
  }
}

export async function deleteAdminUser(req, res) {
  try {
    const { id } = req.params;
    const target = await getAdminUserByIdFromDB(id);

    if (!target) {
      return res.status(404).json({ message: "User not found" });
    }

    const currentRole = String(target.role || "buyer").toLowerCase();
    if (currentRole === "admin" && !target.blocked) {
      const activeAdmins = await countActiveAdminsInDB();
      if (activeAdmins <= 1) {
        return res.status(400).json({
          message: "The only active admin cannot be removed",
        });
      }
    }

    await deleteUserFromDB(id);

    res.status(200).json({
      success: true,
      message: "User deleted",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to delete user",
      error: error.message,
    });
  }
}

export async function getAdminOrders(req, res) {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "All") {
      filter.status = String(req.query.status).toLowerCase();
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      filter.$or = [
        { orderCode: { $regex: q, $options: "i" } },
        { buyerEmail: { $regex: q, $options: "i" } },
      ];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      getAdminOrdersFromDB(filter, skip, limit),
      countAdminOrdersInDB(filter),
    ]);

    res.status(200).json({ items, total, page });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch orders",
      error: error.message,
    });
  }
}

export async function getAdminOrderDetail(req, res) {
  try {
    const { id } = req.params;
    const order = await getAdminOrderByIdFromDB(id);

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch order detail",
      error: error.message,
    });
  }
}

export async function getAdminPayments(req, res) {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "All") {
      filter.status = String(req.query.status).toLowerCase();
    }
    if (req.query.search) {
      filter.transactionId = {
        $regex: String(req.query.search).trim(),
        $options: "i",
      };
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      getAdminPaymentsFromDB(filter, skip, limit),
      countAdminPaymentsInDB(filter),
    ]);

    res.status(200).json({ items, total, page });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch payments",
      error: error.message,
    });
  }
}

export async function getAdminReviews(req, res) {
  try {
    const filter = { removed: { $ne: true } };
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const items = await getAdminReviewsFromDB(filter, skip, limit);
    res.status(200).json({ items, page });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch reviews",
      error: error.message,
    });
  }
}

export async function removeAdminReview(req, res) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid Review ID" });
    }

    const { reason } = req.body || {};
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({
        message: "A removal reason is required",
      });
    }

    const result = await removeReviewInDB(id, String(reason).trim(), req.user.id);
    if (result.matchedCount === 0) {
      return res.status(404).json({ message: "Review not found" });
    }

    res.status(200).json({
      success: true,
      message: "Review removed",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to remove review",
      error: error.message,
    });
  }
}

