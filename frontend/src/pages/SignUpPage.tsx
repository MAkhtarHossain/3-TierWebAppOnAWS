import React, { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthProvider";

type Step = "register" | "verify";

const SignUpPage: React.FC = () => {
  const { signUp, confirmSignUp } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ------------------------------------------------------------------
  // Step 1 — Registration
  // ------------------------------------------------------------------
  const handleRegister = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await signUp(email, password);
      setStep("verify");
    } catch (err: unknown) {
      const cognitoError = err as { name?: string; message?: string };

      // If the user is already registered but unconfirmed, move to verify step
      if (
        cognitoError.name === "UserAlreadyAuthenticatedException" ||
        cognitoError.name === "UsernameExistsException"
      ) {
        setStep("verify");
        return;
      }

      setError(cognitoError.message ?? "An unexpected error occurred. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ------------------------------------------------------------------
  // Step 2 — Verification code
  // ------------------------------------------------------------------
  const handleVerify = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await confirmSignUp(email, code);
      navigate("/signin");
    } catch (err: unknown) {
      const cognitoError = err as { message?: string };
      setError(cognitoError.message ?? "Invalid verification code. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  return (
    <main style={{ maxWidth: "400px", margin: "80px auto", padding: "0 16px" }}>
      <h1>Create an account</h1>

      {step === "register" ? (
        <form onSubmit={handleRegister} noValidate>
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
                autoComplete="new-password"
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
            {isSubmitting ? "Creating account…" : "Sign up"}
          </button>

          <p style={{ marginTop: "16px" }}>
            Already have an account?{" "}
            <a href="/signin">Sign in</a>
          </p>
        </form>
      ) : (
        <form onSubmit={handleVerify} noValidate>
          <p>
            A verification code has been sent to <strong>{email}</strong>. Enter
            it below to confirm your account.
          </p>

          <div style={{ marginBottom: "16px" }}>
            <label htmlFor="code">
              Verification code
              <input
                id="code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                autoComplete="one-time-code"
                inputMode="numeric"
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
            {isSubmitting ? "Verifying…" : "Confirm account"}
          </button>
        </form>
      )}
    </main>
  );
};

export default SignUpPage;
