import type { SqliteDatabase } from '../db/database.js';
import type { OwnerApproval, OwnerApprovalRepository } from './approvals.js';
import type { DirectoryBindingRecord, DirectoryBindingRepository } from './bindings.js';
import type { McpDeviceRecord, McpDeviceRepository } from './devices.js';

/**
 * Why an approved request produced no effect.
 *
 * It is a refusal of its own: the owner decision is on record, but nothing was
 * created. The helper reads it so it never stores a device or a marker from a
 * request that could not be applied.
 */
export type EffectRefusal = 'device_revoked' | 'device_unknown';

/**
 * What applying one owner decision produced.
 *
 * `registered` and `bound` are the effects. A repeated approval of a request
 * that already landed returns that same effect, so an interrupted apply can be
 * finished without creating a second device or a second binding. `refused` is
 * the distinguishable answer for a request whose device stopped being active
 * between the submission and the decision.
 */
export type ApproveApplyOutcome =
  | { readonly result: 'registered'; readonly approval: OwnerApproval; readonly device: McpDeviceRecord }
  | { readonly result: 'bound'; readonly approval: OwnerApproval; readonly binding: DirectoryBindingRecord }
  | { readonly result: 'refused'; readonly approval: OwnerApproval; readonly reason: EffectRefusal }
  | { readonly result: 'already_decided'; readonly approval: OwnerApproval }
  | { readonly result: 'expired'; readonly approval: OwnerApproval }
  | { readonly result: 'content_changed'; readonly approval: OwnerApproval }
  | { readonly result: 'not_found' }
  | { readonly result: 'unknown_project' }
  | { readonly result: 'not_applied'; readonly reason: string };

const EFFECT_REJECTED = Symbol('effect-rejected');

/** Rolls the decision back together with an effect that did not land. */
function rejectEffect(outcome: ApproveApplyOutcome): never {
  const error = new Error('the approved request was not applied');
  Object.assign(error, { [EFFECT_REJECTED]: outcome });
  throw error;
}

function rejectedOutcome(error: unknown): ApproveApplyOutcome | undefined {
  if (typeof error === 'object' && error !== null && EFFECT_REJECTED in error) {
    return (error as { [EFFECT_REJECTED]?: ApproveApplyOutcome })[EFFECT_REJECTED];
  }
  return undefined;
}

/**
 * Approves one request and applies its effect in the same transaction.
 *
 * The password check stays with the caller: this function is the write, and it
 * runs only after the owner password has already matched. A failed effect throws
 * inside the transaction, so the decision is not left approved with nothing
 * behind it. A request that was already approved and already applied answers
 * with the effect it created.
 *
 * A binding whose device was revoked after the request was submitted is the one
 * refusal that keeps its decision: the request is marked approved with
 * `effect_refusal` and no binding, so the owner's decision stays on record and
 * the helper learns that this request will never produce local state.
 */
export function approveAndApply(options: {
  readonly database: SqliteDatabase;
  readonly approvals: OwnerApprovalRepository;
  readonly devices: McpDeviceRepository;
  readonly bindings: DirectoryBindingRepository;
  readonly approvalId: string;
  readonly nowMs: number;
}): ApproveApplyOutcome {
  if (options.approvals.find(options.approvalId) === undefined) {
    return { result: 'not_found' };
  }

  const apply = options.database.transaction((): ApproveApplyOutcome => {
    const current = options.approvals.find(options.approvalId);
    if (current === undefined) {
      return { result: 'not_found' };
    }
    if (current.decision === 'declined') {
      return { result: 'already_decided', approval: current };
    }
    if (current.effectRefusal !== null) {
      // The refusal is the stored outcome of this request; repeating the
      // approval does not retry an effect the owner cannot get any more.
      return { result: 'refused', approval: current, reason: current.effectRefusal };
    }

    let decided = current;
    if (current.decision === null) {
      const outcome = options.approvals.decide({
        approvalId: options.approvalId,
        decision: 'approved',
        expectedFingerprint: current.fingerprint,
        nowMs: options.nowMs,
      });
      if (outcome.result === 'not_found') {
        return { result: 'not_found' };
      }
      if (outcome.result !== 'approved') {
        if (
          outcome.result === 'expired' ||
          outcome.result === 'content_changed' ||
          outcome.result === 'already_decided'
        ) {
          return { result: outcome.result, approval: outcome.approval };
        }
        return { result: 'not_applied', reason: outcome.result };
      }
      decided = outcome.approval;
    }

    if (decided.operation === 'register_device') {
      return applyRegistration(options, decided);
    }
    return applyBinding(options, decided);
  });

  try {
    return apply.immediate();
  } catch (error) {
    const outcome = rejectedOutcome(error);
    if (outcome !== undefined) {
      return outcome;
    }
    throw error;
  }
}

function applyRegistration(
  options: {
    readonly devices: McpDeviceRepository;
    readonly approvalId: string;
    readonly nowMs: number;
  },
  approval: OwnerApproval,
): ApproveApplyOutcome {
  const existing = options.devices.findByApproval(options.approvalId);
  if (existing !== undefined) {
    return { result: 'registered', approval, device: existing };
  }

  const label = approval.payload['label'];
  const publicKey = approval.payload['publicKey'];
  if (typeof label !== 'string' || typeof publicKey !== 'string') {
    rejectEffect({ result: 'not_applied', reason: 'payload' });
  }

  const registered = options.devices.register({
    label,
    publicKey,
    approvalId: options.approvalId,
    nowMs: options.nowMs,
  });
  if (registered.result !== 'registered') {
    rejectEffect({ result: 'not_applied', reason: registered.result });
  }
  return { result: 'registered', approval, device: registered.device };
}

function applyBinding(
  options: {
    readonly approvals: OwnerApprovalRepository;
    readonly devices: McpDeviceRepository;
    readonly bindings: DirectoryBindingRepository;
    readonly approvalId: string;
    readonly nowMs: number;
  },
  approval: OwnerApproval,
): ApproveApplyOutcome {
  const existing = options.bindings.findByApproval(options.approvalId);
  if (existing !== undefined) {
    // A binding that was applied stays the historical answer even after a later
    // approval superseded it. Repeating this approval never reactivates it.
    return { result: 'bound', approval, binding: existing };
  }

  const projectId = approval.payload['projectId'];
  const deviceId = approval.payload['deviceId'];
  const directoryId = approval.payload['directoryId'];
  if (typeof projectId !== 'string' || typeof deviceId !== 'string' || typeof directoryId !== 'string') {
    rejectEffect({ result: 'not_applied', reason: 'payload' });
  }

  // A revoke between the request and the owner decision must not produce a
  // binding. The check runs in this transaction, so the decision and the effect
  // still commit or roll back together; a refused effect is recorded on the
  // approval instead of leaving an active binding behind.
  const device = options.devices.find(deviceId);
  if (device === undefined) {
    const refused = options.approvals.refuseEffect({
      approvalId: options.approvalId,
      reason: 'device_unknown',
    });
    return refused === undefined
      ? { result: 'not_applied', reason: 'approval_missing' }
      : { result: 'refused', approval: refused, reason: 'device_unknown' };
  }
  if (device.revokedAt !== null) {
    const refused = options.approvals.refuseEffect({
      approvalId: options.approvalId,
      reason: 'device_revoked',
    });
    return refused === undefined
      ? { result: 'not_applied', reason: 'approval_missing' }
      : { result: 'refused', approval: refused, reason: 'device_revoked' };
  }

  const established = options.bindings.establish({
    projectId,
    deviceId,
    directoryId,
    approvalId: options.approvalId,
    nowMs: options.nowMs,
  });
  if (established.result === 'unknown_project') {
    rejectEffect({ result: 'unknown_project' });
  }
  if (established.result === 'device_revoked' || established.result === 'device_unknown') {
    const refused = options.approvals.refuseEffect({
      approvalId: options.approvalId,
      reason: established.result,
    });
    return refused === undefined
      ? { result: 'not_applied', reason: 'approval_missing' }
      : { result: 'refused', approval: refused, reason: established.result };
  }
  if (established.result !== 'established') {
    rejectEffect({ result: 'not_applied', reason: established.result });
  }
  return { result: 'bound', approval, binding: established.binding };
}
