export const createDecisionGraphRemover = ({ getConnection, deleteObjects }) =>
  async (decisionId) => {
    try {
      const connection = await getConnection();
      if (!connection || !connection.connectionId) {
        return { success: true, connected: false, message: '' };
      }

      const result = await deleteObjects({
        connectionId: connection.connectionId,
        objectType: 'atlassian:document',
        externalIds: [decisionId],
      });
      if (!result || result.success === false) {
        return {
          success: false,
          connected: true,
          message: 'Teamwork Graph did not remove the deleted decision.',
        };
      }
      return {
        success: true,
        connected: true,
        message: 'Removed the deleted decision from Teamwork Graph.',
      };
    } catch {
      return {
        success: false,
        connected: true,
        message: 'The decision was deleted locally, but Teamwork Graph cleanup failed.',
      };
    }
  };
