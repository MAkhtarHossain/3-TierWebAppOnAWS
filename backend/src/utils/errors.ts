/**
 * Typed HTTP error classes for the application layer.
 * Each class extends Error and carries an httpStatus property
 * so the global error handler can map them to the correct HTTP response.
 */

export class ValidationError extends Error {
  readonly httpStatus = 400;
  readonly fields?: string[];

  constructor(message: string, fields?: string[]) {
    super(message);
    this.name = "ValidationError";
    this.fields = fields;
    // Restore prototype chain (required when extending built-ins in TypeScript)
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class AuthError extends Error {
  readonly httpStatus = 401;

  constructor(message = "Unauthorized") {
    super(message);
    this.name = "AuthError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ForbiddenError extends Error {
  readonly httpStatus = 403;

  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class NotFoundError extends Error {
  readonly httpStatus = 404;

  constructor(message = "Not found") {
    super(message);
    this.name = "NotFoundError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ServiceError extends Error {
  readonly httpStatus = 500;

  constructor(message = "Internal server error") {
    super(message);
    this.name = "ServiceError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
