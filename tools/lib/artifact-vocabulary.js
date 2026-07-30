/**
 * Parse artifact round / checker vocabulary from kernel action + template owners.
 * Checkers must not invent domain enums independently of those Markdown contracts.
 */

/**
 * @param {string} text
 * @returns {{ ok: true, prefix: string } | { ok: false, code: string, message: string }}
 */
export function parseRoundPrefixFromTemplate(text) {
  const m = String(text ?? '').match(/^## Round ([A-Za-z]+)\{N\}/m);
  if (!m) {
    return {
      ok: false,
      code: 'artifact.round_prefix.missing',
      message: "template has no '## Round {prefix}{N}' heading to own the round id shape",
    };
  }
  return { ok: true, prefix: m[1] };
}

/**
 * @param {string} prefix
 * @returns {RegExp}
 */
export function roundHeadingRegex(prefix) {
  const esc = String(prefix).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^## Round ${esc}(\\d+|\\{N\\})`);
}

/**
 * @param {string} raw
 * @returns {string[]}
 */
export function splitPipeVocabulary(raw) {
  return String(raw)
    .split('|')
    .map((s) => s.trim().replace(/\s*→\s*<[^>]+>/g, '').trim())
    .filter(Boolean);
}

/**
 * Parse develop checker closed sets from core:develop.action prose.
 * @param {string} actionMd
 * @returns {{ ok: true, vocabulary: object } | { ok: false, code: string, message: string, missing?: string[] }}
 */
export function parseDevelopCheckerVocabulary(actionMd) {
  const text = String(actionMd ?? '');
  const missing = [];

  const outcomesM = text.match(/\(`(done\s*\|\s*blocked\s*\|\s*deferred\s*\|\s*not this round)`\)/);
  if (!outcomesM) missing.push('task_outcomes');

  const severityM = text.match(/`Severity`\s*\(`([^`]+)`/);
  if (!severityM) missing.push('severity');

  const typeBlock = text.match(/`Type`\s*\(([\s\S]*?)\),\s*`What`/);
  const types = typeBlock
    ? [...typeBlock[1].matchAll(/`([a-z0-9-]+)`\s*—/g)].map((m) => m[1])
    : [];
  if (types.length === 0) missing.push('type');

  const statusM = text.match(/`Status`\s*\(`([^`]+)`/);
  if (!statusM) missing.push('status');

  const dispositionM = text.match(/closed vocabulary:\s*`([^`]+)`/i);
  if (!dispositionM) missing.push('disposition');

  const resultOk = /Value `ran`[\s\S]{0,120}?`not-run`/.test(text);
  if (!resultOk) missing.push('evidence_result');

  if (missing.length) {
    return {
      ok: false,
      code: 'artifact.vocabulary.missing',
      message: `develop.action missing closed vocabulary declarations: ${missing.join(', ')}`,
      missing,
    };
  }

  return {
    ok: true,
    vocabulary: {
      taskOutcomes: new Set(splitPipeVocabulary(outcomesM[1])),
      severity: new Set(splitPipeVocabulary(severityM[1])),
      type: new Set(types),
      status: new Set(splitPipeVocabulary(statusM[1])),
      dispositionPrefixes: splitPipeVocabulary(dispositionM[1]),
      evidenceResults: new Set(['ran', 'not-run']),
    },
  };
}

/**
 * Parse review finding severity/type closed sets from code-review.template.md.
 * Prefers a ` ```text findings-vocabulary ` fence; falls back to ### Findings
 * `- severity: {…}` / `- type: {…}` placeholders.
 * @param {string} templateMd
 * @returns {{ ok: true, vocabulary: { severity: Set<string>, type: Set<string>, blockingSeverity: string } } | { ok: false, code: string, message: string, missing?: string[] }}
 */
export function parseReviewFindingVocabulary(templateMd) {
  const text = String(templateMd ?? '');
  const start = text.indexOf('### Findings');
  if (start < 0) {
    return {
      ok: false,
      code: 'artifact.vocabulary.missing',
      message: 'code-review.template.md missing ### Findings section',
      missing: ['findings'],
    };
  }
  const after = text.slice(start + '### Findings'.length);
  const nextH3 = after.search(/\n### /);
  const block = nextH3 < 0 ? after : after.slice(0, nextH3);

  const fence = block.match(/```text\s+findings-vocabulary\s*\n([\s\S]*?)\n```/);
  let severityRaw;
  let typeRaw;
  let blockingRaw;
  if (fence) {
    for (const line of fence[1].split('\n')) {
      const sev = line.match(/^severity:\s*(.+)$/i);
      if (sev) severityRaw = sev[1].trim();
      const typ = line.match(/^type:\s*(.+)$/i);
      if (typ) typeRaw = typ[1].trim();
      const blockSev = line.match(/^blocking-severity:\s*(.+)$/i);
      if (blockSev) blockingRaw = blockSev[1].trim();
    }
  } else {
    const severityM = block.match(/^- severity:\s*\{([^}]+)\}/m);
    const typeM = block.match(/^- type:\s*\{([^}]+)\}/m);
    severityRaw = severityM?.[1];
    typeRaw = typeM?.[1];
  }

  const missing = [];
  if (!severityRaw) missing.push('severity');
  if (!typeRaw) missing.push('type');
  if (missing.length) {
    return {
      ok: false,
      code: 'artifact.vocabulary.missing',
      message: `code-review.template.md ### Findings missing closed vocabulary: ${missing.join(', ')}`,
      missing,
    };
  }

  const severity = new Set(splitPipeVocabulary(severityRaw));
  const type = new Set(splitPipeVocabulary(typeRaw));
  if (severity.size === 0) missing.push('severity');
  if (type.size === 0) missing.push('type');
  if (missing.length) {
    return {
      ok: false,
      code: 'artifact.vocabulary.empty',
      message: `code-review.template.md ### Findings vocabulary empty: ${missing.join(', ')}`,
      missing,
    };
  }

  const blockingSeverity = (blockingRaw ?? [...severity][0] ?? '').trim();
  if (!blockingSeverity || !severity.has(blockingSeverity)) {
    return {
      ok: false,
      code: 'artifact.vocabulary.blocking_severity',
      message: blockingRaw
        ? `blocking-severity '${blockingRaw}' is not in the severity set`
        : 'findings vocabulary has no blocking-severity and severity set is empty',
    };
  }

  return { ok: true, vocabulary: { severity, type, blockingSeverity } };
}

/**
 * @param {string} templateMd
 * @returns {{ ok: true, prefix: string, re: RegExp } | { ok: false, code: string, message: string }}
 */
export function loadRoundHeadingContract(templateMd) {
  const parsed = parseRoundPrefixFromTemplate(templateMd);
  if (!parsed.ok) return parsed;
  return { ok: true, prefix: parsed.prefix, re: roundHeadingRegex(parsed.prefix) };
}
