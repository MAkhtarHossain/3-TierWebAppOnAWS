/**
 * Contact field validator for the Application Layer.
 *
 * Validates required fields, email format (RFC 5322), and phone format.
 * Exports individual validator functions for independent property testing.
 */

export interface ContactFields {
  firstName?: unknown;
  lastName?: unknown;
  email?: unknown;
  phone?: unknown;
  image?: unknown;
}

export type ValidationSuccess = { valid: true };
export type ValidationFailure = { valid: false; fields: string[]; message: string };
export type ValidationResult = ValidationSuccess | ValidationFailure;

/**
 * RFC 5322-compliant email regex.
 *
 * Covers the vast majority of valid email addresses including:
 * - Quoted local parts
 * - Domain literals
 * - Subdomains
 * - Special characters in local part
 *
 * Source: adapted from the comprehensive RFC 5322 regex commonly used in
 * production validators.
 */
const RFC5322_EMAIL_REGEX =
  /^(?:[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*|"(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21\x23-\x5b\x5d-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])*")@(?:(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?|\[(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?|[a-zA-Z0-9-]*[a-zA-Z0-9]:(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21-\x5a\x53-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])+)\])$/;

/**
 * Phone number allowed character set:
 * digits, spaces, hyphens, parentheses, asterisk, hash, and a leading plus sign.
 *
 * Requirement 1.6: ^[+\d\s\-()\*#]*$
 */
const PHONE_REGEX = /^[+\d\s\-()*#]*$/;

/**
 * Returns true if the given string is a valid RFC 5322 email address.
 */
export function isValidEmail(email: string): boolean {
  return RFC5322_EMAIL_REGEX.test(email);
}

/**
 * Returns true if the given string contains only characters allowed in a
 * phone number: digits, spaces, hyphens, parentheses, asterisk, hash,
 * and a leading plus sign.
 *
 * An empty string is considered valid (phone is optional; presence check is
 * handled separately by validateContact).
 */
export function isValidPhone(phone: string): boolean {
  return PHONE_REGEX.test(phone);
}

/**
 * Validates the contact form fields submitted to the Application Layer.
 *
 * Required fields: firstName, lastName, email, image.
 * Optional field:  phone (validated only when present and non-empty).
 *
 * @returns `{ valid: true }` on success, or
 *          `{ valid: false, fields: string[], message: string }` on failure.
 */
export function validateContact(fields: ContactFields): ValidationResult {
  const invalidFields: string[] = [];

  // --- Required string fields ---
  const requiredStrings: Array<keyof ContactFields> = ["firstName", "lastName", "email"];
  for (const key of requiredStrings) {
    const value = fields[key];
    if (typeof value !== "string" || value.trim() === "") {
      invalidFields.push(key);
    }
  }

  // --- Required image field (truthy check — Buffer or file object) ---
  if (!fields.image) {
    invalidFields.push("image");
  }

  // If required fields are missing, return early with the list.
  if (invalidFields.length > 0) {
    return {
      valid: false,
      fields: invalidFields,
      message: `Missing or empty required fields: ${invalidFields.join(", ")}`,
    };
  }

  // --- Email format (RFC 5322) ---
  // At this point email is guaranteed to be a non-empty string.
  const email = fields.email as string;
  if (!isValidEmail(email)) {
    return {
      valid: false,
      fields: ["email"],
      message: "Invalid email format. Please provide a valid RFC 5322 email address.",
    };
  }

  // --- Phone format (optional field) ---
  const phone = fields.phone;
  if (phone !== undefined && phone !== null && phone !== "") {
    if (typeof phone !== "string" || !isValidPhone(phone)) {
      return {
        valid: false,
        fields: ["phone"],
        message:
          "Invalid phone number format. Allowed characters: digits, spaces, hyphens, parentheses, asterisk, hash, and a leading plus sign.",
      };
    }
  }

  return { valid: true };
}
