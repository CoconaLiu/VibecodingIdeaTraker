import React, { useState, useEffect } from 'react';
import { Plus, Sparkles, Archive as ArchiveIcon, Inbox, Hammer, Trash2, AlertCircle, ChevronDown, X, Loader2, RefreshCw, Rocket, Skull, Pause, Play } from 'lucide-react';

if (!window.storage) {
  window.storage = {
    get: (key) => Promise.resolve({ value: localStorage.getItem(key) }),
    set: (key, val) => Promise.resolve(localStorage.setItem(key, val)),
  };
}

const GEMINI_KEY = import.meta.env?.VITE_GEMINI_KEY ?? window.GEMINI_KEY ?? '';

async function callGemini(prompt, maxTokens = 600) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens },
      }),
    }
  );
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.map(p => p.text).join('') ?? '';
}

const C = {
  bg: '#F4EDE1',
  bgCard: '#FAF5EC',
  ink: '#1A1614',
  inkSoft: '#6B6355',
  inkFaint: '#9A8F7C',
  line: '#D8CDB9',
  rust: '#B8532F',
  rustBg: '#F3DCCB',
  olive: '#5C6B3F',
  oliveBg: '#E3E4D0',
  sand: '#C8A87A',
  sandBg: '#EFE2C9',
};

const DAY = 86400000;
const STORAGE_KEY = 'projects';

const STATUS_META = {
  idea:    { label: 'idea',    color: C.inkSoft, bg: C.sandBg,  icon: Inbox },
  active:  { label: 'active',  color: C.olive,   bg: C.oliveBg, icon: Play },
  paused:  { label: 'paused',  color: C.sand,    bg: C.sandBg,  icon: Pause },
  shipped: { label: 'shipped', color: C.olive,   bg: C.oliveBg, icon: Rocket },
  killed:  { label: 'killed',  color: C.rust,    bg: C.rustBg,  icon: Skull },
};

function daysAgo(ts) {
  const d = Math.floor((Date.now() - ts) / DAY);
  if (d === 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d}d ago`;
  if (d < 30) return `${Math.floor(d / 7)}w ago`;
  return `${Math.floor(d / 30)}mo ago`;
}

export default function VibeAgent() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('workshop');
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [briefing, setBriefing] = useState(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [nudgingId, setNudgingId] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await window.storage.get(STORAGE_KEY);
        if (r && r.value) setProjects(JSON.parse(r.value));
      } catch (e) { /* first run, empty is fine */ }
      setLoading(false);
    })();
  }, []);

  const persist = async (next) => {
    setProjects(next);
    try { await window.storage.set(STORAGE_KEY, JSON.stringify(next)); } catch (e) {}
  };

  const addProject = () => {
    if (!newTitle.trim()) return;
    const p = {
      id: Math.random().toString(36).slice(2, 10),
      title: newTitle.trim(),
      status: 'idea',
      notes: newNotes.trim(),
      nextStep: '',
      createdAt: Date.now(),
      lastTouched: Date.now(),
    };
    persist([p, ...projects]);
    setNewTitle(''); setNewNotes(''); setAdding(false);
  };

  const updateProject = (id, patch) => {
    persist(projects.map(p => p.id === id ? { ...p, ...patch, lastTouched: Date.now() } : p));
  };

  const deleteProject = (id) => {
    if (!confirm('Delete this project? It\'s gone forever.')) return;
    persist(projects.filter(p => p.id !== id));
  };

  const inbox = projects.filter(p => p.status === 'idea');
  const workshop = projects.filter(p => p.status === 'active' || p.status === 'paused');
  const archive = projects.filter(p => p.status === 'shipped' || p.status === 'killed');
  const stale = workshop.filter(p => p.status === 'active' && (Date.now() - p.lastTouched) > 7 * DAY);

  const getBriefing = async () => {
    setBriefingLoading(true);
    setBriefing(null);
    const ctx = {
      inbox: inbox.map(p => ({ title: p.title, notes: p.notes, age_days: Math.floor((Date.now() - p.createdAt) / DAY) })),
      active: workshop.filter(p => p.status === 'active').map(p => ({ title: p.title, nextStep: p.nextStep, notes: p.notes, days_untouched: Math.floor((Date.now() - p.lastTouched) / DAY) })),
      paused: workshop.filter(p => p.status === 'paused').map(p => ({ title: p.title, notes: p.notes, days_untouched: Math.floor((Date.now() - p.lastTouched) / DAY) })),
    };
    try {
      const text = await callGemini(
        `You are a brief, warm coach speaking to a PM who side-codes for fun. Write a 4–6 sentence daily briefing in flowing prose (NO bullet points, NO headers). The user speaks Chinese and English, so reply in whichever language feels natural for each project's name, mixing is fine.

Be specific and opinionated. In the briefing, do these things:
1. Name ONE project they should actually touch today and say why in one line.
2. If something has been untouched 14+ days, gently suggest either a tiny revival step or killing it.
3. If the inbox is overflowing (5+), nudge them to pick one to promote.
4. End with a single short encouragement — warm, not saccharine.

Data:
${JSON.stringify(ctx, null, 2)}`,
        600
      );
      setBriefing(text);
    } catch (e) {
      setBriefing("Couldn't reach the briefing service. Try again in a moment.");
    }
    setBriefingLoading(false);
  };

  const nudge = async (project) => {
    setNudgingId(project.id);
    try {
      const text = await callGemini(
        `A PM-who-codes has a stuck side project. Suggest ONE concrete next step they could do in 30 minutes or less. Output ONLY the step itself as a single sentence (no preamble, no "you could...", just the imperative action). Match the language of the project title.

Title: ${project.title}
Status: ${project.status}
Notes: ${project.notes || '(none)'}
Current next step: ${project.nextStep || '(none)'}
Days since touched: ${Math.floor((Date.now() - project.lastTouched) / DAY)}`,
        200
      );
      updateProject(project.id, { nextStep: text.trim() });
    } catch (e) {
      alert('Could not reach AI service.');
    }
    setNudgingId(null);
  };

  const currentList = tab === 'workshop' ? workshop : tab === 'inbox' ? inbox : archive;
  const tabs = [
    { id: 'workshop', label: 'Workshop', count: workshop.length, icon: Hammer },
    { id: 'inbox', label: 'Inbox', count: inbox.length, icon: Inbox },
    { id: 'archive', label: 'Archive', count: archive.length, icon: ArchiveIcon },
  ];

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Fraunces, Georgia, serif', color: C.inkSoft, fontStyle: 'italic' }}>
        Loading your workshop…
      </div>
    );
  }

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,400;1,9..144,600&family=Geist:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; }
        body { margin: 0; }
        input, textarea, button { font-family: inherit; }
        .vibe-root { font-family: 'Geist', -apple-system, system-ui, sans-serif; }
        .serif { font-family: 'Fraunces', Georgia, serif; font-optical-sizing: auto; }
        .mono { font-family: 'JetBrains Mono', monospace; font-feature-settings: 'ss02' on; }
        .card-hover:hover { background: ${C.bgCard}; }
        .btn-pop:hover { transform: translateY(-1px); }
        .btn-pop:active { transform: translateY(0); }
        .btn-pop { transition: transform 120ms ease, background 120ms ease, color 120ms ease; }
        .tab-btn { transition: color 150ms ease; }
        .fade-in { animation: fi 300ms ease-out; }
        @keyframes fi { from { opacity: 0; transform: translateY(4px);} to {opacity:1; transform: translateY(0);} }
        textarea { resize: vertical; }
      `}</style>
      <div className="vibe-root" style={{ minHeight: '100vh', background: C.bg, color: C.ink, padding: '40px 20px 80px' }}>
        <div style={{ maxWidth: 760, margin: '0 auto' }}>

          {/* === HEADER === */}
          <div style={{ marginBottom: 32 }}>
            <div className="mono" style={{ fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: C.inkFaint, marginBottom: 12 }}>
              {today} · your workshop
            </div>
            <h1 className="serif" style={{ fontSize: 44, fontWeight: 500, lineHeight: 1.05, margin: 0, letterSpacing: '-0.02em' }}>
              什么还在<em style={{ fontStyle: 'italic', color: C.rust }}>炉子上</em>?
            </h1>
            <div style={{ fontSize: 14, color: C.inkSoft, marginTop: 10 }}>
              {projects.length === 0 ? (
                <>No projects yet. Catch the first idea below.</>
              ) : (
                <>
                  <span style={{ color: C.ink, fontWeight: 500 }}>{inbox.length}</span> in inbox ·{' '}
                  <span style={{ color: C.ink, fontWeight: 500 }}>{workshop.length}</span> in workshop
                  {stale.length > 0 && (
                    <> · <span style={{ color: C.rust, fontWeight: 500 }}>{stale.length} gathering dust</span></>
                  )}
                </>
              )}
            </div>
          </div>

          {/* === BRIEFING === */}
          {projects.length > 0 && (
            <div style={{ marginBottom: 28 }}>
              <button
                onClick={getBriefing}
                disabled={briefingLoading}
                className="btn-pop"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                  background: briefing ? 'transparent' : C.ink, color: briefing ? C.inkSoft : C.bg,
                  border: briefing ? `1px solid ${C.line}` : 'none',
                  padding: '10px 16px', borderRadius: 999,
                  fontSize: 13, fontWeight: 500, cursor: 'pointer',
                }}
              >
                {briefingLoading ? <Loader2 size={14} className="animate-spin" style={{ animation: 'spin 1s linear infinite' }}/> : <Sparkles size={14}/>}
                {briefing ? 'Regenerate briefing' : 'Give me today\'s briefing'}
              </button>
              {briefing && (
                <div className="fade-in" style={{
                  marginTop: 14, padding: '20px 22px', borderRadius: 14,
                  background: C.bgCard, border: `1px solid ${C.line}`,
                }}>
                  <div className="mono" style={{ fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: C.inkFaint, marginBottom: 10 }}>
                    Today's briefing
                  </div>
                  <div className="serif" style={{ fontSize: 16.5, lineHeight: 1.65, color: C.ink, whiteSpace: 'pre-wrap' }}>
                    {briefing}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* === STALE WARNING === */}
          {stale.length > 0 && tab !== 'archive' && (
            <div style={{
              marginBottom: 24, padding: '14px 18px', borderRadius: 12,
              background: C.rustBg, border: `1px solid ${C.rust}33`, display: 'flex', gap: 12, alignItems: 'flex-start',
            }}>
              <AlertCircle size={18} style={{ color: C.rust, marginTop: 2, flexShrink: 0 }}/>
              <div style={{ fontSize: 13.5, color: C.ink, lineHeight: 1.5 }}>
                <span style={{ fontWeight: 600 }}>Cobweb alert:</span>{' '}
                {stale.map(p => p.title).join(' · ')} {stale.length === 1 ? 'hasn\'t' : 'haven\'t'} been touched in over a week.
              </div>
            </div>
          )}

          {/* === TABS === */}
          <div style={{ display: 'flex', gap: 4, borderBottom: `1px solid ${C.line}`, marginBottom: 20 }}>
            {tabs.map(t => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className="tab-btn"
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 7,
                    padding: '10px 14px', background: 'transparent',
                    border: 'none', cursor: 'pointer',
                    color: active ? C.ink : C.inkFaint,
                    fontSize: 13, fontWeight: 500,
                    borderBottom: active ? `2px solid ${C.ink}` : '2px solid transparent',
                    marginBottom: -1,
                  }}
                >
                  <Icon size={14}/>
                  {t.label}
                  <span className="mono" style={{ fontSize: 11, color: C.inkFaint }}>{t.count}</span>
                </button>
              );
            })}
            <div style={{ flex: 1 }}/>
            <button
              onClick={() => setAdding(true)}
              className="btn-pop"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '8px 14px', background: C.ink, color: C.bg,
                border: 'none', borderRadius: 8, cursor: 'pointer',
                fontSize: 12.5, fontWeight: 500, marginBottom: 6,
              }}
            >
              <Plus size={14}/> Capture
            </button>
          </div>

          {/* === ADD FORM === */}
          {adding && (
            <div className="fade-in" style={{
              marginBottom: 20, padding: 18, borderRadius: 12,
              background: C.bgCard, border: `1px solid ${C.line}`,
            }}>
              <input
                autoFocus
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) addProject(); if (e.key === 'Escape') setAdding(false); }}
                placeholder="What's the seed of the idea?"
                className="serif"
                style={{
                  width: '100%', fontSize: 20, padding: '6px 0',
                  border: 'none', background: 'transparent', outline: 'none',
                  color: C.ink, fontWeight: 500, marginBottom: 8,
                }}
              />
              <textarea
                value={newNotes}
                onChange={e => setNewNotes(e.target.value)}
                placeholder="(optional) one line of why it matters, or any quick notes"
                rows={2}
                style={{
                  width: '100%', fontSize: 13, padding: 8,
                  border: `1px solid ${C.line}`, background: C.bg,
                  outline: 'none', color: C.ink, borderRadius: 6,
                  fontFamily: 'inherit',
                }}
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button onClick={addProject} className="btn-pop" style={{
                  padding: '7px 14px', background: C.ink, color: C.bg,
                  border: 'none', borderRadius: 6, cursor: 'pointer',
                  fontSize: 12.5, fontWeight: 500,
                }}>Save to inbox</button>
                <button onClick={() => { setAdding(false); setNewTitle(''); setNewNotes(''); }} style={{
                  padding: '7px 14px', background: 'transparent', color: C.inkSoft,
                  border: 'none', cursor: 'pointer', fontSize: 12.5,
                }}>Cancel</button>
              </div>
            </div>
          )}

          {/* === LIST === */}
          {currentList.length === 0 ? (
            <EmptyState tab={tab}/>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {currentList.map(p => (
                <ProjectCard
                  key={p.id}
                  project={p}
                  expanded={expandedId === p.id}
                  onToggle={() => setExpandedId(expandedId === p.id ? null : p.id)}
                  onUpdate={(patch) => updateProject(p.id, patch)}
                  onDelete={() => deleteProject(p.id)}
                  onNudge={() => nudge(p)}
                  nudging={nudgingId === p.id}
                />
              ))}
            </div>
          )}

          {/* === FOOTER === */}
          <div className="mono" style={{
            marginTop: 56, fontSize: 10, letterSpacing: '0.08em',
            color: C.inkFaint, textTransform: 'uppercase', textAlign: 'center',
          }}>
            data lives in your browser · built for cocona
          </div>
        </div>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </>
  );
}

function ProjectCard({ project: p, expanded, onToggle, onUpdate, onDelete, onNudge, nudging }) {
  const meta = STATUS_META[p.status];
  const StatusIcon = meta.icon;
  const isStale = p.status === 'active' && (Date.now() - p.lastTouched) > 7 * DAY;
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState(p.notes);
  const [editingNext, setEditingNext] = useState(false);
  const [nextDraft, setNextDraft] = useState(p.nextStep);

  return (
    <div style={{
      borderRadius: 12,
      border: `1px solid ${isStale ? C.rust + '55' : C.line}`,
      background: isStale ? C.rustBg + '66' : C.bgCard,
      overflow: 'hidden',
    }}>
      {/* row */}
      <button
        onClick={onToggle}
        className="card-hover"
        style={{
          display: 'flex', alignItems: 'center', gap: 12,
          width: '100%', padding: '14px 16px',
          background: 'transparent', border: 'none', cursor: 'pointer',
          textAlign: 'left', color: 'inherit',
        }}
      >
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 5,
          padding: '3px 9px', borderRadius: 999,
          background: meta.bg, color: meta.color,
          fontSize: 10.5, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em',
          fontFamily: "'Geist', sans-serif", flexShrink: 0,
        }}>
          <StatusIcon size={10}/>
          {meta.label}
        </span>
        <span className="serif" style={{ fontSize: 17, fontWeight: 500, color: C.ink, flex: 1, lineHeight: 1.3 }}>
          {p.title}
        </span>
        <span className="mono" style={{ fontSize: 10.5, color: C.inkFaint, flexShrink: 0 }}>
          {daysAgo(p.lastTouched)}
        </span>
        <ChevronDown size={15} style={{
          color: C.inkFaint, flexShrink: 0,
          transform: expanded ? 'rotate(180deg)' : 'none',
          transition: 'transform 180ms ease',
        }}/>
      </button>

      {/* expanded */}
      {expanded && (
        <div className="fade-in" style={{ padding: '4px 16px 18px', borderTop: `1px solid ${C.line}` }}>
          {/* Next step */}
          <div style={{ marginTop: 14 }}>
            <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.inkFaint, marginBottom: 6 }}>
              Next step
            </div>
            {editingNext ? (
              <>
                <textarea
                  autoFocus
                  value={nextDraft}
                  onChange={e => setNextDraft(e.target.value)}
                  rows={2}
                  style={{
                    width: '100%', fontSize: 14, padding: 8,
                    border: `1px solid ${C.line}`, background: C.bg,
                    outline: 'none', color: C.ink, borderRadius: 6,
                    fontFamily: 'inherit',
                  }}
                />
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button onClick={() => { onUpdate({ nextStep: nextDraft }); setEditingNext(false); }} style={miniBtn(C.ink, C.bg)}>Save</button>
                  <button onClick={() => { setNextDraft(p.nextStep); setEditingNext(false); }} style={miniBtn('transparent', C.inkSoft)}>Cancel</button>
                </div>
              </>
            ) : (
              <div
                onClick={() => { setNextDraft(p.nextStep); setEditingNext(true); }}
                style={{
                  fontSize: 14, color: p.nextStep ? C.ink : C.inkFaint,
                  lineHeight: 1.5, cursor: 'pointer', padding: '4px 0',
                  fontStyle: p.nextStep ? 'normal' : 'italic',
                }}
              >
                {p.nextStep || 'Click to add a concrete next step…'}
              </div>
            )}
          </div>

          {/* Notes */}
          <div style={{ marginTop: 14 }}>
            <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.inkFaint, marginBottom: 6 }}>
              Notes
            </div>
            {editingNotes ? (
              <>
                <textarea
                  autoFocus
                  value={notesDraft}
                  onChange={e => setNotesDraft(e.target.value)}
                  rows={3}
                  style={{
                    width: '100%', fontSize: 13.5, padding: 8,
                    border: `1px solid ${C.line}`, background: C.bg,
                    outline: 'none', color: C.ink, borderRadius: 6,
                    fontFamily: 'inherit',
                  }}
                />
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button onClick={() => { onUpdate({ notes: notesDraft }); setEditingNotes(false); }} style={miniBtn(C.ink, C.bg)}>Save</button>
                  <button onClick={() => { setNotesDraft(p.notes); setEditingNotes(false); }} style={miniBtn('transparent', C.inkSoft)}>Cancel</button>
                </div>
              </>
            ) : (
              <div
                onClick={() => { setNotesDraft(p.notes); setEditingNotes(true); }}
                style={{
                  fontSize: 13.5, color: p.notes ? C.ink : C.inkFaint,
                  lineHeight: 1.55, cursor: 'pointer', padding: '4px 0',
                  whiteSpace: 'pre-wrap',
                  fontStyle: p.notes ? 'normal' : 'italic',
                }}
              >
                {p.notes || 'Click to add notes…'}
              </div>
            )}
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 16, paddingTop: 14, borderTop: `1px solid ${C.line}` }}>
            {p.status === 'idea' && (
              <ActionBtn onClick={() => onUpdate({ status: 'active' })} icon={Play} label="Promote to active"/>
            )}
            {p.status === 'active' && (
              <>
                <ActionBtn onClick={() => onUpdate({ status: 'paused' })} icon={Pause} label="Pause"/>
                <ActionBtn onClick={() => onUpdate({ status: 'shipped' })} icon={Rocket} label="Shipped 🎉" highlight={C.olive}/>
              </>
            )}
            {p.status === 'paused' && (
              <ActionBtn onClick={() => onUpdate({ status: 'active' })} icon={Play} label="Resume"/>
            )}
            {(p.status === 'shipped' || p.status === 'killed') && (
              <ActionBtn onClick={() => onUpdate({ status: 'active' })} icon={RefreshCw} label="Revive"/>
            )}
            {(p.status === 'active' || p.status === 'paused' || p.status === 'idea') && (
              <ActionBtn onClick={() => onUpdate({ status: 'killed' })} icon={Skull} label="Kill" highlight={C.rust}/>
            )}
            {(p.status === 'active' || p.status === 'paused') && (
              <ActionBtn
                onClick={onNudge}
                icon={nudging ? Loader2 : Sparkles}
                label={nudging ? 'Thinking…' : 'Nudge me'}
                highlight={C.rust}
                spin={nudging}
                filled
              />
            )}
            <div style={{ flex: 1 }}/>
            <button onClick={onDelete} style={{
              padding: 6, background: 'transparent', border: 'none',
              color: C.inkFaint, cursor: 'pointer', borderRadius: 4,
              display: 'inline-flex', alignItems: 'center',
            }} title="Delete forever">
              <Trash2 size={14}/>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ActionBtn({ onClick, icon: Icon, label, highlight, filled, spin }) {
  const color = highlight || C.ink;
  return (
    <button
      onClick={onClick}
      className="btn-pop"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '5px 11px', borderRadius: 6,
        background: filled ? color : 'transparent',
        color: filled ? C.bg : color,
        border: filled ? 'none' : `1px solid ${color}44`,
        cursor: 'pointer', fontSize: 12, fontWeight: 500,
      }}
    >
      <Icon size={12} style={spin ? { animation: 'spin 1s linear infinite' } : {}}/>
      {label}
    </button>
  );
}

function miniBtn(bg, color) {
  return {
    padding: '5px 11px', background: bg, color,
    border: bg === 'transparent' ? 'none' : 'none', borderRadius: 5,
    cursor: 'pointer', fontSize: 12, fontWeight: 500,
  };
}

function EmptyState({ tab }) {
  const messages = {
    inbox: { title: 'Inbox\'s empty.', sub: 'That either means you\'re focused, or you\'re stuck. Capture one seed above.' },
    workshop: { title: 'Workshop\'s quiet.', sub: 'Promote something from the inbox, or capture a new project directly.' },
    archive: { title: 'Nothing shipped or killed yet.', sub: 'Ship something. Or kill something. Both are wins.' },
  };
  const m = messages[tab];
  return (
    <div style={{ padding: '60px 20px', textAlign: 'center' }}>
      <div className="serif" style={{ fontSize: 22, fontWeight: 500, color: C.ink, fontStyle: 'italic', marginBottom: 8 }}>
        {m.title}
      </div>
      <div style={{ fontSize: 13.5, color: C.inkSoft, lineHeight: 1.5, maxWidth: 340, margin: '0 auto' }}>
        {m.sub}
      </div>
    </div>
  );
}
