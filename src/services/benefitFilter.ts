/**
 * AlphaFDE Studio — Benefit scope filter
 *
 * `benefit=park|enterprise|both` is part of the documented API contract
 * (`skills.md`). This predicate is applied to already-loaded policies and
 * mirrors the SQL predicate in `PolicyRepository.findAll`, which serves
 * `/api/policy_radar`. The test suite covers both so they cannot drift apart.
 */

export interface BenefitCapable {
  benefit?: string | null;
  helps_park?: boolean | null;
  helps_enterprise?: boolean | null;
}

/** True when the item satisfies the requested `benefit` scope (undefined = no filter). */
export function policyMatchesBenefit(
  policy: BenefitCapable | null | undefined,
  benefit: string | undefined
): boolean {
  if (!benefit) return true;
  if (!policy) return false;

  const helpsPark = policy.helps_park === true;
  const helpsEnterprise = policy.helps_enterprise === true;

  switch (benefit) {
    case "park":
      return helpsPark;
    case "enterprise":
      return helpsEnterprise;
    case "both":
      return policy.benefit === "both" || (helpsPark && helpsEnterprise);
    default:
      // Unknown scope behaves like no filter, matching PolicyRepository.
      return true;
  }
}
