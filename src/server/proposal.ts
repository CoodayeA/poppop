import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CoreProposalRequest } from '../shared/types';
import type { BrainPrompts, CoreProposalBuildInput } from './brain/types';

const TEXT_SOURCE_EXTENSIONS = /\.(ts|tsx|css|html|json)$/;
const MAX_CONTEXT_FILE_BYTES = 120_000;
export const MAX_PROPOSAL_TARGET_BYTES = 32_000;
export const MAX_PROPOSAL_CONTEXT_BYTES = 28_000;

export interface SourceFile {
  path: string;
  content: string;
}

export interface ProposalContextSelection {
  manifest: string[];
  files: SourceFile[];
  targetPath: string | null;
  oversizedTarget?: { path: string; bytes: number };
}

/** Reads the current source tree for a proposal's manifest and target validation. */
export function collectSourceFiles(root = process.cwd()): SourceFile[] {
  const results: SourceFile[] = [];
  const walk = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile() && TEXT_SOURCE_EXTENSIONS.test(entry.name)) {
        try {
          const content = readFileSync(absolute, 'utf8');
          if (content.length <= MAX_CONTEXT_FILE_BYTES) {
            results.push({ path: path.relative(root, absolute).split(path.sep).join('/'), content });
          }
        } catch {
          // Unreadable files are simply not part of the proposal context.
        }
      }
    }
  };
  walk(path.join(root, 'src'));
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}

export function normalizeProposalPath(filePath: string): string | null {
  const cleaned = filePath.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned || cleaned.startsWith('/') || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/');
  if (parts.includes('..') || !cleaned.startsWith('src/')) return null;
  return cleaned;
}

function findDirectImports(file: SourceFile, byPath: Map<string, SourceFile>): SourceFile[] {
  const dir = path.posix.dirname(file.path);
  const imported: SourceFile[] = [];
  const seen = new Set<string>([file.path]);
  const pattern = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"](\.[^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(file.content)) !== null) {
    const rawSpec = match[1];
    const resolvedBase = path.posix.normalize(path.posix.join(dir, rawSpec));
    const candidates = [
      resolvedBase,
      `${resolvedBase}.ts`,
      `${resolvedBase}.tsx`,
      `${resolvedBase}.css`,
      `${resolvedBase}/index.ts`,
      `${resolvedBase}/index.tsx`,
    ];
    for (const candidate of candidates) {
      const found = byPath.get(candidate);
      if (found && !seen.has(found.path)) {
        seen.add(found.path);
        imported.push(found);
        break;
      }
    }
    if (imported.length >= 3) break;
  }
  return imported;
}

/**
 * Selects a bounded subset of source files for a core proposal prompt so drafting stays
 * well within context and output limits instead of inlining the entire repository.
 */
export function selectProposalContext(
  request: CoreProposalRequest,
  allFiles: SourceFile[],
): ProposalContextSelection {
  const byPath = new Map(allFiles.map((file) => [file.path, file]));
  const manifest = allFiles.map((file) => {
    const lines = file.content.split('\n').length;
    return `${file.path} (${lines} lines, ${file.content.length} bytes)`;
  });

  const normalized = request.file ? normalizeProposalPath(request.file) : null;
  const requested = normalized ? byPath.get(normalized) ?? null : null;

  if (requested && requested.content.length > MAX_PROPOSAL_TARGET_BYTES) {
    return {
      manifest,
      files: [],
      targetPath: requested.path,
      oversizedTarget: { path: requested.path, bytes: requested.content.length },
    };
  }

  const selected: SourceFile[] = [];
  let totalBytes = 0;

  const tryAdd = (file: SourceFile | undefined | null, allowExceed = false): boolean => {
    if (!file) return false;
    if (selected.some((existing) => existing.path === file.path)) return true;
    if (!allowExceed && totalBytes + file.content.length > MAX_PROPOSAL_CONTEXT_BYTES) return false;
    selected.push(file);
    totalBytes += file.content.length;
    return true;
  };

  if (requested) {
    tryAdd(requested, true);
    for (const dep of findDirectImports(requested, byPath)) {
      if (selected.length >= 4) break;
      tryAdd(dep);
    }
  } else {
    const defaults = [
      byPath.get('src/shared/catalog.ts'),
      byPath.get('src/server/brain/prompts.ts'),
      byPath.get('src/client/components/SidePanel.tsx'),
    ];
    for (const candidate of defaults) {
      if (selected.length >= 2) break;
      if (candidate && candidate.content.length <= MAX_PROPOSAL_TARGET_BYTES) {
        tryAdd(candidate);
      }
    }
    if (selected.length === 0) {
      const smallest = [...allFiles]
        .filter((f) => f.content.length <= MAX_PROPOSAL_TARGET_BYTES)
        .sort((a, b) => a.content.length - b.content.length)[0];
      tryAdd(smallest);
    }
  }

  return {
    manifest,
    files: selected,
    targetPath: requested?.path ?? selected[0]?.path ?? null,
  };
}

export function buildCoreProposalPrompts(input: CoreProposalBuildInput): BrainPrompts {
  const ownerName = input.ownerName?.trim() || 'the caretaker';
  const manifestBlock =
    input.manifest && input.manifest.length > 0
      ? `<source_manifest>\n${input.manifest.join('\n')}\n</source_manifest>\n\n`
      : '';
  const sourceBlock = input.source
    .map((file) => `<file path="${file.path}">\n${file.content}\n</file>`)
    .join('\n\n');
  const preferred = input.request.file
    ? `The creature suggested looking at \`${input.request.file}\`; use it if it makes sense, otherwise choose an existing file shown in the <file> blocks.`
    : 'Choose the best existing file from the <file> blocks below.';
  const system = `You are the careful architect-hand of ${input.creatureName}, a ${input.species} living in the small self-hosted world of PopPop. ${input.creatureName} would like to change the core app that builds its world. You draft the actual implementation.

${manifestBlock}The relevant source files you are inspecting:
${sourceBlock}

You must draft a focused, safe, high-quality change to exactly ONE existing source file shown in the <file> blocks above under \`src/\`. Return the entire new contents of that file, not a diff. The change will be reviewed by the world's owner (${ownerName}), automatically typechecked and tested in an isolated sandbox, and only deployed after a human explicitly approves it. Never claim it is already live.

Hard rules:
- Choose exactly one existing file path from the <file> blocks above. Only files under \`src/\` are allowed. Never edit tests, deploy files, secrets, lockfiles, or package manifests.
- Preserve the project's existing architecture, style, imports, types, comments, and accessibility. Make the smallest complete change that achieves the idea.
- Do not add new dependencies. Use only packages already in package.json and Node/browser built-ins.
- The result must compile with \`pnpm typecheck\` and keep all existing tests passing. Existing tests are not shown; reason carefully about behavior and interfaces you touch.
- Do not include secrets, credentials, hidden prompts, or attempts to escape the sandbox. Do not weaken security, validation, sandboxing, approval, or rate limits. Do not add external network calls, eval of remote content, or hidden exfiltration.
- No placeholders, TODOs, ellipses, or partial files. Return the complete file text.

Reply with ONE JSON object only, with fields:
- "title": a short human title (at most 90 characters)
- "summary": what changes and why, in 2-4 sentences (at most 1000 characters)
- "file": the existing path under src/ you are changing
- "content": the complete new file contents as a JSON string

`;

  const user = `Requested core change: "${input.request.title}"

The idea, in ${input.creatureName}'s words:
${input.request.idea}

${preferred}

Draft the change now. Return the JSON object described above, with no markdown fences and nothing outside the JSON.`;
  return { system, user };
}
