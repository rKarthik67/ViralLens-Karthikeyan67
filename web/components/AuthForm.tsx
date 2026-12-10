"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "signup") {
        await api.signup(email, password);
      } else {
        await api.login(email, password);
      }
      router.replace("/app");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  }

  const isSignup = mode === "signup";

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-4">
      <div className="animate-fade-in-up w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber to-purple text-xl font-extrabold text-white shadow-[0_8px_24px_rgba(59,130,246,0.25)]">
            V
          </div>
          <p className="text-2xl font-extrabold tracking-tight text-ink">ViralLens</p>
          <p className="mt-1 text-sm text-ink-soft">Chat with your documents</p>
        </div>

        <div className="rounded-2xl border border-line bg-panel p-6 shadow-lg">
          <h1 className="mb-5 text-xl font-bold tracking-tight text-ink">
            {isSignup ? "Create your account" : "Sign in"}
          </h1>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="mb-1 block text-sm text-ink-soft">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border-2 border-line bg-paper px-3 py-2 text-sm text-ink outline-none transition-all focus:border-amber focus:shadow-[0_0_0_3px_rgba(59,130,246,0.1)]"
                placeholder="you@company.com"
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1 block text-sm text-ink-soft">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border-2 border-line bg-paper px-3 py-2 text-sm text-ink outline-none transition-all focus:border-amber focus:shadow-[0_0_0_3px_rgba(59,130,246,0.1)]"
                placeholder={isSignup ? "At least 8 characters" : "••••••••"}
              />
            </div>

            {error && (
              <p className="animate-fade-in rounded-lg bg-rust-soft px-3 py-2 text-sm text-rust">{error}</p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-gradient-to-br from-amber to-amber-hover px-3 py-2.5 text-sm font-semibold text-white shadow-[0_2px_8px_rgba(59,130,246,0.3)] transition-all hover:shadow-[0_4px_12px_rgba(59,130,246,0.4)] disabled:opacity-60"
            >
              {submitting ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-sm text-ink-soft">
          {isSignup ? (
            <>
              Already have an account?{" "}
              <Link href="/login" className="font-semibold text-amber underline-offset-2 hover:underline">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New here?{" "}
              <Link href="/signup" className="font-semibold text-amber underline-offset-2 hover:underline">
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
