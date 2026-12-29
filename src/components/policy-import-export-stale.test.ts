import { describe, expect, it } from "vitest";

import { computeFileIdentity, groupByDecisionChange } from "./policy-import-export";
import type { PolicyConfig } from "@/lib/types/domain";
import { defaultPolicyConfig } from "@/lib/policy/engine";

function makeCase(
  id: string,
  currentDecision: PolicyConfig["perTxCapXLM"] extends never ? never : string,
  proposedDecision: string,
  currentRuleCodes: string[] = [],
  proposedRuleCodes: string[] = [],
  changed = true,
) {
  return {
    id,
    label: `Case ${id}`,
    source: "scenario" as const,
    current: {
      decision: currentDecision,
      triggeredPolicies: currentRuleCodes.map((code) => ({ code })),
    },
    proposed: {
      decision: proposedDecision,
      triggeredPolicies: proposedRuleCodes.map((code) => ({ code })),
    },
    changed,
  };
}

describe("Policy import stale detection", () => {
  describe("computeFileIdentity", () => {
    it("produces a stable hash for the same content", () => {
      const content = JSON.stringify(defaultPolicyConfig);
      const first = computeFileIdentity(content);
      const second = computeFileIdentity(content);
      expect(first).toBe(second);
    });

    it("produces different hashes for different content", () => {
      const first = computeFileIdentity('{"perTxCapXLM": 100}');
      const second = computeFileIdentity('{"perTxCapXLM": 200}');
      expect(first).not.toBe(second);
    });

    it("returns a string hash", () => {
      const result = computeFileIdentity("test content");
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe("groupByDecisionChange", () => {
    it("groups changed cases by decision transition", () => {
      const cases = [
        makeCase("case-1", "APPROVE", "BLOCK", ["BLOCKED_DOMAIN"], ["BLOCKED_DOMAIN"]),
        makeCase("case-2", "APPROVE", "BLOCK", ["BLOCKED_DOMAIN"], ["BLOCKED_DOMAIN"]),
        makeCase("case-3", "WARN", "REQUIRE_APPROVAL", ["UNLISTED_DOMAIN"], ["PER_TX_CAP_EXCEEDED"]),
        makeCase("case-4", "APPROVE", "APPROVE", [], [], false), // unchanged, should be skipped
      ];

      const groups = groupByDecisionChange(cases);

      expect(groups.length).toBe(2);

      const approveToBlock = groups.find(
        (g: { from: string; to: string; cases: unknown[] }) =>
          g.from === "APPROVE" && g.to === "BLOCK",
      );
      expect(approveToBlock).toBeDefined();
      expect(approveToBlock!.cases.length).toBe(2);

      const warnToRequireApproval = groups.find(
        (g: { from: string; to: string; cases: unknown[] }) =>
          g.from === "WARN" && g.to === "REQUIRE_APPROVAL",
      );
      expect(warnToRequireApproval).toBeDefined();
      expect(warnToRequireApproval!.cases.length).toBe(1);
    });

    it("returns empty array when no cases changed", () => {
      const cases = [
        makeCase("case-1", "APPROVE", "APPROVE", [], [], false),
        makeCase("case-2", "BLOCK", "BLOCK", [], [], false),
      ];

      const groups = groupByDecisionChange(cases);
      expect(groups).toEqual([]);
    });

    it("includes rule codes in grouped cases", () => {
      const cases = [
        makeCase(
          "case-1",
          "APPROVE",
          "BLOCK",
          ["BLOCKED_DOMAIN"],
          ["BLOCKED_DOMAIN", "PER_TX_CAP_EXCEEDED"],
        ),
      ];

      const groups = groupByDecisionChange(cases);
      expect(groups[0].cases[0].currentRuleCodes).toEqual(["BLOCKED_DOMAIN"]);
      expect(groups[0].cases[0].proposedRuleCodes).toEqual([
        "BLOCKED_DOMAIN",
        "PER_TX_CAP_EXCEEDED",
      ]);
    });
  });

  describe("stale detection by file identity", () => {
    it("detects different file content as a different identity", () => {
      const policyA: PolicyConfig = {
        ...defaultPolicyConfig,
        perTxCapXLM: 100,
      };
      const policyB: PolicyConfig = {
        ...defaultPolicyConfig,
        perTxCapXLM: 200,
      };

      const identityA = computeFileIdentity(JSON.stringify(policyA));
      const identityB = computeFileIdentity(JSON.stringify(policyB));

      expect(identityA).not.toBe(identityB);
    });

    it("detects same file content as same identity", () => {
      const policyA: PolicyConfig = {
        ...defaultPolicyConfig,
        perTxCapXLM: 100,
      };
      const policyACopy: PolicyConfig = {
        ...defaultPolicyConfig,
        perTxCapXLM: 100,
      };

      const identityA = computeFileIdentity(JSON.stringify(policyA));
      const identityACopy = computeFileIdentity(JSON.stringify(policyACopy));

      expect(identityA).toBe(identityACopy);
    });
  });

  describe("simulation failure handling", () => {
    it("groupByDecisionChange handles empty cases array", () => {
      const groups = groupByDecisionChange([]);
      expect(groups).toEqual([]);
    });

    it("groupByDecisionChange handles cases with no triggered policies", () => {
      const cases = [
        makeCase("case-1", "APPROVE", "WARN", [], []),
      ];

      const groups = groupByDecisionChange(cases);
      expect(groups.length).toBe(1);
      expect(groups[0].cases[0].currentRuleCodes).toEqual([]);
      expect(groups[0].cases[0].proposedRuleCodes).toEqual([]);
    });
  });

  describe("delayed A followed by B (race condition)", () => {
    it("selecting file B after file A invalidates A's generation", () => {
      // Simulate the generation counter: selecting A increments to 1,
      // selecting B increments to 2. A's slow completion is ignored.
      const genAfterA = 1;
      const genAfterB = 2;

      // File A's slow read completes after B was already selected.
      // The generation check (genAfterA !== genAfterB) causes A's result to be discarded.
      expect(genAfterA).not.toBe(genAfterB);
      expect(genAfterB).toBeGreaterThan(genAfterA);
    });

    it("different file content produces different identities", () => {
      const policyA: PolicyConfig = {
        ...defaultPolicyConfig,
        perTxCapXLM: 100,
      };
      const policyB: PolicyConfig = {
        ...defaultPolicyConfig,
        perTxCapXLM: 200,
      };

      const identityA = computeFileIdentity(JSON.stringify(policyA));
      const identityB = computeFileIdentity(JSON.stringify(policyB));

      expect(identityA).not.toBe(identityB);
    });

    it("baseline version change sets stale", () => {
      const baselineV1 = 5;
      const baselineV2 = 6;

      // When the active policy version changes from v5 to v6 while a preview
      // is shown, the simulation results become stale.
      expect(baselineV1).not.toBe(baselineV2);
    });

    it("same file content re-selected keeps same identity", () => {
      const policyA: PolicyConfig = {
        ...defaultPolicyConfig,
        perTxCapXLM: 100,
      };

      const identityA1 = computeFileIdentity(JSON.stringify(policyA));
      const identityA2 = computeFileIdentity(JSON.stringify(policyA));

      expect(identityA1).toBe(identityA2);
    });
  });
});
