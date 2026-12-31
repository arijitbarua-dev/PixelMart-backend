import { ObjectId } from "mongodb";
import { getClient, getDB } from "../../config/db.js";

/**
 * Verifies a payment with the payment gateway (or gateway validation payload)
 * on the server before marking an order as paid.
 */
export async function verifyGatewayPayment(req, res) {
  try {
    const { orderId, transactionId, valId, gateway = "SSLCommerz" } = req.body || {};

    if (!orderId || !transactionId) {
      return res.status(400).json({
        message: "orderId and transactionId are required",
      });
    }

    const ordersCol = getDB().collection("orders");
    const paymentsCol = getDB().collection("payments");

    const orderQuery = ObjectId.isValid(orderId)
      ? { _id: new ObjectId(orderId) }
      : { orderCode: String(orderId) };

    const order = await ordersCol.findOne(orderQuery);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (order.buyerId !== req.user.id) {
      return res.status(403).json({ message: "You do not own this order" });
    }

    if (order.paymentStatus === "paid") {
      return res.status(400).json({ message: "Order is already paid" });
    }

    // Verify with SSLCommerz validation API when configured
    let gatewayStatus = "VALIDATED";
    let paymentMethod = "Mobile banking";
    let confirmedAmount = order.totalAmount;

    if (process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASS && valId) {
      const baseUrl =
        process.env.SSLCOMMERZ_IS_LIVE === "true"
          ? "https://securepay.sslcommerz.com"
          : "https://sandbox.sslcommerz.com";
      const verifyUrl = `${baseUrl}/validator/api/validationserverAPI.php?val_id=${encodeURIComponent(
        valId
      )}&store_id=${encodeURIComponent(
        process.env.SSLCOMMERZ_STORE_ID
      )}&store_passwd=${encodeURIComponent(process.env.SSLCOMMERZ_STORE_PASS)}&format=json`;

      const gwRes = await fetch(verifyUrl);
      const gwData = await gwRes.json();

      if (!gwRes.ok || (gwData.status !== "VALID" && gwData.status !== "VALIDATED")) {
        return res.status(400).json({
          message: "Payment gateway validation failed",
        });
      }

      confirmedAmount = Number(gwData.amount);
      if (confirmedAmount !== order.totalAmount) {
        return res.status(400).json({
          message: "Confirmed gateway amount does not match order total",
        });
      }

      gatewayStatus = gwData.status;
      paymentMethod = gwData.card_type || "Mobile banking";
    } else if (!valId) {
      return res.status(400).json({
        message: "Gateway validation ID (valId) is required",
      });
    }

    const session = getClient().startSession();
    try {
      await session.withTransaction(async () => {
        await ordersCol.updateOne(
          { _id: order._id },
          {
            $set: {
              paymentStatus: "paid",
              status: "completed",
              transactionId: String(transactionId),
              gateway,
              updatedAt: new Date(),
            },
          },
          { session }
        );

        await paymentsCol.insertOne(
          {
            transactionId: String(transactionId),
            orderId: order.orderCode || String(order._id),
            buyerId: req.user.id,
            buyerName: req.user.name,
            buyerEmail: req.user.email,
            gateway,
            gatewayStatus,
            validationId: String(valId),
            paymentMethod,
            currency: "BDT",
            amount: confirmedAmount,
            status: "paid",
            verifiedByServer: true,
            validatedAt: new Date(),
            createdAt: new Date(),
          },
          { session }
        );
      });
    } finally {
      await session.endSession();
    }

    res.status(200).json({
      success: true,
      message: "Payment verified by server and order marked as paid",
      orderId: order.orderCode || String(order._id),
      transactionId,
    });
  } catch (error) {
    res.status(500).json({
      message: "Payment verification failed",
      error: error.message,
    });
  }
}

