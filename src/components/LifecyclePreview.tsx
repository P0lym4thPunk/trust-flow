import React, { useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, AlertTriangle, CheckCircle2, CircleHelp } from "lucide-react";

type EvidenceStatus = "documented" | "inferred" | "unproven";

type PreviewScenario = {
  id: string;
  category: string;
  title: string;
  status: EvidenceStatus;
  summary: string;
  whatYouSee: string;
  funds: string;
  next: string;
  recovery: string;
};

export const LIFECYCLE_PREVIEW_SCENARIOS: PreviewScenario[] = [
  {
    id: "intended-success",
    category: "The intended journey",
    title: "A successful agreement, from start to finish",
    status: "unproven",
    summary: "The client sends an email invitation. Both people accept one version. The client funds the escrow, the freelancer delivers, the client approves, and the freelancer separately signs the release.",
    whatYouSee: "A clear agreement, a verified funding state, work submitted for review, client approval, then a separate freelancer release action.",
    funds: "This is the intended flow, not a live transaction. The current app does not execute Trustless Work funding or release.",
    next: "The client and freelancer each take their own signing action when the relevant step is available.",
    recovery: "The complete end-to-end Testnet path must be proven before this journey is presented as available.",
  },
  {
    id: "invite-failure",
    category: "Invitation delivery",
    title: "The invitation email never arrives",
    status: "unproven",
    summary: "A client sends an agreement invitation, but the message bounces, expires, or is not delivered.",
    whatYouSee: "The sender should see a delivery problem rather than assume the recipient has received or accepted the agreement.",
    funds: "No funds should move just because an invitation was sent.",
    next: "The sender should be able to check delivery and resend or revoke the invitation.",
    recovery: "Email delivery, expiry, revocation, resend and recovery are not implemented yet. Sending an email must never count as acceptance.",
  },
  {
    id: "identity-conflict",
    category: "Account identity",
    title: "The recipient signs in with a different identity",
    status: "inferred",
    summary: "The invited person signs in with another email, or the email and wallet identifiers appear to belong to different accounts.",
    whatYouSee: "TrustFlow should stop the claim and explain that the recipient must prove ownership of the invited email or linked wallet.",
    funds: "No funds move while the recipient identity is unresolved.",
    next: "The recipient must verify the intended account identifier; support should review genuine ownership conflicts.",
    recovery: "Accounts must not be merged automatically because two email or wallet strings match. The invitation claim and identity-resolution flow is not implemented.",
  },
  {
    id: "terms-change",
    category: "Agreement changes",
    title: "One party asks to change the terms",
    status: "unproven",
    summary: "The second party rejects the draft or asks for a change before funding.",
    whatYouSee: "A revised agreement should become a new immutable version, with both parties asked to accept that exact version again.",
    funds: "No funds should move before both parties accept the same version and the client separately funds it.",
    next: "The party who drafted the agreement updates the terms; both people review and accept the new version.",
    recovery: "The owner-approved rule is clear, but current code rejects term updates after either party has accepted and does not retain immutable version/acceptance records.",
  },
  {
    id: "funding-failure",
    category: "Funding and signatures",
    title: "Funding is cancelled, delayed, or fails",
    status: "unproven",
    summary: "The client rejects a wallet signature, cancels it, or submits a transaction that is delayed or not found.",
    whatYouSee: "The interface should distinguish a prepared transaction, a wallet signature, submission, and confirmed on-chain funding.",
    funds: "Do not tell either party that funds are secured until the escrow and transaction are independently verified.",
    next: "The client retries only after checking the previous transaction and escrow state.",
    recovery: "Trustless Work creation/funding is currently a 501 stub. No timeout-triggered refund should be assumed.",
  },
  {
    id: "work-review",
    category: "Work and review",
    title: "Work is submitted but needs revision",
    status: "documented",
    summary: "The freelancer submits delivery notes or evidence. The client reviews the submission and may approve it or request changes.",
    whatYouSee: "The current backend supports submission and approval as off-chain agreement states. It also has a request-changes path.",
    funds: "Those database states are not proof of an on-chain escrow or held funds.",
    next: "The client reviews the work. If revisions are requested, the freelancer needs a clear, agreed next step.",
    recovery: "The current request-changes path returns the agreement to FUNDED without changing terms. The owner has not yet approved this post-funding rework policy; client silence also has no verified automatic outcome.",
  },
  {
    id: "release-failure",
    category: "Approval and release",
    title: "Client approval succeeds, but freelancer release fails",
    status: "unproven",
    summary: "The client signs approval. The freelancer must then separately sign the release/claim to their own wallet, but that second action fails or is delayed.",
    whatYouSee: "Approval and release must be shown as two separate actions, with a clear approved-but-not-released state.",
    funds: "Approval alone must not be described as payment received. Funds remain subject to the actual escrow contract state.",
    next: "The freelancer retries only the release action after checking the prior transaction.",
    recovery: "The required APPROVED_AWAITING_RELEASE state and idempotent release retry are not implemented. The current release endpoint returns 501.",
  },
  {
    id: "dispute-cancellation",
    category: "Disputes and cancellation",
    title: "The client is silent or the parties disagree",
    status: "unproven",
    summary: "A party raises a concern, the client does not respond, or one person requests cancellation after work has begun.",
    whatYouSee: "The user should see the documented human-review path, deadlines and evidence requirements—not a promise that a smart contract will decide the dispute.",
    funds: "No automatic timeout refund is available. If the deployed escrow offers no verified recovery action, funds may remain locked.",
    next: "The founder is the initial human reviewer under the intended V1 model. AI may organise evidence but cannot decide or release funds.",
    recovery: "The dispute evidence process, no-response rules, partial outcomes and on-chain recovery path are not implemented. The current cancellation request is not a dispute workflow.",
  },
  {
    id: "verification-retry",
    category: "Transaction verification",
    title: "A transaction is submitted but cannot be verified",
    status: "unproven",
    summary: "A wallet reports that a transaction was submitted, but Horizon lookup, contract state, or backend reconciliation is delayed or fails.",
    whatYouSee: "The interface must show pending verification, not a success screen based only on a wallet response or a transaction hash.",
    funds: "The displayed funding or release state must match independently verified chain state.",
    next: "The system reconciles the transaction, escrow instance and token movements before updating the agreement.",
    recovery: "The current Horizon helper checks a transaction hash only. The Trustless Work adapter, escrow-instance persistence and full idempotent reconciliation are not implemented.",
  },
];

const STATUS_COPY: Record<EvidenceStatus, string> = {
  documented: "Documented in current source",
  inferred: "Owner-approved design; implementation pending",
  unproven: "Not implemented or verified",
};

const STATUS_STYLE: Record<EvidenceStatus, string> = {
  documented: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  inferred: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  unproven: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
};

export const LifecyclePreview: React.FC = () => {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const pointerStartX = useRef<number | null>(null);
  const shouldReduceMotion = useReducedMotion();
  const scenario = LIFECYCLE_PREVIEW_SCENARIOS[index];

  const move = (delta: number) => {
    setDirection(delta > 0 ? 1 : -1);
    setIndex((current) =>
      (current + delta + LIFECYCLE_PREVIEW_SCENARIOS.length) %
      LIFECYCLE_PREVIEW_SCENARIOS.length
    );
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointerStartX.current = event.clientX;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerStartX.current;
    pointerStartX.current = null;
    if (start === null) return;
    const distance = event.clientX - start;
    if (Math.abs(distance) >= 48) move(distance < 0 ? 1 : -1);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      move(-1);
    }
  };

  const StatusIcon =
    scenario.status === "documented"
      ? CheckCircle2
      : scenario.status === "inferred"
      ? CircleHelp
      : AlertTriangle;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_220px] gap-5 lg:gap-6 items-stretch">
      <div
        className="relative min-w-0 select-none"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          pointerStartX.current = null;
        }}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        role="region"
        aria-label="Swipeable agreement lifecycle scenarios. Use the arrow keys or the previous and next buttons."
        style={{ touchAction: "pan-y" }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-4 top-3 bottom-[-8px] rounded-3xl border border-[var(--tf-border)] bg-[var(--tf-surface-subtle)] rotate-[2deg]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-2 top-1 bottom-[-4px] rounded-3xl border border-[var(--tf-border)] bg-[var(--tf-surface)] -rotate-[1deg]"
        />
        <AnimatePresence mode="wait" initial={false}>
          <motion.article
            key={scenario.id}
            initial={
              shouldReduceMotion
                ? false
                : { opacity: 0, x: direction * 28, y: 5 }
            }
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={
              shouldReduceMotion
                ? undefined
                : { opacity: 0, x: direction * -24, y: -3 }
            }
            transition={{ duration: shouldReduceMotion ? 0 : 0.24 }}
            className="relative z-10 rounded-3xl border border-[var(--tf-border)] bg-[var(--tf-surface)] shadow-lg p-5 sm:p-7 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold tracking-wide uppercase text-[var(--tf-muted)]">
                {scenario.category}
              </span>
              <span
                className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold " + STATUS_STYLE[scenario.status]}
              >
                <StatusIcon className="w-3.5 h-3.5" />
                {scenario.status}
              </span>
            </div>

            <div className="space-y-2">
              <h3 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                {scenario.title}
              </h3>
              <p className="text-sm leading-relaxed text-[var(--tf-muted)]">
                {scenario.summary}
              </p>
              <p className="text-[11px] font-medium text-[var(--tf-muted)]">
                {STATUS_COPY[scenario.status]}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[var(--tf-surface-subtle)] p-3.5 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  What you see
                </div>
                <p className="text-xs leading-relaxed text-[var(--tf-muted)]">
                  {scenario.whatYouSee}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--tf-surface-subtle)] p-3.5 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  What happens to funds
                </div>
                <p className="text-xs leading-relaxed text-[var(--tf-muted)]">
                  {scenario.funds}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--tf-surface-subtle)] p-3.5 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Who acts next
                </div>
                <p className="text-xs leading-relaxed text-[var(--tf-muted)]">
                  {scenario.next}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--tf-surface-subtle)] p-3.5 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Recovery / limitation
                </div>
                <p className="text-xs leading-relaxed text-[var(--tf-muted)]">
                  {scenario.recovery}
                </p>
              </div>
            </div>
          </motion.article>
        </AnimatePresence>
      </div>

      <aside className="flex flex-col justify-between gap-4 rounded-3xl border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4 sm:p-5">
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--tf-muted)]">
            Explore the journey
          </div>
          <div className="font-display text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
            {String(index + 1).padStart(2, "0")}
            <span className="text-sm font-medium text-[var(--tf-muted)]"> / {LIFECYCLE_PREVIEW_SCENARIOS.length}</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#4A2574] dark:bg-[#F5D03A] transition-[width] duration-200"
              style={{ width: ((index + 1) / LIFECYCLE_PREVIEW_SCENARIOS.length) * 100 + "%" }}
            />
          </div>
          <p className="text-xs leading-relaxed text-[var(--tf-muted)]">
            Swipe the card, use the arrow keys, or choose a scenario below. This preview is illustrative and read-only.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {LIFECYCLE_PREVIEW_SCENARIOS.map((item, itemIndex) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setDirection(itemIndex > index ? 1 : -1);
                setIndex(itemIndex);
              }}
              aria-label={"Show scenario " + (itemIndex + 1) + ": " + item.category}
              aria-current={itemIndex === index ? "step" : undefined}
              className={
                "min-h-9 rounded-xl border text-xs font-semibold transition-colors " +
                (itemIndex === index
                  ? "border-[#4A2574] bg-[#4A2574] text-white dark:border-[#F5D03A] dark:bg-[#F5D03A] dark:text-slate-950"
                  : "border-[var(--tf-border)] text-[var(--tf-muted)] hover:bg-[var(--tf-surface-subtle)]")
              }
            >
              {itemIndex + 1}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => move(-1)}
            className="flex-1 inline-flex items-center justify-center gap-2 min-h-11 rounded-xl border border-[var(--tf-border)] text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-[var(--tf-surface-subtle)]"
            aria-label="Previous lifecycle scenario"
          >
            <ArrowLeft className="w-4 h-4" />
            Previous
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            className="flex-1 inline-flex items-center justify-center gap-2 min-h-11 rounded-xl bg-[#F5D03A] text-sm font-semibold text-slate-950 hover:bg-[#E7BF24]"
            aria-label="Next lifecycle scenario"
          >
            Next
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </aside>
    </div>
  );
};
