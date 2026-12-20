import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';

export const loadAll = async (prefix) => {
  const values = [];
  let cursor;

  do {
    const query = kvs
      .query()
      .where('key', WhereConditions.beginsWith(prefix))
      .limit(100);
    if (cursor) query.cursor(cursor);

    const result = await query.getMany();
    values.push(...result.results.map((r) => r.value));
    cursor = result.nextCursor;
  } while (cursor);

  return values;
};

export const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const daysBetween = (a, b) =>
  Math.round((new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000);

export const todayStr = () => new Date().toISOString().slice(0, 10);

const reportStage = (diagnostics, stage, outcome, details) => {
  if (typeof diagnostics === 'function') {
    diagnostics(stage, outcome, details);
  }
};

export const getSiteUrl = async (diagnostics) => {
  let fallbackRequestStarted = false;
  let fallbackResponseReceived = false;
  let responseParseFailed = false;
  try {
    const stored = await kvs.get('config:siteUrl');
    if (stored) return stored;
    reportStage(diagnostics, 'site_url_fallback_jira_request', 'started');
    fallbackRequestStarted = true;
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`);
    fallbackResponseReceived = true;
    if (!res.ok) {
      reportStage(diagnostics, 'site_url_fallback_jira_request', 'failure', {
        httpStatus: res.status,
        error: {
          name: 'SiteUrlRequestError',
          code: `HTTP_${res.status}`,
        },
      });
      return '';
    }
    reportStage(diagnostics, 'site_url_fallback_jira_request', 'success', {
      httpStatus: res.status,
    });
    if (res.ok) {
      let info;
      try {
        info = await res.json();
      } catch (error) {
        responseParseFailed = true;
        reportStage(diagnostics, 'site_url_fallback_response_parse', 'failure', {
          httpStatus: res.status,
          error,
        });
        throw error;
      }
      const url = String(info.baseUrl || '').replace(/\/$/, '');
      if (url) {
        await kvs.set('config:siteUrl', url);
        return url;
      }
    }
  } catch (e) {
    if (fallbackRequestStarted && !fallbackResponseReceived) {
      reportStage(diagnostics, 'site_url_fallback_jira_request', 'failure', {
        error: e,
      });
    } else if (!fallbackRequestStarted) {
      reportStage(diagnostics, 'site_url_lookup', 'failure', { error: e });
    } else if (!responseParseFailed) {
      reportStage(diagnostics, 'site_url_fallback_processing', 'failure', {
        error: e,
      });
    }
    console.error('Could not read the site URL');
  }
  return '';
};

export const issueLink = (base, key) => (base ? `${base}/browse/${key}` : key);