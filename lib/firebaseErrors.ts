import { FirebaseError } from "firebase/app";

/**
 * Maps Firebase Auth and Firestore errors to user-friendly messages.
 * Preserves explicit domain messages like "Access denied".
 */
export function getFriendlyFirebaseError(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      // Authentication errors
      case "auth/invalid-email":
        return "Please enter a valid email address.";
      case "auth/user-disabled":
        return "This account has been disabled. Contact an administrator.";
      case "auth/user-not-found":
      case "auth/wrong-password":
      case "auth/invalid-credential":
        return "Invalid email or password. Please check your credentials and try again.";
      case "auth/too-many-requests":
        return "Too many failed login attempts. Please wait a moment and try again.";
      case "auth/network-request-failed":
        return "Network error. Please check your internet connection and try again.";
      case "auth/missing-password":
        return "Please enter your password.";

      // Firestore errors
      case "permission-denied":
        return "You do not have permission to access this data.";
      case "unavailable":
        return "Service is temporarily unavailable. Please check your connection.";
      case "not-found":
        return "Requested record was not found.";
      case "failed-precondition":
        return "Database query could not be completed. Please check Firestore indexes.";

      default:
        return fallback;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

