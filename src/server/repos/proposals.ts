import type { Db } from '../db';
import type { CoreProposal } from '../../shared/types';
import { idOf } from './utils';

export interface ProposalRecord {
  id: number;
  createdAt: string;
  updatedAt: string;
  title: string;
  summary: string;
  idea: string;
  filePath: string;
  baseContent: string;
  proposedContent: string;
  diff: string;
  status: CoreProposal['status'];
  testStatus: CoreProposal['testStatus'];
  testOutput: string;
}

type ProposalDbRow = {
  id: number;
  ts: string;
  title: string;
  summary: string;
  idea: string;
  file_path: string;
  base_content: string;
  proposed_content: string;
  diff: string;
  status: string;
  test_status: string;
  test_output: string | null;
  created_at: string;
  updated_at: string;
};

function mapProposalRecord(row: ProposalDbRow): ProposalRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    title: row.title,
    summary: row.summary,
    idea: row.idea ?? '',
    filePath: row.file_path ?? '',
    baseContent: row.base_content ?? '',
    proposedContent: row.proposed_content ?? '',
    diff: row.diff,
    status: row.status as ProposalRecord['status'],
    testStatus: row.test_status as ProposalRecord['testStatus'],
    testOutput: row.test_output ?? '',
  };
}

export function createProposalRecord(db: Db, input: {
  title: string;
  summary: string;
  idea: string;
  filePath?: string;
  baseContent?: string;
  proposedContent?: string;
  diff?: string;
  status?: ProposalRecord['status'];
  testStatus?: ProposalRecord['testStatus'];
  testOutput?: string;
  ts?: string;
}): ProposalRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO proposals (ts, title, summary, idea, file_path, base_content, proposed_content, diff, status, test_status, test_output, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      ts,
      input.title.slice(0, 200),
      input.summary.slice(0, 4000),
      input.idea.slice(0, 2000),
      input.filePath ?? '',
      input.baseContent ?? '',
      input.proposedContent ?? '',
      input.diff ?? '',
      input.status ?? 'drafting',
      input.testStatus ?? 'not_run',
      input.testOutput ?? '',
      ts,
      ts,
    );
  return getProposalRecord(db, idOf(result))!;
}

export function updateProposalRecord(db: Db, id: number, input: {
  title?: string;
  summary?: string;
  idea?: string;
  filePath?: string;
  baseContent?: string;
  proposedContent?: string;
  diff?: string;
  status?: ProposalRecord['status'];
  testStatus?: ProposalRecord['testStatus'];
  testOutput?: string;
  ts?: string;
}): ProposalRecord | null {
  const existing = getProposalRecord(db, id);
  if (!existing) return null;
  const next = {
    title: input.title ?? existing.title,
    summary: input.summary ?? existing.summary,
    idea: input.idea ?? existing.idea,
    filePath: input.filePath ?? existing.filePath,
    baseContent: input.baseContent ?? existing.baseContent,
    proposedContent: input.proposedContent ?? existing.proposedContent,
    diff: input.diff ?? existing.diff,
    status: input.status ?? existing.status,
    testStatus: input.testStatus ?? existing.testStatus,
    testOutput: input.testOutput ?? existing.testOutput,
    updatedAt: input.ts ?? new Date().toISOString(),
  };
  db.prepare(
    `UPDATE proposals SET title = ?, summary = ?, idea = ?, file_path = ?, base_content = ?, proposed_content = ?, diff = ?, status = ?, test_status = ?, test_output = ?, updated_at = ? WHERE id = ?`,
  ).run(
    next.title.slice(0, 200),
    next.summary.slice(0, 4000),
    next.idea.slice(0, 2000),
    next.filePath,
    next.baseContent,
    next.proposedContent,
    next.diff,
    next.status,
    next.testStatus,
    next.testOutput,
    next.updatedAt,
    id,
  );
  return getProposalRecord(db, id);
}

export function getProposalRecord(db: Db, id: number): ProposalRecord | null {
  const row = db.prepare('SELECT * FROM proposals WHERE id = ?').get(id) as ProposalDbRow | undefined;
  return row ? mapProposalRecord(row) : null;
}

export function listProposalRecords(db: Db, limit = 20): ProposalRecord[] {
  const rows = db
    .prepare('SELECT * FROM proposals ORDER BY id DESC LIMIT ?')
    .all(Math.min(200, Math.max(1, limit))) as unknown as ProposalDbRow[];
  return rows.map(mapProposalRecord);
}

export function listPendingProposalRecords(db: Db): ProposalRecord[] {
  const rows = db
    .prepare("SELECT * FROM proposals WHERE status = 'testing' OR test_status = 'running' ORDER BY id ASC")
    .all() as unknown as ProposalDbRow[];
  return rows.map(mapProposalRecord);
}

export function toPublicProposal(record: ProposalRecord): CoreProposal {
  return {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    title: record.title,
    summary: record.summary,
    filePath: record.filePath,
    diff: record.diff.slice(0, 40_000),
    status: record.status,
    testStatus: record.testStatus,
    testOutput: record.testOutput.slice(0, 8_000),
  };
}

export function listPublicProposals(db: Db, limit = 8): CoreProposal[] {
  return listProposalRecords(db, limit).map(toPublicProposal);
}
