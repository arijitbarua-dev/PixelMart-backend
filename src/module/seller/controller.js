import {
  countSellerProductsInDB,
  createSellerApplicationInDB,
  getLatestSellerApplicationByUserInDB,
  getPendingSellerApplicationByUserInDB,
  getSellerBestSellingAgg,
  getSellerMonthlySalesAgg,
  getSellerPaidSalesAgg,
  getSellerProductsFromDB,
  getSellerProductStatsAgg,
  getSellerProfileFromDB,
  getSellerRatingAgg,
  getSellerReviewsFromDB,
  getSellerSalesListAgg,
  updateSellerProfileInDB,
} from "./model.js";
import {
  createProductInDB,
  deleteProductFromDB,
  getProductByIdFromDB,
  updateProductInDB,
} from "../product/model.js";
import {
  ALLOWED_FILE_TYPES,
  formatFileSize,
  savePrivateProductFile,
  validateProductFileMeta,
} from "../../utils/privateStorage.js";

function isValidId(id) {
  return /^[0-9a-fA-F]{24}$/.test(id);
}

export async function applyToBecomeSeller(req, res) {
  try {
    if (req.user.role === "seller") {
      return res.status(400).json({ message: "You are already a seller" });
    }
    if (req.user.role === "admin") {
      return res.status(400).json({ message: "Admin accounts cannot apply as sellers" });
    }

    const existingPending = await getPendingSellerApplicationByUserInDB(req.user.id);
    if (existingPending) {
      return res.status(400).json({
        message: "You already have a pending seller application",
      });
    }

    const { storeName, storeDescription, category, phone, portfolio } = req.body || {};

    if (!storeName || !String(storeName).trim()) {
      return res.status(400).json({ message: "Store name is required" });
    }
    if (!storeDescription || !String(storeDescription).trim()) {
      return res.status(400).json({ message: "Store description is required" });
    }
    if (!category || !String(category).trim()) {
      return res.status(400).json({ message: "Main category is required" });
    }
    if (!phone || !String(phone).trim()) {
      return res.status(400).json({ message: "Phone number is required" });
    }

    const application = {
      userId: req.user.id,
      userEmail: req.user.email,
      userName: req.user.name,
      storeName: String(storeName).trim(),
      storeDescription: String(storeDescription).trim(),
      category: String(category).trim(),
      phone: String(phone).trim(),
      portfolio: portfolio ? String(portfolio).trim() : "",
      status: "pending",
      rejectionReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await createSellerApplicationInDB(application);

    res.status(201).json({
      success: true,
      message: "Seller application submitted and marked as pending",
      applicationId: result.insertedId,
      status: "pending",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to submit seller application",
      error: error.message,
    });
  }
}

export async function getMySellerApplicationStatus(req, res) {
  try {
    const application = await getLatestSellerApplicationByUserInDB(req.user.id);
    res.status(200).json({
      role: req.user.role,
      application: application || null,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch application status",
      error: error.message,
    });
  }
}

export async function getSellerOverview(req, res) {
  try {
    const sellerId = req.user.id;
    const year = Number(req.query.year) || new Date().getUTCFullYear();

    const [productStats, salesStats, monthlyAgg, bestSelling, ratingStats] =
      await Promise.all([
        getSellerProductStatsAgg(sellerId),
        getSellerPaidSalesAgg(sellerId),
        getSellerMonthlySalesAgg(sellerId, year),
        getSellerBestSellingAgg(sellerId),
        getSellerRatingAgg(sellerId),
      ]);

    const grossSales = salesStats?.grossSales || 0;
    const estimatedEarnings = Math.round(grossSales * 0.9);

    const monthNames = [
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    const monthlyMap = new Map(monthlyAgg.map((m) => [m._id, m]));
    const monthlyCharts = monthNames.map((label, idx) => {
      const m = monthlyMap.get(idx + 1);
      const gross = m?.gross || 0;
      return {
        month: label,
        sales: m?.sales || 0,
        grossSales: gross,
        netEarnings: Math.round(gross * 0.9),
      };
    });

    res.status(200).json({
      totalProducts: productStats?.totalProducts || 0,
      approvedProducts: productStats?.approvedProducts || 0,
      pendingProducts: productStats?.pendingProducts || 0,
      rejectedProducts: productStats?.rejectedProducts || 0,
      totalSales: salesStats?.totalSales || 0,
      estimatedEarnings,
      averageRating: ratingStats?.avgRating
        ? Number(ratingStats.avgRating.toFixed(1))
        : 0,
      totalReviews: ratingStats?.totalReviews || 0,
      monthlyCharts,
      bestSellingProducts: bestSelling.map((item) => ({
        productId: item._id,
        title: item.title,
        price: item.price,
        sold: item.sold,
        netEarnings: Math.round(item.gross * 0.9),
      })),
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to load seller overview",
      error: error.message,
    });
  }
}

export async function uploadSellerProductFile(req, res) {
  try {
    const { fileName, fileType, fileSizeBytes, base64Data } = req.body || {};

    if (!fileName || !base64Data) {
      return res.status(400).json({
        message: "fileName and base64Data are required",
      });
    }

    const bufferLength = Buffer.byteLength(base64Data, "base64");
    const sizeToValidate = typeof fileSizeBytes === "number" ? fileSizeBytes : bufferLength;

    const validation = validateProductFileMeta({
      fileName,
      fileType,
      fileSizeBytes: sizeToValidate,
    });

    if (!validation.valid) {
      return res.status(400).json({ message: validation.error });
    }

    const saved = await savePrivateProductFile({ fileName, base64Data });

    res.status(201).json({
      success: true,
      storageKey: saved.storageKey,
      fileType: validation.fileType,
      fileSize: formatFileSize(saved.bytesWritten),
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to store product file privately",
      error: error.message,
    });
  }
}

export async function createSellerProduct(req, res) {
  try {
    const {
      name,
      category,
      tags,
      shortDescription,
      fullDescription,
      regularPrice,
      discountPrice,
      thumbnailUrl,
      previewImages,
      storageKey,
      fileType,
      fileSize,
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: "Product name is required" });
    }
    if (!category || !String(category).trim()) {
      return res.status(400).json({ message: "Category is required" });
    }
    if (!shortDescription || String(shortDescription).trim().length > 120) {
      return res.status(400).json({
        message: "Short description is required and must be at most 120 characters",
      });
    }
    if (!fullDescription || !String(fullDescription).trim()) {
      return res.status(400).json({ message: "Full description is required" });
    }

    const regPrice = Number(regularPrice);
    if (!Number.isFinite(regPrice) || regPrice <= 0) {
      return res.status(400).json({ message: "Regular price must be greater than 0" });
    }

    let discPrice = null;
    if (discountPrice !== undefined && discountPrice !== null && discountPrice !== "") {
      discPrice = Number(discountPrice);
      if (!Number.isFinite(discPrice) || discPrice < 0 || discPrice >= regPrice) {
        return res.status(400).json({
          message: "Discount price must be non-negative and lower than regular price",
        });
      }
    }

    if (!thumbnailUrl || !String(thumbnailUrl).trim()) {
      return res.status(400).json({ message: "Thumbnail image is required" });
    }
    if (!Array.isArray(previewImages) || previewImages.length < 2 || previewImages.length > 6) {
      return res.status(400).json({
        message: "Provide between 2 and 6 preview images",
      });
    }
    if (!storageKey || !String(storageKey).trim()) {
      return res.status(400).json({ message: "Private product file storageKey is required" });
    }

    const normalizedType = String(fileType || "").toUpperCase();
    if (!ALLOWED_FILE_TYPES.includes(normalizedType)) {
      return res.status(400).json({
        message: `Invalid file type. Allowed: ${ALLOWED_FILE_TYPES.join(", ")}`,
      });
    }
    if (!fileSize || !String(fileSize).trim()) {
      return res.status(400).json({ message: "File size is required" });
    }

    const profile = await getSellerProfileFromDB(req.user.id);

    const productDoc = {
      sellerId: req.user.id,
      sellerName: profile?.storeName || req.user.name,
      name: String(name).trim(),
      category: String(category).trim(),
      tags: Array.isArray(tags)
        ? tags.map((t) => String(t).trim()).filter(Boolean)
        : String(tags || "")
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
      shortDescription: String(shortDescription).trim(),
      fullDescription: String(fullDescription).trim(),
      regularPrice: regPrice,
      discountPrice: discPrice,
      thumbnailUrl: String(thumbnailUrl).trim(),
      previewImages: previewImages.map((u) => String(u).trim()),
      storageKey: String(storageKey).trim(),
      fileType: normalizedType,
      fileSize: String(fileSize).trim(),
      status: "pending",
      rejectionReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await createProductInDB(productDoc);

    res.status(201).json({
      success: true,
      message: "Product created and saved as pending for admin review",
      insertedId: result.insertedId,
      status: "pending",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to create product",
      error: error.message,
    });
  }
}

export async function getMySellerProducts(req, res) {
  try {
    const filter = { sellerId: req.user.id };

    if (req.query.status && req.query.status !== "All") {
      filter.status = String(req.query.status).toLowerCase();
    }
    if (req.query.category && req.query.category !== "All") {
      filter.category = String(req.query.category);
    }
    if (req.query.search) {
      filter.name = { $regex: String(req.query.search).trim(), $options: "i" };
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      getSellerProductsFromDB(filter, skip, limit),
      countSellerProductsInDB(filter),
    ]);

    res.status(200).json({
      items,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch seller products",
      error: error.message,
    });
  }
}

export async function getMySellerProductById(req, res) {
  try {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const product = await getProductByIdFromDB(id);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }
    if (product.sellerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this product" });
    }

    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch product",
      error: error.message,
    });
  }
}

export async function updateSellerProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const existing = await getProductByIdFromDB(id);
    if (!existing) {
      return res.status(404).json({ message: "Product not found" });
    }
    if (existing.sellerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this product" });
    }

    const allowedFields = [
      "name",
      "category",
      "tags",
      "shortDescription",
      "fullDescription",
      "regularPrice",
      "discountPrice",
      "thumbnailUrl",
      "previewImages",
      "storageKey",
      "fileType",
      "fileSize",
    ];

    const updateData = {};
    for (const key of allowedFields) {
      if (req.body && req.body[key] !== undefined) {
        updateData[key] = req.body[key];
      }
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ message: "No valid fields provided for update" });
    }

    // Validate prices if updated
    const nextReg =
      updateData.regularPrice !== undefined
        ? Number(updateData.regularPrice)
        : existing.regularPrice;
    if (!Number.isFinite(nextReg) || nextReg <= 0) {
      return res.status(400).json({ message: "Regular price must be greater than 0" });
    }
    if (updateData.discountPrice !== undefined && updateData.discountPrice !== null) {
      const nextDisc = Number(updateData.discountPrice);
      if (!Number.isFinite(nextDisc) || nextDisc < 0 || nextDisc >= nextReg) {
        return res.status(400).json({
          message: "Discount price must be lower than regular price",
        });
      }
    }

    // Re-review rule: updating a rejected product OR changing name, price, files or images of an approved product sets it back to pending
    const sensitiveFields = [
      "name",
      "regularPrice",
      "discountPrice",
      "storageKey",
      "fileType",
      "fileSize",
      "thumbnailUrl",
      "previewImages",
    ];
    const changedSensitive = sensitiveFields.some(
      (field) =>
        updateData[field] !== undefined &&
        JSON.stringify(updateData[field]) !== JSON.stringify(existing[field])
    );

    if (existing.status === "rejected" || (existing.status === "approved" && changedSensitive)) {
      updateData.status = "pending";
      updateData.rejectionReason = null;
    }

    updateData.updatedAt = new Date();

    await updateProductInDB(id, updateData);

    res.status(200).json({
      success: true,
      message: "Product updated successfully",
      status: updateData.status || existing.status,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update product",
      error: error.message,
    });
  }
}

export async function archiveSellerProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const existing = await getProductByIdFromDB(id);
    if (!existing) {
      return res.status(404).json({ message: "Product not found" });
    }
    if (existing.sellerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this product" });
    }

    const nextStatus = existing.status === "archived" ? "pending" : "archived";
    await updateProductInDB(id, { status: nextStatus, updatedAt: new Date() });

    res.status(200).json({
      success: true,
      message: nextStatus === "archived" ? "Product archived" : "Product restored as pending",
      status: nextStatus,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update archive state",
      error: error.message,
    });
  }
}

export async function deleteSellerProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid Product ID" });
    }

    const existing = await getProductByIdFromDB(id);
    if (!existing) {
      return res.status(404).json({ message: "Product not found" });
    }
    if (existing.sellerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this product" });
    }

    await deleteProductFromDB(id);
    res.status(200).json({
      success: true,
      message: "Product deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to delete product",
      error: error.message,
    });
  }
}

export async function getSellerSales(req, res) {
  try {
    const sellerId = req.user.id;
    const matchExtras = {};

    if (req.query.from || req.query.to) {
      matchExtras.createdAt = {};
      if (req.query.from) matchExtras.createdAt.$gte = new Date(String(req.query.from));
      if (req.query.to) matchExtras.createdAt.$lte = new Date(String(req.query.to));
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    let rows = await getSellerSalesListAgg(sellerId, matchExtras, skip, limit);

    if (req.query.search) {
      const q = String(req.query.search).trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.orderId).toLowerCase().includes(q) ||
          String(r.product).toLowerCase().includes(q)
      );
    }

    const formatted = rows.map((r) => {
      const commission = Math.round(r.grossSale * 0.1);
      return {
        ...r,
        commission,
        netEarnings: r.grossSale - commission,
      };
    });

    res.status(200).json({
      items: formatted,
      page,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch seller sales",
      error: error.message,
    });
  }
}

export async function getSellerEarnings(req, res) {
  try {
    const sellerId = req.user.id;
    const year = Number(req.query.year) || new Date().getUTCFullYear();

    const [totals, monthlyAgg] = await Promise.all([
      getSellerPaidSalesAgg(sellerId),
      getSellerMonthlySalesAgg(sellerId, year),
    ]);

    const totalGrossSales = totals?.grossSales || 0;
    const platformCommission = Math.round(totalGrossSales * 0.1);
    const estimatedNetEarnings = totalGrossSales - platformCommission;

    const monthNames = [
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    const monthlyMap = new Map(monthlyAgg.map((m) => [m._id, m]));
    const monthlyBreakdown = monthNames.map((label, idx) => {
      const m = monthlyMap.get(idx + 1);
      const gross = m?.gross || 0;
      const commission = Math.round(gross * 0.1);
      return {
        month: label,
        paidSales: m?.sales || 0,
        grossSales: gross,
        commission,
        netEarnings: gross - commission,
      };
    });

    res.status(200).json({
      totalGrossSales,
      platformCommission,
      estimatedNetEarnings,
      monthlyBreakdown,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch seller earnings",
      error: error.message,
    });
  }
}

export async function getSellerReviews(req, res) {
  try {
    const filter = {
      sellerId: req.user.id,
      removed: { $ne: true },
    };

    if (req.query.productId && req.query.productId !== "All") {
      filter.productId = String(req.query.productId);
    }
    if (req.query.rating && req.query.rating !== "All") {
      const rating = Number(req.query.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ message: "Rating filter must be between 1 and 5" });
      }
      filter.rating = rating;
    }

    const reviews = await getSellerReviewsFromDB(filter);
    res.status(200).json(reviews);
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch seller reviews",
      error: error.message,
    });
  }
}

export async function getSellerProfile(req, res) {
  try {
    const profile = await getSellerProfileFromDB(req.user.id);
    if (!profile) {
      return res.status(404).json({ message: "Profile not found" });
    }
    res.status(200).json(profile);
  } catch (error) {
    res.status(500).json({
      message: "Failed to fetch seller profile",
      error: error.message,
    });
  }
}

export async function updateSellerProfile(req, res) {
  try {
    const allowedFields = [
      "storeName",
      "bio",
      "phone",
      "contactEmail",
      "website",
      "image",
    ];
    const updateData = {};

    for (const key of allowedFields) {
      if (req.body && req.body[key] !== undefined) {
        updateData[key] = String(req.body[key]).trim();
      }
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ message: "At least one profile field is required" });
    }

    updateData.updatedAt = new Date();
    await updateSellerProfileInDB(req.user.id, updateData);

    res.status(200).json({
      success: true,
      message: "Seller profile updated",
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to update seller profile",
      error: error.message,
    });
  }
}

