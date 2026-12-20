
import { kvs } from '@forge/kvs';

export const getRevisionId = (draft) =>
  draft.revisionId ||
  `legacy-${draft.id}-${draft.createdAt || 'unknown'}`;

export const archiveResolvedDraft = async (draft) => {
  if (!draft || !['approved', 'rejected'].includes(draft.status)) {
    throw new Error('Only resolved revisions can be archived.');
  }

  const revisionId = getRevisionId(draft);
  const key = `approval-history:${revisionId}`;

  const record = {
    ...draft,
    revisionId,
    decisionId: draft.id,
    archivedAt: new Date().toISOString(),
  };

  const existing = await kvs.get(key);

  if (existing) {
    if (
      existing.status !== record.status ||
      existing.decisionId !== record.decisionId
    ) {
      throw new Error('Approval history conflict detected.');
    }

    return existing;
  }

  await kvs.set(key, record, {
    keyPolicy: 'FAIL_IF_EXISTS',
  });

  return record;
};
