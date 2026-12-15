/**
 * PopPop's Competitive Living Memory Engine ("Echoes" & "Roots").
 *
 * Every PopPop develops a genuinely unique personality over time because
 * memories must win and defend their place:
 *  - Two dynamic-capacity tiers: `short` (Echoes) & `long` (Roots), scaling
 *    with lived breadth (people, companions, creations, worlds) and shrinking
 *    temporarily when tired.
 *  - Worth = (impact + multi-day recall bonus + reinforcement bonus) * half-life decay.
 *  - Deduplication: recurring experiences strengthen the existing memory instead
 *    of spawning duplicates.
 *  - Anti-obsession diversity caps: at most 5 memories per tier may share any
 *    content word (2 for any word pair); new memories on a saturated topic must
 *    beat the weakest existing memory on that topic.
 *  - Ephemeral live-world facts ("it is currently raining") are filtered out.
 *  - Rare transformative `milestone` moments skip straight to `long` (Roots).
 */

export type MemoryTier = 'short' | 'long';

export type MemoryCategory =
  | 'milestone'
  | 'bond'
  | 'choice_outcome'
  | 'creation'
  | 'moment'
  | 'wonder';

export interface CompetitiveMemoryRecord {
  id: number;
  ts: string;
  text: string;
  importance: number;
  tier: MemoryTier;
  category: MemoryCategory;
  lastRecalledAt: string | null;
  recallDays: string[];
  reinforcements: number;
  eventRef?: string | null;
}

export interface MemoryCapacityInput {
  knownPeople: number;
  knownPlaces: number;
  creationsCount: number;
  energyPct?: number;
}

export interface MemoryCapacity {
  shortCap: number;
  longCap: number;
}

export const CATEGORY_BASE_IMPACT: Record<MemoryCategory, number> = {
  milestone: 0.92,
  bond: 0.78,
  choice_outcome: 0.74,
  creation: 0.7,
  moment: 0.58,
  wonder: 0.44,
};

const MAX_WORD_PER_TIER = 5;
const MAX_BIGRAM_PER_TIER = 2;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'into',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will',
  'would', 'could', 'should', 'may', 'might', 'that', 'this', 'these', 'those', 'it', 'its', 'i', 'me', 'my',
  'we', 'our', 'you', 'your', 'they', 'them', 'their', 'he', 'him', 'his', 'she', 'her', 'about', 'after',
  'again', 'just', 'like', 'more', 'not', 'now', 'out', 'over', 'some', 'still', 'than', 'then', 'there',
  'very', 'what', 'when', 'where', 'which', 'while', 'who', 'why', 'how', 'one', 'two', 'today', 'yesterday',
]);

const EPHEMERAL_WORLD_FACT_RE =
  /^(it is (currently|now) (raining|sunny|clear|cloudy|night|dusk|dawn|morning|afternoon)|the weather is currently|right now the (sky|pond|lantern) is)\b/i;

export function isEphemeralWorldFact(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 8) return true;
  return EPHEMERAL_WORLD_FACT_RE.test(clean);
}

export function extractContentTokens(text: string): { words: string[]; bigrams: string[] } {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

  const words = [...new Set(raw)];
  const bigramSet = new Set<string>();
  for (let i = 0; i < raw.length - 1; i += 1) {
    if (raw[i] !== raw[i + 1]) {
      bigramSet.add(`${raw[i]} ${raw[i + 1]}`);
    }
  }
  return { words, bigrams: [...bigramSet] };
}

export function tokenSimilarity(a: string, b: string): number {
  const ta = extractContentTokens(a).words;
  const tb = extractContentTokens(b).words;
  if (ta.length === 0 || tb.length === 0) return 0;
  const setB = new Set(tb);
  let overlap = 0;
  for (const w of ta) {
    if (setB.has(w)) overlap += 1;
  }
  const union = ta.length + tb.length - overlap;
  return union > 0 ? overlap / union : 0;
}

export function inferCategory(text: string, source?: string, importance = 0.5): MemoryCategory {
  if (source === 'milestone' || importance >= 0.92) return 'milestone';
  if (source === 'choice_outcome' || /\b(decided|chose|choice|turned out|learned that|next time i will)\b/i.test(text)) {
    return 'choice_outcome';
  }
  if (source === 'research' || source === 'wonder' || source === 'dream') return 'wonder';
  if (/\b(promised|promise|friend|visitor|companion|gifted|named|met|together|thanked)\b/i.test(text)) {
    return 'bond';
  }
  if (/\b(sculpted|built|painted|created|crafted|island|constellation|settlement|melody|atelier)\b/i.test(text)) {
    return 'creation';
  }
  return 'moment';
}

export function computeMemoryCapacity(input: MemoryCapacityInput): MemoryCapacity {
  const breadth = Math.max(0, input.knownPeople) + Math.max(0, input.knownPlaces) + Math.floor(Math.max(0, input.creationsCount) / 2);
  let shortCap = Math.min(44, 22 + Math.floor(breadth / 2));
  const longCap = Math.min(52, 24 + Math.floor(breadth * 0.65));

  // When tired or carrying low energy, short-term working memory gently contracts (down to 12)
  if (typeof input.energyPct === 'number' && input.energyPct < 40) {
    const fatigueFactor = Math.max(0, (40 - input.energyPct) / 40);
    shortCap = Math.max(12, Math.round(shortCap - fatigueFactor * 12));
  }

  return { shortCap, longCap };
}

export function computeMemoryWorth(mem: Pick<CompetitiveMemoryRecord, 'importance' | 'tier' | 'ts' | 'lastRecalledAt' | 'recallDays' | 'reinforcements'>, nowMs: number): number {
  const refMs = Date.parse(mem.lastRecalledAt || mem.ts) || nowMs;
  const daysSince = Math.max(0, (nowMs - refMs) / 86_400_000);
  const halfLifeDays = mem.tier === 'long' ? 21 : 5;
  const decay = Math.pow(0.5, daysSince / halfLifeDays);
  const distinctDays = Math.max(1, mem.recallDays?.length ?? 1);
  const recallBonus = 0.14 * Math.log(1 + distinctDays);
  const reinforceBonus = 0.08 * Math.min(5, Math.max(0, mem.reinforcements ?? 0));
  return (mem.importance + recallBonus + reinforceBonus) * decay;
}

export interface CompeteResult {
  action: 'reject_ephemeral' | 'reinforce' | 'admit' | 'evict_and_admit' | 'reject_weak';
  targetTier: MemoryTier;
  reinforceId?: number;
  evictId?: number;
  computedImportance: number;
  category: MemoryCategory;
  reason: string;
}

/**
 * Pure competitive admission decision for one candidate memory against a tier's
 * current residents. Never mutates inputs.
 */
export function evaluateMemoryAdmission(params: {
  text: string;
  rawImportance: number;
  source?: string;
  eventRef?: string | null;
  tierOverride?: MemoryTier;
  existingInTier: CompetitiveMemoryRecord[];
  capacity: number;
  nowMs: number;
}): CompeteResult {
  const { text, rawImportance, source, eventRef, existingInTier, capacity, nowMs } = params;
  const category = inferCategory(text, source, rawImportance);
  const targetTier: MemoryTier = params.tierOverride ?? (category === 'milestone' ? 'long' : 'short');
  const computedImportance =
    rawImportance <= 0.3
      ? Math.max(0.05, rawImportance)
      : Math.min(1, Math.max(0.15, rawImportance * 0.65 + CATEGORY_BASE_IMPACT[category] * 0.35));

  if (category !== 'milestone' && isEphemeralWorldFact(text)) {
    return {
      action: 'reject_ephemeral',
      targetTier,
      computedImportance,
      category,
      reason: 'ephemeral live-world state is not stored as a memory',
    };
  }

  // 1. Deduplication -> reinforce existing memory instead of spawning spam
  for (const existing of existingInTier) {
    const sameEvent = Boolean(eventRef && existing.eventRef && eventRef === existing.eventRef);
    if (sameEvent || tokenSimilarity(text, existing.text) >= 0.78) {
      return {
        action: 'reinforce',
        targetTier,
        reinforceId: existing.id,
        computedImportance,
        category,
        reason: 'matches existing memory; strengthening instead of duplicating',
      };
    }
  }

  const candidateWorth = computeMemoryWorth(
    {
      importance: computedImportance,
      tier: targetTier,
      ts: new Date(nowMs).toISOString(),
      lastRecalledAt: new Date(nowMs).toISOString(),
      recallDays: [new Date(nowMs).toISOString().slice(0, 10)],
      reinforcements: 0,
    },
    nowMs,
  );

  // 2. Anti-obsession word & bigram diversity caps
  const candidateTokens = extractContentTokens(text);
  const wordIndex = new Map<string, CompetitiveMemoryRecord[]>();
  const bigramIndex = new Map<string, CompetitiveMemoryRecord[]>();
  for (const mem of existingInTier) {
    const tok = extractContentTokens(mem.text);
    for (const w of tok.words) {
      const list = wordIndex.get(w) ?? [];
      list.push(mem);
      wordIndex.set(w, list);
    }
    for (const bg of tok.bigrams) {
      const list = bigramIndex.get(bg) ?? [];
      list.push(mem);
      bigramIndex.set(bg, list);
    }
  }

  const saturatedCompetitors = new Map<number, CompetitiveMemoryRecord>();
  for (const w of candidateTokens.words) {
    const matches = wordIndex.get(w);
    if (matches && matches.length >= MAX_WORD_PER_TIER) {
      for (const m of matches) saturatedCompetitors.set(m.id, m);
    }
  }
  for (const bg of candidateTokens.bigrams) {
    const matches = bigramIndex.get(bg);
    if (matches && matches.length >= MAX_BIGRAM_PER_TIER) {
      for (const m of matches) saturatedCompetitors.set(m.id, m);
    }
  }

  if (saturatedCompetitors.size > 0) {
    const weakestSameTopic = [...saturatedCompetitors.values()].sort(
      (a, b) => computeMemoryWorth(a, nowMs) - computeMemoryWorth(b, nowMs),
    )[0];
    const weakestWorth = computeMemoryWorth(weakestSameTopic, nowMs);
    if (candidateWorth >= weakestWorth) {
      return {
        action: 'evict_and_admit',
        targetTier,
        evictId: weakestSameTopic.id,
        computedImportance,
        category,
        reason: 'beat weakest memory on a saturated topic',
      };
    }
    return {
      action: 'reject_weak',
      targetTier,
      computedImportance,
      category,
      reason: 'topic saturated and candidate was weaker than existing memories on that topic',
    };
  }

  // 3. Open slot available
  if (existingInTier.length < capacity) {
    return {
      action: 'admit',
      targetTier,
      computedImportance,
      category,
      reason: 'admitted into open slot',
    };
  }

  // 4. Tier is full -> must beat weakest resident overall
  const weakestOverall = [...existingInTier].sort(
    (a, b) => computeMemoryWorth(a, nowMs) - computeMemoryWorth(b, nowMs),
  )[0];
  if (weakestOverall && candidateWorth >= computeMemoryWorth(weakestOverall, nowMs)) {
    return {
      action: 'evict_and_admit',
      targetTier,
      evictId: weakestOverall.id,
      computedImportance,
      category,
      reason: 'beat weakest memory in full tier',
    };
  }

  return {
    action: 'reject_weak',
    targetTier,
    computedImportance,
    category,
    reason: 'tier full and candidate did not beat weakest memory',
  };
}

/**
 * Selects up to `maxPromote` (default 2) standout short-term Echoes during sleep
 * that deserve promotion to long-term Roots.
 */
export function selectSleepPromotions(
  shortMemories: CompetitiveMemoryRecord[],
  nowMs: number,
  maxPromote = 2,
): CompetitiveMemoryRecord[] {
  return shortMemories
    .filter((m) => {
      const worth = computeMemoryWorth(m, nowMs);
      return worth >= 0.72 || m.recallDays.length >= 2 || m.reinforcements >= 1 || m.category === 'choice_outcome';
    })
    .sort((a, b) => computeMemoryWorth(b, nowMs) - computeMemoryWorth(a, nowMs))
    .slice(0, maxPromote);
}
