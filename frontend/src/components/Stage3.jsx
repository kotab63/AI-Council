import ReactMarkdown from 'react-markdown';
import './Stage3.css';

export default function Stage3({ finalResponse }) {
  if (!finalResponse) {
    return null;
  }

  return (
    <div className="stage stage3">
      <h3 className="stage-title">Council recommendation</h3>
      <div className="final-response">
        <div className="chairman-label">
          Chairman: {finalResponse.model.split('/')[1] || finalResponse.model}
          {finalResponse.chairman_reason&&<div className="cw-muted">{finalResponse.chairman_reason}</div>}
        </div>
        <div className="final-text markdown-content">
          <ReactMarkdown>{finalResponse.response}</ReactMarkdown>
        </div>
      </div>
      <details className="cw-debate"><summary>Session details, costs &amp; revisions</summary>
      {finalResponse.planned_calls && (
        <p style={{fontWeight: 600, padding: '8px'}}>
          Mode: {finalResponse.workflow.toUpperCase()}
          {' | Reasoning: '}
          {finalResponse.reasoning.toUpperCase()}
          {' | Planned calls: '}
          {finalResponse.planned_calls}
        </p>
      )}

      {finalResponse.revisions?.length > 0 && (
        <div className="markdown-content" style={{marginBottom: '20px'}}>
          <h3>Deep Debate: Revisions and Rebuttals</h3>
          <p>Each model reconsidered its answer after peer criticism.</p>
          {finalResponse.revisions.map(item => (
            <details key={item.model} style={{padding: '12px'}}>
              <summary style={{cursor: 'pointer', fontWeight: 600}}>
                {item.model.split('/').pop()} — Revised Answer
              </summary>
              <ReactMarkdown>{item.response}</ReactMarkdown>
            </details>
          ))}
        </div>
      )}
      {finalResponse.adaptive_decision && (
        <div style={{
          padding: '14px',
          marginBottom: '16px',
          border: '1px solid #94a3b8',
          borderRadius: '8px'
        }}>
          <h3>Adaptive Decision</h3>
          <p>{finalResponse.adaptive_decision.reason}</p>
          <p>
            Planned calls: {finalResponse.planned_calls}
            {' / Limit: '}
            {finalResponse.call_limit}
          </p>
        </div>
      )}

      {finalResponse.second_round && (
        <div className="markdown-content"
             style={{marginBottom: '20px'}}>
          <h3>Second Debate: Peer Criticism</h3>
          <p>
            {Object.entries(finalResponse.second_round.labels)
              .map(([label, model]) =>
                `${label}: ${model.split('/').pop()}`
              ).join(' | ')}
          </p>

          {finalResponse.second_round.reviews.map(item => (
            <details key={item.model} style={{padding: '12px'}}>
              <summary style={{cursor: 'pointer', fontWeight: 600}}>
                {item.model.split('/').pop()} — Second Review
              </summary>
              <ReactMarkdown>{item.ranking}</ReactMarkdown>
            </details>
          ))}

          <h3>Final Revisions and Rebuttals</h3>

          {finalResponse.second_round.revisions.map(item => (
            <details key={item.model} style={{padding: '12px'}}>
              <summary style={{cursor: 'pointer', fontWeight: 600}}>
                {item.model.split('/').pop()} — Final Revision
              </summary>
              <ReactMarkdown>{item.response}</ReactMarkdown>
            </details>
          ))}
        </div>
      )}

      {finalResponse.budget && (
        <div style={{
          padding: '14px',
          border: '1px solid #94a3b8',
          borderRadius: '8px',
          marginBottom: '16px'
        }}>
          <h3>Session Cost</h3>
          <p>
            Reported charges: $
            {finalResponse.budget.reported_usd.toFixed(4)}
          </p>
          <p>
            Unconfirmed reserved amount: $
            {finalResponse.budget.held_usd.toFixed(4)}
          </p>
          <p>
            Session budget: {
              finalResponse.budget.session_limit === null
                ? 'Unlimited'
                : '$' + finalResponse.budget.session_limit
            }
          </p>
        </div>
      )}

      </details>
    </div>
  );
}
