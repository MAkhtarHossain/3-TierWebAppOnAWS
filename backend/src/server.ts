import express, { NextFunction, Request, Response } from "express";
import {
  AuthError,
  ForbiddenError,
  NotFoundError,
  ServiceError,
  ValidationError,
} from "./utils/errors";
import contactsRouter from "./routes/contacts";

// ---------------------------------------------------------------------------
// App bootstrap
// ---------------------------------------------------------------------------

export const app = express();

// --- Middleware ---

// Parse JSON bodies
app.use(express.json());

// CORS — allow all origins for development.
// In production this should be tightened to the CloudFront domain.
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );
  if (_req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

// --- Routes ---

// ALB health check — must respond before auth middleware
app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

// Contact CRUD endpoints
app.use("/api/contacts", contactsRouter);

// --- Global error handler ---
// Must be registered after all routes (Express identifies error handlers by
// their 4-argument signature).
app.use(
  (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof ValidationError) {
      const body: { status: string; message: string; fields?: string[] } = {
        status: "error",
        message: err.message,
      };
      if (err.fields && err.fields.length > 0) {
        body.fields = err.fields;
      }
      res.status(err.httpStatus).json(body);
      return;
    }

    if (
      err instanceof AuthError ||
      err instanceof ForbiddenError ||
      err instanceof NotFoundError ||
      err instanceof ServiceError
    ) {
      res.status(err.httpStatus).json({
        status: "error",
        message: err.message,
      });
      return;
    }

    // Unknown / unexpected errors — do not leak internals
    console.error("Unhandled error:", err);
    res.status(500).json({
      status: "error",
      message: "An unexpected error occurred. Please try again later.",
    });
  }
);

// ---------------------------------------------------------------------------
// Start server only when this module is the entry point
// ---------------------------------------------------------------------------

if (require.main === module) {
  const port = process.env.PORT ?? 8080;
  app.listen(port, () => {
    console.log(`Server listening on port ${port}`);
  });
}
