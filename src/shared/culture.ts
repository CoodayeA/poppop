/**
 * Pure culture emergence rules: habits -> customs -> institutions,
 * apprenticeships, and voluntary households.
 *
 * Labels describe observed evidence — never scheduled festivals or forced stages.
 * A solitary habit NEVER becomes a custom; a custom only emerges when another
 * resident witnesses and voluntarily repeats the practice.
 */
import type { PlaceId } from './catalog';

export type TraditionStage = 'habit' | 'custom' | 'institution';

export interface TraditionRecord {
  id: number;
  traditionKey: string;
  label: string;
  actionKind: string;
  place: PlaceId;
  founderKey: string;
  founderName: string;
  stage: TraditionStage;
  practitioners: string[]; // residentKeys who have voluntarily performed this action
  witnesses: string[]; // residentKeys who observed it
  repetitions: number;
  lastPerformedAt: string;
  createdAt: string;
}

export type CraftDomain = 'lanterns' | 'pottery' | 'weaving' | 'floodcraft';

export interface ApprenticeshipRecord {
  id: number;
  mentorKey: string;
  mentorName: string;
  apprenticeKey: string;
  apprenticeName: string;
  craft: CraftDomain;
  sessions: number;
  graduated: boolean;
  updatedAt: string;
  createdAt: string;
}

export interface HouseholdRecord {
  id: number;
  name: string;
  homePlace: PlaceId;
  members: Array<{ key: string; name: string }>;
  sharedPantry: number;
  createdAt: string;
}

/**
 * Pure stage derivation from actual voluntary evidence:
 * - 1 practitioner (even repeated many times) -> 'habit'
 * - >= 2 distinct practitioners (someone else witnessed & voluntarily repeated it) -> 'custom'
 * - >= 2 distinct practitioners AND >= 4 total coordinated repetitions -> 'institution'
 */
export function deriveTraditionStage(practitioners: string[], repetitions: number): TraditionStage {
  const unique = new Set(practitioners);
  if (unique.size >= 2 && repetitions >= 4) return 'institution';
  if (unique.size >= 2) return 'custom';
  return 'habit';
}

/**
 * Determines whether a resident can independently carry on a practice without its founder.
 * Requires the resident to have either witnessed the practice or graduated from a matching apprenticeship.
 */
export function canPracticeWithoutFounder(
  residentKey: string,
  tradition: Pick<TraditionRecord, 'founderKey' | 'practitioners' | 'witnesses'>,
  hasMatchingApprenticeship = false,
): boolean {
  if (residentKey === tradition.founderKey) return true;
  if (tradition.practitioners.includes(residentKey)) return true;
  if (tradition.witnesses.includes(residentKey)) return true;
  return hasMatchingApprenticeship;
}
