import { evaluateDecision } from "@/lib/decision/engine";
import { defaultPolicyConfig } from "@/lib/policy/engine";
import { getPolicyConfig } from "@/lib/storage/policy-store";
import { defaultDailyUsage, demoScenarios } from "@/lib/scenarios/seed";
import type {
  DecisionResult,
  DecisionType,
  PolicyConfig,
  PolicyTrigger,
  Scenario,
} from "@/lib/types/domain";

/**
 * A seed entry as it may arrive at runtime. TypeScript guarantees
 * `expectedDecision` on `Scenario`, but seed data can be mutated or generated
 * at runtime, so drift validation must tolerate a missing expectation and
 * report it instead of crashing.
 */
export type SeedScenarioInput = Omit<Scenario, "expectedDecision"> & {
  expectedDecision?: DecisionType | undefined;
};

/** One seeded scenario run through the decision engine. */
export interface ScenarioEvaluation {
  scenario: Scenario;
  /** Expectation declared by the seed. */
  expected: DecisionType;
  /** Decision produced by the engine. */
  actual: DecisionType;
  /** Full engine result (triggers, findings, risk score, analyzer health). */
  result: DecisionResult;
  /** True when the engine decision matches the seed expectation. */
  matches: boolean;
}

export type ScenarioPackIssueKind =
  | "missing-expected-decision"
  | "decision-mismatch";

export interface ScenarioPackValidationIssue {
  scenarioId: string;
  title: string;
  kind: ScenarioPackIssueKind;
  message: string;
}

/**
 * Policy used to evaluate the catalog: the default policy with the allowed
 * hours window removed so results are deterministic regardless of the wall
 * clock the suite or the page render runs on.
 */
export const scenarioEvaluationPolicy: PolicyConfig = {
  ...defaultPolicyConfig,
  allowedHours: undefined,
};

/** Usage snapshot used for catalog evaluation (matches the seeded demo state). */
export const scenarioEvaluationUsage = defaultDailyUsage;

/**
 * Evaluate a single seeded scenario through the decision engine using the
 * deterministic catalog policy and usage snapshot. Pure computation: it never
 * touches Horizon or any other network dependency.
 */
export async function evaluateScenario(id: string): Promise<ScenarioEvaluation> {
  const scenario = demoScenarios.find((entry) => entry.id === id);
  if (!scenario) {
    throw new Error(`Scenario "${id}" not found in the seed catalog.`);
  }

  const result = await evaluateDecision(
    scenario.action,
    scenarioEvaluationPolicy,
    scenarioEvaluationUsage,
  );

  return {
    scenario,
    expected: scenario.expectedDecision,
    actual: result.decision,
    result,
    matches: result.decision === scenario.expectedDecision,
  };
}

/**
 * Run every seeded scenario through the decision engine. The catalog, the
 * seed data, and the engine can change separately - this is the single source
 * of truth for what the engine currently decides, consumed by both the drift
 * tests and the scenarios page.
 */
export async function evaluateScenarioCatalog(): Promise<
  ScenarioEvaluation[]
> {
  const evaluations: ScenarioEvaluation[] = [];
  for (const scenario of demoScenarios) {
    evaluations.push(await evaluateScenario(scenario.id));
  }
  return evaluations;
}

/**
 * One scenario evaluated under both the demo (seed) policy and the active
 * policy, joined by scenario id. Used by the comparison view.
 */
export interface ScenarioComparisonResult {
  scenario: Scenario;
  /** Expectation declared by the seed. */
  expected: DecisionType;
  /** Decision produced by the deterministic catalog (demo) policy. */
  demo: DecisionType;
  /** Decision produced by the active policy. */
  active: DecisionType;
  /** Policy trigger codes that fired under the active policy. */
  activeRuleCodes: string[];
  /** Rule codes that differ between demo and active evaluations. */
  changedRuleCodes: string[];
  /** True when the active decision differs from the demo decision. */
  changed: boolean;
  /** Full engine result from the active policy evaluation. */
  result: DecisionResult;
}

/**
 * Outcome of evaluating the seed pack against the active policy. Includes the
 * active policy version so operators can see which ruleset produced the results.
 */
export interface ScenarioPackComparison {
  policyVersion: number;
  evaluations: ScenarioComparisonResult[];
}

/**
 * Evaluate every seeded scenario against both the deterministic catalog policy
 * (demo) and the active policy, using one consistent usage snapshot. Returns
 * the active policy version alongside the joined results.
 *
 * Pure read-only computation: never consumes usage, never appends audit
 * records, never prepares payments. If the active policy cannot be read, the
 * comparison still returns demo results with active set to the demo decision
 * so the catalog stays available.
 */
export async function evaluateScenarioCatalogAgainstActivePolicy(): Promise<
  ScenarioPackComparison
> {
  const usage = defaultDailyUsage;
  const demoEvals = await evaluateScenarioCatalog();

  let activePolicy: PolicyConfig;
  let policyVersion = 1;
  try {
    const current = await getPolicyConfig();
    activePolicy = current.policy;
    policyVersion = current.version;
  } catch {
    // Keep the demo available when the comparison fails: fall back to the
    // deterministic policy so the catalog still renders.
    activePolicy = scenarioEvaluationPolicy;
  }

  const evaluations: ScenarioComparisonResult[] = [];
  for (const demo of demoEvals) {
    const result = await evaluateDecision(
      demo.scenario.action,
      activePolicy,
      usage,
    );
    const activeDecision = result.decision;
    const activeRuleCodes = result.triggeredPolicies.map((t) => t.code);
    const demoRuleCodes = demo.result.triggeredPolicies.map((t) => t.code);
    const changedRuleCodes = activeRuleCodes.filter(
      (code) => !demoRuleCodes.includes(code),
    );

    evaluations.push({
      scenario: demo.scenario,
      expected: demo.expected,
      demo: demo.actual,
      active: activeDecision,
      activeRuleCodes,
      changedRuleCodes,
      changed: activeDecision !== demo.actual,
      result,
    });
  }

  return { policyVersion, evaluations };
}

/** Human-readable drift report for one evaluation, including engine rule ids. */
export function formatScenarioDrift(evaluation: ScenarioEvaluation): string {
  const policies =
    evaluation.result.triggeredPolicies.map((trigger) => trigger.code).join(", ") ||
    "none";
  const findings = evaluation.result.riskFindings
    .map((finding) => finding.code)
    .join(", ") || "none";

  return (
    `Scenario "${evaluation.scenario.id}" ("${evaluation.scenario.title}") drift: ` +
    `seed expects ${evaluation.expected} but engine returned ${evaluation.actual} ` +
    `(riskScore ${evaluation.result.riskScore}; policies: ${policies}; findings: ${findings}). ` +
    "Update src/lib/scenarios/seed.ts or fix the decision engine."
  );
}

/**
 * Validate the seed catalog against engine output.
 *
 * Reports an issue when a seed entry has no expected decision at all, and when
 * the engine decision no longer matches the seeded expectation. Without
 * evaluations only the missing-expectation check can run.
 */
export function validateScenarioPack(params: {
  scenarios: ReadonlyArray<SeedScenarioInput>;
  evaluations?: ReadonlyArray<ScenarioEvaluation>;
}): ScenarioPackValidationIssue[] {
  const issues: ScenarioPackValidationIssue[] = [];
  const evaluationById = new Map(
    (params.evaluations ?? []).map(
      (evaluation) => [evaluation.scenario.id, evaluation] as const,
    ),
  );

  for (const scenario of params.scenarios) {
    if (!scenario.expectedDecision) {
      issues.push({
        scenarioId: scenario.id,
        title: scenario.title,
        kind: "missing-expected-decision",
        message:
          `Scenario "${scenario.id}" ("${scenario.title}") has no expected decision. ` +
          "Set expectedDecision in src/lib/scenarios/seed.ts.",
      });
      continue;
    }

    const evaluation = evaluationById.get(scenario.id);
    if (!evaluation || evaluation.actual === scenario.expectedDecision) {
      continue;
    }

    issues.push({
      scenarioId: scenario.id,
      title: scenario.title,
      kind: "decision-mismatch",
      message: formatScenarioDrift({
        ...evaluation,
        expected: scenario.expectedDecision,
      }),
    });
  }

  return issues;
}
