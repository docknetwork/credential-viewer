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
