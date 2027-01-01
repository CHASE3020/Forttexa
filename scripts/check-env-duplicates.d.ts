declare module './check-env-duplicates.mjs' {
  export function findDuplicateEnvKeys(): string[];
  export function formatDuplicateReport(keys: string[]): string;
}