/**
 * S3 image storage service.
 *
 * Provides upload, delete, and pre-signed URL generation for portrait images.
 * Reads the target bucket name from the IMAGES_BUCKET_NAME environment variable.
 */

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// ---------------------------------------------------------------------------
// S3 client (module-level singleton)
// ---------------------------------------------------------------------------

const s3Client = new S3Client({});

function getBucketName(): string {
  const bucket = process.env.IMAGES_BUCKET_NAME;
  if (!bucket) {
    throw new Error("IMAGES_BUCKET_NAME environment variable is not set");
  }
  return bucket;
}

// ---------------------------------------------------------------------------
// Service functions
// ---------------------------------------------------------------------------

/**
 * Uploads an image buffer to S3 with server-side encryption (AES256).
 *
 * @param key         - S3 object key (e.g. "portraits/uuid.jpg")
 * @param buffer      - Raw image bytes
 * @param contentType - MIME type (e.g. "image/jpeg")
 */
export async function uploadImage(
  key: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  const command = new PutObjectCommand({
    Bucket: getBucketName(),
    Key: key,
    Body: buffer,
    ContentType: contentType,
    ServerSideEncryption: "AES256",
  });

  await s3Client.send(command);
}

/**
 * Deletes an image from S3.
 *
 * This is a best-effort operation: errors are logged but not thrown,
 * so callers are not blocked by S3 cleanup failures.
 *
 * @param key - S3 object key to delete
 */
export async function deleteImage(key: string): Promise<void> {
  try {
    const command = new DeleteObjectCommand({
      Bucket: getBucketName(),
      Key: key,
    });

    await s3Client.send(command);
  } catch (err) {
    // Best-effort: log the error but do not propagate it
    console.error(`[s3Service] Failed to delete S3 object "${key}":`, err);
  }
}

/**
 * Generates a pre-signed URL for reading an S3 object.
 *
 * @param key        - S3 object key
 * @param ttlSeconds - URL expiry in seconds (default: 900 = 15 minutes)
 * @returns Pre-signed HTTPS URL
 */
export async function getPresignedUrl(
  key: string,
  ttlSeconds = 900
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: getBucketName(),
    Key: key,
  });

  return getSignedUrl(s3Client, command, { expiresIn: ttlSeconds });
}
