"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, setToken } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"auth" | "mfa" | "setup-mfa">("auth");
  const [setupInfo, setSetupInfo] = useState<{ totpSecret: string; otpauth: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ needsSetup: boolean }>("/v1/auth/status")
      .then((data) => setNeedsSetup(data.needsSetup))
      .catch(() => setError("Governance API is not reachable."));
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      if (needsSetup && step === "auth") {
        const setup = await api<{ totpSecret: string; otpauth: string }>("/v1/auth/setup", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        setSetupInfo(setup);
        setNeedsSetup(false);
        setStep("setup-mfa");
        return;
      }
      if (step === "auth" || step === "setup-mfa") {
        if (step === "setup-mfa") {
          const login = await api<{ token: string }>("/v1/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password }),
          });
          setToken(login.token);
          setStep("mfa");
          return;
        }
        const login = await api<{ token: string }>("/v1/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        setToken(login.token);
        setStep("mfa");
        return;
      }
      const verified = await api<{ token: string }>("/v1/auth/mfa", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      setToken(verified.token);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "login_failed");
    }
  }

  return (
    <div className="auth card">
      <h1>HAI operator access</h1>
      <p className="muted">Human authority stays independent of the AI. MFA is required.</p>
      <form onSubmit={onSubmit}>
        {step !== "mfa" && (
          <>
            <label>Email</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required />
            <label>Password</label>
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" minLength={10} required />
          </>
        )}
        {setupInfo && (
          <div>
            <p>Enroll this TOTP secret in your authenticator, then continue.</p>
            <pre>{setupInfo.totpSecret}</pre>
          </div>
        )}
        {step === "mfa" && (
          <>
            <label>Authenticator code</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" required />
          </>
        )}
        {error && <p className="pill bad">{error}</p>}
        <button className="btn" type="submit">
          {needsSetup ? "Create operator" : step === "mfa" ? "Verify MFA" : step === "setup-mfa" ? "Continue to MFA" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
