/**
 * Contacts router.
 *
 * Mounts authMiddleware on all routes and wires each HTTP method to its
 * corresponding controller handler.  The `upload` instance (multer, memory
 * storage, 5 MB limit) is imported from server.ts so the same configuration
 * is shared across the application.
 */

import { Router } from "express";

import authMiddleware from "../middleware/auth";
import { upload } from "../middleware/upload";
import {
  createContact,
  getContactById,
  updateContact,
  deleteContact,
  getMyContact,
  listContacts,
} from "../controllers/contacts";

const router = Router();

// All routes require a valid Cognito Access Token.
router.use(authMiddleware);

// GET /api/contacts — list all contacts for the dashboard grid
router.get("/", listContacts);

// GET /api/contacts/me — get the logged-in user's own contact record
router.get("/me", getMyContact);

// POST /api/contacts — create a new contact with portrait upload
router.post("/", upload.single("image"), createContact);

// GET /api/contacts/:contactId — retrieve a contact record
router.get("/:contactId", getContactById);

// PUT /api/contacts/:contactId — update a contact (optional portrait replacement)
router.put("/:contactId", upload.single("image"), updateContact);

// DELETE /api/contacts/:contactId — delete a contact record and portrait
router.delete("/:contactId", deleteContact);

export default router;
