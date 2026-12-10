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
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <p className="font-serif text-2xl text-ink">ViralLens</p>
          <p className="mt-1 text-sm text-ink-soft">Chat with your documents</p>
        </div>

        <div className="rounded border border-line bg-panel p-6">
          <h1 className="mb-5 font-serif text-xl text-ink">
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
                className="w-full rounded border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-amber"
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
                className="w-full rounded border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-amber"
                placeholder={isSignup ? "At least 8 characters" : "••••••••"}
              />
            </div>

            {error && (
              <p className="rounded bg-rust-soft px-3 py-2 text-sm text-rust">{error}</p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded bg-ink px-3 py-2 text-sm font-medium text-paper transition-colors hover:bg-ink-soft disabled:opacity-60"
            >
              {submitting ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-sm text-ink-soft">
          {isSignup ? (
            <>
              Already have an account?{" "}
              <Link href="/login" className="text-ink underline underline-offset-2">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New here?{" "}
              <Link href="/signup" className="text-ink underline underline-offset-2">
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
