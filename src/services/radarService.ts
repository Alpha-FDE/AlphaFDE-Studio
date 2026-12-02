/**
 * AlphaFDE Studio — Radar Service (TypeScript)
 *
 * Reads radar items through the shared repository layer so the response is
 * consistent with every other endpoint and reflects operator mutations
 * immediately.
 */
import { PolicyRepository } from "../repositories/policyRepository";
import { UrgencyLevel } from "../types/schema";
import { PolicyRadarParams, PolicyRadarResponse } from "../types/api";

const URGENCY_RANK: Record<UrgencyLevel, number> = {
  urgent: 0,
  watch: 1,
  ok: 2,
  expired: 3
};

export class RadarService {
  private static readonly policyRepo = new PolicyRepository();

  public static getRadarPolicies(params: PolicyRadarParams): PolicyRadarResponse {
    const includeExpired =
      params.include_expired === "1" ||
      params.include_expired === true ||
      params.include_expired === "true";

    const policies = this.policyRepo.findAll({
      channel: params.channel || undefined,
      benefit: params.benefit || undefined,
      includeExpired
    });

    policies.sort((a, b) => {
      const rankA = URGENCY_RANK[a.urgency] ?? 2;
      const rankB = URGENCY_RANK[b.urgency] ?? 2;
      if (rankA !== rankB) return rankA - rankB;
      return (a.days_left ?? 999) - (b.days_left ?? 999);
    });

    return {
      meta: {
        product: "云谷企服雷达智能匹配系统",
        engine: "TypeScript SQLite Engine",
        updated_at: new Date().toISOString()
      },
      items: policies,
      skipped_expired: includeExpired ? 0 : this.policyRepo.countExpired()
    };
  }

  public static getPolicyBody(
    id: string
  ): { id: string; title: string; body: string; citation: string } | null {
    const policy = this.policyRepo.findById(id);
    if (!policy) return null;

    const fullBody = typeof policy.full_body === "string" ? policy.full_body.trim() : "";
    return {
      id: policy.id,
      title: policy.title,
      body: fullBody || policy.value_one_liner || "该项政策已归档核验，详情见官方发文原件。",
      citation: policy.citation || "西湖区科技企业信息平台"
    };
  }
}
