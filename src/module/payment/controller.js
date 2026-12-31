import crypto from "crypto";
import fs from "fs";
import Stripe from "stripe";
import { ObjectId } from "mongodb";
import { getClient, getDB } from "../../config/db.js";
import { getPrivateFilePath } from "../../utils/privateStorage.js";

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is not configured");
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

function getDownloadSigningSecret() {
  return process.env.STRIPE_SECRET_KEY || "pixelmart-download-secret";
}

function signDownloadToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getDownloadSigningSecret())
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

function verifyDownloadToken(token) {
  const [data, sig] = String(token || "").split(".");
  if (!data || !sig) return null;
  const expected = crypto
    .createHmac("sha256", getDownloadSigningSecret())
    .update(data)
    .digest("base64url");
  if (sig !== expected) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function createStripeCheckout(req, res) {
  try {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "At least one product is required" });
    }

    const productIds = items
      .map((i) => String(i.productId || ""))
      .filter((id) => /^[0-9a-fA-F]{24}$/.test(id));

    if (productIds.length === 0) {
      return res.status(400).json({ message: "Valid productId(s) are required" });
    }

    const productsCol = getDB().collection("products");
    const dbProducts = await productsCol
      .find({
        _id: { $in: productIds.map((id) => new ObjectId(id)) },
        status: "approved",
      })
      .toArray();

    if (dbProducts.length === 0) {
      return res.status(404).json({ message: "No approved products found" });
    }

    const productMap = new Map(dbProducts.map((p) => [String(p._id), p]));

    let subtotal = 0;
    let totalAmount = 0;
    const orderItems = [];

    for (const reqItem of items) {
      const pid = String(reqItem.productId || "");
      const prod = productMap.get(pid);
      if (!prod) continue;
      if (prod.sellerId === req.user.id) {
        return res.status(403).json({
          message: "You cannot purchase your own product",
        });
      }

      const qty = Math.max(1, Number(reqItem.quantity) || 1);
      const effectivePrice =
        prod.discountPrice !== null &&
        prod.discountPrice !== undefined &&
        prod.discountPrice < prod.regularPrice
          ? prod.discountPrice
          : prod.regularPrice;

      const lineSubtotal = prod.regularPrice * qty;
      const lineTotal = effectivePrice * qty;
      const commission = Math.round(lineTotal * 0.1);

      subtotal += lineSubtotal;
      totalAmount += lineTotal;

      orderItems.push({
        productId: String(prod._id),
        title: prod.name,
        sellerId: prod.sellerId,
        sellerName: prod.sellerName,
        fileType: prod.fileType,
        fileSize: prod.fileSize,
        thumbnailUrl: prod.thumbnailUrl || "",
        regularPrice: prod.regularPrice,
        price: effectivePrice,
        commission,
        sellerEarnings: lineTotal - commission,
        quantity: qty,
      });
    }

    if (orderItems.length === 0) {
      return res.status(400).json({ message: "No valid products in checkout" });
    }

    const discount = Math.max(0, subtotal - totalAmount);
    const orderCode = `PM-${Math.floor(10000 + Math.random() * 90000)}`;

    const orderDoc = {
      orderCode,
      buyerId: req.user.id,
      buyerName: req.user.name || req.user.email,
      buyerEmail: req.user.email,
      items: orderItems,
      subtotal,
      discount,
      totalAmount,
      currency: "bdt",
      paymentStatus: "unpaid",
      status: "processing",
      gateway: "Stripe",
      transactionId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const insertRes = await getDB().collection("orders").insertOne(orderDoc);
    const orderId = String(insertRes.insertedId);

    const clientURL = (process.env.CLIENT_URL || "http://localhost:3000").replace(
      /\/+$/,
      ""
    );
    const stripe = getStripe();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: req.user.email,
      line_items: orderItems.map((item) => ({
        price_data: {
          currency: "bdt",
          product_data: {
            name: item.title,
          },
          unit_amount: Math.round(item.price * 100),
        },
        quantity: item.quantity,
      })),
      metadata: {
        orderId,
        orderCode,
        buyerId: req.user.id,
      },
      success_url: `${clientURL}/payments/success?session_id={CHECKOUT_SESSION_ID}&orderId=${orderId}`,
      cancel_url: `${clientURL}/payments/cancelled?orderId=${orderId}`,
    });

    await getDB()
      .collection("orders")
      .updateOne(
        { _id: insertRes.insertedId },
        { $set: { stripeSessionId: session.id, updatedAt: new Date() } }
      );

    res.status(200).json({
      url: session.url,
      sessionId: session.id,
      orderId,
      orderCode,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to create Stripe checkout session",
      error: error.message,
    });
  }
}

export async function verifyStripePayment(req, res) {
  try {
    const { sessionId, orderId } = req.body || {};
    if (!sessionId || !orderId) {
      return res.status(400).json({ message: "sessionId and orderId are required" });
    }

    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({ message: "Invalid orderId" });
    }

    const ordersCol = getDB().collection("orders");
    const paymentsCol = getDB().collection("payments");

    const order = await ordersCol.findOne({ _id: new ObjectId(orderId) });
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.buyerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this order" });
    }

    // Idempotent check: if already paid, return existing order without double-processing
    if (order.paymentStatus === "paid") {
      return res.status(200).json({
        verified: true,
        order,
      });
    }

    const stripe = getStripe();
    const stripeSession = await stripe.checkout.sessions.retrieve(String(sessionId));

    const expectedAmount = Math.round(order.totalAmount * 100);
    const txnId =
      typeof stripeSession.payment_intent === "string"
        ? stripeSession.payment_intent
        : stripeSession.id;

    if (
      stripeSession.payment_status !== "paid" ||
      stripeSession.metadata?.orderId !== String(order._id) ||
      stripeSession.amount_total !== expectedAmount ||
      String(stripeSession.currency).toLowerCase() !== "bdt"
    ) {
      await ordersCol.updateOne(
        { _id: order._id },
        {
          $set: {
            paymentStatus: "failed",
            status: "cancelled",
            transactionId: txnId,
            updatedAt: new Date(),
          },
        }
      );

      return res.status(400).json({
        verified: false,
        message: "Stripe payment verification failed",
        orderId: String(order._id),
        orderCode: order.orderCode,
        transactionId: txnId,
        amount: order.totalAmount,
      });
    }

    // Check duplicate payment record
    const existingPayment = await paymentsCol.findOne({ transactionId: txnId });
    if (existingPayment) {
      const updated = await ordersCol.findOne({ _id: order._id });
      return res.status(200).json({ verified: true, order: updated });
    }

    const validatedAt = new Date();
    const session = getClient().startSession();
    try {
      await session.withTransaction(async () => {
        await ordersCol.updateOne(
          { _id: order._id, paymentStatus: { $ne: "paid" } },
          {
            $set: {
              paymentStatus: "paid",
              status: "completed",
              transactionId: txnId,
              gateway: "Stripe",
              paymentMethod: "Card",
              validatedAt,
              updatedAt: validatedAt,
            },
          },
          { session }
        );

        await paymentsCol.insertOne(
          {
            transactionId: txnId,
            orderId: order.orderCode || String(order._id),
            orderObjectId: String(order._id),
            buyerId: req.user.id,
            buyerName: req.user.name || req.user.email,
            buyerEmail: req.user.email,
            gateway: "Stripe",
            gatewayStatus: "PAID",
            validationId: stripeSession.id,
            paymentMethod: "Card",
            currency: "BDT",
            amount: order.totalAmount,
            status: "paid",
            verifiedByServer: true,
            validatedAt,
            createdAt: validatedAt,
          },
          { session }
        );
      });
    } finally {
      await session.endSession();
    }

    const updatedOrder = await ordersCol.findOne({ _id: order._id });
    res.status(200).json({
      verified: true,
      order: updatedOrder,
    });
  } catch (error) {
    res.status(500).json({
      message: "Payment verification failed",
      error: error.message,
    });
  }
}

export async function getPaymentOrderSummary(req, res) {
  try {
    const { orderId } = req.params;
    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({ message: "Invalid orderId" });
    }

    const order = await getDB()
      .collection("orders")
      .findOne({ _id: new ObjectId(orderId) });

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.buyerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this order" });
    }

    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({
      message: "Failed to load order summary",
      error: error.message,
    });
  }
}

export async function getSignedProductDownloadLink(req, res) {
  try {
    const { productId } = req.params;
    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ message: "Invalid productId" });
    }

    // Check by order ownership (works even if buyer later became a seller or product was archived)
    const paidOrder = await getDB().collection("orders").findOne({
      buyerId: req.user.id,
      paymentStatus: "paid",
      "items.productId": productId,
    });

    if (!paidOrder) {
      return res.status(403).json({
        message: "You must complete payment for this product before downloading",
      });
    }

    const product = await getDB()
      .collection("products")
      .findOne({ _id: new ObjectId(productId) });

    if (!product || !product.storageKey) {
      return res.status(404).json({ message: "Product file not found" });
    }

    const token = signDownloadToken({
      userId: req.user.id,
      productId,
      storageKey: product.storageKey,
      fileName: `${product.name.replace(/[^a-z0-9-_]/gi, "_")}.${(
        product.fileType || "zip"
      ).toLowerCase()}`,
      exp: Date.now() + 5 * 60 * 1000, // 5 minutes
    });

    res.status(200).json({
      downloadUrl: `/payments/file?token=${encodeURIComponent(token)}`,
      expiresInSeconds: 300,
    });
  } catch (error) {
    res.status(500).json({
      message: "Failed to generate download link",
      error: error.message,
    });
  }
}

export async function downloadPrivateProductFile(req, res) {
  try {
    const payload = verifyDownloadToken(req.query.token);
    if (!payload) {
      return res.status(401).json({ message: "Invalid or expired download link" });
    }

    const filePath = getPrivateFilePath(payload.storageKey);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: "File not found in private storage" });
    }

    res.download(filePath, payload.fileName);
  } catch (error) {
    res.status(500).json({
      message: "Failed to download file",
      error: error.message,
    });
  }
}
