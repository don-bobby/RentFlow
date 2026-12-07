import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * MessagesPanel — presentational UI for the Notices > Messages tab.
 * Reads RentFlow's existing API shapes directly and uses the app's theme variables
 * (--surface, --surface2, --border, --text, --muted, --primary, --primary-light).
 */

const STYLES = `
.mp{display:grid;grid-template-columns:var(--mp-list-w,340px) 1fr;height:calc(100vh - 280px);min-height:480px;
background:var(--surface);border:1px solid var(--border);border-radius:16px;overflow:hidden;color:var(--text)}
.mp[data-mobile="true"]{grid-template-columns:1fr;height:calc(100vh - 220px);min-height:360px;border-radius:14px}
.mp[data-mobile="true"][data-open="true"] .mp-list{display:none}
.mp[data-mobile="true"][data-open="false"] .mp-thread{display:none}
.mp *{box-sizing:border-box}
.mp button{font:inherit;color:inherit;cursor:pointer}
.mp :focus-visible{outline:2px solid var(--primary);outline-offset:2px}

.mp-list{display:flex;flex-direction:column;border-right:1px solid var(--border);min-height:0}
.mp[data-mobile="true"] .mp-list{border-right:0}
.mp-list-head{padding:16px 16px 12px}
.mp-list-title{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}
.mp-list-title-r{display:flex;align-items:center;gap:10px}
.mp-list-title h3{margin:0;font-family:'Bricolage Grotesque',inherit;font-size:16px;font-weight:700}
.mp-list-title span{font-size:12.5px;color:var(--muted)}
.mp-search{width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:10px;
background:var(--surface2);color:var(--text);font:inherit;font-size:14px;outline:none}
.mp-search:focus{border-color:var(--primary)}
.mp-scroll{overflow-y:auto;flex:1;min-height:0}
.mp-row{display:flex;gap:12px;width:100%;padding:12px 16px;background:none;border:0;
border-left:3px solid transparent;text-align:left}
.mp-row:hover{background:var(--surface2)}
.mp-row[aria-current="true"]{background:var(--primary-light);border-left-color:var(--primary)}
.mp[data-mobile="true"] .mp-row[aria-current="true"]{background:none;border-left-color:transparent}
.mp-av{flex:none;width:42px;height:42px;border-radius:50%;display:grid;place-items:center;
font-weight:700;font-size:14px;color:#fff}
.mp-row-main{min-width:0;flex:1}
.mp-row-top,.mp-row-bot{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.mp-row-bot{margin-top:2px;align-items:center}
.mp-name{font-weight:600;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mp-time{font-size:12px;color:var(--muted);flex:none}
.mp-re{font-size:11.5px;color:var(--primary);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mp-preview{font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mp-row.unread .mp-preview{color:var(--text);font-weight:600}
.mp-badge{flex:none;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--primary);
color:#fff;font-size:11.5px;font-weight:700;display:grid;place-items:center}

.mp-thread{display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--surface2)}
.mp-thread-head{display:flex;align-items:center;gap:12px;padding:12px 18px;background:var(--surface);
border-bottom:1px solid var(--border)}
.mp-back{border:0;background:none;font-size:22px;padding:2px 8px 4px 0;line-height:1}
.mp-thread-head .mp-av{width:38px;height:38px;font-size:13px}
.mp-thread-name{font-weight:700;font-size:15px;line-height:1.2}
.mp-thread-sub{font-size:12.5px;color:var(--primary);font-weight:600}
.mp-msgs{flex:1;overflow-y:auto;padding:20px 22px;display:flex;flex-direction:column;gap:3px;min-height:0}
.mp[data-mobile="true"] .mp-msgs{padding:14px}
.mp-day{align-self:center;margin:14px 0 8px;padding:3px 12px;border-radius:999px;background:var(--surface);
border:1px solid var(--border);font-size:12px;color:var(--muted)}
.mp-b{max-width:min(68%,520px);padding:9px 13px;border-radius:16px;font-size:14.5px;line-height:1.45;
white-space:pre-wrap;overflow-wrap:anywhere}
.mp[data-mobile="true"] .mp-b{max-width:85%}
.mp-b.in{align-self:flex-start;background:var(--surface);border:1px solid var(--border);border-bottom-left-radius:5px}
.mp-b.out{align-self:flex-end;background:var(--primary);color:#fff;border-bottom-right-radius:5px}
.mp-b.gap{margin-top:10px}
.mp-meta{display:block;margin-top:3px;font-size:11px;opacity:.65;text-align:right}
.mp-sender{display:block;font-size:12px;font-weight:700;color:var(--primary);margin-bottom:2px}

.mp-composer{display:flex;gap:10px;align-items:flex-end;padding:12px 16px 6px;background:var(--surface);
border-top:1px solid var(--border)}
.mp-input{flex:1;resize:none;max-height:140px;padding:10px 14px;border:1px solid var(--border);
border-radius:14px;background:var(--surface2);color:var(--text);font:inherit;font-size:14.5px;line-height:1.4;outline:none}
.mp-input:focus{border-color:var(--primary)}
.mp-send{flex:none;height:42px;padding:0 18px;border:0;border-radius:12px;background:var(--primary);
color:#fff;font-weight:700;font-size:14px}
.mp-send:disabled{opacity:.45;cursor:not-allowed}
.mp-hint{padding:0 18px 8px;background:var(--surface);font-size:11.5px;color:var(--muted)}
.mp[data-mobile="true"] .mp-hint{display:none}

.mp-empty{margin:auto;text-align:center;padding:32px;max-width:340px}
.mp-empty-ic{width:64px;height:64px;margin:0 auto 14px;border-radius:50%;background:var(--primary-light);
display:grid;place-items:center;color:var(--primary)}
.mp-empty h4{margin:0 0 6px;font-family:'Bricolage Grotesque',inherit;font-size:16px}
.mp-empty p{margin:0 0 16px;font-size:14px;color:var(--muted);line-height:1.5}
.mp-cta{padding:9px 18px;border:0;border-radius:10px;background:var(--primary);color:#fff;font-weight:600}
.mp-sk{height:60px;margin:8px 16px;border-radius:10px;
background:linear-gradient(90deg,var(--surface2),var(--border),var(--surface2));background-size:200% 100%;
animation:mp-sh 1.4s linear infinite}
@keyframes mp-sh{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.mp-sk{animation:none}}
`;

const PALETTE = ['#1a6b45', '#2f6f8f', '#8a5a2b', '#6b4f9e', '#a24b5b', '#3f7a6d', '#5b6b2a'];
const colorFor = (s = '') => PALETTE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
const initials = (n = '?') => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const clock = d => new Date(d).toLocaleTimeString('en-KE', { hour: 'numeric', minute: '2-digit' });
const yesterday = () => { const y = new Date(); y.setDate(y.getDate() - 1); return y; };

function listTime(d) {
  if (!d) return '';
  const dt = new Date(d), now = new Date();
  if (sameDay(dt, now)) return clock(dt);
  if (sameDay(dt, yesterday())) return 'Yesterday';
  return dt.toLocaleDateString('en-KE', dt.getFullYear() === now.getFullYear()
    ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

function dayLabel(d) {
  const dt = new Date(d);
  if (sameDay(dt, new Date())) return 'Today';
  if (sameDay(dt, yesterday())) return 'Yesterday';
  return dt.toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long' });
}

const Avatar = ({ name }) => (
  <div className="mp-av" style={{ background: colorFor(name) }} aria-hidden="true">{initials(name)}</div>
);

export default function MessagesPanel({
  conversations = [], active = null, messages = [], meId,
  isMobile = false, loadingList = false, loadingThread = false, sending = false,
  onSelect = () => {}, onBack = () => {}, onSend = () => {}, onNew = () => {},
  // Optional extras (the tenant portal uses these; the staff page needs none):
  isMine = (m) => m.sender_id === meId && m.sender_type === 'user',   // which side a bubble sits on
  listAction = null,       // node shown beside the list title, e.g. a "+ New" button
  height = null,           // override the panel height, e.g. 'calc(100vh - 262px)'
  listWidth = null,        // desktop list column width, e.g. '280px'
  emptyHint = 'Message a tenant or a member of staff to get started.',
}) {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const msgsRef = useRef(null);
  const inputRef = useRef(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...conversations].sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));
    return q ? sorted.filter(c => `${c.other_name || ''} ${c.last_message || ''}`.toLowerCase().includes(q)) : sorted;
  }, [conversations, query]);

  // Scroll only the thread itself. (scrollIntoView also scrolled the whole page, which made it jump on every refresh.)
  useEffect(() => {
    const el = msgsRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, active?.id, loadingThread]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }, [draft]);

  async function submit() {
    const text = draft.trim();
    if (!text || sending) return;
    setDraft('');
    try { await onSend(text); } catch { setDraft(text); }
  }

  const n = conversations.length;
  const name = active?.other_name || 'Conversation';

  return (
    <>
      <style>{STYLES}</style>
      <div className="mp" data-mobile={isMobile} data-open={active ? 'true' : 'false'}
        style={{ ...(height ? { height } : null), ...(listWidth ? { '--mp-list-w': listWidth } : null) }}>
        {/* Conversation list */}
        <aside className="mp-list" aria-label="Conversations">
          <div className="mp-list-head">
            <div className="mp-list-title">
              <h3>Conversations</h3>
              <div className="mp-list-title-r">
                <span>{n} {n === 1 ? 'conversation' : 'conversations'}</span>
                {listAction}
              </div>
            </div>
            <input className="mp-search" type="search" value={query} placeholder="Search by name or message"
              onChange={e => setQuery(e.target.value)} aria-label="Search conversations" />
          </div>

          <div className="mp-scroll">
            {loadingList && [0, 1, 2, 3].map(i => <div className="mp-sk" key={i} />)}

            {!loadingList && n === 0 && (
              <div className="mp-empty">
                <h4>No conversations yet</h4>
                <p>{emptyHint}</p>
                <button className="mp-cta" onClick={e => { e.stopPropagation(); onNew(); }}>New message</button>
              </div>
            )}

            {!loadingList && n > 0 && filtered.length === 0 && (
              <div className="mp-empty"><p>No conversations match “{query}”.</p></div>
            )}

            {filtered.map(c => {
              const unread = parseInt(c.unread_count || 0);
              const label = c.other_name || 'Unknown';
              return (
                <button key={c.id} className={`mp-row${unread ? ' unread' : ''}`}
                  aria-current={active?.id === c.id} onClick={() => onSelect(c.id)}>
                  <Avatar name={label} />
                  <div className="mp-row-main">
                    <div className="mp-row-top">
                      <span className="mp-name">{label}</span>
                      <span className="mp-time">{listTime(c.last_message_at)}</span>
                    </div>
                    {c.notice_title && <div className="mp-re">Re: {c.notice_title}</div>}
                    <div className="mp-row-bot">
                      <span className="mp-preview">{c.last_message || 'No messages yet'}</span>
                      {unread > 0 && <span className="mp-badge" aria-label={`${unread} unread`}>{unread}</span>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Thread */}
        <section className="mp-thread" aria-label="Messages">
          {!active ? (
            <div className="mp-empty">
              <div className="mp-empty-ic" aria-hidden="true">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
                </svg>
              </div>
              <h4>Pick a conversation</h4>
              <p>Choose someone from the list to read and reply, or start a new message.</p>
              <button className="mp-cta" onClick={e => { e.stopPropagation(); onNew(); }}>New message</button>
            </div>
          ) : (
            <>
              <header className="mp-thread-head">
                {isMobile && <button className="mp-back" onClick={onBack} aria-label="Back to conversations">←</button>}
                <Avatar name={name} />
                <div>
                  <div className="mp-thread-name">{name}</div>
                  {active.notice_title && <div className="mp-thread-sub">Re: {active.notice_title}</div>}
                </div>
              </header>

              <div className="mp-msgs" role="log" aria-live="polite" ref={msgsRef}>
                {loadingThread && messages.length === 0 && <div className="mp-sk" />}
                {!loadingThread && messages.length === 0 && (
                  <div className="mp-empty"><p>No messages yet. Say hello to {name.split(' ')[0]}.</p></div>
                )}
                {messages.map((m, i) => {
                  const prev = messages[i - 1];
                  const isMe = isMine(m);
                  const newDay = !prev || !sameDay(prev.created_at, m.created_at);
                  const prevMe = prev && isMine(prev);
                  const first = newDay || prevMe !== isMe || prev.sender_name !== m.sender_name;
                  return (
                    <div key={m.id} style={{ display: 'contents' }}>
                      {newDay && <div className="mp-day">{dayLabel(m.created_at)}</div>}
                      <div className={`mp-b ${isMe ? 'out' : 'in'}${first && !newDay ? ' gap' : ''}`}>
                        {!isMe && first && m.sender_name && <span className="mp-sender">{m.sender_name}</span>}
                        {m.body}
                        <span className="mp-meta">{clock(m.created_at)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mp-composer">
                <textarea ref={inputRef} className="mp-input" rows={1} value={draft}
                  placeholder={`Message ${name.split(' ')[0]}`} aria-label="Write a message"
                  onChange={e => setDraft(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
                <button className="mp-send" onClick={submit} disabled={!draft.trim() || sending}>
                  {sending ? 'Sending…' : 'Send'}
                </button>
              </div>
              <div className="mp-hint">Enter to send, Shift + Enter for a new line</div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
