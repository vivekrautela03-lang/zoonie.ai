"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
} from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { apiFetch } from "@/lib/api";

export default function PasswordRecoveryPage() {
  const [identifier, setIdentifier] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [newIssuedKey, setNewIssuedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      return setError("New passwords do not match.");
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ new_recovery_key: string }>("/api/auth/recover-password", {
        method: "POST",
        body: JSON.stringify({
          identifier: identifier.trim(),
          recovery_key: recoveryKey.trim(),
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      setNewIssuedKey(res.new_recovery_key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password recovery failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#fafafb] dark:bg-[#141519] text-[#111217] dark:text-[#f3f4f6] px-6 py-6 transition-colors">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link
          href="/login"
          className="inline-flex items-center gap-2 text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] hover:text-[#111217] dark:hover:text-white transition"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Login</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto my-6 w-full max-w-[440px] animate-zoonie-enter">
        <div className="rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-7 sm:p-8 shadow-sm">
          {!newIssuedKey ? (
            <>
              <div className="flex flex-col items-center text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#5b5ce6]/12 text-[#5b5ce6]">
                  <KeyRound className="h-5 w-5" />
                </div>
                <h1 className="text-2xl font-semibold tracking-tight">Offline Password Recovery</h1>
                <p className="mt-1 text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                  Reset your local password using the recovery key generated at signup.
                </p>
              </div>

              <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/8 p-3 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <p>
                  ZOONIE operates offline without cloud email resets. Losing both your password and recovery key may make encrypted data unrecoverable.
                </p>
              </div>

              {error && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/8 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleReset} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    Username or Email
                  </label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="alex_m"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    Recovery Key
                  </label>
                  <input
                    type="text"
                    required
                    value={recoveryKey}
                    onChange={(e) => setRecoveryKey(e.target.value)}
                    placeholder="ZOONIE-XXXX-XXXX-XXXX-XXXX"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 font-mono text-sm uppercase outline-none focus:border-[#5b5ce6]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    New Password
                  </label>
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 chars, mixed case & number/symbol"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#111217] dark:bg-white text-sm font-medium text-white dark:text-[#111217] hover:opacity-90 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <span>Reset Password Locally</span>}
                </button>
              </form>
            </>
          ) : (
            <div className="space-y-5 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-500">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-semibold">Password Updated</h1>
                <p className="mt-1 text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                  Your old recovery key has been rotated. Save your new recovery key below:
                </p>
              </div>
              <div className="rounded-2xl border border-[#5b5ce6]/30 bg-[#5b5ce6]/6 p-4">
                <p className="font-mono text-base font-bold tracking-wider select-all">
                  {newIssuedKey}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(newIssuedKey);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#23262f] px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? "Copied" : "Copy New Key"}</span>
                </button>
              </div>
              <Link
                href="/login"
                className="flex h-11 w-full items-center justify-center rounded-xl bg-[#5b5ce6] text-sm font-medium text-white hover:bg-[#4a4bd4]"
              >
                Log in with New Password
              </Link>
            </div>
          )}
        </div>
      </main>

      <footer className="flex justify-center">
        <ZoonieLogo variant="full" className="h-7 w-auto opacity-70" />
      </footer>
    </div>
  );
}
