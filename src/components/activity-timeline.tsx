'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import { Clock4, ScrollText } from "lucide-react";
import Link from "next/link";

import { DecisionBadge } from "@/components/decision-badge";
import { RelatedDecisionsPanel } from "@/components/related-decisions-panel";
import { Card, CardContent } from "@/components/ui/card";
import {
  RelatedDecisionsController,
  type RelatedDecisionsState,
} from "@/lib/audit/related-decisions-client";
import { formatAuditTimestamp } from "@/lib/utils/format";
import type { AuditEntry } from "@/lib/types/domain";

export function ActivityTimeline({
  entries = [],
  compact = false,
}: {
  entries?: AuditEntry[];
  compact?: boolean;
}) {
  const [related, setRelated] = useState<RelatedDecisionsState>({ status: "idle" });
  const [controller] = useState(() => new RelatedDecisionsController(setRelated));
  // Timeline position captured when the panel opens, restored on close.
  const restoreRef = useRef<{ scrollY: number; triggerButton: HTMLElement | null } | null>(
    null,
  );

  const closeRelated = useCallback(() => {
    controller.close();
    const restore = restoreRef.current;
    restoreRef.current = null;
    if (restore) {
      window.scrollTo({ top: restore.scrollY });
      restore.triggerButton?.focus();
    }
  }, [controller]);

  useEffect(() => {
    if (related.status === "idle") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRelated();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [related.status, closeRelated]);

  useEffect(() => () => controller.close(), [controller]);

  const openRelated = (
    trigger: string,
    entryId: string,
    triggerButton: HTMLElement,
  ) => {
    restoreRef.current = { scrollY: window.scrollY, triggerButton };
    void controller.open(trigger, entryId);
  };

  if (!entries || entries.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-[hsl(var(--muted-foreground))]">
          No audit entries yet. Run an evaluation in the Console to populate this timeline.
        </CardContent>
      </Card>
    );
  }

  const visible = compact ? entries.slice(0, 5) : entries;

  return (
    <div className="relative space-y-3">
      {!compact ? (
        <div className="absolute bottom-0 left-[7px] top-0 hidden w-px bg-[hsl(var(--border))] md:block" />
      ) : null}
      {visible.map((entry) => {
        const timeInfo = formatAuditTimestamp(entry.timestamp);

        return (
          <div
            key={entry.id}
            className={`relative surface rounded-xl p-4 transition hover:border-[hsl(var(--accent)/0.15)] ${compact ? "" : "md:ml-5"}`}
          >
            {!compact ? (
              <div className="absolute -left-[3px] top-6 hidden h-2 w-2 rounded-full border border-[hsl(var(--accent)/0.5)] bg-[hsl(var(--accent)/0.3)] md:block" />
            ) : null}
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">{entry.action.name}</p>
                <p className="mt-0.5 text-xs text-[hsl(var(--muted-foreground))]">
                  {timeInfo.isValid && timeInfo.dateTime ? (
                    <time dateTime={timeInfo.dateTime}>{timeInfo.formatted}</time>
                  ) : (
                    <time>{timeInfo.formatted}</time>
                  )}
                  {" "}· {entry.action.amountXLM} XLM
                </p>
              </div>
              <div className="flex shrink-0 sm:block">
                <DecisionBadge decision={entry.decision} />
              </div>
            </div>
            {!compact ? (
              <div className="mt-3 space-y-2 text-sm text-[hsl(var(--muted-foreground))]">
                <p className="rounded-lg bg-[hsl(var(--muted)/0.35)] px-3 py-2 break-words">{entry.explanation}</p>
                <p className="inline-flex items-center gap-1 text-xs break-all">
                  <ScrollText aria-hidden="true" className="h-3 w-3 shrink-0" /> {entry.id}
                </p>
                <p>
                  <Link
                    href={`/activity/${encodeURIComponent(entry.id)}`}
                    aria-label={`View payment journey for ${entry.action.name}, ${timeInfo.formatted}`}
                    className="text-xs underline underline-offset-4"
                  >
                    View payment journey
                  </Link>
                </p>
                {entry.triggeredPolicies.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {[...new Set(entry.triggeredPolicies)].map((trigger) => (
                      <button
                        key={trigger}
                        type="button"
                        onClick={(event) =>
                          openRelated(trigger, entry.id, event.currentTarget)
                        }
                        aria-label={`View related decisions for ${trigger}`}
                        className="rounded-full border border-[hsl(var(--border))] px-2.5 py-1 font-mono text-xs transition hover:border-[hsl(var(--accent)/0.4)] hover:bg-[hsl(var(--muted)/0.35)]"
                      >
                        {trigger}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 truncate text-xs text-[hsl(var(--muted-foreground))]">{entry.explanation}</p>
            )}
            {!compact ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <div className="rounded-lg bg-[hsl(var(--muted)/0.35)] px-3 py-2 text-xs">
                  <p className="mb-0.5 uppercase tracking-wider text-[hsl(var(--accent))]">Tool</p>
                  <p className="truncate" title={entry.action.name}>
                    {entry.action.name}
                  </p>
                </div>
                <div className="rounded-lg bg-[hsl(var(--muted)/0.35)] px-3 py-2 text-xs">
                  <p className="mb-0.5 uppercase tracking-wider text-[hsl(var(--accent))]">Amount</p>
                  {entry.action.amountXLM} XLM
                </div>
                <div className="rounded-lg bg-[hsl(var(--muted)/0.35)] px-3 py-2 text-xs">
                  <p className="mb-0.5 inline-flex items-center gap-1 uppercase tracking-wider text-[hsl(var(--accent))]">
                    <Clock4 aria-hidden="true" className="h-3 w-3" /> Time
                  </p>
                  {timeInfo.isValid && timeInfo.dateTime ? (
                    <time dateTime={timeInfo.dateTime}>{timeInfo.timeOnly}</time>
                  ) : (
                    <time>{timeInfo.timeOnly}</time>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
      {related.status !== "idle" ? (
        <RelatedDecisionsPanel state={related} onClose={closeRelated} />
      ) : null}
    </div>
  );
}
