/**
 * API client for the LLM Council backend.
 */

const API_BASE = '';

export const api = {
  async deleteConversation(conversationId) {
    const response = await fetch(`${API_BASE}/api/conversations/${encodeURIComponent(conversationId)}`, {method:'DELETE'});
    if (!response.ok) {
      const data = await response.json().catch(()=>({}));
      throw new Error(typeof data.detail==='string'?data.detail:`Unable to delete chat (HTTP ${response.status})`);
    }
    return response.json();
  },
  /**
   * List all conversations.
   */
  async listConversations() {
    const response = await fetch(`${API_BASE}/api/conversations`);
    if (!response.ok) {
      throw new Error('Failed to list conversations');
    }
    return response.json();
  },

  /**
   * Create a new conversation.
   */
  async createConversation() {
    const response = await fetch(`${API_BASE}/api/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      throw new Error('Failed to create conversation');
    }
    return response.json();
  },

  /**
   * Get a specific conversation.
   */
  async getConversation(conversationId) {
    const response = await fetch(
      `${API_BASE}/api/conversations/${conversationId}`
    );
    if (!response.ok) {
      throw new Error('Failed to get conversation');
    }
    return response.json();
  },

  /**
   * Send a message in a conversation.
   */
  async sendMessage(conversationId, content) {
    const response = await fetch(
      `${API_BASE}/api/conversations/${conversationId}/message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content }),
      }
    );
    if (!response.ok) {
      throw new Error('Failed to send message');
    }
    return response.json();
  },

  /**
   * Send a message and receive streaming updates.
   * @param {string} conversationId - The conversation ID
   * @param {string} content - The message content
   * @param {function} onEvent - Callback function for each event: (eventType, data) => void
   * @returns {Promise<void>}
   */
  async sendMessageStream(conversationId, content, options, onEvent) {
    if (options?.resume && (!options.members || !options.chairman)) {
      const recovery = await fetch(`${API_BASE}/api/conversations/${conversationId}/resume-options`, {cache:'no-store'});
      if (!recovery.ok) throw new Error('Could not verify recovery settings.');
      const matches = (await recovery.json()).filter(x=>x.mode===options.mode && x.reasoning===options.reasoning && x.content===content);
      if (matches.length!==1) throw new Error('Recovery settings are ambiguous or missing. No paid request started.');
      options = {...options, members:matches[0].members, chairman:matches[0].chairman};
    }
    const response = await fetch(
      `${API_BASE}/api/conversations/${conversationId}/jobs`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({content, ...options}),
      }
    );

    if (!response.ok) {
      const detail = await response.json().catch(()=>({}));
      throw new Error(typeof detail.detail==='string'?detail.detail:`Unable to start council: ${response.status}`);
    }

    const {job_id} = await response.json();
    let offset = 0;
    let failures = 0;

    while (true) {
      let status;
      try {
        const result = await fetch(
          `${API_BASE}/api/council-jobs/${job_id}?after=${offset}`,
          {cache: 'no-store'}
        );
        if (!result.ok) {
          throw new Error(`Status check failed: ${result.status}`);
        }
        status = await result.json();
        failures = 0;
      } catch (error) {
        failures++;
        if (failures >= 5) throw error;
        await new Promise(resolve => setTimeout(resolve, 2000));
        continue;
      }

      for (const event of status.events) {
        offset++;
        if (event.type === 'error') {
          throw new Error(event.message);
        }
        onEvent(event.type, event);
      }

      if (status.done) return;
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  },

};
