/**
 * JWT validation middleware for Express.
 *
 * Validates Cognito Access Tokens by:
 * 1. Extracting the Bearer token from the Authorization header
 * 2. Decoding the JWT header to get the `kid`
 * 3. Fetching the JWKS from Cognito (cached with 1-hour TTL)
 * 4. Finding the matching key by `kid`
 * 5. Verifying the RS256 signature, `exp`, `iss`, and `token_use === "access"`
 * 6. Attaching decoded claims to `req.user`
 */

import { Request, Response, NextFunction } from "express";
import jwt, { JwtHeader, JwtPayload } from "jsonwebtoken";
import jwksRsa from "jwks-rsa";
import { AuthError } from "../utils/errors";

// ---------------------------------------------------------------------------
// Extend Express Request to carry decoded Cognito claims
// ---------------------------------------------------------------------------
declare global {
  namespace Express {
    interface Request {
      user?: {
        sub: string;
        [key: string]: unknown;
      };
    }
  }
}

// ---------------------------------------------------------------------------
// JWKS client cache — one client per User Pool issuer URL, TTL 1 hour
// ---------------------------------------------------------------------------
interface CacheEntry {
  client: jwksRsa.JwksClient;
  createdAt: number;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const jwksClientCache = new Map<string, CacheEntry>();

function getJwksClient(issuerUrl: string): jwksRsa.JwksClient {
  const now = Date.now();
  const cached = jwksClientCache.get(issuerUrl);

  if (cached && now - cached.createdAt < CACHE_TTL_MS) {
    return cached.client;
  }

  const client = jwksRsa({
    jwksUri: `${issuerUrl}/.well-known/jwks.json`,
    cache: true,
    cacheMaxEntries: 10,
    cacheMaxAge: CACHE_TTL_MS,
    rateLimit: true,
  });

  jwksClientCache.set(issuerUrl, { client, createdAt: now });
  return client;
}

// ---------------------------------------------------------------------------
// Retrieve the signing key for a given `kid` from the JWKS endpoint
// ---------------------------------------------------------------------------
async function getSigningKey(issuerUrl: string, kid: string): Promise<string> {
  const client = getJwksClient(issuerUrl);

  return new Promise<string>((resolve, reject) => {
    client.getSigningKey(kid, (err, key) => {
      if (err || !key) {
        reject(new AuthError("Unable to find matching signing key"));
        return;
      }
      resolve(key.getPublicKey());
    });
  });
}

// ---------------------------------------------------------------------------
// Auth middleware
// ---------------------------------------------------------------------------
async function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. Extract Bearer token from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AuthError("Missing or malformed Authorization header");
    }
    const token = authHeader.slice(7); // Remove "Bearer " prefix

    // 2. Decode header to get `kid` (without verifying signature yet)
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || typeof decoded === "string") {
      throw new AuthError("Invalid token format");
    }

    const header = decoded.header as JwtHeader;
    const kid = header.kid;
    if (!kid) {
      throw new AuthError("Token header missing kid");
    }

    // 3. Build the expected issuer URL from environment variables
    const region = process.env.AWS_REGION;
    const userPoolId = process.env.COGNITO_USER_POOL_ID;

    if (!region || !userPoolId) {
      throw new AuthError("Server authentication configuration error");
    }

    const issuerUrl = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;

    // 4. Fetch the signing key (JWKS client handles caching internally)
    const signingKey = await getSigningKey(issuerUrl, kid);

    // 5. Verify the token: RS256 signature, exp, iss, and token_use
    const payload = jwt.verify(token, signingKey, {
      algorithms: ["RS256"],
      issuer: issuerUrl,
    }) as JwtPayload;

    // 6. Verify token_use === "access"
    if (payload["token_use"] !== "access") {
      throw new AuthError("Token is not an access token");
    }

    // 7. Verify sub claim is present
    if (!payload.sub) {
      throw new AuthError("Token missing sub claim");
    }

    // 8. Attach decoded claims to req.user
    req.user = {
      sub: payload.sub,
      ...payload,
    };

    next();
  } catch (err) {
    if (err instanceof AuthError) {
      next(err);
    } else if (err instanceof jwt.TokenExpiredError) {
      next(new AuthError("Token has expired"));
    } else if (err instanceof jwt.JsonWebTokenError) {
      next(new AuthError("Invalid token"));
    } else {
      next(new AuthError("Authentication failed"));
    }
  }
}

export default authMiddleware;
