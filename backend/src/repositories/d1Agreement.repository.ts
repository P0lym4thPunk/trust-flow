import {
  ActivityEvent,
  AgreementRecord,
  AgreementStatus,
  AgreementTerms,
  AppError,
  CancelRequestState,
  TransactionType,
} from "../types/backend.types.js";
import { AgreementRepository } from "./agreement.repository.js";
import { D1Database, isSqliteConstraintError } from "./d1Types.js";

interface AgreementRow {
  id: string;
  escrow_id: number | null;
  trustless_work_escrow_id: string | null;
  transaction_type: TransactionType;
  title: string;
  description: string;
  payer_address: string;
  recipient_address: string;
  approver_address: string;
  terms_json: string;
  canonical_hash: string;
  version: number;
  status: AgreementStatus;
  cancel_request: CancelRequestState;
  payer_accepted: number;
  recipient_accepted: number;
  fulfilment_hash: string | null;
  fulfilment_notes: string | null;
  fulfilment_evidence_url: string | null;
  rejection_reason_hash: string | null;
  rejection_reason: string | null;
  funding_tx_hash: string | null;
  release_tx_hash: string | null;
  refund_tx_hash: string | null;
  created_by_user_id: string | null;
  is_sandbox: number;
  created_at: string;
  updated_at: string;
  funded_at: string | null;
  completed_at: string | null;
}

interface ActivityRow {
  id: string;
  agreement_id: string;
  seq: number;
  timestamp: string;
  actor: string;
  actor_role: ActivityEvent["actorRole"];
  type: ActivityEvent["type"];
  title: string;
  description: string;
  tx_hash: string | null;
  evidence_url: string | null;
}

function mapActivityRow(row: ActivityRow): ActivityEvent {
  return {
    id: row.id,
    agreementId: row.agreement_id,
    timestamp: row.timestamp,
    actor: row.actor,
    actorRole: row.actor_role,
    type: row.type,
    title: row.title,
    description: row.description,
    ...(row.tx_hash ? { txHash: row.tx_hash } : {}),
    ...(row.evidence_url ? { evidenceUrl: row.evidence_url } : {}),
  };
}

function mapAgreementRow(row: AgreementRow, activityRows: ActivityRow[]): AgreementRecord {
  const terms = JSON.parse(row.terms_json) as AgreementTerms;
  return {
    id: row.id,
    ...(row.escrow_id !== null && row.escrow_id !== undefined ? { escrowId: row.escrow_id } : {}),
    ...(row.trustless_work_escrow_id
      ? { trustlessWorkEscrowId: row.trustless_work_escrow_id }
      : {}),
    transactionType: row.transaction_type,
    title: row.title,
    description: row.description,
    terms,
    canonicalHash: row.canonical_hash,
    version: Number(row.version),
    status: row.status,
    cancelRequest: row.cancel_request,
    payerAccepted: Boolean(row.payer_accepted),
    recipientAccepted: Boolean(row.recipient_accepted),
    ...(row.fulfilment_hash ? { fulfilmentHash: row.fulfilment_hash } : {}),
    ...(row.fulfilment_notes ? { fulfilmentNotes: row.fulfilment_notes } : {}),
    ...(row.fulfilment_evidence_url ? { fulfilmentEvidenceUrl: row.fulfilment_evidence_url } : {}),
    ...(row.rejection_reason_hash ? { rejectionReasonHash: row.rejection_reason_hash } : {}),
    ...(row.rejection_reason ? { rejectionReason: row.rejection_reason } : {}),
    ...(row.funding_tx_hash ? { fundingTxHash: row.funding_tx_hash } : {}),
    ...(row.release_tx_hash ? { releaseTxHash: row.release_tx_hash } : {}),
    ...(row.refund_tx_hash ? { refundTxHash: row.refund_tx_hash } : {}),
    ...(row.created_by_user_id ? { createdByUserId: row.created_by_user_id } : {}),
    isSandbox: Boolean(row.is_sandbox),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.funded_at ? { fundedAt: row.funded_at } : {}),
    ...(row.completed_at ? { completedAt: row.completed_at } : {}),
    activity: activityRows.map(mapActivityRow),
  };
}

export class D1AgreementRepository implements AgreementRepository {
  constructor(private readonly db: D1Database) {}

  private async loadActivityByAgreementId(agreementId: string): Promise<ActivityRow[]> {
    const res = await this.db
      .prepare("SELECT * FROM agreement_activity WHERE agreement_id = ?1 ORDER BY seq ASC")
      .bind(agreementId)
      .all<ActivityRow>();
    return res.results || [];
  }

  async findAll(): Promise<AgreementRecord[]> {
    const agrRes = await this.db
      .prepare("SELECT * FROM agreements ORDER BY updated_at DESC")
      .all<AgreementRow>();
    const rows = agrRes.results || [];
    if (rows.length === 0) return [];

    const actRes = await this.db
      .prepare("SELECT * FROM agreement_activity ORDER BY agreement_id ASC, seq ASC")
      .all<ActivityRow>();
    const activityByAgreement = new Map<string, ActivityRow[]>();
    for (const act of actRes.results || []) {
      const list = activityByAgreement.get(act.agreement_id);
      if (list) list.push(act);
      else activityByAgreement.set(act.agreement_id, [act]);
    }

    return rows.map((row) => mapAgreementRow(row, activityByAgreement.get(row.id) || []));
  }

  async findById(id: string): Promise<AgreementRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM agreements WHERE id = ?1 LIMIT 1")
      .bind(id)
      .first<AgreementRow>();
    if (!row) return null;
    const actRows = await this.loadActivityByAgreementId(id);
    return mapAgreementRow(row, actRows);
  }

  private buildInsertStatements(record: AgreementRecord, guardActiveWalletUserId?: string) {
    const stmts = [];
    if (guardActiveWalletUserId) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO agreements (
              id, escrow_id, trustless_work_escrow_id, transaction_type, title, description,
              payer_address, recipient_address, approver_address, terms_json, canonical_hash,
              version, status, cancel_request, payer_accepted, recipient_accepted,
              fulfilment_hash, fulfilment_notes, fulfilment_evidence_url,
              rejection_reason_hash, rejection_reason,
              funding_tx_hash, release_tx_hash, refund_tx_hash,
              created_by_user_id, is_sandbox, created_at, updated_at, funded_at, completed_at
            )
            SELECT
              ?1, ?2, ?3, ?4, ?5, ?6,
              ?7, ?8, ?9, ?10, ?11,
              ?12, ?13, ?14, ?15, ?16,
              ?17, ?18, ?19,
              ?20, ?21,
              ?22, ?23, ?24,
              ?25, ?26, ?27, ?28, ?29, ?30
            WHERE EXISTS (
              SELECT 1 FROM user_wallets uw
              WHERE uw.user_id = ?31
                AND uw.status = 'active'
                AND uw.address IN (?7, ?8)
            )`
          )
          .bind(
            record.id,
            record.escrowId ?? null,
            record.trustlessWorkEscrowId ?? null,
            record.transactionType,
            record.title,
            record.description,
            record.terms.payer,
            record.terms.recipient,
            record.terms.approver,
            JSON.stringify(record.terms),
            record.canonicalHash,
            record.version,
            record.status,
            record.cancelRequest,
            record.payerAccepted ? 1 : 0,
            record.recipientAccepted ? 1 : 0,
            record.fulfilmentHash ?? null,
            record.fulfilmentNotes ?? null,
            record.fulfilmentEvidenceUrl ?? null,
            record.rejectionReasonHash ?? null,
            record.rejectionReason ?? null,
            record.fundingTxHash ?? null,
            record.releaseTxHash ?? null,
            record.refundTxHash ?? null,
            record.createdByUserId ?? null,
            record.isSandbox ? 1 : 0,
            record.createdAt,
            record.updatedAt,
            record.fundedAt ?? null,
            record.completedAt ?? null,
            guardActiveWalletUserId
          )
      );
    } else {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO agreements (
              id, escrow_id, trustless_work_escrow_id, transaction_type, title, description,
              payer_address, recipient_address, approver_address, terms_json, canonical_hash,
              version, status, cancel_request, payer_accepted, recipient_accepted,
              fulfilment_hash, fulfilment_notes, fulfilment_evidence_url,
              rejection_reason_hash, rejection_reason,
              funding_tx_hash, release_tx_hash, refund_tx_hash,
              created_by_user_id, is_sandbox, created_at, updated_at, funded_at, completed_at
            ) VALUES (
              ?1, ?2, ?3, ?4, ?5, ?6,
              ?7, ?8, ?9, ?10, ?11,
              ?12, ?13, ?14, ?15, ?16,
              ?17, ?18, ?19,
              ?20, ?21,
              ?22, ?23, ?24,
              ?25, ?26, ?27, ?28, ?29, ?30
            )`
          )
          .bind(
            record.id,
            record.escrowId ?? null,
            record.trustlessWorkEscrowId ?? null,
            record.transactionType,
            record.title,
            record.description,
            record.terms.payer,
            record.terms.recipient,
            record.terms.approver,
            JSON.stringify(record.terms),
            record.canonicalHash,
            record.version,
            record.status,
            record.cancelRequest,
            record.payerAccepted ? 1 : 0,
            record.recipientAccepted ? 1 : 0,
            record.fulfilmentHash ?? null,
            record.fulfilmentNotes ?? null,
            record.fulfilmentEvidenceUrl ?? null,
            record.rejectionReasonHash ?? null,
            record.rejectionReason ?? null,
            record.fundingTxHash ?? null,
            record.releaseTxHash ?? null,
            record.refundTxHash ?? null,
            record.createdByUserId ?? null,
            record.isSandbox ? 1 : 0,
            record.createdAt,
            record.updatedAt,
            record.fundedAt ?? null,
            record.completedAt ?? null
          )
      );
    }

    record.activity.forEach((act, seq) => {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO agreement_activity (
              id, agreement_id, seq, timestamp, actor, actor_role, type, title, description, tx_hash, evidence_url
            )
            SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
            WHERE EXISTS (SELECT 1 FROM agreements a WHERE a.id = ?2)`
          )
          .bind(
            act.id,
            record.id,
            seq,
            act.timestamp,
            act.actor,
            act.actorRole,
            act.type,
            act.title,
            act.description,
            act.txHash ?? null,
            act.evidenceUrl ?? null
          )
      );
    });

    return stmts;
  }

  async create(record: AgreementRecord): Promise<AgreementRecord> {
    const stmts = this.buildInsertStatements(record);
    try {
      await this.db.batch(stmts);
    } catch (err) {
      if (isSqliteConstraintError(err)) {
        throw new AppError(409, "AGREEMENT_EXISTS", "An agreement with this ID already exists.");
      }
      throw err;
    }
    return structuredClone(record);
  }

  async createForUserActiveWallet(params: {
    userId: string;
    record: AgreementRecord;
  }): Promise<AgreementRecord> {
    const stmts = this.buildInsertStatements(params.record, params.userId);
    let results;
    try {
      results = await this.db.batch(stmts);
    } catch (err) {
      if (isSqliteConstraintError(err)) {
        throw new AppError(409, "AGREEMENT_EXISTS", "An agreement with this ID already exists.");
      }
      throw err;
    }

    if ((results[0]?.meta?.changes ?? 0) === 0) {
      const existing = await this.findById(params.record.id);
      if (existing) {
        throw new AppError(409, "AGREEMENT_EXISTS", "An agreement with this ID already exists.");
      }
      throw new AppError(
        403,
        "FORBIDDEN_CREATOR_NOT_PARTY",
        "Authenticated user must match the agreement payer or recipient wallet address."
      );
    }

    return structuredClone(params.record);
  }

  async update(
    id: string,
    expectedVersion: number | undefined,
    mutator: (current: AgreementRecord) => AgreementRecord
  ): Promise<AgreementRecord> {
    const existing = await this.findById(id);
    if (!existing) {
      throw new AppError(404, "AGREEMENT_NOT_FOUND", "Agreement not found.");
    }
    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new AppError(
        409,
        "VERSION_CONFLICT",
        `Agreement version conflict: expected ${expectedVersion}, actual ${existing.version}. Reload the latest state and retry.`
      );
    }

    const existingActivityCount = existing.activity.length;
    const updated = mutator(structuredClone(existing));
    updated.updatedAt = new Date().toISOString();
    const updateToken = `upd-${globalThis.crypto.randomUUID()}`;

    const updateStmt = this.db
      .prepare(
        `UPDATE agreements
         SET title = ?1,
             description = ?2,
             payer_address = ?3,
             recipient_address = ?4,
             approver_address = ?5,
             terms_json = ?6,
             canonical_hash = ?7,
             version = ?8,
             status = ?9,
             cancel_request = ?10,
             payer_accepted = ?11,
             recipient_accepted = ?12,
             fulfilment_hash = ?13,
             fulfilment_notes = ?14,
             fulfilment_evidence_url = ?15,
             rejection_reason_hash = ?16,
             rejection_reason = ?17,
             funding_tx_hash = ?18,
             release_tx_hash = ?19,
             refund_tx_hash = ?20,
             updated_at = ?21,
             funded_at = ?22,
             completed_at = ?23,
             last_update_token = ?24
         WHERE id = ?25
           AND version = ?26`
      )
      .bind(
        updated.title,
        updated.description,
        updated.terms.payer,
        updated.terms.recipient,
        updated.terms.approver,
        JSON.stringify(updated.terms),
        updated.canonicalHash,
        updated.version,
        updated.status,
        updated.cancelRequest,
        updated.payerAccepted ? 1 : 0,
        updated.recipientAccepted ? 1 : 0,
        updated.fulfilmentHash ?? null,
        updated.fulfilmentNotes ?? null,
        updated.fulfilmentEvidenceUrl ?? null,
        updated.rejectionReasonHash ?? null,
        updated.rejectionReason ?? null,
        updated.fundingTxHash ?? null,
        updated.releaseTxHash ?? null,
        updated.refundTxHash ?? null,
        updated.updatedAt,
        updated.fundedAt ?? null,
        updated.completedAt ?? null,
        updateToken,
        id,
        existing.version
      );

    const stmts = [updateStmt];
    for (let seq = existingActivityCount; seq < updated.activity.length; seq++) {
      const act = updated.activity[seq];
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO agreement_activity (
              id, agreement_id, seq, timestamp, actor, actor_role, type, title, description, tx_hash, evidence_url
            )
            SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
            WHERE EXISTS (
              SELECT 1 FROM agreements a
              WHERE a.id = ?2 AND a.version = ?12 AND a.last_update_token = ?13
            )`
          )
          .bind(
            act.id,
            id,
            seq,
            act.timestamp,
            act.actor,
            act.actorRole,
            act.type,
            act.title,
            act.description,
            act.txHash ?? null,
            act.evidenceUrl ?? null,
            updated.version,
            updateToken
          )
      );
    }

    const results = await this.db.batch(stmts);
    if ((results[0]?.meta?.changes ?? 0) === 0) {
      const latest = await this.findById(id);
      if (!latest) {
        throw new AppError(404, "AGREEMENT_NOT_FOUND", "Agreement not found.");
      }
      throw new AppError(
        409,
        "VERSION_CONFLICT",
        `Agreement version conflict: expected ${existing.version}, actual ${latest.version}. Reload the latest state and retry.`
      );
    }

    return structuredClone(updated);
  }

  async delete(id: string): Promise<boolean> {
    const res = await this.db.prepare("DELETE FROM agreements WHERE id = ?1").bind(id).run();
    return (res.meta?.changes ?? 0) > 0;
  }
}
