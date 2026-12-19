"use client";

import { GoogleLogin } from "@react-oauth/google";
import GoogleAuthProvider from "./GoogleAuthProvider";

interface GoogleConfirmButtonProps {
  /** Receives a Google ID token, which the API verifies against the account email. */
  onCredential: (credential: string) => void;
  onError: (message: string) => void;
}

/**
 * Re-confirms the signed-in user's identity with Google (e.g. before setting a
 * password). Unlike GoogleSignInButton it doesn't sign in: it only hands the
 * credential back. Renders nothing when Google sign-in isn't configured.
 */
export default function GoogleConfirmButton({ onCredential, onError }: GoogleConfirmButtonProps) {
  if (!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) return null;

  return (
    <GoogleAuthProvider>
      <GoogleLogin
        text="continue_with"
        onSuccess={(response) => {
          if (response.credential) onCredential(response.credential);
          else onError("Failed to retrieve Google credentials. Please try again.");
        }}
        onError={() => onError("Google confirmation was canceled or failed.")}
      />
    </GoogleAuthProvider>
  );
}
