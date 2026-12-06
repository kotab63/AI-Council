import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import Stage1 from './Stage1';
import Stage2 from './Stage2';
import Stage3 from './Stage3';
import ResumePanel from './ResumePanel';
import MusicLibrary from './MusicLibrary';
import {
  WORKFLOWS,
  applyWorkflow
} from '../artistWorkflows.mjs';
import './ChatInterface.css';

export default function ChatInterface({
  conversation,
  onSendMessage,
  isLoading, workspace, toolsOpen, onToolsChange, onWorkspaceChange, onNewConversation,
}) {
  const [input, setInput] = useState('');
  const [libraryContext, setLibraryContext] = useState('');
  const [workflow, setWorkflow] = useState('general');
  const tools = toolsOpen;
  const setTools = onToolsChange;
  const libraryOpen = workspace === 'library';
  const messages = conversation?.messages || [];
  const chooseWorkflow = id => {setWorkflow(id); if (typeof window !== 'undefined' && window.innerWidth < 1180) setTools(false);};
  const [artistBrief, setArtistBrief] = useState('');
  const [useArtistBrief, setUseArtistBrief] = useState(false);

  useEffect(() => {
    fetch('/api/artist-brief')
      .then(response => {
        if (!response.ok) throw new Error('Brief unavailable');
        return response.json();
      })
      .then(data => setArtistBrief(data.content || ''))
      .catch(() => setArtistBrief(''));
  }, []);
  const [members, setMembers] = useState('all');
  const [chairman, setChairman] = useState('auto');
  const [cap, setCap] = useState(null);
  const [capError, setCapError] = useState('');
  async function refreshEligibility() {
    setCapError('');
    try { const r=await fetch('/api/studio/capabilities',{cache:'no-store'}); if(!r.ok) throw new Error('Privacy catalog unavailable'); setCap(await r.json()); }
    catch(e){setCap(null);setCapError(e.message);}
  }
  useEffect(()=>{refreshEligibility();},[]);
  const activeModels = (cap?.models||[]).filter(m=>members==='all'||!m.id.startsWith('anthropic/'));
  const blocked = !cap || activeModels.length!==(members==='all'?4:3) || activeModels.some(m=>!m.zdr) || (chairman!=='auto'&&!activeModels.some(m=>m.id===chairman));
  const changeMembers = value => {setMembers(value);if(value==='without_claude'&&chairman.startsWith('anthropic/'))setChairman('auto');};
  const n=members==='all'?4:3;
  const [mode, setMode] = useState('standard');
  const [reasoning, setReasoning] = useState('high');
  const [budget, setBudget] = useState('5');
  const [dailyBudget, setDailyBudget] = useState('10');
  const callCount = {
    quick: n+1,
    standard: 2*n+1,
    deep: 3*n+1,
    maximum: 5*n+1,
    adaptive: `${3*n+1}–${5*n+1}`
  };
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [conversation]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (conversation && input.trim() && !isLoading && !blocked) {
      const rawContent = useArtistBrief && artistBrief
        ? `ARTIST PROJECT BRIEF:\n${artistBrief}\n\nCURRENT REQUEST:\n${input}`
        : input;

      const content = applyWorkflow(workflow, rawContent);

      const submitted = await onSendMessage(
        libraryContext
          ? `ARTIST LIBRARY MATERIAL:\n${libraryContext}\n\n` +
            `Treat the library as reference material. ` +
            `Preserve explicitly locked lyrics. ` +
            `Do not treat song candidates as final decisions.\n\n` +
            content
          : content,
        {
      mode,
      reasoning,
      members,
      chairman,
      budget_usd: budget === 'unlimited' ? null : Number(budget),
      daily_budget_usd: dailyBudget === 'unlimited'
        ? null : Number(dailyBudget)
    });
      if (submitted) setInput('');
      if (window.innerWidth < 1180) setTools(false);
    }
  };

  const handleKeyDown = (e) => {
    // Submit on Enter (without Shift)
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  return (
    <div className={'chat-interface cg-chat-layout'+(tools&&workspace==='chat'?' cg-tools-open':'')+(libraryOpen?' cg-library-mode':'')}>
      <div className="cg-conversation" hidden={libraryOpen}>
      <div className="messages-container">
        {messages.length === 0 ? (
          <div className="empty-state">
            <span className="cg-orb cg-orb-large" aria-hidden="true"/>
            <h2>What are we working on?</h2>
            <p>Album planning, song evaluation and lyric writing.</p>
            {!conversation&&<button type="button" className="cg-start" onClick={onNewConversation} disabled={isLoading}>＋ Start a new chat</button>}
            <div className="cg-suggestions">{[['songwriting','Write lyrics'],['album_ar','Album A&R'],['lyrical_ar','Evaluate a song']].filter(([id])=>WORKFLOWS[id]).map(([id,label])=><button type="button" key={id} disabled={isLoading} onClick={()=>{chooseWorkflow(id);setTools(true);}}>{label}</button>)}</div>
          </div>
        ) : (
          messages.map((msg, index) => (
            <div key={index} className="message-group">
              {msg.role === 'user' ? (
                <div className="user-message">
                  <div className="message-label">You</div>
                  <div className="message-content">
                    <div className="markdown-content">
                      {msg.content?.length > 2200 ? <details className="cw-prompt-details"><summary>View full request · {msg.content.length.toLocaleString()} characters</summary><ReactMarkdown>{msg.content}</ReactMarkdown></details> : <ReactMarkdown>{msg.content}</ReactMarkdown>}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="assistant-message">
                  <div className="message-label">LLM Council</div>

                  {msg.stage3 && <Stage3 finalResponse={msg.stage3} />}

                  {/* Stage 1 */}
                  {msg.loading?.stage1 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 1: Collecting individual responses...</span>
                    </div>
                  )}
                  {msg.stage1 && <details className="cw-debate"><summary>Independent answers · {msg.stage1.length} models</summary><Stage1 responses={msg.stage1} /></details>}

                  {/* Stage 2 */}
                  {msg.loading?.stage2 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 2: Peer rankings...</span>
                    </div>
                  )}
                  {msg.stage2?.length > 0 && (
                    <details className="cw-debate"><summary>Peer review &amp; rankings</summary><Stage2 rankings={msg.stage2} labelToModel={msg.metadata?.label_to_model} aggregateRankings={msg.metadata?.aggregate_rankings}/></details>
                  )}

                  {/* Stage 3 */}
                  {msg.loading?.stage3 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 3: Deep debate, revisions and final synthesis...</span>
                    </div>
                  )}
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

      {conversation && !isLoading
        && messages.at(-1)?.role === 'user' && (
          <ResumePanel
            conversationId={conversation.id}
            onResume={onSendMessage}
          />
      )}

      {conversation && (messages.length === 0
        || messages.at(-1)?.role === 'assistant') && (
        <form className="input-form cw-composer" onSubmit={handleSubmit}>
          <div className="cg-control-strip">
            <button type="button" onClick={()=>setTools(true)} aria-label="Change collaboration">◫ <span>Collaboration</span> {mode}</button>
            <button type="button" onClick={()=>setTools(true)} aria-label="Change reasoning">✧ <span>Reasoning</span> {reasoning}</button>
            <button type="button" onClick={()=>setTools(true)} aria-label="Change session budget"><span>Session</span> {budget==='unlimited'?'Unlimited':'$'+budget}</button>
            <button type="button" onClick={()=>setTools(true)} aria-label="Change daily budget"><span>Daily</span> {dailyBudget==='unlimited'?'Unlimited':'$'+dailyBudget}</button>
          </div>
          <textarea className="message-input" placeholder="Ask the Council anything" aria-label="Message the Council" value={input} onChange={e=>setInput(e.target.value)} onKeyDown={handleKeyDown} disabled={isLoading} rows={2}/>
          <div className="cw-compose-row">
            <button type="button" className="cw-tool" aria-expanded={libraryOpen} onClick={()=>onWorkspaceChange('library')}>＋ <span>Library</span></button>
            <button type="button" className="cw-tool" aria-expanded={tools} onClick={()=>setTools(v=>!v)}>⚙ <span>Tools</span></button>
            <button type="button" className="cw-tool" onClick={()=>onWorkspaceChange('studio')}>≋ <span>Audio</span></button>
            <span className="cw-chip">{WORKFLOWS[workflow].label} · {reasoning}</span>
            <span className="cw-send-spacer"/>
            <button type="submit" className="send-button" aria-label="Send message" disabled={!input.trim()||isLoading||blocked}>↑</button>
          </div>
          {blocked&&<small role="status">{capError||'Selected Council not eligible under strict privacy.'} <button type="button" className="cw-tool" onClick={()=>{setTools(true);refreshEligibility();}}>Review members</button></small>}
          <div className="cw-compose-meta">{callCount[mode]} planned calls · {n} members · {chairman==='auto'?'Auto chairman':chairman.split('/').at(-1)} · {budget==='unlimited'?'Unlimited':'$'+budget} session estimate{useArtistBrief?' · Artist brief':''}{libraryContext?' · '+libraryContext.length.toLocaleString()+' attached characters':''}</div>
        </form>
      )}
      </div>
      {tools && !libraryOpen && <button type="button" className="cg-tools-scrim" aria-label="Close tools" onClick={()=>setTools(false)}/>}
      <aside className="cg-tools-panel" hidden={!tools||libraryOpen} aria-label="Council tools">
        <div className="cg-panel-heading"><div><h2>Tools</h2><small>Create, analyze and refine.</small></div><button type="button" className="cg-icon-button" aria-label="Close tools" onClick={()=>setTools(false)}>×</button></div>
        <details className="cg-tool-group" open><summary>✧ Create</summary>{[['songwriting','Write lyrics'],['revision','Revise lyrics'],['production','Beat direction']].filter(([id])=>WORKFLOWS[id]).map(([id,label])=><button type="button" key={id} disabled={isLoading} aria-pressed={workflow===id} onClick={()=>chooseWorkflow(id)}>{label}<small>{WORKFLOWS[id].description}</small></button>)}</details>
        <details className="cg-tool-group"><summary>◫ Analyze &amp; A&amp;R</summary>{[['lyrical_ar','Lyrical A&R'],['album_ar','Album A&R'],['recording','Recording & arrangement'],['release','Release strategy'],['general','General']].filter(([id])=>WORKFLOWS[id]).map(([id,label])=><button type="button" key={id} disabled={isLoading} aria-pressed={workflow===id} onClick={()=>chooseWorkflow(id)}>{label}<small>{WORKFLOWS[id].description}</small></button>)}</details>
        <section className="cg-settings">            <h3>Council settings</h3>
            <div className="cw-field-grid">
              <label>Collaboration<select value={mode} disabled={isLoading} onChange={e=>setMode(e.target.value)}><option value="quick">Quick · {callCount.quick} calls</option><option value="standard">Standard · {callCount.standard} calls</option><option value="deep">Deep · {callCount.deep} calls</option><option value="maximum">Maximum · {callCount.maximum} calls</option><option value="adaptive">Adaptive · {callCount.adaptive} calls</option></select></label>
              <label>Council members<select value={members} disabled={isLoading} onChange={e=>changeMembers(e.target.value)}><option value="all">All four · strict</option><option value="without_claude">GPT + Gemini + Grok (omit Claude)</option></select></label>
              <label>Chairman<select value={chairman} disabled={isLoading} onChange={e=>setChairman(e.target.value)}><option value="auto">Auto · peer rankings</option>{activeModels.map(m=><option key={m.id} value={m.id} disabled={!m.zdr}>{m.id.split('/').at(-1)}{m.zdr?'':' · ZDR unavailable'}</option>)}</select></label>
              <label>Reasoning<select value={reasoning} disabled={isLoading} onChange={e=>setReasoning(e.target.value)}><option value="medium">Medium</option><option value="high">High</option><option value="maximum">Maximum</option></select></label>
              <label>Session budget<select value={budget} disabled={isLoading} onChange={e=>setBudget(e.target.value)}>{[1,3,5,10,15,25].map(n=><option key={n} value={n}>${n}</option>)}<option value="unlimited">Unlimited</option></select></label>
              <label>Daily budget<select value={dailyBudget} disabled={isLoading} onChange={e=>setDailyBudget(e.target.value)}>{[5,10,15,25,50].map(n=><option key={n} value={n}>${n}</option>)}<option value="unlimited">Unlimited</option></select></label>
              <label className="cw-wide">Creative workflow<select value={workflow} disabled={isLoading} onChange={e=>setWorkflow(e.target.value)}>{Object.entries(WORKFLOWS).map(([id,item])=><option key={id} value={id}>{item.label}</option>)}</select><small>{WORKFLOWS[workflow].description}</small></label>
            </div>
            <label className="cw-check"><input type="checkbox" checked={useArtistBrief} disabled={!artistBrief||isLoading} onChange={e=>setUseArtistBrief(e.target.checked)}/> Include Octob3r artist and album brief</label>
            <small>{activeModels.map(m=>m.id.split('/').at(-1)+(m.zdr?' eligible':' blocked')).join(' · ')||'Privacy eligibility not verified.'} <button type="button" className="cw-tool" disabled={isLoading} onClick={refreshEligibility}>Refresh</button></small>
            <small>Budget reservations are estimates, not hard billing caps. Auto uses complete peer rankings; Quick uses the configured default.</small>
        </section>
        <section className="cg-inputs"><h3>Supported inputs</h3><button type="button" onClick={()=>onWorkspaceChange('studio')}>≋ Audio <small>MP3, WAV, M4A · Studio</small></button><button type="button" onClick={()=>onWorkspaceChange('library')}>▤ Lyrics &amp; references <small>TXT / MD · Music Library</small></button><small>Private files are sent to AI providers only through approved analysis or submitted chat context.</small></section>
      </aside>
      <section className="cg-library-workspace" hidden={!libraryOpen}>
        <div className="cg-panel-heading"><div><h1>Music Library</h1><p>Manage your songs and attach references to your next chat.</p></div><button type="button" className="cg-start" onClick={()=>onWorkspaceChange('chat')}>Back to chat</button></div>
        <MusicLibrary onContextChange={setLibraryContext} active={libraryOpen}/>
      </section>
    </div>
  );
}
