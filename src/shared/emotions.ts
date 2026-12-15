/**
 * Pure coexisting emotions with subject and cause.
 * Contradictory feelings (e.g. proud + lonely) can coexist and fade at natural rates.
 * Never rendered as a public karma bar or morality score.
 */

export interface ActiveFeeling {
  id: number;
  feeling: string; // e.g. 'proud', 'lonely', 'wary', 'curious', 'grateful', 'uneasy'
  subject: string; // who or what it is about
  cause: string; // concrete event that caused it
  strength: number; // 0..1
  createdAt: string;
  updatedAt: string;
}

/** Exponential half-life decay over elapsed hours (default 18h half-life). */
export function decayFeelingStrength(strength: number, elapsedHours: number, halfLifeHours = 18): number {
  if (elapsedHours <= 0) return Math.max(0, Math.min(1, strength));
  const next = strength * Math.pow(0.5, elapsedHours / Math.max(1, halfLifeHours));
  return Number(Math.max(0, Math.min(1, next)).toFixed(3));
}

export function describeFeelingsForWake(feelings: ActiveFeeling[]): string {
  if (feelings.length === 0) return '';
  return feelings
    .slice(0, 4)
    .map((f) => `- ${f.feeling} toward ${f.subject} (${f.cause})`)
    .join('\n');
}
