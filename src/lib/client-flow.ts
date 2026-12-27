// Dữ kiện 5 bước của một khách, tính từ hồ sơ và Bộ chuẩn. Dùng chung cho màn hình sale và trang trình bày.
import { findingsForGoal, goalFor, pickCase } from "./goals";
import { basisOf, buildSolution, recommendPackages } from "./solution";
import { evaluateCriteria } from "./standard";
import type { CaseDef, Client, Criterion, PriceItem, ServiceTeam, StandardPackage } from "./types";

export interface FlowCatalog {
  criteria: Criterion[];
  cases: CaseDef[];
  packages: StandardPackage[];
  prices: PriceItem[];
}

export function clientFlow(client: Client, team: ServiceTeam, { criteria, cases, packages, prices }: FlowCatalog) {
  const priceMap = new Map(prices.map((p) => [p.code, p]));
  const results = evaluateCriteria(criteria, client);
  const goal = goalFor(team, client.business?.goal || null);
  const picked = goal ? pickCase(cases, results, client, goal) : null;
  const findings = goal ? findingsForGoal(criteria, results, client, team, goal) : null;
  const caseCode = picked?.code ?? null;
  const caseDef = cases.find((c) => c.code === caseCode) ?? null;
  const budget = client.business?.agreed?.budget ?? client.business?.budget ?? null;
  const recommended = recommendPackages(packages, caseCode, budget);
  return {
    priceMap,
    results,
    goal,
    picked,
    findings,
    caseCode,
    caseDef,
    budget,
    recommended,
    basis: basisOf(client, caseCode),
    drafted: findings ? buildSolution({ findings, caseDef, pkg: recommended.packages[0] ?? null, prices: priceMap }) : null,
  };
}
