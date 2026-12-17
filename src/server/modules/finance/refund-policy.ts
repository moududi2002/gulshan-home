/**
 * Whether a refund needs ops_manager / super_admin approval: strictly above the
 * threshold of the refund policy version in force (owner decision: above ৳1,000).
 */
export function refundNeedsApproval(amountPaisa: number, approvalThresholdPaisa: number): boolean {
  if (!Number.isSafeInteger(amountPaisa) || amountPaisa <= 0) {
    throw new RangeError("refund amount must be a positive integer paisa amount");
  }
  return amountPaisa > approvalThresholdPaisa;
}
