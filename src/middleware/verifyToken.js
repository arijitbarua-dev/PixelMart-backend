import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

let JWKS;

function getJWKS() {
  if (JWKS) return JWKS;

  const clientURL = (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/+$/, "");
  JWKS = createRemoteJWKSet(new URL(`${clientURL}/api/auth/jwks`));
  return JWKS;
}

async function findUserInDB(userId, email) {
  const users = getDB().collection("user");

  if (userId) {
    if (ObjectId.isValid(userId)) {
      const byObjectId = await users.findOne({ _id: new ObjectId(userId) });
      if (byObjectId) return byObjectId;
    }
    const byStringId = await users.findOne({ _id: userId });
    if (byStringId) return byStringId;

    const byIdField = await users.findOne({ id: userId });
    if (byIdField) return byIdField;
  }

  if (email) {
    return users.findOne({ email });
  }

  return null;
}

export async function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ message: "Authorization token is required" });
  }

  const [scheme, token] = authHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ message: "Use: Bearer <token>" });
  }

  try {
    let sessionUserId = null;
    let sessionEmail = null;

    if (token.split(".").length === 3) {
      const { payload } = await jwtVerify(token, getJWKS());
      sessionUserId = payload.sub || payload.id || payload.userId || null;
      sessionEmail = payload.email || null;
    } else {
      // Fallback: support Better Auth opaque session token stored in MongoDB
      const now = new Date();
      const sessionDoc = await getDB().collection("session").findOne({
        token,
        $or: [
          { expiresAt: { $gt: now } },
          { expiresAt: { $gt: now.toISOString() } },
        ],
      });

      if (!sessionDoc) {
        return res.status(401).json({ message: "Invalid or expired session" });
      }
      sessionUserId = sessionDoc.userId;
    }

    const dbUser = await findUserInDB(sessionUserId, sessionEmail);
    if (!dbUser) {
      return res.status(401).json({ message: "Invalid session user" });
    }

    const isBlocked =
      dbUser.blocked === true ||
      String(dbUser.status || "").toLowerCase() === "blocked";

    if (isBlocked) {
      return res.status(403).json({
        message: "Your account has been blocked by an administrator",
      });
    }

    req.user = {
      id: String(dbUser._id),
      _id: dbUser._id,
      email: dbUser.email,
      name: dbUser.name,
      image: dbUser.image || null,
      role: String(dbUser.role || "buyer").toLowerCase(),
      blocked: false,
    };

    next();
  } catch (error) {
    console.error("Session verification failed:", error.message);
    return res.status(401).json({ message: "Invalid or expired token" });
  }
}
