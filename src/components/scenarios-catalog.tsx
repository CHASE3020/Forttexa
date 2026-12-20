"use client";

import { useState, useMemo } from "react";
import { DecisionBadge } from "@/components/decision-badge";
import type {
  ScenarioEvaluation,
  ScenarioPackComparison,
} from "@/lib/scenarios/evaluate";
import { demoScenarios } from "@/lib/scenarios/seed";
import type { Scenario, DecisionType } from "@/lib/types/domain";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface ScenariosCatalogProps {
  evaluations: ScenarioEvaluation[];
  comparison?: ScenarioPackComparison;
}

export function ScenariosCatalog({
  evaluations,
  comparison,
}: ScenariosCatalogProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDecision, setSelectedDecision] = useState<string>("ALL");
  const [differencesOnly, setDifferencesOnly] = useState(false);

  /** The decision the engine currently produces - not the hard-coded seed label. */
  const engineDecision = (scenario: Scenario) =>
    evaluations.find((evaluation) => evaluation.scenario.id === scenario.id)?.actual ??
    scenario.expectedDecision;

  /** Join demo evaluations with active-policy results by scenario id. */
  const comparisonByScenario = useMemo(() => {
    const map = new Map<string, ScenarioPackComparison["evaluations"][number]>();
    if (comparison) {
      for (const entry of comparison.evaluations) {
        map.set(entry.scenario.id, entry);
      }
    }
    return map;
  }, [comparison]);

  const hasComparison = Boolean(comparison && comparison.evaluations.length > 0);

  const decisionForScenario = (scenario: Scenario): DecisionType => {
    const comparisonEntry = comparisonByScenario.get(scenario.id);
    if (comparisonEntry) {
      return comparisonEntry.active;
    }
    return engineDecision(scenario);
  };

  const filteredScenarios = useMemo(() => {
    const evaluationByScenario = new Map(
      evaluations.map((evaluation) => [evaluation.scenario.id, evaluation]),
    );

    return demoScenarios.filter((scenario) => {
      const query = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !query ||
        scenario.title.toLowerCase().includes(query) ||
        scenario.description.toLowerCase().includes(query) ||
        scenario.action.target.toLowerCase().includes(query) ||
        scenario.action.domain.toLowerCase().includes(query) ||
        (scenario.action.tool?.toLowerCase().includes(query) ?? false);

      const actualDecision = decisionForScenario(scenario);
      const matchesDecision =
        selectedDecision === "ALL" || actualDecision === selectedDecision;

      if (differencesOnly && hasComparison) {
        const comparisonEntry = comparisonByScenario.get(scenario.id);
        const showsDifference =
          comparisonEntry &&
          (comparisonEntry.changed ||
            comparisonEntry.active !== scenario.expectedDecision);
        return matchesSearch && matchesDecision && showsDifference;
      }

      return matchesSearch && matchesDecision;
    });
  }, [
    evaluations,
    comparison,
    comparisonByScenario,
    hasComparison,
    searchQuery,
    selectedDecision,
    differencesOnly,
  ]);

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedDecision("ALL");
    setDifferencesOnly(false);
  };

  const changedCount = useMemo(() => {
    if (!hasComparison) return 0;
    return comparison!.evaluations.filter((e) => e.changed).length;
  }, [hasComparison, comparison]);

  return (
    <div className="space-y-6">
      {hasComparison && comparison?.policyVersion !== undefined && (
        <div
          className="surface-elevated p-4 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--muted)/0.2)]"
          id="scenario-comparison-banner"
        >
          <p className="text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
            Policy comparison
          </p>
          <p className="text-sm text-[hsl(var(--foreground))]">
            Comparing seed pack against active policy{" "}
            <strong>v{comparison.policyVersion}</strong>{" "}
            ({changedCount} of {comparison.evaluations.length} scenarios differ).
          </p>
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Input
            type="text"
            placeholder="Search scenarios..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full"
            id="scenario-search-input"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {["ALL", "APPROVE", "WARN", "REQUIRE_APPROVAL", "BLOCK"].map((decision) => (
            <Button
              key={decision}
              variant={selectedDecision === decision ? "default" : "outline"}
              size="sm"
              onClick={() => setSelectedDecision(decision)}
              className="capitalize"
              id={`filter-${decision.toLowerCase()}`}
            >
              {decision === "ALL" ? "All" : decision.replace("_", " ").toLowerCase()}
            </Button>
          ))}
          {hasComparison && (
            <Button
              variant={differencesOnly ? "default" : "outline"}
              size="sm"
              onClick={() => setDifferencesOnly(!differencesOnly)}
              id="filter-differences-only"
            >
              {differencesOnly ? "Show all" : "Differences only"}
            </Button>
          )}
        </div>
      </div>

      {filteredScenarios.length === 0 ? (
        <div
          className="surface-elevated flex flex-col items-center justify-center p-12 text-center border border-dashed border-[hsl(var(--border))] rounded-2xl"
          id="scenario-empty-state"
        >
          <div className="mb-4 rounded-full bg-[hsl(var(--muted)/0.5)] p-4 text-[hsl(var(--muted-foreground))]">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
              className="h-8 w-8 opacity-75"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.608 10.608Z"
              />
            </svg>
          </div>
          <h3 className="mb-2 text-lg font-medium text-[hsl(var(--foreground))]">
            No scenarios match your current filters.
          </h3>
          <p className="mb-6 text-sm text-[hsl(var(--muted-foreground))] max-w-sm">
            Try clearing your search or filters to see all available scenarios.
          </p>
          <Button variant="outline" size="sm" onClick={clearFilters} id="clear-filters-btn">
            Clear filters
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredScenarios.map((scenario) => {
            const evaluation = evaluations.find(
              (e) => e.scenario.id === scenario.id,
            );
            const comparisonEntry = comparisonByScenario.get(scenario.id);
            const activeDecision = comparisonEntry?.active ?? evaluation?.actual ?? scenario.expectedDecision;
            const demoDecision = evaluation?.actual ?? scenario.expectedDecision;
            const isChanged = Boolean(comparisonEntry?.changed);
            const expectedDecision = scenario.expectedDecision;

            return (
              <div
                key={scenario.id}
                data-scenario-id={scenario.id}
                className={`surface-elevated p-5 transition hover:border-[hsl(var(--accent)/0.15)] ${
                  isChanged
                    ? "border-l-2 border-l-[hsl(var(--accent))] bg-[hsl(var(--accent)/0.05)]"
                    : ""
                }`}
              >
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{scenario.title}</p>
                    {isChanged && (
                      <span
                        className="ml-2 px-2 py-0.5 rounded text-[hsl(var(--accent-foreground))] bg-[hsl(var(--accent))] text-xs font-medium"
                        title="Decision differs under active policy"
                      >
                        Changed
                      </span>
                    )}
                  </div>
                  <DecisionBadge decision={activeDecision} />
                </div>
                <p className="mb-4 text-sm text-[hsl(var(--muted-foreground))]">{scenario.description}</p>
                <dl className="grid gap-2 text-xs text-[hsl(var(--muted-foreground))]">
                  <div className="flex justify-between border-t border-[hsl(var(--border)/0.5)] pt-2">
                    <dt>Target</dt>
                    <dd className="font-mono text-[hsl(var(--foreground))]">{scenario.action.target}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Domain</dt>
                    <dd>{scenario.action.domain}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Amount</dt>
                    <dd>{scenario.action.amountXLM} XLM</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Expected (seed)</dt>
                    <dd className="font-mono text-[hsl(var(--muted-foreground))]">{expectedDecision}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Demo decision</dt>
                    <dd data-demo-decision={scenario.id} className="font-mono">
                      {demoDecision}
                    </dd>
                  </div>
                  {hasComparison && comparisonEntry && (
                    <>
                      <div className="flex justify-between">
                        <dt>Active decision</dt>
                        <dd
                          data-active-decision={scenario.id}
                          className={`font-mono ${
                            isChanged
                              ? "text-[hsl(var(--accent-foreground))] font-semibold"
                              : ""
                          }`}
                        >
                          {activeDecision}
                        </dd>
                      </div>
                      {comparisonEntry.changedRuleCodes.length > 0 && (
                        <div className="flex justify-between">
                          <dt>Changed rule codes</dt>
                          <dd className="font-mono text-[hsl(var(--muted-foreground))]">
                            {comparisonEntry.changedRuleCodes.join(", ")}
                          </dd>
                        </div>
                      )}
                    </>
                  )}
                </dl>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
