import { useState, useEffect, useRef } from 'react';
import StudioPanel from './components/StudioPanel';
import ChatInterface from './components/ChatInterface';
import { api } from './api';
import './App.css';
import './CouncilWorkspace.css';
import './CouncilGlass.css';
import './CouncilFluid.css';

function App() {
  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [currentConversation, setCurrentConversation] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [workspace, setWorkspace] = useState('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState(() => { try { const t=localStorage.getItem('council-glass-theme'); return ['light','dark','system'].includes(t)?t:'dark'; } catch {return 'dark';} });
  const [toolsOpen, setToolsOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1180);
  const [pins,setPins] = useState(() => {try {const p=JSON.parse(localStorage.getItem('council-glass-pins')||'[]');return Array.isArray(p)?p.filter(x=>typeof x==='string'):[];}catch{return [];}});
  useEffect(()=>{try{localStorage.setItem('council-glass-theme',theme);}catch{}},[theme]);
  useEffect(()=>{try{localStorage.setItem('council-glass-pins',JSON.stringify(pins));}catch{}},[pins]);
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const deleteDialog = useRef(null);
  const deleteInFlight = useRef(false);
  const conversationRequest = useRef(0);

  const requestDelete = conversation => {
    if (isLoading || deleteInFlight.current) return;
    setDeleteTarget(conversation);
    setDeleteError('');
    deleteDialog.current?.showModal();
  };
  const cancelDelete = () => {
    if (deleteInFlight.current) return;
    deleteDialog.current?.close();
    setDeleteTarget(null);
    setDeleteError('');
  };
  const confirmDelete = async () => {
    if (!deleteTarget || isLoading || deleteInFlight.current) return;
    deleteInFlight.current = true;
    setDeleteBusy(true);
    setDeleteError('');
    const id = deleteTarget.id;
    try {
      await api.deleteConversation(id);
      setConversations(old => old.filter(item => item.id !== id));
      setPins(old => old.filter(item => item !== id));
      if (currentConversationId === id) {
        conversationRequest.current++;
        setCurrentConversation(null);
        setCurrentConversationId(null);
      }
      deleteDialog.current?.close();
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error.message || 'Unable to delete chat. Try again.');
    } finally {
      deleteInFlight.current = false;
      setDeleteBusy(false);
    }
  };

  // Load conversations on mount
  useEffect(() => {
    loadConversations();
  }, []);

  // Load conversation details when selected
  useEffect(() => {
    if (currentConversationId) {
      loadConversation(currentConversationId);
    }
  }, [currentConversationId]);

  const loadConversations = async () => {
    try {
      const convs = await api.listConversations();
      setConversations(convs);
    } catch (error) {
      console.error('Failed to load conversations:', error);
    }
  };

  const loadConversation = async (id) => {
    const request = ++conversationRequest.current;
    try {
      const conv = await api.getConversation(id);
      if (request === conversationRequest.current) setCurrentConversation(conv);
    } catch (error) {
      if (request === conversationRequest.current) console.error('Failed to load conversation:', error);
    }
  };

  const handleNewConversation = async () => {
    if (isLoading) return;
    try {
      const newConv = await api.createConversation();
      setConversations([
        { id: newConv.id, created_at: newConv.created_at, message_count: 0 },
        ...conversations,
      ]);
      conversationRequest.current++;
      setCurrentConversation(newConv);
      setCurrentConversationId(newConv.id);
      setWorkspace('chat');
      setSidebarOpen(false);
    } catch (error) {
      console.error('Failed to create conversation:', error);
    }
  };

  const handleSelectConversation = (id) => {
    if (isLoading) return;
    if (id !== currentConversationId) {
      conversationRequest.current++;
      setCurrentConversation(null);
      setCurrentConversationId(id);
    }
    setWorkspace('chat');
    setSidebarOpen(false);
  };

  const handleSendMessage = async (content, options) => {
    if (!currentConversationId || currentConversation?.id !== currentConversationId || deleteInFlight.current) return;

    setIsLoading(true);
    try {
      // Optimistically add user message to UI
      const userMessage = { role: 'user', content };
      setCurrentConversation((prev) => ({
        ...prev,
        messages: options?.resume
          && prev.messages.at(-1)?.role === 'user'
          && prev.messages.at(-1)?.content === content
          ? prev.messages
          : [...prev.messages, userMessage],
      }));

      // Create a partial assistant message that will be updated progressively
      const assistantMessage = {
        role: 'assistant',
        stage1: null,
        stage2: null,
        stage3: null,
        metadata: null,
        loading: {
          stage1: false,
          stage2: false,
          stage3: false,
        },
      };

      // Add the partial assistant message
      setCurrentConversation((prev) => ({
        ...prev,
        messages: [...prev.messages, assistantMessage],
      }));

      // Send message with streaming
      await api.sendMessageStream(currentConversationId, content, options, (eventType, event) => {
        switch (eventType) {
          case 'stage1_start':
            setCurrentConversation((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.loading.stage1 = true;
              return { ...prev, messages };
            });
            break;

          case 'stage1_complete':
            setCurrentConversation((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.stage1 = event.data;
              lastMsg.loading.stage1 = false;
              return { ...prev, messages };
            });
            break;

          case 'stage2_start':
            setCurrentConversation((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.loading.stage2 = true;
              return { ...prev, messages };
            });
            break;

          case 'stage2_complete':
            setCurrentConversation((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.stage2 = event.data;
              lastMsg.metadata = event.metadata;
              lastMsg.loading.stage2 = false;
              return { ...prev, messages };
            });
            break;

          case 'stage3_start':
            setCurrentConversation((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.loading.stage3 = true;
              return { ...prev, messages };
            });
            break;

          case 'stage3_complete':
            setCurrentConversation((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.stage3 = event.data;
              lastMsg.loading.stage3 = false;
              return { ...prev, messages };
            });
            break;

          case 'title_complete':
            // Reload conversations to get updated title
            loadConversations();
            break;

          case 'complete':
            // Stream complete, reload conversations list
            loadConversations();
            setIsLoading(false);
            break;

          case 'error':
            console.error('Stream error:', event.message);
            setIsLoading(false);
            break;

          default:
            console.log('Unknown event type:', eventType);
        }
      });
      return true;
    } catch (error) {
      console.error('Failed to send message:', error);
      window.alert('Council error: ' + error.message);
      await loadConversation(currentConversationId);
      setCurrentConversation((prev) => ({
        ...prev,
        messages: prev.messages.map((msg, index) =>
          index === prev.messages.length - 1 && msg.role === 'assistant'
            ? {...msg, loading: {stage1: false, stage2: false, stage3: false}}
            : msg
        ),
      }));
      setIsLoading(false);
      return false;
    }
  };

  const visibleConversations = conversations.filter(c => (c.title || 'New conversation').toLowerCase().includes(search.toLowerCase()));
  const openWorkspace = value => { setWorkspace(value); setSidebarOpen(false); };
  const togglePin = id => setPins(old=>old.includes(id)?old.filter(x=>x!==id):[id,...old]);
  const renderConversation = c => <div key={c.id} className={'cg-history-row'+(workspace==='chat'&&currentConversationId===c.id?' cg-selected':'')}>
    <button type="button" className="cg-history-main" title={c.title||'New conversation'} disabled={isLoading} onClick={()=>handleSelectConversation(c.id)}><span className="cg-history-icon" aria-hidden="true">◫</span><span>{c.title||'New conversation'}</span></button>
    <button type="button" className="cg-pin" aria-label={(pins.includes(c.id)?'Unpin ':'Pin ')+(c.title||'conversation')} aria-pressed={pins.includes(c.id)} onClick={()=>togglePin(c.id)}>{pins.includes(c.id)?'★':'☆'}</button>
    <button type="button" className="cg-delete-chat" title="Delete chat" aria-label={'Delete '+(c.title||'conversation')} disabled={isLoading||deleteBusy} onClick={()=>requestDelete(c)}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg></button>
  </div>;
  return (
    <div className="app council-shell cg-shell cg-fluid" data-theme={theme} data-workspace={workspace}>
      {sidebarOpen && <button type="button" aria-label="Close navigation" className="cw-overlay" onClick={()=>setSidebarOpen(false)}/>}
      <aside className={'cw-sidebar'+(sidebarOpen?' cw-sidebar-open':'')}>
        <div className="cw-brand"><span className="cg-orb" aria-hidden="true"/><span>Council<span className="cw-brand-sub">OCTOB3R STUDIO</span></span></div>
        <button type="button" className="cw-new" onClick={handleNewConversation} disabled={isLoading}><span>＋</span> New chat</button>
        <input className="cw-search" aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="cw-history">
          {visibleConversations.some(c=>pins.includes(c.id))&&<><div className="cw-history-title">Pinned</div>{visibleConversations.filter(c=>pins.includes(c.id)).map(renderConversation)}</>}
          <div className="cw-history-title">Recent</div>
          {visibleConversations.filter(c=>!pins.includes(c.id)).map(renderConversation)}
          {!visibleConversations.length&&<small>No matching conversations</small>}
        </div>
        <footer className="cw-sidebar-footer"><div className="cg-profile"><span className="cg-avatar">3</span><span><strong>Octob3r</strong><small>Artist · Creator</small></span></div><label>Appearance <select aria-label="Appearance" value={theme} onChange={e=>setTheme(e.target.value)}><option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option></select></label><small>Keep forwarded ports private.</small></footer>
      </aside>
      <main className="cw-main">
        <header className="cw-top cg-top"><button type="button" className="cw-menu" onClick={()=>setSidebarOpen(v=>!v)} aria-label="Toggle navigation">☰</button>
          <nav className="cg-segment" data-active={workspace} aria-label="Workspaces"><span className="cg-liquid-indicator" aria-hidden="true"/>{[['chat','◫','Chat'],['studio','≋','Studio'],['library','▤','Library']].map(([id,icon,label])=><button key={id} type="button" aria-current={workspace===id?'page':undefined} onClick={()=>openWorkspace(id)}><span aria-hidden="true">{icon}</span>{label}</button>)}</nav>
          <div className="cg-header-actions"><span className="cg-status" role="status">{isLoading?'Council working…':'Council'}</span>{workspace==='chat'&&<button type="button" className="cg-icon-button" aria-label="Toggle tools" aria-expanded={toolsOpen} onClick={()=>setToolsOpen(v=>!v)}>⚙</button>}</div>
        </header>
        <section className="cw-pane cw-chat-pane" hidden={workspace==='studio'}>
          <ChatInterface conversation={currentConversation} onSendMessage={handleSendMessage} isLoading={isLoading} workspace={workspace} toolsOpen={toolsOpen} onToolsChange={setToolsOpen} onWorkspaceChange={openWorkspace} onNewConversation={handleNewConversation}/>
        </section>
        <section className="cw-pane cw-studio-pane" hidden={workspace!=='studio'}>
          <StudioPanel isLoading={isLoading} visible={workspace==='studio'}/>
        </section>
      </main>
      <dialog ref={deleteDialog} className="cg-delete-dialog" aria-labelledby="cg-delete-heading" aria-describedby="cg-delete-description" onCancel={event=>{event.preventDefault();cancelDelete();}}>
        <div className="cg-delete-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg></div>
        <h2 id="cg-delete-heading">Delete this chat?</h2>
        <p id="cg-delete-description"><strong>{deleteTarget?.title||'New conversation'}</strong> will be removed from your conversation history. Music Library documents, Studio reports and backups are not deleted.</p>
        {deleteError&&<p role="alert" className="cg-delete-error">{deleteError}</p>}
        <div className="cg-delete-actions"><button type="button" autoFocus disabled={deleteBusy} onClick={cancelDelete}>Cancel</button><button type="button" className="cg-danger-button" disabled={deleteBusy} onClick={confirmDelete}>{deleteBusy?'Deleting…':'Delete chat'}</button></div>
      </dialog>
    </div>
  );
}

export default App;
