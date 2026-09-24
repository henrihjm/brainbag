/**
 * Plain-language messages for sign-in failures.
 *
 * Better Auth redirects a failed OAuth callback to the error URL as
 * `?error=<code>` (see `OAUTH_CALLBACK_ERROR_CODES` in better-auth). Only
 * known codes get specific copy; everything else — including provider-side
 * cancels and magic-link verification failures — falls back to a generic
 * retry message, so no internal detail ever leaks into the banner.
 */
const CALLBACK_MESSAGES: Record<string, string> = {
  no_code: "The sign-in attempt came back incomplete. Please try again.",
  oauth_provider_not_found:
    "That provider is not set up on this server yet. Pick another method.",
  invalid_code: "The sign-in attempt failed or expired. Please try again.",
  unable_to_get_user_info:
    "We could not read your profile from the provider. Please try again.",
  email_does_not_match:
    "The email at the provider does not match this account. Try another method.",
  email_not_found: "No account exists for that email yet.",
  email_not_verified:
    "Your email is not verified at the provider. Verify it there, then try again.",
};

/** Retry copy shared by unknown callback codes and failed social sign-ins. */
export const SIGN_IN_FAILURE_MESSAGE = "Sign-in did not complete. Please try again.";

/** Shown when the magic-link send request itself fails. */
export const MAGIC_LINK_FAILURE_MESSAGE =
  "We could not send the sign-in email. Please try again in a moment.";

/** Maps a `?error=` code to a banner message; empty when there is no error. */
export function loginErrorMessage(error?: string): string {
  if (!error) return "";
  return CALLBACK_MESSAGES[error] ?? SIGN_IN_FAILURE_MESSAGE;
}
