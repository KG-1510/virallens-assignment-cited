"use client";

import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { Logo } from "./logo";
import { ShaderAnimation } from "./shader-animation";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (signup && password.length < 8) return setError("Password must be at least 8 characters.");
    setBusy(true);
    setError(null);
    try {
      await api(`/auth/${mode}`, { method: "POST", body: JSON.stringify({ email, password }) });
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  const field =
    "h-11 w-full rounded-xl border border-white/15 bg-white/5 px-3.5 text-[15px] text-white placeholder:text-white/40 outline-none transition focus:border-white/50 focus:bg-white/10";

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-black px-4 py-10">
      <ShaderAnimation className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.55),rgba(0,0,0,0.15)_70%)]" />

      <div className="rise relative w-full max-w-sm rounded-[2rem] border border-white/12 bg-black/60 px-8 pb-9 pt-12 text-white shadow-2xl backdrop-blur-xl">
        <div className="flex flex-col items-center gap-7">
          <Logo size={44} />
          <div className="space-y-2 text-center">
            <h1 className="text-3xl font-semibold tracking-tight">{signup ? "Create your account" : "Welcome back"}</h1>
            <p className="text-sm text-white/60">
              {signup ? "Already have an account? " : "First time here? "}
              <Link href={signup ? "/login" : "/signup"} className="text-white underline-offset-4 hover:underline">
                {signup ? "Sign in" : "Sign up for free"}
              </Link>
            </p>
          </div>

          <form onSubmit={submit} className="w-full space-y-3" noValidate>
            <label className="block">
              <span className="sr-only">Email</span>
              <input
                type="email"
                required
                autoFocus
                autoComplete="email"
                placeholder="Your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={field}
              />
            </label>
            <label className="relative block">
              <span className="sr-only">Password</span>
              <input
                type={show ? "text" : "password"}
                required
                autoComplete={signup ? "new-password" : "current-password"}
                placeholder={signup ? "Password, 8 or more characters" : "Password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${field} pr-11`}
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? "Hide password" : "Show password"}
                className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-white/50 hover:text-white"
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </label>

            {error && (
              <p role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !email || !password}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white text-[15px] font-medium text-black transition hover:bg-white/90 disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : null}
              {signup ? "Create account" : "Sign in"}
              {!busy && <ArrowRight size={16} />}
            </button>
          </form>

          <p className="text-center text-xs leading-relaxed text-white/45">
            Your documents stay private to your account. Answers always show the page they came from.
          </p>
        </div>
      </div>
    </main>
  );
}
