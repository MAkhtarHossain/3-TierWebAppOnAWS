/**
 * Portrait validation service using Amazon Rekognition.
 *
 * Validates that an image contains exactly one human face.
 * Uses a 5-second timeout via AbortSignal.timeout.
 */

import {
  RekognitionClient,
  DetectFacesCommand,
} from "@aws-sdk/client-rekognition";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Portrait validator
// ---------------------------------------------------------------------------

/**
 * Validates that the provided image buffer contains exactly one human face.
 *
 * @param imageBytes - Raw image bytes as a Buffer
 * @returns ValidationResult indicating whether the image is valid and why not if invalid
 */
export async function validatePortrait(
  imageBytes: Buffer
): Promise<ValidationResult> {
  try {
    const client = new RekognitionClient({});
    const command = new DetectFacesCommand({
      Image: { Bytes: imageBytes },
      Attributes: ["DEFAULT"],
    });

    // Enforce a 5-second timeout via AbortSignal
    const response = await client.send(command, {
      abortSignal: AbortSignal.timeout(5000),
    });

    const faces = response.FaceDetails ?? [];

    if (faces.length === 0) {
      return { valid: false, reason: "No human face detected in the image." };
    }

    if (faces.length > 1) {
      return { valid: false, reason: "Image must contain exactly one person." };
    }

    return { valid: true };
  } catch {
    // Any error (network, timeout, throttling, invalid image, etc.) returns
    // a user-friendly retry message without leaking the raw AWS error.
    return {
      valid: false,
      reason:
        "Image validation is temporarily unavailable. Please try again.",
    };
  }
}
