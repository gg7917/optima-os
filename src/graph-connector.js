import { kvs } from '@forge/kvs';

const CONNECTION_KEY = 'twg:connection';

// Called when an admin enters the connection details.
// Optima OS needs no external system, so any label is valid.
export const validateConnection = async () => {
  return { success: true };
};

// Called when an admin connects, updates or removes the connection.
// We remember the connection ID so the dashboard can sync decisions to it.
export const onConnectionChange = async (request) => {
  try {
    const action = request && request.action;

    if (action === 'DELETED') {
      try {
        await kvs.delete(CONNECTION_KEY);
      } catch (e) {
        // nothing stored, nothing to remove
      }
    } else {
      await kvs.set(CONNECTION_KEY, {
        connectionId: request.connectionId,
        name: request.name,
        connectedAt: new Date().toISOString(),
      });
    }

    return { success: true, message: `Connection ${action} handled successfully` };
  } catch (error) {
    console.error('Error handling connection change.');
    return { success: false, message: 'Connection change failed.' };
  }
};