import { contentHash } from './workflow-state.mjs';

// Export consistency is separate from author approval fingerprints: changing the
// presentation or review record must reject stale exports without revoking approval.
const fields = [
  'title', 'body', 'sectionHeadings', 'bodyFontSize', 'topic', 'eventDate',
  'conflict', 'thesis', 'concepts', 'column', 'mode', 'taiwanMode',
  'minWords', 'maxWords', 'demo', 'sources', 'claims', 'outline', 'duplicate', 'review',
];
const workflowFields = [
  'enabled', 'purpose', 'request', 'days', 'audience', 'briefApproved',
  'topicApproved', 'outlineApproved', 'draftFor', 'finalAccepted', 'quality',
];

/** Browser/server shared signature for the document and its export review state. */
export function exportSignature(document) {
  const output = Object.fromEntries(fields.map(key => [key, document[key]]));
  output.collaboration = document.collaboration == null ? null :
    Object.fromEntries(workflowFields.map(key => [key, document.collaboration[key]]));
  return `export-v1:${contentHash(output)}`;
}
