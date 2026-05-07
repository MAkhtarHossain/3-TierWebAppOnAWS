import React, { FormEvent, useState } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { useAuth } from "../context/AuthProvider";

interface LocationState {
  from?: { pathname: string };
}

const SignInPage: React.FC = () => {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Redirect back to the page the user was trying to reach, or default to /contacts/new
  const from =
    (location.state as LocationState | null)?.from?.pathname ?? "/dashboard";

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await signIn(email, password);
      navigate(from, { replace: true });
    } catch (err: unknown) {
      const cognitoError = err as { name?: string; message?: string };

      // Map all auth failures to a generic message to avoid leaking details
      if (
        cognitoError.name === "NotAuthorizedException" ||
        cognitoError.name === "UserNotFoundException" ||
        cognitoError.name === "UserNotConfirmedException"
      ) {
        setError("Email or password is invalid.");
      } else if (cognitoError.name === "UserAlreadyAuthenticatedException") {
        // Already signed in — just redirect
        navigate(from, { replace: true });
        return;
      } else {
        setError(cognitoError.message ?? "An unexpected error occurred. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main style={{ maxWidth: "400px", margin: "80px auto", padding: "0 16px" }}>
      <h1>Sign in</h1>

      <form onSubmit={handleSubmit} noValidate>
        <div style={{ marginBottom: "16px" }}>
          <label htmlFor="email">
            Email address
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              style={{ display: "block", width: "100%", marginTop: "4px" }}
            />
          </label>
        </div>

        <div style={{ marginBottom: "16px" }}>
          <label htmlFor="password">
            Password
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              style={{ display: "block", width: "100%", marginTop: "4px" }}
            />
          </label>
        </div>

        {error && (
          <p role="alert" style={{ color: "red", marginBottom: "16px" }}>
            {error}
          </p>
        )}

        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Signing in…" : "Sign in"}
        </button>

        <p style={{ marginTop: "16px" }}>
          Don&apos;t have an account?{" "}
          <Link to="/signup">Sign up</Link>
        </p>
      </form>
    </main>
  );
};

export default SignInPage;
