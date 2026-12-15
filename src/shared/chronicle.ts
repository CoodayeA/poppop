/**
 * Pure types and helpers for the Village Chronicle.
 * Separates factual causal history (what actually happened, where, why, and to whom)
 * from individual resident accounts (which may disagree without rewriting history).
 * Chronicle records survive raw event pruning.
 */
import type { PlaceId } from './catalog';

export type ChronicleKind =
  | 'flood'
  | 'recovery'
  | 'succession'
  | 'custom'
  | 'institution'
  | 'apprenticeship'
  | 'household'
  | 'trade'
  | 'invention'
  | 'storm';

export type WitnessScope = 'public' | 'witnessed' | 'unwitnessed';

export interface ResidentAccount {
  residentKey: string;
  residentName: string;
  account: string;
  ts: string;
}

export interface ChronicleEntry {
  id: number;
  entryKey: string;
  ts: string;
  kind: ChronicleKind;
  place: PlaceId | null;
  participants: string[];
  cause: string;
  outcome: string;
  witnessScope: WitnessScope;
  accounts: ResidentAccount[];
}

export function formatChronicleLine(entry: ChronicleEntry): string {
  const who = entry.participants.length ? ` (${entry.participants.join(', ')})` : '';
  return `[${entry.kind}] ${entry.outcome}${who}`;
}
