
import { kvs } from '@forge/kvs';
import { graph } from '@forge/teamwork-graph';
import { loadAll, getSiteUrl } from './util';
import { createDecisionGraphRemover } from './graph-sync-helpers';
import { createDecisionLock } from './decision-lock';

const withDecisionLock = createDecisionLock({
  setLock: (key, value, options) =>
    kvs.set(key, value, options),
  getLock: (key) => kvs.get(key),
  deleteLock: (key) => kvs.delete(key),
});

export const removeDecisionFromGraph =
  createDecisionGraphRemover({
    getConnection: () => kvs.get('twg:connection'),
    deleteObjects: (request) =>
      graph.deleteObjectsByExternalId(request),
  });

const isApprovedForPublishing = (decision) =>
  decision &&
  decision.graphPublishingApproved === true &&
  Boolean(decision.graphPublishingApprovedBy) &&
  Boolean(decision.graphPublishingApprovedAt) &&
  decision.graphPublishingApprovedTitle ===
    decision.title &&
  decision.graphPublishingApprovedIssueKey ===
    decision.issueKey;

export const syncDecisions = async () => {
  try {
    const conn = await kvs.get('twg:connection');

    if (!conn || !conn.connectionId) {
      return {
        synced: 0,
        connected: false,
        success: false,
        message:
          'The Teamwork Graph connector is not connected yet.',
      };
    }

    const decisions = await loadAll('decision:');
    const base = await getSiteUrl();

    if (!base || new URL(base).protocol !== 'https:') {
      throw new Error('Invalid Jira site URL.');
    }

    let synced = 0;
    let removed = 0;
    let failed = 0;

    for (const snapshot of decisions) {
      try {
        await withDecisionLock(snapshot.id, async () => {
          const currentConnection =
            await kvs.get('twg:connection');

          if (
            !currentConnection ||
            currentConnection.connectionId !==
              conn.connectionId
          ) {
            throw new Error('Graph connection changed.');
          }

          // Re-read the decision while holding its lock.
          // Never publish using the original list snapshot.
          const decision = await kvs.get(
            `decision:${snapshot.id}`
          );

          if (!isApprovedForPublishing(decision)) {
            const cleanup =
              await removeDecisionFromGraph(snapshot.id);

            if (
              cleanup.success !== true ||
              cleanup.connected !== true
            ) {
              failed += 1;
            } else {
              removed += 1;
            }

            return;
          }

          const now = new Date().toISOString();

          const object = {
            schemaVersion: '1.0',
            id: decision.id,
            updateSequenceNumber: Date.now(),
            displayName: decision.title,
            url: `${base}/browse/${decision.issueKey}`,
            createdAt: decision.createdAt || now,
            lastUpdatedAt: now,

            permissions: [
              {
                accessControls: [
                  {
                    principals: [
                      { type: 'ATLASSIAN_WORKSPACE' },
                    ],
                  },
                ],
              },
            ],

            associations: {
              set: [
                {
                  associationType: 'issueIdOrKeys',
                  values: [decision.issueKey],
                },
              ],
              lastUpdatedAt: now,
            },

            'atlassian:document': {
              type: {
                category: 'DOCUMENT',
                mimeType: 'text/plain',
              },
              content: {
                mimeType: 'text/plain',
                text: `Decision: ${decision.title}.`,
              },
            },
          };

          const response = await graph.setObjects({
            connectionId: conn.connectionId,
            objects: [object],
          });

          const rejected =
            response?.results?.rejected || [];

          if (
            !response ||
            response.success === false ||
            rejected.length > 0
          ) {
            failed += 1;
            return;
          }

          synced += 1;
        });
      } catch {
        failed += 1;
      }
    }

    return {
      synced,
      removed,
      failed,
      connected: true,
      success: failed === 0,
      message:
        `Synced ${synced} approved decision(s). ` +
        `Completed ${removed} private decision cleanup request(s).` +
        (failed
          ? ` ${failed} operation(s) require a retry.`
          : ''),
    };
  } catch {
    console.error(
      '[Optima] Teamwork Graph synchronisation failed.'
    );

    return {
      synced: 0,
      connected: false,
      success: false,
      message:
        'Teamwork Graph synchronisation could not be completed.',
    };
  }
};
