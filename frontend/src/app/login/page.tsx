"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, User } from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useAuth } from "@/stores/AuthContext";

export default function LoginPage() {
  const router = useRouter();
  const { login, continueAsGuest } = useAuth();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberDevice, setRememberDevice] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!identifier.trim() || !password) {
      return setError("Enter your username/email and password.");
    }
    setLoading(true);
    try {
      await login(identifier.trim(), password, rememberDevice);
      router.push("/chat");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleGuest = async () => {
    setError("");
    setGuestLoading(true);
    try {
      await continueAsGuest();
      router.push("/chat");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start guest session.");
      setGuestLoading(false);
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

      <main className="mx-auto my-6 w-full max-w-[420px] animate-zoonie-enter">
        <div className="rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-7 sm:p-8 shadow-sm">
          <div className="flex flex-col items-center text-center">
            <ZoonieLogo variant="mark" className="h-9 w-auto mb-4" />
            <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
            <p className="mt-1 text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              Sign in locally to access your private ZOONIE workspace.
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
                Username or Email
              </label>
              <input
                type="text"
                required
                autoFocus
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                placeholder="alex_m or alex@example.com"
                className="h-11 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6] focus:ring-2 focus:ring-[#5b5ce6]/15"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5]">
                  Password
                </label>
                <Link
                  href="/recover"
                  className="text-xs font-medium text-[#5b5ce6] hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Enter your password"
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
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[#5a5f6d] dark:text-[#a1a7b5] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
                className="h-4 w-4 rounded accent-[#5b5ce6]"
              />
              <span>Remember this device</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#111217] dark:bg-white text-sm font-medium text-white dark:text-[#111217] transition hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Authenticating locally...</span>
                </>
              ) : (
                <span>Log in</span>
              )}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#e5e7eb] dark:bg-white/10" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#8b91a0]">
              or
            </span>
            <div className="h-px flex-1 bg-[#e5e7eb] dark:bg-white/10" />
          </div>

          <button
            type="button"
            disabled={guestLoading}
            onClick={handleGuest}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#e5e7eb] dark:border-white/15 text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] transition hover:bg-[#f3f4f6] dark:hover:bg-white/5 cursor-pointer"
          >
            {guestLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <User className="h-3.5 w-3.5" />}
            <span>Continue as Offline Guest</span>
          </button>

          <p className="mt-5 text-center text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
            New to ZOONIE?{" "}
            <Link href="/signup" className="font-semibold text-[#5b5ce6] hover:underline">
              Create an account
            </Link>
          </p>
        </div>
      </main>

      <footer className="text-center text-xs text-[#8b91a0]">
        100% Offline Local Session Management • Multi-User Isolated Storage
      </footer>
    </div>
  );
}
