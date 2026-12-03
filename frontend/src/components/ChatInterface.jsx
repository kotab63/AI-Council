import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import Stage1 from './Stage1';
import Stage2 from './Stage2';
import Stage3 from './Stage3';
import './ChatInterface.css';

export default function ChatInterface({
  conversation,
  onSendMessage,
  isLoading,
}) {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState('standard');
  const [reasoning, setReasoning] = useState('high');
  const [budget, setBudget] = useState('5');
  const [dailyBudget, setDailyBudget] = useState('10');
  const callCount = {
    quick: 5,
    standard: 9,
    deep: 13,
    maximum: 21,
    adaptive: '13–21'
  };
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [conversation]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (input.trim() && !isLoading) {
      onSendMessage(input, {
      mode,
      reasoning,
      budget_usd: budget === 'unlimited' ? null : Number(budget),
      daily_budget_usd: dailyBudget === 'unlimited'
        ? null : Number(dailyBudget)
    });
      setInput('');
    }
  };

  const handleKeyDown = (e) => {
    // Submit on Enter (without Shift)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  if (!conversation) {
    return (
      <div className="chat-interface">
        <div className="empty-state">
          <h2>Welcome to LLM Council</h2>
          <p>Create a new conversation to get started</p>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-interface">
      <div className="messages-container">
        {conversation.messages.length === 0 ? (
          <div className="empty-state">
            <h2>Start a conversation</h2>
            <p>Ask a question to consult the LLM Council</p>
          </div>
        ) : (
          conversation.messages.map((msg, index) => (
            <div key={index} className="message-group">
              {msg.role === 'user' ? (
                <div className="user-message">
                  <div className="message-label">You</div>
                  <div className="message-content">
                    <div className="markdown-content">
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="assistant-message">
                  <div className="message-label">LLM Council</div>

                  {/* Stage 1 */}
                  {msg.loading?.stage1 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 1: Collecting individual responses...</span>
                    </div>
                  )}
                  {msg.stage1 && <Stage1 responses={msg.stage1} />}

                  {/* Stage 2 */}
                  {msg.loading?.stage2 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 2: Peer rankings...</span>
                    </div>
                  )}
                  {msg.stage2 && (
                    <Stage2
                      rankings={msg.stage2}
                      labelToModel={msg.metadata?.label_to_model}
                      aggregateRankings={msg.metadata?.aggregate_rankings}
                    />
                  )}

                  {/* Stage 3 */}
                  {msg.loading?.stage3 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 3: Deep debate, revisions and final synthesis...</span>
                    </div>
                  )}
                  {msg.stage3 && <Stage3 finalResponse={msg.stage3} />}
                </div>
              )}
            </div>
          ))
        )}

        {isLoading && (
          <div className="loading-indicator">
            <div className="spinner"></div>
            <span>Consulting the council...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {conversation.messages.length === 0 && (
        <form className="input-form" style={{flexWrap: "wrap"}} onSubmit={handleSubmit}>
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'center',
            width: '100%',
            flexBasis: '100%',
            padding: '12px'
          }}>
            <label>
              Collaboration
              <select
                value={mode}
                disabled={isLoading}
                onChange={e => setMode(e.target.value)}
                style={{marginLeft: '8px', padding: '8px'}}
              >
                <option value="quick">Quick - 5 calls</option>
                <option value="standard">Standard - 9 calls</option>
                <option value="deep">Deep - 13 calls</option>
                <option value="maximum">Maximum - 21 calls</option>
                <option value="adaptive">Adaptive - 13–21 calls</option>
              </select>
            </label>
            <label>
              Reasoning
              <select
                value={reasoning}
                disabled={isLoading}
                onChange={e => setReasoning(e.target.value)}
                style={{marginLeft: '8px', padding: '8px'}}
              >
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="maximum">Maximum</option>
              </select>
            </label>
            <label>
              Session budget
              <select
                value={budget}
                disabled={isLoading}
                onChange={e => setBudget(e.target.value)}
                style={{marginLeft: '8px', padding: '8px'}}
              >
                {[1, 3, 5, 10, 15, 25].map(n => (
                  <option key={n} value={n}>${n}</option>
                ))}
                <option value="unlimited">Unlimited</option>
              </select>
            </label>
            <label>
              Daily budget
              <select
                value={dailyBudget}
                disabled={isLoading}
                onChange={e => setDailyBudget(e.target.value)}
                style={{marginLeft: '8px', padding: '8px'}}
              >
                {[5, 10, 15, 25, 50].map(n => (
                  <option key={n} value={n}>${n}</option>
                ))}
                <option value="unlimited">Unlimited</option>
              </select>
            </label>
            <strong>{callCount[mode]} planned AI calls</strong>
            <small style={{width: '100%'}}>
              Budget checks use conservative estimates.
              Actual provider charges may differ.
            </small>
          </div>
          <textarea
            className="message-input"
            placeholder="Ask your question... (Shift+Enter for new line, Enter to send)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            rows={3}
          />
          <button
            type="submit"
            className="send-button"
            disabled={!input.trim() || isLoading}
          >
            Send
          </button>
        </form>
      )}
    </div>
  );
}
