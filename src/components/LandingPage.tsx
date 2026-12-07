import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  ShieldCheck,
  ArrowRight,
  Sun,
  Moon,
  Menu,
  X,
  ArrowDown,
  ChevronDown,
  Lock,
} from "lucide-react";
import { LifecyclePreview } from "./LifecyclePreview";

interface LandingProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onGetStarted: () => void;
  onOpenApp: () => void;
}

const TRUST_TOPICS = [
  {
    id: "fee",
    title: "Platform fee (1%)",
    body: "The agreed job value is the amount funded; there is no gross-up. The intended 1% platform fee and 0.3% Trustless Work protocol fee, if applicable, are deducted from escrow on release, not added on top. On a $500 agreement, that is $5 platform + $1.50 protocol, leaving an estimated $493.50 for the freelancer. Actual Testnet fee distribution is still being verified.",
  },
  {
    id: "disputes",
    title: "Disputes & review",
    body: "The founder is the initial human reviewer under the intended V1 model. The evidence, response and recovery process is still being documented and is not live. AI may organize evidence, but it cannot decide disputes or authorize releases. If the selected escrow has no verified recovery action for a dispute, funds may remain locked.",
  },
  {
    id: "deadlines",
    title: "Deadlines & timeouts",
    body: "Agreements can record expected delivery and review dates. A deadline does not automatically move or refund funds; TrustFlow does not currently have a verified timeout action.",
  },
  {
    id: "wallet",
    title: "Wallet access",
    body: "Email OTP and Google are the intended sign-in methods, and external Stellar wallets require a signed ownership check. Live sign-in availability is still being verified, so these options are not promised as active in every early-access environment.",
  },
  {
    id: "withdrawals",
    title: "Withdrawals & NGN bank accounts",
    body: "Direct withdrawals to Nigerian bank accounts are not available in V1. Testnet assets have no cash value, and no real-world money is moved in this preview.",
  },
  {
    id: "testnet",
    title: "Early access & Testnet",
    body: "This is an early-access, read-only product preview. The current build does not yet execute end-to-end Trustless Work escrow funding or release. Testnet assets only; no real-world money is moved.",
  },
];

export const LandingPage: React.FC<LandingProps> = ({
  isDark,
  onToggleTheme,
  onGetStarted,
  onOpenApp,
}) => {
  const shouldReduceMotion = useReducedMotion();
  const [menuOpen, setMenuOpen] = useState(false);
  const [openTopicId, setOpenTopicId] = useState<string | null>("fee");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [menuOpen]);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: shouldReduceMotion ? "auto" : "smooth" });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--tf-canvas)] text-[var(--tf-ink)] transition-colors duration-200">
      {/* Minimal Header: Logo mark left, Theme toggle + Menu toggle right */}
      <header className="sticky top-0 z-40 h-14 border-b border-[var(--tf-border)] bg-[var(--tf-canvas)]/85 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={scrollToTop}
            className="w-10 h-10 -ml-1 rounded-xl flex items-center justify-center group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4A2574] dark:focus-visible:outline-[#F5D03A]"
            aria-label="TrustFlow home"
          >
            <div className="w-8 h-8 rounded-lg bg-[#4A2574] flex items-center justify-center shadow-xs transition-transform duration-200 group-hover:scale-[1.03] group-active:scale-[0.97]">
              <ShieldCheck className="w-4 h-4 text-[#F5D03A]" />
            </div>
          </button>

          <div className="relative flex items-center gap-1" ref={menuRef}>
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-[#F5D03A]" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                menuOpen
                  ? "bg-slate-200/80 dark:bg-slate-800 text-slate-950 dark:text-white"
                  : "text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
              }`}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={shouldReduceMotion ? false : { opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute right-0 top-12 w-56 rounded-2xl bg-[var(--tf-surface)] border border-[var(--tf-border)] shadow-xl p-1.5 z-50"
                >
                  <a
                    href="#how-it-works"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center px-3 min-h-[40px] rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--tf-surface-subtle)] transition-colors"
                  >
                    How it works
                  </a>
                  <a
                    href="#trust-transparency"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center px-3 min-h-[40px] rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--tf-surface-subtle)] transition-colors"
                  >
                    Trust & transparency
                  </a>
                  <div className="my-1 border-t border-[var(--tf-border)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenApp();
                    }}
                    className="w-full text-left flex items-center px-3 min-h-[40px] rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--tf-surface-subtle)] transition-colors cursor-pointer"
                  >
                    Sign in / Open workspace
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-10 pb-12 sm:pt-16 sm:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Hero Copy */}
            <motion.div
              className="lg:col-span-7 space-y-5"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            >
              <p className="text-sm font-medium text-[#4A2574] dark:text-[#F5D03A]">
                Clear payment agreements for freelance work
              </p>

              <h1 className="font-display font-bold tracking-tight text-slate-950 dark:text-white leading-[1.08] text-balance text-[clamp(2rem,4.4vw,3.25rem)]">
                Get paid for your work.{" "}
                <span className="trustflow-underline">
                  Without the payment stress.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-[var(--tf-muted)] leading-relaxed max-w-xl">
                TrustFlow is being built to help freelancers and clients agree on deliverables, set clear approval conditions, and prepare a protected payment flow. On-chain funding and release are not live yet.
              </p>

              {/* Preview first; sign-in remains secondary until financial actions are live */}
              <div className="pt-1 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <a href="#preview" className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold text-slate-950 bg-[#F5D03A] hover:bg-[#E7BF24] transition-colors whitespace-nowrap shadow-xs">
                    <span>See how it works</span>
                    <ArrowDown className="w-4 h-4" />
                  </a>
                  <button type="button" onClick={onGetStarted} className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--tf-surface)] border border-[var(--tf-border)] transition-colors cursor-pointer whitespace-nowrap">
                    <span>Sign in</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-[var(--tf-muted)] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span>Early access · Read-only preview · No real funds move</span>
                </p>
              </div>
              </div>
            </motion.div>

            <motion.div
              className="lg:col-span-5"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="max-w-md mx-auto lg:mx-0 lg:ml-auto rounded-2xl bg-[var(--tf-surface)] border border-[var(--tf-border)] p-5 sm:p-6 shadow-sm">
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--tf-border)]">
                  <div className="text-xs font-semibold text-[var(--tf-muted)]">Intended agreement flow</div>
                  <span className="rounded-full px-2.5 py-1 text-[10px] font-semibold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">Not live yet</span>
                </div>
                <h2 className="font-display text-xl font-bold tracking-tight text-slate-950 dark:text-white py-4">
                  One agreement. Two people. Clear steps.
                </h2>
                <ol className="space-y-3">
                  <li className="flex gap-3 items-start"><span className="text-xs font-semibold text-[#4A2574] dark:text-[#F5D03A]">01</span><span className="text-sm text-[var(--tf-muted)]">Both people review the same agreement version.</span></li>
                  <li className="flex gap-3 items-start"><span className="text-xs font-semibold text-[#4A2574] dark:text-[#F5D03A]">02</span><span className="text-sm text-[var(--tf-muted)]">The client funds the selected Testnet escrow. <strong className="text-slate-800 dark:text-slate-200">Not available yet.</strong></span></li>
                  <li className="flex gap-3 items-start"><span className="text-xs font-semibold text-[#4A2574] dark:text-[#F5D03A]">03</span><span className="text-sm text-[var(--tf-muted)]">The freelancer submits the agreed work for review.</span></li>
                  <li className="flex gap-3 items-start"><span className="text-xs font-semibold text-[#4A2574] dark:text-[#F5D03A]">04</span><span className="text-sm text-[var(--tf-muted)]">The client approves; the freelancer separately signs release. <strong className="text-slate-800 dark:text-slate-200">Not available yet.</strong></span></li>
                </ol>
                <p className="mt-5 pt-4 border-t border-[var(--tf-border)] text-xs leading-relaxed text-[var(--tf-muted)]">
                  Illustrative only. The current app does not execute escrow funding or release, and no funds move in this preview.
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        <section id="preview" className="border-t border-[var(--tf-border)]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-5">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-display font-bold text-xl sm:text-2xl tracking-tight text-slate-950 dark:text-white">Explore the agreement journey</h2>
              <p className="text-sm leading-relaxed text-[var(--tf-muted)]">
                Move through the intended success path and the situations that can interrupt it. Each card tells you what is documented, what is a design decision, and what has not been implemented or verified.
              </p>
            </div>
            <LifecyclePreview />
            <p className="text-[11px] leading-relaxed text-[var(--tf-muted)]">
              This is a synthetic, read-only explanation. It does not create agreements, send invitations, connect wallets, or call funding, approval, release, refund or dispute APIs.
            </p>
          </div>
        </section>

        {/* How It Works — 3 Simple Stages */}
        <section
          id="how-it-works"
          className="border-t border-[var(--tf-border)] bg-[var(--tf-surface)]/45"
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
            <h2 className="font-display font-bold text-xl sm:text-2xl tracking-tight text-slate-950 dark:text-white mb-7">
              How it works
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8">
              <div className="pt-3 border-t border-[var(--tf-border)] space-y-1.5">
                <div className="text-xs font-semibold text-[#4A2574] dark:text-[#F5D03A] tabular-nums">
                  01 — Agree
                </div>
                <p className="text-sm text-[var(--tf-muted)] leading-relaxed">
                  Set the work, amount, deadlines, and conditions.
                </p>
              </div>

              <div className="pt-3 border-t border-[var(--tf-border)] space-y-1.5">
                <div className="text-xs font-semibold text-[#4A2574] dark:text-[#F5D03A] tabular-nums">
                  02 — Secure
                </div>
                <p className="text-sm text-[var(--tf-muted)] leading-relaxed">
                  Planned: the client will fund the agreement through the selected Testnet escrow. This is not available yet.
                </p>
              </div>

              <div className="pt-3 border-t border-[var(--tf-border)] space-y-1.5">
                <div className="text-xs font-semibold text-[#4A2574] dark:text-[#F5D03A] tabular-nums">
                  03 — Complete
                </div>
                <p className="text-sm text-[var(--tf-muted)] leading-relaxed">
                  Planned: the freelancer submits the work, the client approves it, and the freelancer separately signs the release. On-chain settlement is not live yet.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Trust & Transparency — Progressive Disclosure */}
        <section
          id="trust-transparency"
          className="border-t border-[var(--tf-border)]"
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
              <div className="lg:col-span-4 space-y-4">
                <h2 className="font-display font-bold text-xl sm:text-2xl tracking-tight text-slate-950 dark:text-white">
                  Trust and transparency
                </h2>
                <p className="text-sm text-[var(--tf-muted)] leading-relaxed">
                  Clear answers on fees, disputes, deadlines, wallet access, and what is active in early access.
                </p>

                {/* Understated Founder Note */}
                <p className="text-xs text-[var(--tf-muted)] leading-relaxed pt-3 border-t border-[var(--tf-border)]">
                  TrustFlow is being built with an understanding of the challenges African freelancers face when working with clients across borders, especially when payment confidence is uncertain.
                </p>

                {/* Reserved Payment Proof Slot (Honest, Zero Fabricated Metrics) */}
                <div className="text-xs text-[var(--tf-muted)] pt-3 border-t border-[var(--tf-border)]">
                  <span className="font-medium text-slate-800 dark:text-slate-200 block mb-0.5">
                    First verified payment proof
                  </span>
                  <span>
                    Reserved for our first end-to-end Testnet settlement. No simulated transactions or metrics are shown here.
                  </span>
                </div>
              </div>

              <div className="lg:col-span-8 divide-y divide-[var(--tf-border)] border-y border-[var(--tf-border)]">
                {TRUST_TOPICS.map((topic) => {
                  const isOpen = openTopicId === topic.id;
                  return (
                    <div key={topic.id}>
                      <button
                        type="button"
                        onClick={() => setOpenTopicId(isOpen ? null : topic.id)}
                        aria-expanded={isOpen}
                        className="w-full py-3.5 text-left flex items-center justify-between gap-4 cursor-pointer group"
                      >
                        <span className="text-sm font-medium text-slate-950 dark:text-white group-hover:text-[#4A2574] dark:group-hover:text-[#F5D03A] transition-colors">
                          {topic.title}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 shrink-0 text-[var(--tf-muted)] transition-transform duration-200 ${
                            isOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <motion.div
                            initial={shouldReduceMotion ? false : { opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={shouldReduceMotion ? undefined : { opacity: 0, height: 0 }}
                            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                            className="overflow-hidden"
                          >
                            <p className="pb-4 text-xs sm:text-sm text-[var(--tf-muted)] leading-relaxed">
                              {topic.body}
                            </p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Compact Footer */}
      <footer className="border-t border-[var(--tf-border)] py-6 px-4 sm:px-6 text-xs text-[var(--tf-muted)]">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-6 h-6 rounded-md bg-[#4A2574] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-[#F5D03A]" />
            </div>
            <span className="font-display font-semibold text-slate-900 dark:text-white">
              TrustFlow
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a
              href="#how-it-works"
              className="hover:text-slate-950 dark:hover:text-white transition-colors"
            >
              How it works
            </a>
            <a
              href="#trust-transparency"
              className="hover:text-slate-950 dark:hover:text-white transition-colors"
            >
              Trust & transparency
            </a>
            <button
              type="button"
              onClick={onOpenApp}
              className="font-medium text-slate-900 dark:text-slate-200 hover:underline cursor-pointer"
            >
              Sign in / Open workspace
            </button>
          </div>
        </div>

        <div className="max-w-5xl mx-auto mt-4 pt-4 border-t border-[var(--tf-border)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[11px] opacity-85">
          <span>© {new Date().getFullYear()} TrustFlow</span>
          <span>Stellar Testnet · Test funds only</span>
        </div>
      </footer>
    </div>
  );
};
