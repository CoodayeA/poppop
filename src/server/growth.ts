import type { Db } from './db';
import * as repo from './repo';
import {
  GROWTH_STAGES,
  LEVEL_CAP,
  SKILL_IDS,
  levelProgress,
  SKILL_LABELS,
  type GrowthStage,
  type SkillId,
} from '../shared/catalog';
import type { CreatureRecord, GrowthInfo, SkillInfo } from '../shared/types';

export type SkillMap = Record<SkillId, number>;

export function normalizeSkills(skills: Partial<Record<SkillId, number>>): SkillMap {
  const result = {} as SkillMap;
  for (const id of SKILL_IDS) {
    const value = skills[id];
    result[id] = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
  }
  return result;
}

export function totalSkillXp(skills: SkillMap): number {
  return SKILL_IDS.reduce((sum, id) => sum + skills[id], 0);
}

export function stageForXp(xp: number): {
  stage: GrowthStage;
  label: string;
  startXp: number;
  nextXp: number | null;
  nextLabel: string | null;
  nextLevel: number | null;
} {
  let current: (typeof GROWTH_STAGES)[number] = GROWTH_STAGES[0];
  let next: (typeof GROWTH_STAGES)[number] | null = null;
  for (let i = 0; i < GROWTH_STAGES.length; i += 1) {
    if (xp >= GROWTH_STAGES[i].minXp) {
      current = GROWTH_STAGES[i];
      next = GROWTH_STAGES[i + 1] ?? null;
    }
  }
  return {
    stage: current.id,
    label: current.label,
    startXp: current.minXp,
    nextXp: next?.minXp ?? null,
    nextLabel: next?.label ?? null,
    nextLevel: next?.minLevel ?? null,
  };
}

export function buildGrowthInfo(creature: CreatureRecord, skills: SkillMap, now = new Date()): GrowthInfo {
  const xp = totalSkillXp(skills);
  const stage = stageForXp(xp);
  const progress = levelProgress(xp);
  const createdAt = Date.parse(creature.createdAt);
  const ageHours = Number.isFinite(createdAt) ? Math.max(0, (now.getTime() - createdAt) / 3_600_000) : 0;
  const skillList: SkillInfo[] = SKILL_IDS.map((id) => {
    const value = skills[id];
    const level = 1 + Math.floor(Math.sqrt(Math.max(0, value) / 10));
    const nextLevelXp = 10 * level * level;
    return { id, label: SKILL_LABELS[id], xp: value, level, nextLevelXp };
  });
  return {
    stage: stage.stage,
    stageLabel: stage.label,
    xp,
    stageStartXp: stage.startXp,
    nextStageXp: stage.nextXp,
    nextStageLabel: stage.nextLabel,
    level: progress.level,
    levelCap: LEVEL_CAP,
    nextLevelXp: progress.nextLevelXp,
    xpIntoLevel: progress.intoLevel,
    xpForLevelSpan: progress.span,
    nextStageLevel: stage.nextLevel,
    ageHours,
    createdAt: creature.createdAt,
    skills: skillList,
  };
}

export function getGrowthInfo(db: Db, now = new Date()): GrowthInfo | null {
  const creature = repo.getCreature(db);
  if (!creature) return null;
  return buildGrowthInfo(creature, normalizeSkills(repo.getCreatureSkills(db)), now);
}

export function awardSkills(
  db: Db,
  creature: CreatureRecord,
  awards: Partial<Record<SkillId, number>>,
  ts: string,
  events?: { kind: string; summary: string; data?: unknown }[],
): { skills: SkillMap; stage: GrowthStage; totalXp: number; previousStage: GrowthStage } {
  const before = normalizeSkills(repo.getCreatureSkills(db));
  const after: SkillMap = { ...before };
  for (const id of SKILL_IDS) {
    const amount = awards[id];
    if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
      after[id] += Math.round(amount);
    }
  }
  repo.saveCreatureSkills(db, after);
  const date = new Date(ts);
  const previous = buildGrowthInfo(creature, before, date);
  const current = buildGrowthInfo(creature, after, date);
  if (previous.stage !== current.stage && events) {
    events.push({
      kind: 'growth',
      summary: `${creature.name} grew into a ${current.stageLabel.toLowerCase()}.`,
      data: { from: previous.stage, to: current.stage, xp: current.xp },
    });
  }
  return { skills: after, stage: current.stage, totalXp: current.xp, previousStage: previous.stage };
}
