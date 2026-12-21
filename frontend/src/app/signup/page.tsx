"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/stores/AuthContext";

export default function SignupPage() {
  const router = useRouter();
  const { signup } = useAuth();

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberDevice, setRememberDevice] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Post-signup offline Recovery Key confirmation step
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [recoveryWarning, setRecoveryWarning] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Password strength evaluation
  const hasMinLen = password.length >= 8;
  const hasMixed = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasNumOrSym = /[0-9!@#$%^&*(),.?":{}|<>_\-+=~`]/.test(password);
  const score = [hasMinLen, hasMixed, hasNumOrSym, password.length >= 12].filter(Boolean).length;
  const strengthLabel = ["", "Weak", "Fair", "Strong", "Very Strong"][score];
  const strengthColor = [
    "bg-[#e5e7eb]",
    "bg-red-500",
    "bg-amber-500",
    "bg-[#5b5ce6]",
    "bg-emerald-500",
  ][score];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!fullName.trim()) return setError("Full name is required.");
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username.trim())) {
      return setError("Username must be 3–32 characters (letters, numbers, _, ., -).");
    }
    if (!hasMinLen || !hasMixed || !hasNumOrSym) {
      return setError("Please meet all password strength requirements.");
    }
    if (password !== confirmPassword) {
      return setError("Passwords do not match.");
    }

    setLoading(true);
    try {
      const res = await signup({
        full_name: fullName.trim(),
        username: username.trim(),
        email: email.trim() || undefined,
        password,
        confirm_password: confirmPassword,
        remember_device: rememberDevice,
      });
      setRecoveryKey(res.recovery_key);
      setRecoveryWarning(res.recovery_warning);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create local account.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyKey = async () => {
    if (!recoveryKey) return;
    await navigator.clipboard.writeText(recoveryKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadKey = () => {
    if (!recoveryKey) return;
    const content = [
      "ZOONIE OFFLINE RECOVERY KEY",
      "===========================",
      `Account: ${username}`,
      `Recovery Key: ${recoveryKey}`,
      "",
      "Keep this file in a secure offline location.",
      "Losing both your password and this recovery key may make encrypted data unrecoverable.",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `zoonie-recovery-key-${username}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmRecoveryKey = async () => {
    setConfirming(true);
    try {
      await apiFetch("/api/auth/recovery-key/confirm", { method: "POST" });
    } catch {
      // proceed even if already confirmed
    } finally {
      setConfirming(false);
      router.push("/chat");
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#fafafb] dark:bg-[#141519] text-[#111217] dark:text-[#f3f4f6] px-6 py-6 transition-colors">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link
          href="/welcome"
          className="inline-flex items-center gap-2 text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] hover:text-[#111217] dark:hover:text-white transition"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Welcome</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto my-6 w-full max-w-[440px] animate-zoonie-enter">
        <div className="rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-7 sm:p-8 shadow-sm">
          {!recoveryKey ? (
            <>
              <div className="flex flex-col items-center text-center">
                <ZoonieLogo variant="mark" className="h-9 w-auto mb-4" />
                <h1 className="text-2xl font-semibold tracking-tight">Create local account</h1>
                <p className="mt-1 text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
                  Stored locally with Argon2id encryption. No internet required.
                </p>
              </div>

              {error && (
                <div className="mt-5 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/8 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6] focus:ring-2 focus:ring-[#5b5ce6]/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    Username *
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="alex_m"
                    autoComplete="username"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6] focus:ring-2 focus:ring-[#5b5ce6]/15"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5]">
                      Email (optional)
                    </label>
                    <span className="text-[11px] text-[#8b91a0]">Not verified offline</span>
                  </div>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="alex@example.com"
                    autoComplete="email"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6] focus:ring-2 focus:ring-[#5b5ce6]/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Minimum 8 characters"
                      className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 pr-10 text-sm outline-none focus:border-[#5b5ce6] focus:ring-2 focus:ring-[#5b5ce6]/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#8b91a0] hover:text-[#111217] dark:hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {/* Strength indicator */}
                  {password.length > 0 && (
                    <div className="mt-2.5 space-y-2">
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4].map((idx) => (
                          <div
                            key={idx}
                            className={`h-1 flex-1 rounded-full transition-colors ${
                              idx <= score ? strengthColor : "bg-[#e5e7eb] dark:bg-white/10"
                            }`}
                          />
                        ))}
                        <span className="ml-1 text-[11px] font-medium text-[#5a5f6d] dark:text-[#a1a7b5]">
                          {strengthLabel}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-1 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                        {[
                          { ok: hasMinLen, text: "At least 8 characters" },
                          { ok: hasMixed, text: "Uppercase & lowercase letters" },
                          { ok: hasNumOrSym, text: "Number or special symbol" },
                        ].map((r) => (
                          <div key={r.text} className="flex items-center gap-1.5">
                            <Check
                              className={`h-3 w-3 ${
                                r.ok ? "text-emerald-500" : "text-[#8b91a0] opacity-40"
                              }`}
                            />
                            <span className={r.ok ? "text-emerald-600 dark:text-emerald-400" : ""}>
                              {r.text}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    Confirm Password *
                  </label>
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Re-enter password"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6] focus:ring-2 focus:ring-[#5b5ce6]/15"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-[#5a5f6d] dark:text-[#a1a7b5] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#5b5ce6]"
                  />
                  <span>Remember this device (keep local session active for 30 days)</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#111217] dark:bg-white text-sm font-medium text-white dark:text-[#111217] transition hover:opacity-90 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Creating local account...</span>
                    </>
                  ) : (
                    <span>Create Account</span>
                  )}
                </button>
              </form>

              <p className="mt-5 text-center text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                Already have a local account?{" "}
                <Link href="/login" className="font-semibold text-[#5b5ce6] hover:underline">
                  Log in
                </Link>
              </p>
            </>
          ) : (
            /* Offline Recovery Key Display & Confirmation */
            <div className="space-y-5">
              <div className="flex flex-col items-center text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5b5ce6]/12 text-[#5b5ce6]">
                  <KeyRound className="h-6 w-6" />
                </div>
                <h1 className="text-xl font-semibold">Save Your Offline Recovery Key</h1>
                <p className="mt-1 text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                  This key is displayed once and lets you reset your password completely offline.
                </p>
              </div>

              <div className="rounded-2xl border border-[#5b5ce6]/30 bg-[#5b5ce6]/6 p-4 text-center">
                <p className="font-mono text-base sm:text-lg font-bold tracking-wider text-[#111217] dark:text-white select-all">
                  {recoveryKey}
                </p>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#23262f] px-3 py-1.5 text-xs font-medium hover:bg-[#f3f4f6] cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "Copied" : "Copy Key"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadKey}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#23262f] px-3 py-1.5 text-xs font-medium hover:bg-[#f3f4f6] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download .txt</span>
                  </button>
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/8 p-3.5 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <p>{recoveryWarning}</p>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#5a5f6d] dark:text-[#a1a7b5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedSaved}
                  onChange={(e) => setConfirmedSaved(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-[#5b5ce6]"
                />
                <span>
                  I have stored my recovery key safely and understand that losing both my password and recovery key may make encrypted data unrecoverable.
                </span>
              </label>

              <button
                type="button"
                disabled={!confirmedSaved || confirming}
                onClick={handleConfirmRecoveryKey}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#5b5ce6] text-sm font-medium text-white transition hover:bg-[#4a4bd4] disabled:opacity-45 cursor-pointer"
              >
                {confirming ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                <span>Confirm &amp; Enter ZOONIE</span>
              </button>
            </div>
          )}
        </div>
      </main>

      <footer className="text-center text-xs text-[#8b91a0]">
        Passwords are hashed locally using Argon2id and never leave your machine.
      </footer>
    </div>
  );
}
