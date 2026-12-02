/**
 * AlphaFDE Studio — Match & Enterprise Service (TypeScript)
 *
 * Company ledger and match-board projections. Both read through the shared
 * repository layer, so they observe the same database as the matching engine
 * and the SOP state machine.
 */
import { CompanyRepository } from "../repositories/companyRepository";
import { MatchRepository } from "../repositories/matchRepository";
import { PolicyRepository } from "../repositories/policyRepository";
import { Match } from "../types/schema";
import { policyMatchesBenefit } from "./benefitFilter";

const DIRECTION_TAGS: Record<string, string> = {
  smart_tools: "智能工具",
  digital_content: "数字内容",
  ecommerce: "电商运营",
  hardtech: "硬科创孵化",
  industrial_vision: "工业视觉",
  logistics: "仓配物流"
};

function meta(engine: string) {
  return {
    product: "云谷企服雷达智能匹配系统",
    engine,
    updated_at: new Date().toISOString()
  };
}

export class MatchService {
  private static readonly companyRepo = new CompanyRepository();
  private static readonly matchRepo = new MatchRepository();
  private static readonly policyRepo = new PolicyRepository();

  public static getCompanies(params: { size_band?: string; direction?: string }) {
    const companies = this.companyRepo.findAll({
      size_band: params.size_band || undefined,
      direction_tag: params.direction || undefined
    });

    return {
      meta: meta("TypeScript SQLite Engine"),
      companies,
      direction_tags: DIRECTION_TAGS
    };
  }

  public static getMatchBoard(params: { state?: string; benefit?: string }) {
    const matches: Match[] = this.matchRepo.findAll(params.state || undefined);

    const items = matches
      .filter(m => policyMatchesBenefit(this.policyRepo.findById(m.radar_id), params.benefit))
      .map(m => ({
        ...m,
        // display_name → code → id, matching the ledger's fallback chain.
        company_name: m.company_name || m.company_code || m.company_id,
        radar_title: m.radar_title || m.radar_id,
        radar: this.policyRepo.findById(m.radar_id) || undefined
      }));

    return {
      meta: meta("TypeScript SQLite Engine"),
      stats: this.matchRepo.getStats(),
      items
    };
  }
}
