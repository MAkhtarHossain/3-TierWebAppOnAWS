import multer from "multer";

/**
 * Multer instance with memory storage and 5 MB file size limit.
 * Exported as a standalone module to avoid circular dependency between
 * server.ts and routes/contacts.ts.
 */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
});
