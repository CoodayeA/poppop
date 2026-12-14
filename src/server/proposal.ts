import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { BrainPrompts, CoreProposalBuildInput } from './brain/types';

const TEXT_SOURCE_EXTENSIONS = /\.(ts|tsx|css|html|json)$/;
const MAX_CONTEXT_FILE_BYTES = 120_000;

export interface SourceFile {
  path: string;
  content: string;
}

/** Reads the current source tree for a proposal's context and target validation. */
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

export function buildCoreProposalPrompts(input: CoreProposalBuildInput): BrainPrompts {
  const sourceBlock = input.source
    .map((file) => `<file path="${file.path}">\n${file.content}\n</file>`)
    .join('\n\n');
  const preferred = input.request.file ? `The creature suggested looking at \`${input.request.file}\`; use it if it makes sense, otherwise choose the best existing file under src/.` : 'Choose the best existing file under src/.';
  const system = `You are the careful architect-hand of ${input.creatureName}, a ${input.species} living in the small self-hosted world of PopPop. ${input.creatureName} would like to change the core app that builds its world. You draft the actual implementation.

The running code you are looking at:
${sourceBlock}

You must draft a focused, safe, high-quality change to exactly ONE existing source file under \`src/\`. Return the entire new contents of that file, not a diff. The change will be reviewed by the world's owner (Cody), automatically typechecked and tested in an isolated sandbox, and only deployed after a human explicitly approves it. Never claim it is already live.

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
