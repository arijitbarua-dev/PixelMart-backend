export function verifySeller(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ message: "Please log in first" });
  }

  if (req.user.blocked) {
    return res.status(403).json({ message: "Your account has been blocked" });
  }

  if (req.user.role !== "seller") {
    return res.status(403).json({ message: "Seller access is required" });
  }

  next();
}

