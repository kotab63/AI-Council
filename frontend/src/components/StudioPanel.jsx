import {useEffect,useState} from 'react';
import ReactMarkdown from 'react-markdown';
const BASE='/api/studio';
async function call(path,options) {
  const r=await fetch(BASE+path,{cache:'no-store',...options});
  if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(typeof d.detail==='string'?d.detail:`HTTP ${r.status}`);}
  return r.json();
}
const json=body=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const label=id=>id.split('/').at(-1);
export default function StudioPanel({isLoading, visible}) {
  const [kind,setKind]=useState('audio'),[songs,setSongs]=useState([]),[song,setSong]=useState(''),[audio,setAudio]=useState([]),[record,setRecord]=useState('');
  const [cap,setCap]=useState(null),[members,setMembers]=useState('all'),[reasoning,setReasoning]=useState('high'),[budget,setBudget]=useState('5'),[daily,setDaily]=useState('10');
  const [chairman,setChairman]=useState('auto');
  const [question,setQuestion]=useState(''),[approved,setApproved]=useState(false),[jobs,setJobs]=useState([]),[jobId,setJobId]=useState(''),[job,setJob]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const loadJobs=()=>call('/jobs').then(setJobs);
  useEffect(()=>{if(!visible)return;call('/songs').then(setSongs).catch(e=>setNotice(e.message));call('/capabilities').then(setCap).catch(e=>setNotice(e.message));call('/jobs').then(items=>{setJobs(items);setJobId(old=>old||items.find(x=>x.status==='running')?.id||items[0]?.id||'');}).catch(e=>setNotice(e.message));},[visible]);
  useEffect(()=>{setAudio([]);setRecord('');if(!song)return;let live=true;call('/audio/'+song).then(x=>{if(live){setAudio(x);setRecord(x[0]?.id||'');}}).catch(e=>setNotice(e.message));return()=>{live=false;};},[song]);
  useEffect(()=>{setApproved(false);},[kind,song,record,members,question,reasoning,budget,daily,chairman]);
  useEffect(()=>{if(!jobId){setJob(null);return;}let live=true;let timer;async function poll(){try{const j=await call('/jobs/'+jobId);if(!live)return;setJob(j);if(j.status==='running')timer=setTimeout(poll,2000);else loadJobs().catch(()=>{});}catch(e){if(live){setNotice(e.message);timer=setTimeout(poll,5000);}}}poll();return()=>{live=false;clearTimeout(timer);};},[jobId]);
  const running=busy||isLoading||job?.status==='running'||jobs.some(x=>x.status==='running'&&x.id!==jobId);
  const selected=audio.find(x=>x.id===record);
  const participating=cap?.models.filter(x=>members==='all'||!x.id.startsWith('anthropic/'))||[];
  const blocked=!cap||participating.some(x=>!x.zdr)||(chairman!=='auto'&&!participating.some(x=>x.id===chairman))||(kind==='audio'&&!participating.some(x=>x.audio&&x.id.startsWith('google/')));
  const costOptions=[1,3,5,10,15,25];
  async function upload(e){const f=e.target.files?.[0];e.target.value='';if(!f||!song)return;const fmt=f.name.split('.').at(-1).toLowerCase();if(!['mp3','wav','m4a'].includes(fmt)||f.size>80*1024*1024){setNotice('Choose an MP3, WAV or M4A of at most 80 MiB.');return;}setBusy(true);setNotice('');try{const m=await call(`/audio/${song}?format=${fmt}`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:f});setAudio(await call('/audio/'+song));setRecord(m.id);setNotice('Audio saved locally. No AI request made.');}catch(e){setNotice(e.message);}finally{setBusy(false);}}
  async function start(){if(!approved||running||blocked)return;setBusy(true);setNotice('');try{const result=await call('/jobs',json({kind,members,reasoning,chairman,budget_usd:Number(budget),daily_budget_usd:Number(daily),approved:true,question,song_id:kind==='audio'?song:null,audio_id:kind==='audio'?record:null}));setJob(null);setJobId(result.id);await loadJobs();setApproved(false);}catch(e){setNotice(e.message);}finally{setBusy(false);}}
  async function resume(){if(running||!job)return;if(!window.confirm('Resume the same job using its original models and reasoning. Completed steps are reused; missing steps may incur charges.'))return;setBusy(true);try{const r=await call(`/jobs/${job.id}/resume`,json({budget_usd:Number(budget),daily_budget_usd:Number(daily),approved:true}));setJob(await call('/jobs/'+r.id));setJobId('');setTimeout(()=>setJobId(r.id),50);await loadJobs();}catch(e){setNotice(e.message);}finally{setBusy(false);}}
  async function save(){try{const r=await call(`/jobs/${job.id}/save-report`,json({}));setNotice('Saved in Music Library: '+r.title+' (refresh its list by reopening the page).');}catch(e){setNotice(e.message);}}
  return <div className="cw-studio">
    <header className="cw-studio-heading"><div><h1>Studio</h1><p>Analyze recordings or research public information.</p></div><span className="cw-privacy">Strict ZDR requested</span></header>
    <div className="cw-jobbar"><label>Saved jobs<select value={jobId} disabled={busy} onChange={e=>{setJob(null);setJobId(e.target.value);}}><option value="">Choose a saved job</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.title} — {j.status} — {j.created.slice(0,16)}</option>)}</select></label></div>
    {notice&&<p role="status" className="cw-notice">{notice}</p>}
    {job&&<section className="cw-result"><div className="cw-result-header"><h2>{job.title}</h2><span className="cw-chip">{job.status}</span></div><p>{job.phase} · {Object.keys(job.results).length} completed requests · {job.members.map(label).join(', ')}</p><p className="cw-muted">Reported cost: ${Number(job.cost?.reported_usd||0).toFixed(4)} · Unconfirmed reservations: ${Number(job.cost?.held_usd||0).toFixed(4)}</p>{job.error&&<p role="alert">{job.error}</p>}
    {['paused','interrupted'].includes(job.status)&&<button type="button" disabled={running} onClick={resume}>Resume missing requests with selected budget</button>}
    {job.results.final&&<article className="cw-final"><h3>Final Council answer</h3><small>Chairman: {label(job.chairman_model||'google/gemini-4-carbon')} · {job.chairman_reason||'Original default'}</small><ReactMarkdown>{job.results.final.text}</ReactMarkdown>{job.results.final.sources.map(s=><p key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></p>)}</article>}
    {Object.entries(job.results).filter(([key])=>key!=='final').map(([key,r])=><details className="cw-debate" key={key}><summary>{key} {r.direct_audio?'— direct audio':r.web_requested?`— ${r.sources.length} returned source links`:''}</summary><ReactMarkdown>{r.text}</ReactMarkdown>{r.web_requested&&r.sources.length===0&&<p>No API citation annotations returned; live evidence not verified.</p>}{r.sources.map(s=><p key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></p>)}</details>)}
    {job.status==='complete'&&<button type="button" onClick={save}>Save final report to Music Library</button>}</section>}
    <details className="cw-studio-setup" open={!job||undefined}><summary>{job?'New assignment & settings':'New assignment'}</summary>
      <div className="cw-switch cg-studio-switch" data-active={kind} role="group" aria-label="Studio task"><span className="cg-studio-indicator" aria-hidden="true"/><button type="button" aria-pressed={kind==='audio'} disabled={running} onClick={()=>{setKind('audio');setQuestion('');}}>♫ Song audio</button><button type="button" aria-pressed={kind==='research'} disabled={running} onClick={()=>{setKind('research');setQuestion('');}}>◎ Public research</button></div>
      {kind==='audio'?<><label>Song<select value={song} disabled={running} onChange={e=>setSong(e.target.value)}><option value="">Select saved lyrics</option>{songs.map(s=><option key={s.id} value={s.id}>{s.project} — {s.title}</option>)}</select></label>
      <label className="cw-upload">Upload a Suno recording <small>MP3 / WAV / M4A · up to 80 MiB, 10 minutes</small><input type="file" accept=".mp3,.wav,.m4a" disabled={!song||running||!cap?.audio_tools} onChange={upload}/></label>
      {!cap?.audio_tools&&<p>FFmpeg and FFprobe are required for uploads.</p>}
      {audio.length>0&&<label>Recording version<select value={record} disabled={running} onChange={e=>setRecord(e.target.value)}>{audio.map(a=><option key={a.id} value={a.id}>{a.created.slice(0,19)} UTC — {a.duration_seconds}s</option>)}</select></label>}
      {selected&&<div className="cw-audio"><audio key={record} controls preload="none" src={BASE+'/play/'+record}/><small>{selected.duration_seconds}s · {selected.sample_rate} Hz · {selected.channels} channels · {selected.integrated_lufs??'Unknown'} LUFS · peak {selected.true_peak_dbtp??'Unknown'} dBTP. Original preserved; playback/analysis uses a 192 kbps MP3 copy.</small></div>}
      <small>Only Gemini receives audio. Other selected models receive lyrics and its listening report. No web search.</small></>:<small>Public information only. Do not include unreleased lyrics, recordings or confidential details. Each selected model may run one Exa search (up to three results). No automatic library or chat context.</small>}
      <textarea rows={3} maxLength={4000} value={question} disabled={running} onChange={e=>setQuestion(e.target.value)} placeholder={kind==='audio'?'Optional: focus areas for the song analysis':'What would you like to research?'}/>
      <details className="cw-debate"><summary>Council members, reasoning &amp; budgets</summary>
      <p>Strict ZDR + data collection denied on model requests. Search engines have separate retention policies.</p>
      {cap&&<div className="cw-models">{cap.models.map(m=><div key={m.id}>{label(m.id)} — {m.zdr?'ZDR catalog eligible':'Unavailable under ZDR'}{m.audio?' · direct audio':''}</div>)}</div>}
      <label>Council membership<select value={members} disabled={running} onChange={e=>{setMembers(e.target.value);if(e.target.value==='without_claude'&&chairman.startsWith('anthropic/'))setChairman('auto');}}><option value="all">All four original models (strict)</option><option value="without_claude">GPT + Gemini + Grok (explicitly omit Claude)</option></select></label>
      <label>Chairman<select value={chairman} disabled={running} onChange={e=>setChairman(e.target.value)}><option value="auto">Auto · {kind==='audio'?'direct audio analyst':'peer moderator votes'}</option>{participating.map(m=><option key={m.id} value={m.id} disabled={!m.zdr}>{label(m.id)}{m.zdr?'':' · ZDR unavailable'}</option>)}</select></label>
      <div className="cw-field-grid"><label>Reasoning<select value={reasoning} disabled={running} onChange={e=>setReasoning(e.target.value)}>{['medium','high','maximum'].map(x=><option key={x}>{x}</option>)}</select></label><label>Session estimate cap<select value={budget} disabled={running} onChange={e=>setBudget(e.target.value)}>{costOptions.map(x=><option key={x} value={x}>${x}</option>)}</select></label><label>Daily estimate cap<select value={daily} disabled={running} onChange={e=>setDaily(e.target.value)}>{[5,10,15,25,50].map(x=><option key={x} value={x}>${x}</option>)}</select></label></div>
      </details>
      {blocked&&<p role="alert">Selected members or audio are not currently eligible. No paid request can start. Open Council members above and explicitly choose the three-member Council if Claude is unavailable.</p>}
      <small>{2*(members==='all'?4:3)+1} planned model requests · {reasoning} reasoning · ${budget} session estimate · ${daily} daily estimate. Unknown charges remain reserved; estimates are not hard billing caps.</small>
      <label className="cw-check"><input type="checkbox" checked={approved} disabled={running} onChange={e=>setApproved(e.target.checked)}/> {kind==='audio'?'I approve sending this recording to Gemini and its lyrics/findings to selected models.':'I confirm this question is public and approve external search and paid model calls.'}</label>
      <button type="button" className="cw-primary" disabled={running||blocked||!approved||(kind==='audio'?(!song||!record):!question.trim())} onClick={start}>{running?'Studio working…':kind==='audio'?'Analyze song':'Start research'}</button>
    </details>
  </div>;
}
