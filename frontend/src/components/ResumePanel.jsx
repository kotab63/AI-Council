
import { useEffect, useState } from 'react';

export default function ResumePanel({
  conversationId, onResume
}) {
  const [options, setOptions] = useState([]);
  const [selected, setSelected] = useState(0);
  const [budget, setBudget] = useState('5');
  const [daily, setDaily] = useState('10');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setSelected(0);
    setError('');

    fetch(`/api/conversations/${
      encodeURIComponent(conversationId)
    }/resume-options`)
      .then(response => {
        if (!response.ok) {
          throw new Error('Recovery lookup failed');
        }
        return response.json();
      })
      .then(setOptions)
      .catch(error => setError(error.message))
      .finally(() => setLoading(false));
  }, [conversationId]);

  const option = options[selected];

  function resume() {
    if (!option) return;

    if (!window.confirm(
      'Resume this session? Remaining AI requests may incur charges.'
    )) return;

    onResume(option.content, {
      resume: true,
      mode: option.mode,
      reasoning: option.reasoning,
      budget_usd: budget === 'unlimited' ? null : Number(budget),
      daily_budget_usd: daily === 'unlimited' ? null : Number(daily)
    });
  }

  return (
    <div style={{
      padding: '20px',
      margin: '12px',
      border: '1px solid #94a3b8',
      borderRadius: '12px'
    }}>
      <h3>Interrupted Council Session</h3>

      {loading && <p>Checking saved responses...</p>}
      {error && <p>{error}</p>}

      {!loading && !error && !option && (
        <p>No reusable responses found for this session.</p>
      )}

      {option && (
        <>
          <p>Saved model responses: {option.saved_responses}</p>

          <label>
            Original configuration
            <select
              value={selected}
              onChange={e => setSelected(Number(e.target.value))}
            >
              {options.map((item, index) => (
                <option key={index} value={index}>
                  {item.mode.toUpperCase()} / {
                    item.reasoning.toUpperCase()
                  }
                </option>
              ))}
            </select>
          </label>

          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            margin: '16px 0'
          }}>
            <label>
              Session budget
              <select value={budget}
                onChange={e => setBudget(e.target.value)}>
                {[1,3,5,10,15,25].map(n => (
                  <option key={n} value={n}>${n}</option>
                ))}
                <option value="unlimited">Unlimited</option>
              </select>
            </label>

            <label>
              Daily budget
              <select value={daily}
                onChange={e => setDaily(e.target.value)}>
                {[5,10,15,25,50].map(n => (
                  <option key={n} value={n}>${n}</option>
                ))}
                <option value="unlimited">Unlimited</option>
              </select>
            </label>
          </div>

          <button className="send-button" onClick={resume}>
            Retry Failed Model & Resume Council
          </button>

          <p style={{fontSize: '12px'}}>
            Identical completed requests will be reused.
            Remaining requests may incur charges.
          </p>
        </>
      )}
    </div>
  );
}
