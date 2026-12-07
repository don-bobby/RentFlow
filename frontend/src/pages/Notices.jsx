import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import API from '../services/api';
import { useAuth } from '../context/AuthContext';
import Icon, { IconInline } from '../components/Icon';
import MessagesPanel from '../components/MessagesPanel';

// ── Responsive hook (matches the one used in Layout.jsx) ──────────────────────
function useBreakpoint() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => {
    const fn = () => setW(window.innerWidth);
    window.addEventListener('resize', fn);
    return () => window.removeEventListener('resize', fn);
  }, []);
  return { isMobile: w < 768 };
}

const PRIORITY = {
  info:    { label: 'Info',    bg: 'var(--blue-light)',   color: 'var(--blue)',    icon: 'ℹ️' },
  warning: { label: 'Warning', bg: 'var(--amber-light)',  color: 'var(--amber)',   icon: '⚠️' },
  urgent:  { label: 'Urgent',  bg: 'var(--red-light)',    color: 'var(--red)',     icon: '🚨' },
};

const labelStyle = { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.4px' };
const inputStyle = { width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 14, color: 'var(--text)', outline: 'none', boxSizing: 'border-box' };

export default function Notices({ defaultTab = 'notices' }) {
  const location = useLocation();
  const { isMobile } = useBreakpoint();
  const [tab,           setTab]           = useState(defaultTab); // notices | messages
  const [notices,       setNotices]       = useState([]);
  const [conversations, setConversations] = useState([]);
  const [activeConv,    setActiveConv]    = useState(null);
  const [messages,      setMessages]      = useState([]);
  const [loadingThread,  setLoadingThread]  = useState(false);
  const [sending,        setSending]        = useState(false);
  const [plots,         setPlots]         = useState([]);
  const [houses,        setHouses]        = useState([]);
  const [tenants,       setTenants]       = useState([]);
  const [users,         setUsers]         = useState([]);
  const [loading,       setLoading]       = useState(true);
  const [modal,         setModal]         = useState(false);
  const [newConvModal,  setNewConvModal]  = useState(false);
  const [newConvTarget, setNewConvTarget] = useState({ id: '', type: 'tenant' });
  const [form,          setForm]          = useState({ title: '', body: '', priority: 'info', target_type: 'property', target_id: '', expires_at: '' });
  const [saving,        setSaving]        = useState(false);
  const [error,         setError]         = useState('');
  const pollRef        = useRef(null);
  const activeIdRef    = useRef(null);   // which conversation is open right now (guards against late responses)
  const lastSendRef    = useRef(0);      // when the last message was sent (a poll started before it must not overwrite it)
  const handledNavRef  = useRef(null);   // which navigation (location.key) already opened its conversation
  const { user: me, can } = useAuth();
  const canPost = can('notices.create');

  async function load() {
    setLoading(true);
    try {
      const [nr, cr, pr, hr, tr, ur] = await Promise.all([
        API.get('/notices'),
        API.get('/notices/conversations'),
        API.get('/plots'),
        API.get('/houses'),
        API.get('/tenants'),
        API.get('/notices/contacts'),
      ]);
      setNotices(nr.data.data || []);
      setConversations(cr.data.data || []);
      setPlots(Array.isArray(pr.data) ? pr.data : pr.data.data || []);
      setHouses(Array.isArray(hr.data) ? hr.data : hr.data.data || []);
      setTenants(Array.isArray(tr.data) ? tr.data : tr.data.data || []);
      setUsers(Array.isArray(ur.data) ? ur.data : ur.data.data || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, []);

  // If we arrived here from the Chats panel with a specific conversation to open, select it
  // Runs once per navigation: openConversation() refreshes `conversations`, and without this
  // guard that re-triggered this effect forever, snapping back to the same conversation.
  useEffect(() => {
    const wantedId = location.state?.conversationId;
    if (!wantedId || conversations.length === 0 || handledNavRef.current === location.key) return;
    const conv = conversations.find(c => c.id === wantedId);
    if (conv) {
      handledNavRef.current = location.key;
      setTab('messages');
      openConversation(conv);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, location.state, location.key]);

  // Poll for new messages when a conversation is open
  useEffect(() => {
    const id = activeConv?.id;
    if (!id) { clearInterval(pollRef.current); return; }
    pollRef.current = setInterval(async () => {
      const startedAt = Date.now();
      try {
        const res = await API.get(`/notices/conversations/${id}/messages`);
        // Ignore the answer if the user switched conversation, or sent a message, while it was in flight.
        if (activeIdRef.current !== id || lastSendRef.current > startedAt) return;
        const fresh = res.data.data || [];
        setMessages(prev => (
          prev.length === fresh.length && prev[prev.length - 1]?.id === fresh[fresh.length - 1]?.id ? prev : fresh
        ));
      } catch (e) { /* a missed poll is fine, the next one will catch up */ }
    }, 8000);
    return () => clearInterval(pollRef.current);
  }, [activeConv?.id]);

  async function openConversation(conv) {
    const switching = activeIdRef.current !== conv.id;
    activeIdRef.current = conv.id;
    setActiveConv(conv);
    if (switching) { setMessages([]); setLoadingThread(true); }   // only blank the thread when moving to a different person
    try {
      const [msgRes, crRes] = await Promise.all([
        API.get(`/notices/conversations/${conv.id}/messages`),
        API.get('/notices/conversations'),
      ]);
      if (activeIdRef.current !== conv.id) return;                // user already clicked someone else
      setMessages(msgRes.data.data || []);
      const updated = crRes.data.data || [];
      setConversations(updated);
      // Update activeConv with full data from refreshed list
      const full = updated.find(c => c.id === conv.id);
      if (full) setActiveConv(full);
    } catch (e) { console.error(e); }
    finally { if (activeIdRef.current === conv.id) setLoadingThread(false); }
  }

  async function sendMessage(text) {
    if (!text || !activeConv) return;
    setSending(true);
    try {
      const res = await API.post(`/notices/conversations/${activeConv.id}/messages`, { body: text });
      lastSendRef.current = Date.now();
      const sent = res.data.data;
      setMessages(m => (sent && m.some(x => x.id === sent.id) ? m : [...m, sent]));
      // Update conversation list
      setConversations(cs => cs.map(c => c.id === activeConv.id ? { ...c, last_message: text, last_message_at: new Date().toISOString() } : c));
    } catch (e) {
      console.error(e);
      throw e; // lets MessagesPanel put the text back in the box
    } finally { setSending(false); }
  }

  async function postNotice() {
    setSaving(true); setError('');
    try {
      // form.expires_at comes from a plain <input type="date">, e.g. "2026-10-02",
      // with no time component. Sent as-is, that becomes midnight at the START
      // of that day — meaning a notice "expiring" today is already expired the
      // moment it's posted, any time after 00:00. Treat the picked date as
      // valid through the END of that day instead.
      const payload = {
        ...form,
        target_id: form.target_id || null,
        expires_at: form.expires_at ? `${form.expires_at}T23:59:59` : null,
      };
      const res = await API.post('/notices', payload);
      setNotices(n => [res.data.data, ...n]);
      setModal(false);
      setForm({ title: '', body: '', priority: 'info', target_type: 'property', target_id: '', expires_at: '' });
    } catch (e) { setError(e.response?.data?.error || 'Failed to post notice.'); }
    finally { setSaving(false); }
  }

  async function deleteNotice(id) {
    if (!window.confirm('Delete this notice?')) return;
    await API.delete(`/notices/${id}`);
    setNotices(n => n.filter(x => x.id !== id));
  }

  async function startNewConversation() {
    if (!newConvTarget.id) return;
    try {
      const res = await API.post('/notices/conversations/new', { recipient_id: newConvTarget.id, recipient_type: newConvTarget.type });
      setNewConvModal(false);
      setTab('messages');
      // Reload conversations then open the new one
      const cr = await API.get('/notices/conversations');
      const updatedConvs = cr.data.data || [];
      setConversations(updatedConvs);
      const newConv = updatedConvs.find(c => c.id === res.data.conversation_id);
      if (newConv) {
        openConversation(newConv);
      } else {
        // fallback — open by id directly
        setActiveConv({ id: res.data.conversation_id, other_name: newConvTarget.type === 'tenant'
          ? tenants.find(t => String(t.id) === String(newConvTarget.id))?.full_name || 'Tenant'
          : users.find(u => String(u.id) === String(newConvTarget.id))?.name || 'Staff' });
        const mr = await API.get(`/notices/conversations/${res.data.conversation_id}/messages`);
        setMessages(mr.data.data || []);
      }
    } catch (e) { console.error(e); }
  }

  const targetOptions = () => {
    if (form.target_type === 'property') return plots.map(p => ({ id: p.id, label: p.name }));
    if (form.target_type === 'unit')     return houses.map(h => ({ id: h.id, label: `Unit ${h.unit_number}` }));
    if (form.target_type === 'tenant')   return tenants.filter(t => t.is_active).map(t => ({ id: t.id, label: t.full_name }));
    return [];
  };

  const totalUnread = conversations.reduce((s, c) => s + parseInt(c.unread_count || 0), 0);

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', marginBottom: isMobile ? 16 : 24, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'Bricolage Grotesque', fontSize: isMobile ? 20 : 26, fontWeight: 700, marginBottom: 4 }}>
            {tab === 'notices' ? 'Notice Board' : 'Messages'}
          </h1>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            {tab === 'notices' ? `${notices.length} notices posted` : `${conversations.length} ${conversations.length === 1 ? 'conversation' : 'conversations'}`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {tab === 'notices' && canPost && (
            <button onClick={() => { setModal(true); setError(''); }}
              style={{ padding: isMobile ? '9px 14px' : '10px 18px', borderRadius: 10, border: 'none', background: 'var(--primary)', color: '#fff', fontWeight: 600, fontSize: isMobile ? 13 : 14, cursor: 'pointer' }}>
              + Post Notice
            </button>
          )}
          {tab === 'messages' && (
            <button onClick={() => setNewConvModal(true)}
              style={{ padding: isMobile ? '9px 14px' : '10px 18px', borderRadius: 10, border: 'none', background: 'var(--primary)', color: '#fff', fontWeight: 600, fontSize: isMobile ? 13 : 14, cursor: 'pointer' }}>
              + New Message
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: isMobile ? 16 : 24, background: 'var(--surface2)', borderRadius: 12, padding: 4, width: 'fit-content' }}>
        {[
          { key: 'notices',  label: 'Notices' },
          { key: 'messages', label: `Messages${totalUnread > 0 ? ` (${totalUnread})` : ''}` },
        ].map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} style={{
            padding: isMobile ? '7px 14px' : '8px 20px', borderRadius: 10, border: 'none', fontWeight: 600, fontSize: isMobile ? 13 : 14, cursor: 'pointer',
            background: tab === t.key ? 'var(--surface)' : 'transparent',
            color: tab === t.key ? 'var(--text)' : 'var(--muted)',
            boxShadow: tab === t.key ? 'var(--shadow)' : 'none',
          }}>{t.label}</button>
        ))}
      </div>

      {/* ── NOTICES TAB ── */}
      {tab === 'notices' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {loading ? (
            <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>Loading...</div>
          ) : notices.length === 0 ? (
            <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}><Icon name="📢" size={40} /></div>
              <p>No notices yet. Post one to notify your tenants.</p>
            </div>
          ) : notices.map(n => {
            const p = PRIORITY[n.priority] || PRIORITY.info;
            // Staff still see expired notices (kept as history, same as
            // before) but they used to render identically to a live one —
            // same colors, no indication the expiry date had passed. Dim
            // the card and badge it explicitly instead.
            const expired = !!n.is_expired;
            return (
              <div key={n.id} style={{ background: 'var(--surface)', border: `1px solid var(--border)`, borderLeft: `4px solid ${p.color}`, borderRadius: 12, padding: isMobile ? '13px 14px' : '16px 20px', boxShadow: 'var(--shadow)', opacity: expired ? 0.6 : 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ background: p.bg, color: p.color, padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 700 }}><IconInline name={p.icon} size={13} gap={4} />{p.label}</span>
                    <span style={{ background: 'var(--surface2)', color: 'var(--muted)', padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 600, textTransform: 'capitalize' }}>
                      {n.target_type === 'all' ? 'Everyone' : n.target_type === 'staff' ? 'Staff Only' : n.target_type === 'property' ? 'Property' : n.target_type === 'unit' ? 'Unit' : 'Individual'}
                    </span>
                    {expired && (
                      <span style={{ background: 'var(--surface2)', color: 'var(--muted)', padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 700, border: '1px solid var(--border)' }}><IconInline name="⏳" size={14} />Expired</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{parseInt(n.read_count || 0)} read</span>
                    {(canPost && n.author_id === me?.id) || me?.role === 'admin' || me?.role === 'super_admin' ? (
                      <button onClick={() => deleteNotice(n.id)} style={{ padding: '3px 10px', borderRadius: 6, border: 'none', background: 'var(--red-light)', color: 'var(--red)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Delete</button>
                    ) : null}
                  </div>
                </div>
                <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 16, marginBottom: 6 }}>{n.title}</div>
                <div style={{ fontSize: 14, color: 'var(--muted)', lineHeight: 1.6, marginBottom: 8 }}>{n.body}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Posted by {n.author_name} · {new Date(n.created_at).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}
                  {n.expires_at && ` · ${expired ? 'Expired' : 'Expires'} ${new Date(n.expires_at).toLocaleDateString('en-KE')}`}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── MESSAGES TAB ── */}
      {tab === 'messages' && (
        <MessagesPanel
          conversations={conversations}
          active={activeConv}
          messages={messages}
          meId={me?.id}
          isMobile={isMobile}
          loadingList={loading}
          loadingThread={loadingThread}
          sending={sending}
          onSelect={id => { const c = conversations.find(x => x.id === id); if (c) openConversation(c); }}
          onBack={() => { activeIdRef.current = null; setActiveConv(null); }}
          onSend={sendMessage}
          onNew={() => setNewConvModal(true)}
        />
      )}


      {/* ── Post Notice Modal ── */}
      {modal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, padding: isMobile ? 18 : 28, width: '100%', maxWidth: 520, boxShadow: 'var(--shadow-lg)', maxHeight: '90vh', overflowY: 'auto' }}>
            <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 18, marginBottom: 20 }}><IconInline name="📢" size={14} />Post Notice</h2>
            {error && <div style={{ background: 'var(--red-light)', color: 'var(--red)', padding: '9px 14px', borderRadius: 8, marginBottom: 14, fontSize: 13 }}>{error}</div>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={labelStyle}>Title</label>
                <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  placeholder="e.g. Water Interruption Notice" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Message</label>
                <textarea value={form.body} onChange={e => setForm(f => ({ ...f, body: e.target.value }))}
                  placeholder="Write your notice here..." rows={4}
                  style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.6 }} />
              </div>
              <div>
                <label style={labelStyle}>Priority</label>
                <select value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))} style={inputStyle}>
                  <option value="info">ℹ️ Info</option>
                  <option value="warning">Warning</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Send To</label>
                <select value={form.target_type} onChange={e => setForm(f => ({ ...f, target_type: e.target.value, target_id: '' }))} style={inputStyle}>
                  {me?.role !== 'caretaker' && <option value="all">Everyone (all staff and tenants)</option>}
                  {me?.role !== 'caretaker' && <option value="staff">Staff Only (admin, agents, landlords — never caretakers or tenants)</option>}
                  <option value="property">Specific Property{me?.role === 'caretaker' ? ' (your assigned plot)' : ''}</option>
                  <option value="unit">Specific Unit{me?.role === 'caretaker' ? ' (on your assigned plot)' : ''}</option>
                  {me?.role !== 'caretaker' && <option value="tenant">Individual Tenant</option>}
                </select>
              </div>
              {form.target_type !== 'all' && form.target_type !== 'staff' && (
                <div>
                  <label style={labelStyle}>{form.target_type === 'property' ? 'Select Property' : form.target_type === 'unit' ? 'Select Unit' : 'Select Tenant'}</label>
                  <select value={form.target_id} onChange={e => setForm(f => ({ ...f, target_id: e.target.value }))} style={inputStyle}>
                    <option value="">— Select —</option>
                    {targetOptions().map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label style={labelStyle}>Expiry Date (optional)</label>
                <input type="date" value={form.expires_at} onChange={e => setForm(f => ({ ...f, expires_at: e.target.value }))} style={inputStyle} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 24, justifyContent: 'flex-end' }}>
              <button onClick={() => setModal(false)} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Cancel</button>
              <button onClick={postNotice} disabled={saving} style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: 'var(--primary)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
                {saving ? 'Posting...' : 'Post Notice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── New Conversation Modal ── */}
      {newConvModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, padding: isMobile ? 18 : 28, width: '100%', maxWidth: 420, boxShadow: 'var(--shadow-lg)' }}>
            <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 18, marginBottom: 20 }}><IconInline name="💬" size={14} />New Message</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={labelStyle}>Message To</label>
                <select value={newConvTarget.type} onChange={e => setNewConvTarget(t => ({ ...t, type: e.target.value, id: '' }))} style={inputStyle}>
                  <option value="tenant">Tenant</option>
                  <option value="user">Staff (Admin / Agent / Landlord / Caretaker)</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Select {newConvTarget.type === 'tenant' ? 'Tenant' : 'Staff Member'}</label>
                <select value={newConvTarget.id} onChange={e => setNewConvTarget(t => ({ ...t, id: e.target.value }))} style={inputStyle}>
                  <option value="">— Select —</option>
                  {newConvTarget.type === 'tenant'
                    ? tenants.filter(t => t.is_active).map(t => <option key={t.id} value={t.id}>{t.full_name} — {t.phone}</option>)
                    : users.filter(u => u.id !== me?.id).map(u => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 24, justifyContent: 'flex-end' }}>
              <button onClick={() => setNewConvModal(false)} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Cancel</button>
              <button onClick={startNewConversation} disabled={!newConvTarget.id} style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: 'var(--primary)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
                Start Chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
