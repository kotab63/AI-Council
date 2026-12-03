import ReactMarkdown from 'react-markdown';
import './Stage3.css';

export default function Stage3({ finalResponse }) {
  if (!finalResponse) {
    return null;
  }

  return (
    <div className="stage stage3">
      <h3 className="stage-title">Stage 3: Final Council Answer</h3>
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
      <div className="final-response">
        <div className="chairman-label">
          Chairman: {finalResponse.model.split('/')[1] || finalResponse.model}
        </div>
        <div className="final-text markdown-content">
          <ReactMarkdown>{finalResponse.response}</ReactMarkdown>
        </div>
      </div>
    </div>
  );
}
