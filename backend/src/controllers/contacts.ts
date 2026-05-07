/**
 * Contact CRUD controllers.
 *
 * Orchestrates field validation, portrait validation (Rekognition),
 * S3 image storage, and RDS persistence for the /api/contacts endpoints.
 *
 * All handlers are async and propagate errors via next(err) so the global
 * error handler in server.ts can map them to the correct HTTP response.
 */

import crypto from "crypto";
import { NextFunction, Request, Response } from "express";

import { validateContact } from "../validators/contactValidator";
import { validatePortrait } from "../services/portraitValidator";
import { uploadImage, deleteImage, getPresignedUrl } from "../services/s3Service";
import {
  createContact as rdsCreateContact,
  getContact as rdsGetContact,
  updateContact as rdsUpdateContact,
  deleteContact as rdsDeleteContact,
} from "../services/rdsService";
import {
  ForbiddenError,
  NotFoundError,
  ServiceError,
  ValidationError,
} from "../utils/errors";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Maps a MIME type to a file extension for the S3 key. */
function extFromMime(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    default:
      return "jpg";
  }
}

// ---------------------------------------------------------------------------
// POST /api/contacts — createContact (Task 8.1)
// ---------------------------------------------------------------------------

/**
 * Creates a new contact record.
 *
 * Flow:
 *   1. Validate form fields (validateContact)
 *   2. Validate portrait (validatePortrait / Rekognition)
 *   3. Upload image to S3 (key: portraits/{uuid}.{ext})
 *   4. INSERT into RDS
 *   5. On RDS failure → delete S3 object (rollback) → throw ServiceError
 *   6. Return { status: "success", message: "Contact created", data: { contactId } }
 */
export async function createContact(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const file = req.file;
    const { firstName, lastName, email, phone } = req.body as {
      firstName?: string;
      lastName?: string;
      email?: string;
      phone?: string;
    };

    // 1. Validate fields (image presence is checked via the file object)
    const validationResult = validateContact({
      firstName,
      lastName,
      email,
      phone,
      image: file ?? null,
    });

    if (!validationResult.valid) {
      throw new ValidationError(validationResult.message, validationResult.fields);
    }

    // At this point file is guaranteed to be present (validateContact checks image)
    const imageFile = file!;

    // 2. Validate portrait
    const portraitResult = await validatePortrait(imageFile.buffer);
    if (!portraitResult.valid) {
      throw new ValidationError(
        portraitResult.reason ?? "Portrait validation failed."
      );
    }

    // 3. Upload to S3
    const uuid = crypto.randomUUID();
    const ext = extFromMime(imageFile.mimetype);
    const s3Key = `portraits/${uuid}.${ext}`;

    try {
      await uploadImage(s3Key, imageFile.buffer, imageFile.mimetype);
    } catch (s3Err) {
      console.error("[createContact] S3 upload failed:", s3Err);
      throw new ServiceError("Temporary service issue, please retry.");
    }

    // 4. INSERT into RDS; rollback S3 on failure
    let contactId: string;
    try {
      contactId = await rdsCreateContact({
        cognitoSub: req.user!.sub,
        firstName: firstName!,
        lastName: lastName!,
        email: email!,
        phone: phone ?? null,
        s3ImageKey: s3Key,
      });
    } catch (rdsErr) {
      console.error("[createContact] RDS insert failed, rolling back S3 object:", rdsErr);
      // Best-effort rollback — deleteImage already swallows errors internally
      await deleteImage(s3Key);
      throw new ServiceError("Temporary service issue, please retry.");
    }

    // 5. Return success
    res.status(200).json({
      status: "success",
      message: "Contact created",
      data: { contactId },
    });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// GET /api/contacts/:contactId — getContactById (Task 8.3)
// ---------------------------------------------------------------------------

/**
 * Retrieves a contact record by ID.
 *
 * Flow:
 *   1. Load record from RDS by contactId
 *   2. 404 if not found
 *   3. 403 if cognito_sub mismatch
 *   4. Generate pre-signed URL for the portrait
 *   5. Return { status: "success", data: ContactRecord }
 */
export async function getContactById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { contactId } = req.params;

    // 1. Load record
    let record;
    try {
      record = await rdsGetContact(contactId);
    } catch (rdsErr) {
      console.error("[getContactById] RDS query failed:", rdsErr);
      throw new ServiceError("Temporary service issue, please retry.");
    }

    // 2. Not found
    if (!record) {
      throw new NotFoundError("Contact not found.");
    }

    // 3. Ownership check
    if (record.cognito_sub !== req.user!.sub) {
      throw new ForbiddenError();
    }

    // 4. Generate pre-signed URL
    let imageUrl: string;
    try {
      imageUrl = await getPresignedUrl(record.s3_image_key);
    } catch (s3Err) {
      console.error("[getContactById] Failed to generate pre-signed URL:", s3Err);
      throw new ServiceError("Temporary service issue, please retry.");
    }

    // 5. Return DTO (snake_case → camelCase)
    res.status(200).json({
      status: "success",
      data: {
        contactId: record.contact_id,
        firstName: record.first_name,
        lastName: record.last_name,
        email: record.email,
        phone: record.phone,
        imageUrl,
        createdAt: record.created_at.toISOString(),
        updatedAt: record.updated_at.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// PUT /api/contacts/:contactId — updateContact (Task 8.4)
// ---------------------------------------------------------------------------

/**
 * Updates an existing contact record.
 *
 * Flow (with new image):
 *   1. Load record; verify ownership
 *   2. Validate updated fields
 *   3. Validate new portrait
 *   4. Upload new S3 object
 *   5. UPDATE RDS (with new s3_image_key)
 *   6. On RDS failure → delete new S3 object (rollback) → throw ServiceError
 *   7. On success → delete old S3 object (best-effort)
 *
 * Flow (no new image):
 *   1. Load record; verify ownership
 *   2. Validate updated fields
 *   3. UPDATE RDS with text fields only
 */
export async function updateContact(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { contactId } = req.params;
    const file = req.file;
    const { firstName, lastName, email, phone } = req.body as {
      firstName?: string;
      lastName?: string;
      email?: string;
      phone?: string;
    };

    // 1. Load record and verify ownership
    let record;
    try {
      record = await rdsGetContact(contactId);
    } catch (rdsErr) {
      console.error("[updateContact] RDS query failed:", rdsErr);
      throw new ServiceError("Temporary service issue, please retry.");
    }

    if (!record) {
      throw new NotFoundError("Contact not found.");
    }

    if (record.cognito_sub !== req.user!.sub) {
      throw new ForbiddenError();
    }

    // 2. Validate updated fields
    const validationResult = validateContact({
      firstName,
      lastName,
      email,
      phone,
      // For updates, image is optional — pass the file if present, otherwise
      // pass a truthy sentinel so the required-image check is satisfied using
      // the existing record's image.
      image: file ?? record.s3_image_key,
    });

    if (!validationResult.valid) {
      throw new ValidationError(validationResult.message, validationResult.fields);
    }

    if (file) {
      // 3. Validate new portrait
      const portraitResult = await validatePortrait(file.buffer);
      if (!portraitResult.valid) {
        throw new ValidationError(
          portraitResult.reason ?? "Portrait validation failed."
        );
      }

      // 4. Upload new S3 object
      const uuid = crypto.randomUUID();
      const ext = extFromMime(file.mimetype);
      const newS3Key = `portraits/${uuid}.${ext}`;
      const oldS3Key = record.s3_image_key;

      try {
        await uploadImage(newS3Key, file.buffer, file.mimetype);
      } catch (s3Err) {
        console.error("[updateContact] S3 upload failed:", s3Err);
        throw new ServiceError("Temporary service issue, please retry.");
      }

      // 5. UPDATE RDS with new key; rollback new S3 object on failure
      try {
        await rdsUpdateContact(contactId, {
          firstName,
          lastName,
          email,
          phone: phone ?? null,
          s3ImageKey: newS3Key,
        });
      } catch (rdsErr) {
        console.error(
          "[updateContact] RDS update failed, rolling back new S3 object:",
          rdsErr
        );
        await deleteImage(newS3Key);
        throw new ServiceError("Temporary service issue, please retry.");
      }

      // 7. Delete old S3 object (best-effort)
      deleteImage(oldS3Key).catch((err) => {
        console.error(
          `[updateContact] Best-effort delete of old S3 key "${oldS3Key}" failed:`,
          err
        );
      });
    } else {
      // No new image — update text fields only
      try {
        await rdsUpdateContact(contactId, {
          firstName,
          lastName,
          email,
          phone: phone ?? null,
        });
      } catch (rdsErr) {
        console.error("[updateContact] RDS update failed:", rdsErr);
        throw new ServiceError("Temporary service issue, please retry.");
      }
    }

    res.status(200).json({
      status: "success",
      message: "Contact updated",
    });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/contacts/:contactId — deleteContact (Task 8.6)
// ---------------------------------------------------------------------------

/**
 * Deletes a contact record and its portrait.
 *
 * Flow:
 *   1. Load record; verify ownership
 *   2. DELETE from RDS (→ 500 on failure)
 *   3. DELETE from S3 best-effort (log orphaned key on failure)
 *   4. Return { status: "success", message: "Contact deleted" }
 */
export async function deleteContact(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { contactId } = req.params;

    // 1. Load record and verify ownership
    let record;
    try {
      record = await rdsGetContact(contactId);
    } catch (rdsErr) {
      console.error("[deleteContact] RDS query failed:", rdsErr);
      throw new ServiceError("Temporary service issue, please retry.");
    }

    if (!record) {
      throw new NotFoundError("Contact not found.");
    }

    if (record.cognito_sub !== req.user!.sub) {
      throw new ForbiddenError();
    }

    const s3Key = record.s3_image_key;

    // 2. DELETE from RDS
    try {
      await rdsDeleteContact(contactId);
    } catch (rdsErr) {
      console.error("[deleteContact] RDS delete failed:", rdsErr);
      throw new ServiceError("Temporary service issue, please retry.");
    }

    // 3. DELETE from S3 (best-effort)
    deleteImage(s3Key).catch((err) => {
      console.error(
        `[deleteContact] Best-effort S3 delete of orphaned key "${s3Key}" failed:`,
        err
      );
    });

    // 4. Return success
    res.status(200).json({
      status: "success",
      message: "Contact deleted",
    });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// GET /api/contacts/me — getMyContact
// ---------------------------------------------------------------------------
import {
  getContactBySub,
  listContacts as rdsListContacts,
} from "../services/rdsService";

/**
 * Returns the contact record for the currently authenticated user, or 404.
 */
export async function getMyContact(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const record = await getContactBySub(req.user!.sub).catch((err) => {
      console.error("[getMyContact] RDS query failed:", err);
      throw new ServiceError("Temporary service issue, please retry.");
    });

    if (!record) {
      throw new NotFoundError("No contact record found for this user.");
    }

    const imageUrl = await getPresignedUrl(record.s3_image_key).catch(() => "");

    res.status(200).json({
      status: "success",
      data: {
        contactId: record.contact_id,
        firstName: record.first_name,
        lastName: record.last_name,
        email: record.email,
        phone: record.phone,
        imageUrl,
        createdAt: record.created_at.toISOString(),
        updatedAt: record.updated_at.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// GET /api/contacts — listContacts
// ---------------------------------------------------------------------------

/**
 * Returns a list of all contacts (name + thumbnail) for the dashboard grid.
 */
export async function listContacts(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rows = await rdsListContacts().catch((err) => {
      console.error("[listContacts] RDS query failed:", err);
      throw new ServiceError("Temporary service issue, please retry.");
    });

    // Generate pre-signed URLs for all portraits in parallel
    const contacts = await Promise.all(
      rows.map(async (row) => ({
        contactId: row.contact_id,
        firstName: row.first_name,
        lastName: row.last_name,
        imageUrl: await getPresignedUrl(row.s3_image_key).catch(() => ""),
        isOwner: row.cognito_sub === req.user!.sub,
      }))
    );

    res.status(200).json({ status: "success", data: contacts });
  } catch (err) {
    next(err);
  }
}
