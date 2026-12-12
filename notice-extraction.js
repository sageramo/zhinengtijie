// Adapt the extraction API to a single result. Rendering and writes belong to the caller.
import { cleanImportedTitle, friendlyWarning, mergeExtractions, splitSpoken } from './ink-input.js';

export async function extractNotice({ text, mode, base, referenceDate, capabilities, request, modelRequest, current, progress }) {
  const parts = mode === 'rules' && !capabilities.includes('multi_clause_personal_v1') ? splitSpoken(text) : [text];
  const send = mode === 'model' ? modelRequest : request;
  const pieces = [];
  for (const part of parts) {
    if (parts.length > 1) progress(pieces.length + 1, parts.length);
    const result = await send('/api/v3/extract', { text: part, reference_date: referenceDate, mode },
      base, mode === 'model' ? 100000 : 30000);
    if (!current()) return null;
    pieces.push({ part, result });
  }
  const data = pieces.length > 1 ? mergeExtractions(text, pieces) : pieces[0].result;
  const clean = item => ({ ...item, title: cleanImportedTitle(item.title) });
  return {
    ...data,
    tasks: data.tasks.map(clean),
    events: data.events.map(clean),
    pending_confirmations: pieces.flatMap(({result}) => result.pending_confirmations || []),
    unrecognized: Array.isArray(data.unrecognized) ? data.unrecognized.filter(value => typeof value === 'string') : [],
    warnings: (data.warnings || []).map(friendlyWarning).filter(Boolean),
  };
}
