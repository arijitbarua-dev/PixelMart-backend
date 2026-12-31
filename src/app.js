import express from "express";
import cors from "cors";
import { databaseMiddleware } from "./middleware/databaseMiddleware.js";
import productRoutes from "./module/product/route.js";
import sellerRoutes from "./module/seller/route.js";
import adminRoutes from "./module/admin/route.js";
import paymentRoutes from "./module/payment/route.js";
import buyerRoutes from "./module/buyer/route.js";

const app = express();

app.use(cors());
app.use(express.json({ limit: "100mb" }));

app.get("/", (req, res) => {
  res.send("Hello World from PH.. Modular Server");
});

// Ensure the database is ready before module routes run.
app.use(databaseMiddleware);

app.use("/products", productRoutes);
app.use("/seller", sellerRoutes);
app.use("/admin", adminRoutes);
app.use("/payments", paymentRoutes);
app.use("/buyer", buyerRoutes);

export default app;