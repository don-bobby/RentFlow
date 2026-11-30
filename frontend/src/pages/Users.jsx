import { useState, useEffect, useMemo } from 'react';
import API from '../services/api';
import { useAuth } from '../context/AuthContext';
import Icon, { IconInline, Caret } from '../components/Icon';

const labelStyle = { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.4px' };

const AVATAR_COLORS = ['#1b6b45', '#2563eb', '#16a34a', '#d97706', '#dc2626', '#0891b2', '#db2777'];
function initialsAvatar(name) {
  const clean = (name || '?').trim();
  const parts = clean.split(/\s+/);
  const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) % AVATAR_COLORS.length;
  return { initials, color: AVATAR_COLORS[hash] };
}
const inputStyle = { width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 14, color: 'var(--text)', outline: 'none', boxSizing: 'border-box' };

// Turns a raw "category.action" permission string (e.g. "reports.unpaid_rent")
// into something an admin can actually read without knowing the codebase:
// a plain-English group label ("Reports") and a plain-English action label
// ("Unpaid rent"). This is a formatting pass over whatever permissions the
// backend returns — not a hardcoded permission list — so a new permission
// added on the backend shows up here automatically, grouped under its
// category, without this file needing an update.
const PERMISSION_CATEGORY_LABELS = {
  plots: 'Properties',
  houses: 'Units',
  tenants: 'Tenants',
  payments: 'Payments',
  maintenance: 'Maintenance',
  expenses: 'Expenses',
  deposits: 'Deposits',
  notices: 'Notices',
  messages: 'Messages',
  users: 'Users',
  reports: 'Reports',
  listings: 'Listings',
  system: 'System',
};
function describePermission(permission) {
  const [category, ...rest] = permission.split('.');
  const action = rest.join(' ').replace(/_/g, ' ');
  const categoryLabel = PERMISSION_CATEGORY_LABELS[category] || (category.charAt(0).toUpperCase() + category.slice(1));
  const actionLabel = action ? action.charAt(0).toUpperCase() + action.slice(1) : permission;
  return { categoryLabel, actionLabel };
}
// Groups a flat, sorted list of permission strings into
// [{ categoryLabel, permissions: [{ value, actionLabel }] }], ordered by
// category label so the dropdown reads as one coherent list of areas
// instead of an alphabetical jumble of unrelated keys.
function groupPermissions(permissions) {
  const groups = new Map();
  for (const permission of permissions) {
    const { categoryLabel, actionLabel } = describePermission(permission);
    if (!groups.has(categoryLabel)) groups.set(categoryLabel, []);
    groups.get(categoryLabel).push({ value: permission, actionLabel });
  }
  return Array.from(groups, ([categoryLabel, items]) => ({ categoryLabel, permissions: items }))
    .sort((a, b) => a.categoryLabel.localeCompare(b.categoryLabel));
}

export default function Users() {
  const [users,        setUsers]        = useState([]);
  const [plots,        setPlots]        = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [modal,        setModal]        = useState(null); // 'create' | 'edit' | 'plots'
  const [selected,     setSelected]     = useState(null);
  const [caretakerPlots,    setCaretakerPlots]    = useState([]); // plots assigned to selected caretaker
  const [plotCaretakers,    setPlotCaretakers]    = useState({}); // map of plot_id -> caretaker name
  const [addingPlot,   setAddingPlot]   = useState('');
  const [saving,       setSaving]       = useState(false);
  const [error,        setError]        = useState('');
  const [msg,          setMsg]          = useState('');
  const [search,       setSearch]       = useState('');
  const [roleFilter,   setRoleFilter]   = useState('all');
  const [pendingOnly,  setPendingOnly]  = useState(false); // driven by ?filter=pending
  const [approveTarget, setApproveTarget] = useState(null); // landlord being approved in the modal
  const [form,         setForm]         = useState({ name: '', email: '', password: '', role: 'caretaker', phone: '', plot_id: '' });

  // Per-user-per-property permission overrides (admin only). `modal ===
  // 'permissions'` reuses the existing `selected` user state above.
  const [allPermissions, setAllPermissions] = useState([]); // distinct permission strings, for the "Add override" dropdown
  const [permData,       setPermData]       = useState(null); // { profile, defaults, overrides } for the selected user
  const [permLoading,    setPermLoading]    = useState(false);
  const [newOverride,    setNewOverride]    = useState({ plot_id: '', permission: '', effect: 'grant', reason: '' });
  // Same `allPermissions` list, reshaped into labeled groups for the "Add
  // override" dropdown (see groupPermissions/describePermission above) —
  // recomputed only when the available permission set actually changes.
  const groupedPermissions = useMemo(() => groupPermissions(allPermissions), [allPermissions]);

  // Overview panel (landlord & caretaker rows only — declutters their row
  // down to one button instead of a row of inline Suspend/Agent/Reset/
  // Permissions controls). `modal === 'overview'` reuses `selected`.
  // `overview` = { role, properties, collected_month?, outstanding?,
  // open_maintenance? } from GET /users/:id/overview; `overviewOverrides` =
  // that same user's permission overrides, fetched alongside it so the
  // panel can show a one-line summary without duplicating the full
  // Permissions modal's logic.
  const [overview,          setOverview]          = useState(null);
  const [overviewOverrides, setOverviewOverrides]  = useState([]);
  const [overviewLoading,   setOverviewLoading]    = useState(false);
  // Editing the person's own name/email/phone from inside the panel — the
  // backend already had PATCH /users/:id/profile for this (admins can edit
  // anyone), it just wasn't wired into the Users page UI before.
  const [editingProfile, setEditingProfile] = useState(false);
  const [editForm,       setEditForm]       = useState({ name: '', email: '', phone: '' });

  const { user: me, can } = useAuth();
  const isAdmin = me?.role === 'admin' || me?.role === 'super_admin';
  const isAgent = me?.role === 'agent';

  // Same floor the backend enforces (routes/auth.js) — kept here only so the
  // dropdown doesn't even offer them; the backend is what actually stops it.
  const NEVER_GRANTABLE = ['system.manage_roles', 'system.manage_permissions', 'users.create_super_admin'];
  // Only these roles can have an override at all — admin/super_admin are
  // always fully trusted and never go through this system.
  const OVERRIDABLE_ROLES = ['agent', 'landlord', 'caretaker'];

  async function load() {
    setLoading(true);
    try {
      const [ur, pr] = await Promise.all([API.get('/auth/users'), API.get('/plots')]);
      setUsers(Array.isArray(ur.data) ? ur.data : (ur.data.data || []));
      setPlots(Array.isArray(pr.data) ? pr.data : (pr.data.data || []));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  // The "Add override" dropdown needs the full set of permission strings
  // that exist anywhere in the system. The role-permissions matrix
  // (GET /auth/role-permissions) already has one row per (profile,
  // permission), so the distinct permission values out of that are exactly
  // the list we want — admin-only endpoint, so only fetch it for admins.
  useEffect(() => {
    if (!isAdmin) return;
    API.get('/auth/role-permissions')
      .then(res => {
        const rows = res.data.data || [];
        const names = Array.from(new Set(rows.map(r => r.permission))).filter(p => !NEVER_GRANTABLE.includes(p)).sort();
        setAllPermissions(names);
      })
      .catch(() => setAllPermissions([]));
  }, [isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openPermissions(user) {
    setSelected(user);
    setError('');
    setNewOverride({ plot_id: '', permission: '', effect: 'grant', reason: '' });
    setModal('permissions');
    setPermLoading(true);
    try {
      const res = await API.get(`/auth/users/${user.id}/permission-overrides`);
      setPermData(res.data.data);
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to load permissions.');
      setPermData(null);
    } finally {
      setPermLoading(false);
    }
  }

  async function openOverview(user) {
    setSelected(user);
    setError('');
    setModal('overview');
    setEditingProfile(false);
    setEditForm({ name: user.name || '', email: user.email || '', phone: user.phone || '' });
    setOverviewLoading(true);
    try {
      const [ov, ovr] = await Promise.all([
        API.get(`/auth/users/${user.id}/overview`),
        API.get(`/auth/users/${user.id}/permission-overrides`),
      ]);
      setOverview(ov.data.data);
      setOverviewOverrides(ovr.data.data?.overrides || []);
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to load overview.');
      setOverview(null);
      setOverviewOverrides([]);
    } finally {
      setOverviewLoading(false);
    }
  }

  async function refreshPermData() {
    if (!selected) return;
    try {
      const res = await API.get(`/auth/users/${selected.id}/permission-overrides`);
      setPermData(res.data.data);
    } catch (e) { setError(e.response?.data?.error || 'Failed to refresh permissions.'); }
  }

  async function handleAddOverride() {
    if (!newOverride.permission) return;
    setSaving(true); setError('');
    try {
      await API.post(`/auth/users/${selected.id}/permission-overrides`, {
        plot_id: newOverride.plot_id || null,
        permission: newOverride.permission,
        effect: newOverride.effect,
        reason: newOverride.reason.trim() || null,
      });
      setNewOverride({ plot_id: '', permission: '', effect: 'grant', reason: '' });
      await refreshPermData();
    } catch (e) { setError(e.response?.data?.error || 'Failed to add override.'); }
    finally { setSaving(false); }
  }

  async function handleRemoveOverride(overrideId) {
    setError('');
    try {
      await API.delete(`/auth/users/${selected.id}/permission-overrides/${overrideId}`);
      await refreshPermData();
    } catch (e) { setError(e.response?.data?.error || 'Failed to remove override.'); }
  }

  useEffect(() => { load(); }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Support /users?filter=pending (e.g. from the dashboard's pending-landlords alert)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('filter') === 'pending') {
      setRoleFilter('landlord');
      setPendingOnly(true);
    }
  }, []);

  function clearPendingFilter() {
    setPendingOnly(false);
    window.history.replaceState({}, '', window.location.pathname);
  }

  async function handleCreate() {
    setSaving(true); setError('');
    try {
      await API.post('/auth/users', form);
      await load();
      setModal(null);
      setMsg('User created successfully.');
      setTimeout(() => setMsg(''), 3000);
    } catch (e) { setError(e.response?.data?.error || 'Failed to create user.'); }
    finally { setSaving(false); }
  }

  function openApprove(user) {
    setApproveTarget(user);
    setError('');
    setModal('approve');
  }

  async function handleApprove() {
    if (!approveTarget) return;
    setSaving(true); setError('');
    try {
      await API.patch(`/auth/users/${approveTarget.id}/approve`);
      setUsers(us => us.map(u => u.id === approveTarget.id ? { ...u, is_approved: true } : u));
      // The sidebar/topbar "pending landlords" badge (Layout.jsx) only
      // otherwise refreshes on a 30s poll — fire this so it updates
      // immediately instead of looking stale right after an approval.
      window.dispatchEvent(new Event('pending-landlords-changed'));
      setModal(null);
      setApproveTarget(null);
      setMsg('Landlord approved.');
      setTimeout(() => setMsg(''), 3000);
    } catch (e) { setError(e.response?.data?.error || 'Failed to approve.'); }
    finally { setSaving(false); }
  }

  async function handleReject(user) {
    const extra = user.role === 'agent'
      ? ' Every property they manage will become self-managed and will NOT be reassigned automatically if you reactivate this agent.'
      : '';
    if (!window.confirm(`Suspend ${user.name}? They will lose access until re-approved.${extra}`)) return;
    try {
      await API.patch(`/auth/users/${user.id}/reject`);
      setUsers(us => us.map(u => {
        if (u.id === user.id) return { ...u, is_approved: false };
        if (user.role === 'agent' && u.agent_id === user.id) return { ...u, agent_id: null };
        return u;
      }));
      // Suspending a landlord puts them back into "pending" — refresh the
      // sidebar/topbar badge immediately rather than waiting on its poll.
      if (user.role === 'landlord') window.dispatchEvent(new Event('pending-landlords-changed'));
    } catch (e) { alert(e.response?.data?.error || 'Failed to suspend user.'); }
  }

  // Reactivate a suspended agent (landlords use the Approve modal instead).
  async function handleReactivate(user) {
    if (!window.confirm(`Reactivate ${user.name}? They will be able to log in again.`)) return;
    try {
      await API.patch(`/auth/users/${user.id}/approve`, { agent_id: null });
      setUsers(us => us.map(u => u.id === user.id ? { ...u, is_approved: true } : u));
    } catch (e) { alert(e.response?.data?.error || 'Failed to reactivate user.'); }
  }

  async function handleResetPassword(user) {
    if (!window.confirm(`Reset ${user.name}'s password to RentFlow@123?`)) return;
    try {
      await API.patch(`/auth/users/${user.id}/reset-password`);
      setMsg(`Password reset for ${user.name}.`);
      setTimeout(() => setMsg(''), 3000);
    } catch (e) { alert(e.response?.data?.error || 'Failed to reset password.'); }
  }

  async function handleDeleteUser(user) {
    if (!window.confirm(`Permanently delete ${user.name} (${user.email})? This cannot be undone.\n\nTo only stop them logging in, use Suspend instead.`)) return;
    try {
      await API.delete(`/auth/users/${user.id}`);
      setUsers(us => us.filter(u => u.id !== user.id));
      setSelected(null);
      setModal(null);
      setMsg(`${user.name} was deleted.`);
      setTimeout(() => setMsg(''), 3000);
    } catch (e) { alert(e.response?.data?.error || 'Failed to delete user.'); }
  }

  async function handleSaveProfile() {
    if (!selected) return;
    if (!editForm.name.trim() || !editForm.email.trim()) { setError('Name and email are required.'); return; }
    setSaving(true); setError('');
    try {
      const res = await API.patch(`/auth/users/${selected.id}/profile`, {
        name: editForm.name.trim(),
        email: editForm.email.trim(),
        phone: editForm.phone.trim(),
      });
      const updated = res.data.user;
      setUsers(us => us.map(u => u.id === updated.id ? { ...u, ...updated } : u));
      setSelected(s => ({ ...s, ...updated }));
      setEditingProfile(false);
      setMsg('Profile updated.');
      setTimeout(() => setMsg(''), 3000);
    } catch (e) { setError(e.response?.data?.error || 'Failed to update profile.'); }
    finally { setSaving(false); }
  }

  async function openPlots(user) {
    setSelected(user);
    setAddingPlot('');
    setError('');
    if (user.role === 'caretaker') {
      try {
        const [plotsRes, allUsersRes] = await Promise.all([
          API.get(`/auth/users/${user.id}/plots`),
          API.get('/auth/users'),
        ]);
        setCaretakerPlots(plotsRes.data.data || []);
        // Build map of plot_id -> caretaker name from all caretakers
        const caretakers = (allUsersRes.data.data || []).filter(u => u.role === 'caretaker');
        const map = {};
        caretakers.forEach(c => { if (c.plot_id) map[c.plot_id] = c.name; });
        setPlotCaretakers(map);
      } catch { setCaretakerPlots([]); }
    } else {
      setCaretakerPlots([]);
    }
    setModal('plots');
  }

  async function handleAddPlot() {
    if (!addingPlot) return;
    try {
      const res = await API.post(`/auth/users/${selected.id}/assign-plot`, { plot_id: addingPlot });
      setCaretakerPlots(res.data.data || []);
      setAddingPlot('');
      // Update local users list
      setUsers(us => us.map(u => u.id === selected.id ? { ...u, plot_id: parseInt(addingPlot) } : u));
    } catch (e) { setError(e.response?.data?.error || 'Failed to assign plot.'); }
  }

  async function handleRemovePlot(plotId) {
    try {
      const res = await API.delete(`/auth/users/${selected.id}/assign-plot/${plotId}`);
      setCaretakerPlots(res.data.data || []);
    } catch (e) { setError(e.response?.data?.error || 'Failed to remove plot.'); }
  }

  // Only active, approved agents are real choices for "assign an agent to
  // manage this landlord" — a suspended agent can't log in or act on
  // anything, so a landlord/agent assigned to one is silently cut off with
  // no error anywhere in the UI. Both the Approve-Landlord modal and the
  // inline per-row reassignment <select> read from this same list.
  const agents = users.filter(u => u.role === 'agent' && u.is_approved);

  // Non-admins never see themselves in the list (a landlord managing their
  // own caretakers shouldn't see "themselves" as a row), so every other
  // count on this page needs to be taken AFTER that exclusion too — not
  // from the raw `users` array. Previously the header ("N total users") and
  // the role badges counted the raw array while the table applied
  // `notSelf` separately, so a landlord with no caretakers yet saw
  // "1 total user" (themselves, counted) right above a "No users found"
  // table (themselves, excluded) — same list, two different answers.
  const visibleUsers = users.filter(u => isAdmin || u.id !== me?.id);
  const roleCounts = visibleUsers.reduce((m, u) => { m[u.role] = (m[u.role] || 0) + 1; return m; }, {});
  const pendingLandlordCount = visibleUsers.filter(u => u.role === 'landlord' && !u.is_approved).length;

  // Landlords waiting for approval are highlighted when you arrive from the dashboard (?filter=pending).
  const isPendingHit = (u) => pendingOnly && u.role === 'landlord' && !u.is_approved;
  useEffect(() => {
    if (loading || !pendingOnly) return;
    const first = visibleUsers.find(isPendingHit);
    if (!first) return;
    const tm = setTimeout(() => document.getElementById(`user-row-${first.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, pendingOnly, users]);

  const filtered = visibleUsers.filter(u => {
    const matchRole    = roleFilter === 'all' || u.role === roleFilter;
    const matchSearch  = search === '' || u.name?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase());
    const matchPending = !pendingOnly || (u.role === 'landlord' && !u.is_approved);
    return matchRole && matchSearch && matchPending;
  });

  // Existing overrides (for ANY user) that already touch the permission
  // currently picked in the Add Override form — shown as a warning so an
  // admin granting a permission can see it was already revoked somewhere
  // (or vice versa) before they save a conflicting one.
  const matchingOverrides = newOverride.permission
    ? (permData?.overrides || []).filter(o => o.permission === newOverride.permission)
    : [];

  const roleBadge = (role, approved) => {
    const colors = {
      admin:       { bg: 'var(--primary-light, #e6efe8)', color: 'var(--primary, #1b6b45)' },
      super_admin: { bg: 'var(--primary-light, #e6efe8)', color: 'var(--primary, #1b6b45)' },
      agent:       { bg: 'var(--pink-light, #fce7f3)',    color: '#db2777' },
      landlord:    { bg: 'var(--blue-light, #dbeafe)',    color: 'var(--blue, #2563eb)'    },
      caretaker:   { bg: 'var(--green-light, #dcfce7)',   color: 'var(--green, #16a34a)'   },
    };
    const c = colors[role] || { bg: 'var(--surface2)', color: 'var(--muted)' };
    return (
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ background: c.bg, color: c.color, padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 600 }}>{role}</span>
        {role === 'landlord' && (
          <span className={approved ? '' : 'us-pending-badge'} style={{ background: approved ? 'var(--green-light, #dcfce7)' : 'var(--amber-light, #fef3c7)', color: approved ? 'var(--green, #16a34a)' : 'var(--amber, #d97706)', padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 600 }}>
            {approved ? '✓ approved' : 'pending'}
          </span>
        )}
        {role === 'agent' && (
          <span className={approved ? '' : 'us-pending-badge'} style={{ background: approved ? 'var(--green-light, #dcfce7)' : 'var(--red-light, #fee2e2)', color: approved ? 'var(--green, #16a34a)' : 'var(--red, #dc2626)', padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 600 }}>
            {approved ? '✓ active' : 'suspended'}
          </span>
        )}
      </div>
    );
  };

  return (
    <div>
      <style>{`
        .us-row { transition: background 0.12s ease; }
        .us-row:hover { background: var(--primary-light, #e6efe8) !important; }
        .us-skel { background: var(--surface2); border-radius: 6px; animation: us-pulse 1.3s ease-in-out infinite; }
        @keyframes us-pulse { 0%, 100% { opacity: .5; } 50% { opacity: 1; } }
        @keyframes us-glow { 0%, 100% { box-shadow: 0 0 0 0 rgba(217,119,6,0.4); } 50% { box-shadow: 0 0 0 4px rgba(217,119,6,0); } }
        .us-pending-badge { animation: us-glow 1.8s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .us-row, .us-skel, .us-pending-badge { transition: none; animation: none; } }
      `}</style>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontFamily: 'Bricolage Grotesque', fontSize: 32, fontWeight: 700, marginBottom: 4, letterSpacing: '-0.4px', color: 'var(--text)' }}>Users</h1>
          <p style={{ color: 'var(--muted)', fontSize: 14 }}>
            {visibleUsers.length} total user{visibleUsers.length !== 1 ? 's' : ''}
            {pendingLandlordCount > 0 && <> · <span style={{ color: 'var(--amber, #d97706)', fontWeight: 700 }}>{pendingLandlordCount} pending approval</span></>}
          </p>
        </div>
        {(isAdmin || isAgent || can('users.create_caretaker')) && (
          <button onClick={() => { setForm({ name: '', email: '', password: '', role: 'caretaker', phone: '', plot_id: '' }); setError(''); setModal('create'); }}
            style={{ padding: '10px 18px', borderRadius: 10, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
            + Add User
          </button>
        )}
      </div>

      {!loading && (
        <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
          {Object.entries(roleCounts).map(([role, count]) => (
            <div key={role} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 14px', fontSize: 13 }}>
              <span style={{ fontWeight: 700, color: 'var(--text)' }}>{count}</span>
              <span style={{ color: 'var(--muted)', textTransform: 'capitalize', marginLeft: 5 }}>{role}{count !== 1 ? 's' : ''}</span>
            </div>
          ))}
        </div>
      )}

      {msg && <div style={{ background: 'var(--green-light, #dcfce7)', color: 'var(--green, #16a34a)', padding: '10px 16px', borderRadius: 10, marginBottom: 16, fontWeight: 600, fontSize: 13 }}>{msg}</div>}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        {(isAdmin ? ['all', 'admin', 'agent', 'landlord', 'caretaker']
          : isAgent ? ['all', 'landlord', 'caretaker']
          : ['all', 'caretaker'] // landlord (either profile) — filtering by "landlord" is pointless, they only ever see themselves
        ).map(r => {
          const count = r === 'all' ? visibleUsers.length : (roleCounts[r] || 0);
          return (
            <button key={r} onClick={() => setRoleFilter(r)} style={{ padding: '7px 16px', borderRadius: 99, border: '1px solid var(--border)', background: roleFilter === r ? 'var(--primary, #1b6b45)' : 'var(--surface)', color: roleFilter === r ? '#fff' : 'var(--muted)', fontWeight: 600, fontSize: 13, textTransform: 'capitalize', cursor: 'pointer' }}>{r} ({count})</button>
          );
        })}
        {pendingOnly && (
          <button onClick={clearPendingFilter} style={{ padding: '7px 16px', borderRadius: 99, border: '1px solid var(--amber, #d97706)', background: 'var(--amber-light, #fef3c7)', color: 'var(--amber, #d97706)', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
            Pending landlords only ×
          </button>
        )}
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or email..."
          style={{ marginLeft: 'auto', padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 13, color: 'var(--text)', outline: 'none', width: 220 }} />
      </div>

      {/* Table + docked Overview panel, side by side. The panel only takes
          space when a landlord/caretaker row is selected — the rest of the
          time the table is the full width, same as before. */}
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
      <div style={{ flex: 1, minWidth: 0, background: 'var(--surface)', borderRadius: 14, border: '1px solid var(--border)', boxShadow: 'var(--shadow)', overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 20 }}>
            {[0, 1, 2, 3, 4].map(i => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0' }}>
                <div className="us-skel" style={{ width: 32, height: 32, borderRadius: '50%', flexShrink: 0 }} />
                <div className="us-skel" style={{ height: 14, width: `${35 + (i * 9) % 35}%` }} />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>
            <div style={{ marginBottom: 10, color: 'var(--muted)', display: 'flex', justifyContent: 'center' }}><Icon name="👤" size={32} /></div>
            No users found.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                {['Name', 'Email', 'Phone', 'Role'].map(h => (
                  <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((u, i) => {
                // Every row opens the docked Overview panel on click — that's
                // where properties, status and management actions now live
                // (see openOverview), instead of a crowded Plot/Actions pair
                // of columns. Caretaker rows stay open to the same viewers
                // who could previously manage their plot assignment inline;
                // landlord/agent rows need full admin.
                const opensOverview = u.role === 'caretaker'
                  ? (isAdmin || can('users.assign_caretaker'))
                  : (u.role === 'landlord' || u.role === 'agent') && isAdmin;
                const isSelectedRow = opensOverview && modal === 'overview' && selected?.id === u.id;
                return (
                <tr key={u.id} id={`user-row-${u.id}`} className="us-row" onClick={() => { if (opensOverview) openOverview(u); }}
                  style={{
                    borderTop: '1px solid var(--border)',
                    background: isSelectedRow ? 'var(--primary-light, #e6efe8)' : isPendingHit(u) ? 'var(--amber-light, #fef3c7)' : (i % 2 === 0 ? 'var(--surface)' : 'var(--surface2)'),
                    cursor: opensOverview ? 'pointer' : 'default',
                    boxShadow: isSelectedRow ? 'inset 3px 0 0 var(--primary, #1b6b45)' : isPendingHit(u) ? 'inset 3px 0 0 var(--amber, #b45309)' : 'none',
                  }}>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {(() => {
                        const { initials, color } = initialsAvatar(u.name);
                        return (
                          <div style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: `${color}26`, color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>
                            {initials}
                          </div>
                        );
                      })()}
                      <span style={{ fontWeight: 600, color: 'var(--text)' }}>{u.name}</span>
                    </div>
                  </td>
                  <td style={{ padding: '12px 16px', color: 'var(--muted)', fontSize: 13 }}>{u.email}</td>
                  <td style={{ padding: '12px 16px', color: 'var(--muted)', fontSize: 13 }}>{u.phone || '—'}</td>
                  <td style={{ padding: '12px 16px' }}>{roleBadge(u.role, u.is_approved)}</td>
                </tr>
              );})}
            </tbody>
          </table>
        )}
      </div>

      {/* Overview panel (admin only, landlord & caretaker rows) — docked
          beside the table, not an overlay: the table stays visible and the
          selected row stays highlighted, so you can click through several
          people without losing your place. Role-specific read-only summary
          from GET /users/:id/overview, a one-line permission-overrides
          summary (full add/remove still happens in the Permissions modal,
          reached from here), and the same management actions that row used
          to carry inline. */}
      {modal === 'overview' && selected && (
        <div style={{ width: 340, flexShrink: 0, background: 'var(--surface)', borderRadius: 14, border: '1px solid var(--primary, #1b6b45)', boxShadow: 'var(--shadow)', padding: 20, position: 'sticky', top: 16, maxHeight: '80vh', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 16 }}><IconInline name="🗂" size={18} />{selected.name}</h2>
            <div style={{ display: 'flex', gap: 4 }}>
              {isAdmin && !editingProfile && (
                <button onClick={() => setEditingProfile(true)} title="Edit name, email, phone" style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'var(--surface2)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}><Icon name="✏️" size={15} /></button>
              )}
              <button onClick={() => { setModal(null); setOverview(null); setOverviewOverrides([]); setEditingProfile(false); }} style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'var(--surface2)', cursor: 'pointer', fontSize: 15, color: 'var(--muted)' }}>×</button>
            </div>
          </div>

          {editingProfile ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
              <input value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} placeholder="Full name"
                style={{ padding: '8px 10px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 13, color: 'var(--text)' }} />
              <input value={editForm.email} onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))} placeholder="Email" type="email"
                style={{ padding: '8px 10px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 13, color: 'var(--text)' }} />
              <input value={editForm.phone} onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))} placeholder="Phone"
                style={{ padding: '8px 10px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 13, color: 'var(--text)' }} />
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={handleSaveProfile} disabled={saving} style={{ flex: 1, padding: '7px', borderRadius: 7, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 12, cursor: 'pointer' }}>
                  {saving ? 'Saving...' : 'Save'}
                </button>
                <button onClick={() => { setEditingProfile(false); setEditForm({ name: selected.name || '', email: selected.email || '', phone: selected.phone || '' }); setError(''); }}
                  style={{ flex: 1, padding: '7px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontWeight: 600, fontSize: 12, cursor: 'pointer' }}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <p style={{ color: 'var(--muted)', fontSize: 12.5, marginBottom: 16, textTransform: 'capitalize' }}>{selected.role} · {selected.email}{selected.phone ? ` · ${selected.phone}` : ''}</p>
          )}

          {error && <div style={{ background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '9px 14px', borderRadius: 8, marginBottom: 14, fontSize: 13 }}>{error}</div>}

          {overviewLoading ? (
            <div style={{ color: 'var(--muted)', fontSize: 13, padding: '20px 0', textAlign: 'center' }}>Loading...</div>
          ) : (
            <>
              {/* Money / workload snapshot — the numbers that tell you what
                  suspending this person actually affects, before you do it. */}
              {selected.role === 'landlord' && overview && (
                <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                  <div style={{ flex: 1, background: 'var(--surface2)', borderRadius: 8, padding: '10px', textAlign: 'center' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--green, #16a34a)' }}>KSh {Number(overview.collected_month || 0).toLocaleString()}</div>
                    <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>Collected this month</div>
                  </div>
                  <div style={{ flex: 1, background: 'var(--surface2)', borderRadius: 8, padding: '10px', textAlign: 'center' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--red, #dc2626)' }}>KSh {Number(overview.outstanding || 0).toLocaleString()}</div>
                    <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>Outstanding</div>
                  </div>
                </div>
              )}
              {selected.role === 'caretaker' && overview && (
                <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                  <div style={{ flex: 1, background: 'var(--surface2)', borderRadius: 8, padding: '10px', textAlign: 'center' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--amber, #d97706)' }}>{overview.open_maintenance ?? 0}</div>
                    <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>Open maintenance requests</div>
                  </div>
                </div>
              )}

              {/* Properties — landlord/caretaker get a rich list with
                  occupancy from GET /users/:id/overview; agents don't have
                  that aggregation yet, so fall back to the plain comma list
                  the row used to show. "Manage" opens the same assign/remove
                  modal the old inline button did. */}
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={{ ...labelStyle, marginBottom: 0 }}>
                    Properties {selected.role !== 'agent' && `(${overview?.properties?.length || 0})`}
                  </label>
                  <button onClick={() => openPlots(selected)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 11, fontWeight: 600, color: 'var(--primary, #1b6b45)', cursor: 'pointer' }}>
                    <IconInline name="⚙️" size={14} />Manage
                  </button>
                </div>
                {selected.role === 'agent' ? (
                  selected.agent_plots ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {selected.agent_plots.split(', ').map(name => (
                        <span key={name} style={{ background: 'var(--pink-light, #fce7f3)', color: '#db2777', padding: '3px 9px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>{name}</span>
                      ))}
                    </div>
                  ) : (
                    <div style={{ color: 'var(--muted)', fontSize: 13, padding: '8px 0' }}>No properties managed.</div>
                  )
                ) : (overview?.properties || []).length === 0 ? (
                  <div style={{ color: 'var(--muted)', fontSize: 13, padding: '8px 0' }}>None assigned.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {overview.properties.map(p => (
                      <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', background: 'var(--surface2)', borderRadius: 7, padding: '7px 10px', fontSize: 12 }}>
                        <span style={{ fontWeight: 600 }}>{p.name}</span>
                        <span style={{ color: 'var(--muted)' }}>{p.occupied_count}/{p.unit_count} units</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Permission overrides — one-line-per-override summary; full
                  add/remove still happens in the Permissions modal. */}
              <div style={{ marginBottom: 18 }}>
                <label style={labelStyle}>Permission overrides ({overviewOverrides.length})</label>
                {overviewOverrides.length === 0 ? (
                  <div style={{ color: 'var(--muted)', fontSize: 13, padding: '8px 0' }}>None — using role defaults everywhere.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {overviewOverrides.map(o => (
                      <div key={o.id} style={{ background: o.effect === 'grant' ? 'var(--green-light, #dcfce7)' : 'var(--red-light, #fee2e2)', borderRadius: 7, padding: '7px 10px', fontSize: 11.5 }}>
                        <strong style={{ textTransform: 'uppercase', color: o.effect === 'grant' ? 'var(--green, #16a34a)' : 'var(--red, #dc2626)' }}>{o.effect}</strong> {o.permission} — {o.plot_id ? (o.plot_name || `Property #${o.plot_id}`) : 'all properties'}
                        {o.reason && <div style={{ fontStyle: 'italic', color: 'var(--muted)', marginTop: 2 }}>"{o.reason}"</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Management actions — everything that used to sit inline on
                  the row, all admin-only like it always was. */}
              {isAdmin && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                  {selected.role === 'landlord' && !selected.is_approved && (
                    <button onClick={() => { openApprove(selected); setModal(null); }} style={{ padding: '9px', borderRadius: 7, border: 'none', background: 'var(--green, #16a34a)', color: '#fff', fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}>✓ Approve landlord</button>
                  )}
                  {selected.role === 'landlord' && selected.is_approved && (
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      Agents are assigned per property — change one on the Properties page. A landlord can have some properties run by an agent and others self-managed.
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {selected.role === 'landlord' && selected.is_approved && (
                      <button onClick={() => { handleReject(selected); setModal(null); }} style={{ flex: '1 1 auto', padding: '8px', borderRadius: 7, border: 'none', background: 'var(--amber, #d97706)', color: '#fff', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}>⏸ Suspend</button>
                    )}
                    {selected.role === 'agent' && selected.is_approved && (
                      <button onClick={() => { handleReject(selected); setModal(null); }} style={{ flex: '1 1 auto', padding: '8px', borderRadius: 7, border: 'none', background: 'var(--amber, #d97706)', color: '#fff', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}>⏸ Suspend</button>
                    )}
                    {selected.role === 'agent' && !selected.is_approved && (
                      <button onClick={() => { handleReactivate(selected); setModal(null); }} style={{ flex: '1 1 auto', padding: '8px', borderRadius: 7, border: 'none', background: 'var(--green, #16a34a)', color: '#fff', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}>Reactivate</button>
                    )}
                    <button onClick={() => handleResetPassword(selected)} style={{ flex: '1 1 auto', padding: '8px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}><IconInline name="🔁" size={13} gap={4} />Reset</button>
                    <button onClick={() => openPermissions(selected)} style={{ flex: '1 1 auto', padding: '8px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--primary-light, #e6efe8)', color: 'var(--primary, #1b6b45)', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}><IconInline name="🔑" size={13} gap={4} />Manage</button>
                    {selected.role !== 'admin' && selected.role !== 'super_admin' && selected.id !== me?.id && (
                      <button onClick={() => handleDeleteUser(selected)} style={{ flex: '1 1 auto', padding: '8px', borderRadius: 7, border: '1px solid var(--red, #dc2626)', background: 'transparent', color: 'var(--red, #dc2626)', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}>Delete</button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
      </div>

      {/* Create User Modal */}
      {modal === 'create' && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, padding: 28, width: '100%', maxWidth: 460, boxShadow: 'var(--shadow-lg)' }}>
            <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 18, marginBottom: 20 }}>Add User</h2>
            {error && <div style={{ background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '9px 14px', borderRadius: 8, marginBottom: 14, fontSize: 13 }}>{error}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <Field label="Full Name"  value={form.name}     onChange={v => setForm(f => ({ ...f, name: v }))}     placeholder="e.g. John Kamau" />
              <Field label="Email"      value={form.email}    onChange={v => setForm(f => ({ ...f, email: v }))}    placeholder="john@example.com" type="email" />
              <Field label="Phone"      value={form.phone}    onChange={v => setForm(f => ({ ...f, phone: v }))}    placeholder="0712345678" />
              <Field label="Password"   value={form.password} onChange={v => setForm(f => ({ ...f, password: v }))} placeholder="Min 6 characters" type="password" />
              <div>
                <label style={labelStyle}>Role</label>
                <select value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} style={inputStyle}>
                  {isAdmin && <option value="admin">Admin</option>}
                  {isAdmin && <option value="agent">Agent</option>}
                  {(isAdmin || isAgent) && <option value="landlord">Landlord</option>}
                  <option value="caretaker">Caretaker</option>
                </select>
              </div>
              {form.role === 'caretaker' && (
                <div>
                  <label style={labelStyle}>Assign Plot (optional)</label>
                  <select value={form.plot_id} onChange={e => setForm(f => ({ ...f, plot_id: e.target.value }))} style={inputStyle}>
                    <option value="">— None —</option>
                    {plots.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 24, justifyContent: 'flex-end' }}>
              <button onClick={() => setModal(null)} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Cancel</button>
              <button onClick={handleCreate} disabled={saving} style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
                {saving ? 'Creating...' : 'Create User'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approve Landlord Modal */}
      {modal === 'approve' && approveTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, padding: 28, width: '100%', maxWidth: 440, boxShadow: 'var(--shadow-lg)' }}>
            <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 18, marginBottom: 8 }}>Approve Landlord</h2>
            <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 20 }}>
              Approving <strong>{approveTarget.name}</strong>. Their properties start self-managed; assign an agent to any individual property from the Properties page.
            </p>
            {error && <div style={{ background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '9px 14px', borderRadius: 8, marginBottom: 14, fontSize: 13 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 10, marginTop: 24, justifyContent: 'flex-end' }}>
              <button onClick={() => { setModal(null); setApproveTarget(null); }} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Cancel</button>
              <button onClick={handleApprove} disabled={saving} style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: 'var(--green, #16a34a)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
                {saving ? 'Approving...' : 'Approve'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Plots Modal */}
      {modal === 'plots' && selected && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, padding: 28, width: '100%', maxWidth: 480, boxShadow: 'var(--shadow-lg)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 18 }}>
                <IconInline name="🏢" size={16} />{selected.role === 'landlord' ? 'Properties' : selected.role === 'agent' ? 'Managed Properties' : 'Assigned Plots'} — {selected.name}
              </h2>
              <button onClick={() => setModal(null)} style={{ width: 30, height: 30, borderRadius: '50%', border: 'none', background: 'var(--surface2)', cursor: 'pointer', fontSize: 16, color: 'var(--muted)' }}>×</button>
            </div>

            {error && <div style={{ background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '9px 14px', borderRadius: 8, marginBottom: 14, fontSize: 13 }}>{error}</div>}

            {selected.role === 'landlord' ? (
              /* Landlord — show owned properties read-only */
              <div>
                <label style={labelStyle}>Owned Properties</label>
                {plots.filter(p => p.user_id === selected.id).length === 0 ? (
                  <div style={{ color: 'var(--muted)', fontSize: 13, padding: '10px 0' }}>No properties owned by this landlord.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {plots.filter(p => p.user_id === selected.id).map(p => (
                      <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                          {p.location && <div style={{ fontSize: 12, color: 'var(--muted)' }}><IconInline name="📍" size={12} gap={4} />{p.location}</div>}
                        </div>
                        <span style={{ background: 'var(--blue-light, #dbeafe)', color: 'var(--blue, #2563eb)', padding: '2px 8px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>Owner</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : selected.role === 'agent' ? (
              /* Agent — read-only: these come from each property's own
                 plots.agent_id. Assign or change it on the property's edit
                 screen (Properties page). */
              <div>
                <label style={labelStyle}>Managed Properties</label>
                <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 10 }}>
                  Assigned individually on each property (Properties page).
                </div>
                {plots.filter(p => p.agent_id === selected.id).length === 0 ? (
                  <div style={{ color: 'var(--muted)', fontSize: 13, padding: '10px 0' }}>No properties currently managed by this agent.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {plots.filter(p => p.agent_id === selected.id).map(p => (
                      <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                          {p.location && <div style={{ fontSize: 12, color: 'var(--muted)' }}><IconInline name="📍" size={12} gap={4} />{p.location}</div>}
                        </div>
                        <span style={{ background: 'var(--pink-light, #fce7f3)', color: '#db2777', padding: '2px 8px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>Agent</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Caretaker — assigned plots list */}
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Assigned Properties</label>
                  {caretakerPlots.length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontSize: 13, padding: '10px 0' }}>No properties assigned yet.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {caretakerPlots.map(p => (
                        <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                            {p.location && <div style={{ fontSize: 12, color: 'var(--muted)' }}><IconInline name="📍" size={12} gap={4} />{p.location}</div>}
                          </div>
                          <button onClick={() => handleRemovePlot(p.id)} style={{ padding: '4px 10px', borderRadius: 6, border: 'none', background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Remove</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Add new plot to caretaker */}
                <div>
                  <label style={labelStyle}>Add Another Property</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <select value={addingPlot} onChange={e => setAddingPlot(e.target.value)} style={{ ...inputStyle, flex: 1 }}>
                      <option value="">— Select property —</option>
                      {plots
                        .filter(p => !caretakerPlots.some(cp => cp.id === p.id))
                        .map(p => {
                          const assignedTo = plotCaretakers[p.id];
                          const isOccupied = assignedTo && assignedTo !== selected?.name;
                          return (
                            <option key={p.id} value={p.id} disabled={isOccupied}>
                              {p.name}{isOccupied ? ` (assigned to ${assignedTo})` : ''}
                            </option>
                          );
                        })}
                    </select>
                    <button onClick={handleAddPlot} disabled={!addingPlot} style={{ padding: '10px 16px', borderRadius: 8, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      + Add
                    </button>
                  </div>
                </div>
              </>
            )}

            <div style={{ marginTop: 24, textAlign: 'right' }}>
              <button onClick={() => setModal(null)} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Permission Overrides Modal (admin only) — grant/revoke one
          permission for this user, either for every property they can
          already see (plot_id = null) or for one specific property. This
          is the UI for the backend's user_permission_overrides table. */}
      {modal === 'permissions' && selected && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, padding: 28, width: '100%', maxWidth: 560, boxShadow: 'var(--shadow-lg)', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 18 }}><IconInline name="🔑" size={18} />Permissions — {selected.name}</h2>
              <button onClick={() => { setModal(null); setPermData(null); }} style={{ width: 30, height: 30, borderRadius: '50%', border: 'none', background: 'var(--surface2)', cursor: 'pointer', fontSize: 16, color: 'var(--muted)' }}>×</button>
            </div>
            <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 18 }}>
              Role: <strong style={{ textTransform: 'capitalize' }}>{selected.role}</strong>{permData?.profile ? ` (${permData.profile.replace(/_/g, ' ')})` : ''}.
              Overrides below add to or take away from this role's normal permissions — for every property this user can see, or just one.
            </p>

            {error && <div style={{ background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '9px 14px', borderRadius: 8, marginBottom: 14, fontSize: 13 }}>{error}</div>}

            {permLoading ? (
              <div style={{ color: 'var(--muted)', fontSize: 13, padding: '20px 0', textAlign: 'center' }}>Loading...</div>
            ) : (
              <>
                {/* Role defaults — read-only, for context */}
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Role Defaults ({permData?.defaults?.length || 0})</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {(permData?.defaults || []).length === 0 ? (
                      <span style={{ color: 'var(--muted)', fontSize: 13 }}>None.</span>
                    ) : permData.defaults.map(p => (
                      <span key={p} style={{ background: 'var(--surface2)', color: 'var(--muted)', padding: '3px 9px', borderRadius: 6, fontSize: 12 }}>{p}</span>
                    ))}
                  </div>
                </div>

                {/* Active overrides */}
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Active Overrides ({permData?.overrides?.length || 0})</label>
                  {(permData?.overrides || []).length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontSize: 13, padding: '10px 0' }}>No overrides set — this user just has their role's defaults everywhere.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {permData.overrides.map(o => (
                        <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', gap: 10 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{o.permission}</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                              {o.plot_id ? `${o.plot_name || `Property #${o.plot_id}`}` : 'All properties'}
                            </div>
                            {o.reason && (
                              <div style={{ fontSize: 11.5, color: 'var(--muted)', fontStyle: 'italic', marginTop: 2 }}>
                                "{o.reason}"
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                            <span style={{
                              background: o.effect === 'grant' ? 'var(--green-light, #dcfce7)' : 'var(--red-light, #fee2e2)',
                              color: o.effect === 'grant' ? 'var(--green, #16a34a)' : 'var(--red, #dc2626)',
                              padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 600, textTransform: 'uppercase',
                            }}>
                              {o.effect}
                            </span>
                            <button onClick={() => handleRemoveOverride(o.id)} style={{ padding: '4px 10px', borderRadius: 6, border: 'none', background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Remove</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Add a new override */}
                <div>
                  <label style={labelStyle}>Add Override</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <select value={newOverride.permission} onChange={e => setNewOverride(f => ({ ...f, permission: e.target.value }))} style={inputStyle}>
                      <option value="">— Select permission —</option>
                      {groupedPermissions.map(g => (
                        <optgroup key={g.categoryLabel} label={g.categoryLabel}>
                          {g.permissions.map(p => <option key={p.value} value={p.value} title={p.value}>{p.actionLabel}</option>)}
                        </optgroup>
                      ))}
                    </select>
                    <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: -4 }}>
                      Grouped by area, e.g. Reports → Unpaid rent, Payments → Record manual. Hover an option to see its exact permission key.
                    </div>

                    {matchingOverrides.length > 0 && (
                      <div style={{ background: 'var(--amber-light, #fef3c7)', border: '1px solid var(--amber, #d97706)', borderRadius: 8, padding: '10px 14px', fontSize: 12.5, color: 'var(--amber, #92400e)' }}>
                        <strong>Heads up:</strong> this user already has {matchingOverrides.length} override{matchingOverrides.length !== 1 ? 's' : ''} for <strong>{newOverride.permission}</strong>:
                        <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                          {matchingOverrides.map(o => (
                            <li key={o.id} style={{ marginBottom: 2 }}>
                              <strong style={{ textTransform: 'uppercase' }}>{o.effect}</strong> — {o.plot_id ? (o.plot_name || `Property #${o.plot_id}`) : 'All properties'}
                              {o.reason && <> ("{o.reason}")</>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 10 }}>
                      <select value={newOverride.plot_id} onChange={e => setNewOverride(f => ({ ...f, plot_id: e.target.value }))} style={{ ...inputStyle, flex: 1 }}>
                        <option value="">— All properties —</option>
                        {plots.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <select value={newOverride.effect} onChange={e => setNewOverride(f => ({ ...f, effect: e.target.value }))} style={{ ...inputStyle, flex: 1 }}>
                        <option value="grant">Grant</option>
                        <option value="revoke">Revoke</option>
                      </select>
                    </div>
                    <textarea
                      value={newOverride.reason}
                      onChange={e => setNewOverride(f => ({ ...f, reason: e.target.value }))}
                      placeholder="Optional — why are you granting/revoking this? (for your own reference later)"
                      rows={2}
                      style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
                    />
                    <button onClick={handleAddOverride} disabled={!newOverride.permission || saving}
                      style={{ padding: '10px 16px', borderRadius: 8, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
                      {saving ? 'Saving...' : '+ Add Override'}
                    </button>
                  </div>
                </div>
              </>
            )}

            <div style={{ marginTop: 24, textAlign: 'right' }}>
              <button onClick={() => { setModal(null); setPermData(null); }} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, value, onChange, placeholder, type = 'text' }) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={inputStyle} />
    </div>
  );
}
