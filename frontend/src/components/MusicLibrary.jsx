
import { useState, useEffect } from 'react';

const projects = [
  'KINGDOM', 'KINGDOM DELUXE', 'UNASSIGNED'
];

const statuses = [
  'Idea', 'Writing', 'Lyrics complete',
  'Ready to record', 'Recorded',
  'Mixed', 'Mastered', 'Undecided', 'Reference'
];

const blank = project => ({
  id: null,
  title: '',
  project,
  status: 'Writing',
  content: ''
});

const LIMIT = 48000;

export default function MusicLibrary({ onContextChange, active = true }) {
  const [documents, setDocuments] = useState([]);
  const [project, setProject] = useState('KINGDOM');
  const [selected, setSelected] = useState([]);
  const [draft, setDraft] = useState(blank('KINGDOM'));
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const response = await fetch('/api/music-library');
    if (!response.ok) throw new Error('Library unavailable');
    setDocuments(await response.json());
  }

  useEffect(() => {
    if (active) refresh().catch(error => setNotice(error.message));
  }, [active]);

  function formatContext(items) {
    return items.map(item =>
      `TITLE: ${item.title}\n` +
      `PROJECT: ${item.project}\n` +
      `STATUS: ${item.status}\n` +
      item.content
    ).join('\n\n---\n\n');
  }

  const attached = documents.filter(item =>
    selected.includes(item.id)
  );

  const context = formatContext(attached);

  useEffect(() => {
    onContextChange(context);
  }, [context, onContextChange]);

  function toggle(item) {
    if (!selected.includes(item.id)
        && !item.content?.trim()) {
      setNotice(
        'Cannot attach ' + item.title +
        ': document content is empty. Open and edit it first.'
      );
      return;
    }
    if (selected.includes(item.id)) {
      setSelected(old => old.filter(id => id !== item.id));
      return;
    }

    const next = [...attached, item];

    if (formatContext(next).length > LIMIT) {
      setNotice(
        'Selection exceeds 48,000 characters. ' +
        'Select fewer documents.'
      );
      return;
    }

    setNotice('');
    setSelected(old => [...old, item.id]);
  }

  async function save(item) {
    if (!item.content?.trim()) {
      throw new Error(
        'Cannot save ' + item.title +
        ': paste the document content first.'
      );
    }
    const response = await fetch('/api/music-library', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(item)
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));

      const detail = Array.isArray(data.detail)
        ? data.detail.map(error =>
            (error.loc || []).join('.') + ': ' + error.msg
          ).join('; ')
        : typeof data.detail === 'string'
          ? data.detail
          : 'No additional error details';

      throw new Error(
        'Could not save ' + item.title +
        ' | HTTP ' + response.status +
        ' | ' + detail
      );
    }

    return response.json();
  }

  async function saveDraft() {
    if (!draft.title.trim()) {
      setNotice('Enter a song or document title.');
      return;
    }

    setBusy(true);

    try {
      await save(draft);
      await refresh();
      setSelected([]);
      setEditing(false);
      setNotice('Document saved privately.');
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function importFiles(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';

    setBusy(true);

    let count = 0;

    try {
      for (const file of files) {
        if (!/\.(txt|md)$/i.test(file.name)) {
          throw new Error(
            'Only TXT and Markdown files are supported.'
          );
        }

        const content = await file.text();

        if (content.length > 60000) {
          throw new Error(file.name + ' exceeds the file limit.');
        }

        await save({
          title: file.name.replace(/\.(txt|md)$/i, ''),
          project,
          status: 'Undecided',
          content
        });

        count++;
      }

      setNotice(`${count} document(s) imported.`);
    } catch (error) {
      setNotice(
        `${count} imported before stopping. ${error.message}`
      );
    } finally {
      await refresh().catch(() => {});
      setBusy(false);
    }
  }

  function edit(item) {
    setDraft({...item});
    setEditing(true);
  }

  return (
    <section className="cw-library" style={{
      width: '100%',
      flexBasis: '100%',
      border: '1px solid #94a3b8',
      borderRadius: '10px',
      padding: '14px',
      boxSizing: 'border-box'
    }}>
      <div style={{
        cursor: 'pointer',
        fontWeight: 600
      }}>
        Music Library — {selected.length} attached
      </div>

      <div style={{paddingTop: '12px'}}>
        <label>
          Collection:
          <select value={project}
            onChange={e => setProject(e.target.value)}>
            {projects.map(name => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>

        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '10px',
          margin: '12px 0'
        }}>
          <button type="button" disabled={busy}
            onClick={() => {
              setDraft(blank(project));
              setEditing(true);
            }}>
            + New Song / Document
          </button>

          <label>
            Import TXT / MD:
            <input type="file" multiple
              accept=".txt,.md"
              disabled={busy}
              onChange={importFiles}/>
          </label>

          <button type="button"
            onClick={() => setSelected([])}>
            Clear attachments
          </button>
        </div>

        <p style={{fontSize: '12px'}}>
          {selected.length} selected |
          {' '}{context.length.toLocaleString()} characters
          attached to your next question.
        </p>

        <div style={{maxHeight: '240px', overflowY: 'auto'}}>
          {documents.filter(item =>
            item.project === project
          ).map(item => (
            <div key={item.id} style={{
              display: 'flex',
              gap: '10px',
              padding: '8px',
              alignItems: 'center',
              borderBottom: '1px solid #94a3b840'
            }}>
              <input type="checkbox"
                checked={selected.includes(item.id)}
                onChange={() => toggle(item)}/>

              <span style={{flex: 1}}>
                <strong>{item.title}</strong>
                {' — '}{item.status}
              </span>

              <button type="button"
                onClick={() => edit(item)}>
                Open / Edit
              </button>
            </div>
          ))}
        </div>

        {editing && (
          <div style={{
            display: 'grid',
            gap: '8px',
            marginTop: '14px'
          }}>
            <input
              value={draft.title}
              placeholder="Song or document title"
              onKeyDown={e => {
                if (e.key === 'Enter') e.preventDefault();
              }}
              onChange={e => setDraft({
                ...draft, title: e.target.value
              })}/>

            <select value={draft.project}
              onChange={e => setDraft({
                ...draft, project: e.target.value
              })}>
              {projects.map(name => (
                <option key={name}>{name}</option>
              ))}
            </select>

            <select value={draft.status}
              onChange={e => setDraft({
                ...draft, status: e.target.value
              })}>
              {statuses.map(name => (
                <option key={name}>{name}</option>
              ))}
            </select>

            <textarea rows={12}
              maxLength={60000}
              placeholder="Paste lyrics, locked bars, notes or tracklist..."
              value={draft.content}
              onChange={e => setDraft({
                ...draft, content: e.target.value
              })}/>

            <button type="button" disabled={busy}
              onClick={saveDraft}>
              Save Document
            </button>

            <button type="button"
              onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        )}

        {notice && <p>{notice}</p>}

        <p style={{fontSize: '12px'}}>
          Saving and importing are local and free.
          Selected documents are sent to the Council's
          AI providers when you submit a question.
        </p>
      </div>
    </section>
  );
}
