// Errors a credential store may throw to drive the password prompt.
// Any other error is logged and shown to the viewer as a generic failure.

export class PasswordRequiredError extends Error {
  constructor(message = 'This credential is password protected') {
    super(message);
    this.code = 'PASSWORD_REQUIRED';
  }
}

export class InvalidPasswordError extends Error {
  constructor(message = 'Invalid password') {
    super(message);
    this.code = 'INVALID_PASSWORD';
  }
}

// Thrown by a source's write() with { overwrite: false } when the object already exists.
export class AlreadyExistsError extends Error {
  constructor(message = 'A credential with this key already exists') {
    super(message);
    this.code = 'ALREADY_EXISTS';
  }
}
