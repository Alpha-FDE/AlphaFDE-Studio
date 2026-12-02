/**
 * AlphaFDE Studio — Service layer errors
 *
 * Services signal *why* a request failed so the HTTP layer can map it to the
 * right status code. Anything that is not an `AppError` is an unexpected fault
 * and stays a 500.
 */

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** The request is well-formed but not acceptable — 400. */
export class ValidationError extends AppError {
  constructor(message: string) {
    super(400, message);
  }
}

/** The referenced record does not exist — 404. */
export class NotFoundError extends AppError {
  constructor(message: string) {
    super(404, message);
  }
}
