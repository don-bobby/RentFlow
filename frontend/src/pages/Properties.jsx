import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import API from '../services/api';
import { useAuth } from '../context/AuthContext';
import Icon, { IconInline, Caret } from '../components/Icon';

function getUser() {
  const token = localStorage.getItem('token');
  if (!token) return null;
  try { return JSON.parse(atob(token.split('.')[1])); }
  catch { return null; }
}

// "Mackenzie,Olkalou" -> "Mackenzie, Olkalou"
function formatLocation(loc) {
  if (!loc) return '—';
  return String(loc).replace(/\s*,\s*/g, ', ').replace(/\s{2,}/g, ' ').trim();
}

const NUM = { fontVariantNumeric: 'tabular-nums' };

function hexToRgba(hex, alpha) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// Tracks the light/dark theme Layout.jsx sets via document.documentElement's
// data-theme attribute.
function useIsDarkMode() {
  const [isDark, setIsDark] = useState(document.documentElement.getAttribute('data-theme') === 'dark');
  useEffect(() => {
    const el = document.documentElement;
    const obs = new MutationObserver(() => setIsDark(el.getAttribute('data-theme') === 'dark'));
    obs.observe(el, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return isDark;
}

// A single "Actions" button that opens a small dropdown menu, replacing a row
// of separate buttons (Add Unit / Edit / Delete, or Edit / Delete). Renders
// the menu with position:fixed (computed from the button's own position) so
// it isn't clipped by the plot card's overflow:hidden.
function ActionMenu({ id, openMenu, setOpenMenu, items, size = 'md' }) {
  const btnRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const isOpen = openMenu === id;

  function toggle(e) {
    e.stopPropagation();
    if (!isOpen && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 6, left: r.right });
    }
    setOpenMenu(isOpen ? null : id);
  }

  return (
    <div style={{ display: 'inline-block' }}>
      <button ref={btnRef} onClick={toggle} style={{
        padding: size === 'sm' ? '4px 10px' : '6px 12px', borderRadius: 8, border: '1px solid var(--border)',
        background: 'var(--surface)', fontSize: size === 'sm' ? 11 : 12, fontWeight: 600, color: 'var(--text)',
        cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
      }}>
        Actions <Caret />
      </button>
      {isOpen && (
        <div onClick={e => e.stopPropagation()} style={{
          position: 'fixed', top: pos.top, left: pos.left, transform: 'translateX(-100%)',
          background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10,
          boxShadow: 'var(--shadow-lg)', minWidth: 150, zIndex: 500, overflow: 'hidden',
        }}>
          {items.map((it, i) => (
            <button key={i} onClick={() => { it.onClick(); setOpenMenu(null); }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              style={{ display: 'block', width: '100%', padding: '10px 14px', border: 'none', background: 'transparent', fontSize: 13, fontWeight: it.danger ? 700 : 500, color: it.danger ? 'var(--red, #dc2626)' : 'var(--text)', cursor: 'pointer', textAlign: 'left' }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Properties() {
  const [plots,     setPlots]     = useState([]);
  const [houses,    setHouses]    = useState([]);
  const [tenants,   setTenants]   = useState([]); // for showing occupant name/phone/balance on occupied unit cards
  const [payments,  setPayments]  = useState([]); // for each property's "This Month" revenue stat
  const [maintenanceRequests, setMaintenanceRequests] = useState([]); // for "Maintenance pending" + caretaker workload
  const [expenses,  setExpenses]  = useState([]); // for each property's "Expenses (Month)" stat
  const [landlords, setLandlords] = useState([]);
  const [caretakers, setCaretakers] = useState([]);
  const [agents,     setAgents]     = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [modal,     setModal]     = useState(null);
  const [editing,   setEditing]   = useState(null);
  const [form,      setForm]      = useState({});
  const [saving,    setSaving]    = useState(false);
  // "Add several units" (bulk create)
  const [bulk,         setBulk]         = useState(null);   // null = closed
  const [bulkBusy,     setBulkBusy]     = useState(false);
  const [bulkProgress, setBulkProgress] = useState(null);   // { done, total } (only used by the one-by-one fallback)
  const [bulkResult,   setBulkResult]   = useState(null);   // { created, skipped, failed, message }
  const [error,     setError]     = useState('');
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search,          setSearch]          = useState('');
  const [ownerFilter,     setOwnerFilter]     = useState('all'); // 'all' | owner id
  const [caretakerFilter, setCaretakerFilter] = useState('all'); // 'all' | 'none' | caretaker id
  const [agentFilter,     setAgentFilter]     = useState('all'); // 'all' | 'none' | agent id
  const [sortBy,          setSortBy]          = useState('name'); // 'name' | 'unpaid' | 'occupancy' | 'collected'

  // Let Esc close the Add/Edit Plot/Unit modal, same as clicking Cancel
  useEffect(() => {
    if (!modal) return;
    function handleKeyDown(e) {
      if (e.key === 'Escape') { setModal(null); setEditing(null); }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modal]);

  // Backing state for openMediaManager/handleMediaUpload/deleteMedia below —
  // these were referencing undeclared variables (a no-undef build error).
  // Currently unused by any button/modal in this file; declared here just to
  // fix the compile error without inventing a UI that wasn't asked for.
  const [mediaUnit, setMediaUnit] = useState(null);
  const [media,     setMedia]     = useState([]);
  const [mediaErr,  setMediaErr]  = useState('');
  const [uploading, setUploading] = useState(false);

  const user = getUser();
  const location = useLocation();
  const navigate = useNavigate();
  const plotRefs = useRef({}); // plot.id -> DOM node, for scrollIntoView
  const houseRefs = useRef({}); // house.id -> DOM node, for scrollIntoView
  const [highlightPlotId, setHighlightPlotId] = useState(location.state?.highlightPlotId || null);
  const [highlightHouseId, setHighlightHouseId] = useState(location.state?.highlightHouseId || null);
  const [expandedPlotIds, setExpandedPlotIds] = useState(() => new Set());
  const isAdmin    = user?.role === 'admin';
  const isAgent    = user?.role === 'agent';
  const isCaretaker = user?.role === 'caretaker';
  const isDark      = useIsDarkMode();
  const [openMenu, setOpenMenu] = useState(null);

  useEffect(() => {
    function closeMenus() { setOpenMenu(null); }
    document.addEventListener('click', closeMenus);
    return () => document.removeEventListener('click', closeMenus);
  }, []);



  // Previously this page fetched GET /auth/me itself and built its own
  // can() from the flat permissions list — which never saw per-property
  // overrides at all, not even global ones. AuthContext (already used by
  // Tenants/Payments/Users/Notices) has all of this from the same /me
  // call the whole app already makes once on load, so this both drops a
  // duplicate request and fixes that blind spot.
  const { can } = useAuth();

  async function load() {
    setLoading(true);
    try {
      const requests = [API.get('/plots'), API.get('/houses')];
      // Agents need this too — it's where their own landlord list (for the
      // "Assign to Landlord" field) comes from, not just admin's owner/
      // caretaker/agent filters.
      if (isAdmin || isAgent) requests.push(API.get('/auth/users'));
      const [pr, hr, ur] = await Promise.all(requests);
      setPlots(Array.isArray(pr.data) ? pr.data : (pr.data.data || []));
      setHouses(Array.isArray(hr.data) ? hr.data : (hr.data.data || []));
      if (ur) {
        const users = ur.data.data || [];
        setLandlords(users.filter(u => u.role === 'landlord' && u.is_approved));
        setCaretakers(users.filter(u => u.role === 'caretaker'));
        setAgents(users.filter(u => u.role === 'agent'));
      }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }

    // Tenant info for occupied-unit cards (name/phone/rent balance) — fetched
    // separately so a permissions hiccup here (role lacks tenants.view)
    // doesn't block plots/houses from loading; cards just show no tenant info.
    try {
      const tr = await API.get('/tenants');
      setTenants(Array.isArray(tr.data) ? tr.data : (tr.data.data || []));
    } catch (e) { setTenants([]); }

    // Payments and maintenance requests — same reasoning, each gated by its
    // own permission (payments.view / maintenance.view) that a caretaker or
    // a narrowly-scoped agent might not have; missing either just means the
    // corresponding header stat doesn't show for that property, not a page
    // failure.
    try {
      const prr = await API.get('/payments');
      setPayments(Array.isArray(prr.data) ? prr.data : (prr.data.data || []));
    } catch (e) { setPayments([]); }
    try {
      const mrr = await API.get('/maintenance');
      setMaintenanceRequests(Array.isArray(mrr.data) ? mrr.data : (mrr.data.data || []));
    } catch (e) { setMaintenanceRequests([]); }
    try {
      const exr = await API.get('/expenses');
      setExpenses(Array.isArray(exr.data) ? exr.data : (exr.data.data || []));
    } catch (e) { setExpenses([]); }
  }

  // Intentionally run once on mount only — `load` is a plain function
  // recreated every render, so including it in the deps array would refetch
  // on every render instead of just once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  // Scroll to the plot flagged by the dashboard alert's "Review" button, once
  // its card actually exists in the DOM. Highlight fades after a few seconds
  // so it doesn't linger forever if the landlord/agent just leaves it open.
  useEffect(() => {
    if (!highlightPlotId || plots.length === 0) return;
    const node = plotRefs.current[highlightPlotId];
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = setTimeout(() => setHighlightPlotId(null), 4000);
    return () => clearTimeout(t);
  }, [highlightPlotId, plots]);

  // Same idea, but for a specific UNIT — this is what the "Review" button on
  // the floating pending-approval toast now uses, so it drops the admin right
  // onto the unit that actually needs approving instead of just the page.
  useEffect(() => {
    if (!highlightHouseId || houses.length === 0) return;
    const house = houses.find(h => String(h.id) === String(highlightHouseId));
    if (house) setExpandedPlotIds(prev => prev.has(house.plot_id) ? prev : new Set(prev).add(house.plot_id));
  }, [highlightHouseId, houses]);

  useEffect(() => {
    if (!highlightHouseId) return;
    const node = houseRefs.current[highlightHouseId];
    if (!node) return; // not rendered yet — the effect above expands its plot, this re-runs once it is
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = setTimeout(() => setHighlightHouseId(null), 4000);
    return () => clearTimeout(t);
  }, [highlightHouseId, houses, expandedPlotIds]);

  function togglePlotExpanded(plotId) {
    setExpandedPlotIds(prev => {
      const next = new Set(prev);
      if (next.has(plotId)) next.delete(plotId); else next.add(plotId);
      return next;
    });
  }

  function openAddPlot() {
    setEditing(null);
    // Admin's blank owner_id means "— Admin (self) —", a valid choice, so
    // defaulting it to the first landlord is just a convenience. An agent
    // has no such self-own option — blank is only ever a placeholder they
    // must change — so don't pre-pick landlords[0] for them; leave it blank
    // and let the required "— Select landlord —" placeholder force an
    // actual, deliberate selection instead of one chosen by load order.
    setForm({ name: '', location: '', description: '', owner_id: isAgent ? '' : (landlords[0]?.id || ''), agent_id: '', agent_fee_percent: '', gps_lat: '', gps_lng: '' });
    setModal('plot'); setError('');
  }

  function openEditPlot(plot) {
    setEditing(plot);
    setForm({
      name:        plot.name,
      location:    plot.location    || '',
      description: plot.description || '',
      owner_id:    plot.user_id     || '',
      agent_id:    plot.agent_id    || '',
      agent_fee_percent: plot.agent_fee_percent != null ? String(plot.agent_fee_percent) : '',
      gps_lat:     plot.gps_lat     != null ? String(plot.gps_lat) : '',
      gps_lng:     plot.gps_lng     != null ? String(plot.gps_lng) : '',
    });
    setModal('plot'); setError('');
  }

  function openAddHouse(plotId) {
    setEditing(null);
    setForm({ unit_number: '', house_type: 'Bedsitter', rent_amount: '', deposit: '', plot_id: String(plotId || plots[0]?.id || ''), status: 'vacant', description: '' });
    setModal('house'); setError('');
  }

  // ── Add several units at once ───────────────────────────────────────────────
  function openBulk(plotId) {
    setBulk({ plot_id: String(plotId || plots[0]?.id || ''), mode: 'floors',
              prefix: '', start: '1', count: '10', pad: false,                       // number range
              floors: '4', perFloor: '6', firstFloor: '1', style: 'floor', runStart: '1',   // by floor
              list: '',                                                               // pasted list
              house_type: 'Bedsitter', floor: '', rent_amount: '', deposit: '', status: 'vacant' });
    setBulkResult(null); setBulkProgress(null); setError('');
  }

  // Turns the form into a clean list of { unit, floor }.
  //  - by floor:   4 floors x 6 units, first floor 1  ->  101..106 (floor 1), 201..206 (floor 2) ...
  //                or continuous numbering 1..24 with the floor worked out automatically
  //  - range:      prefix + first number + how many
  //  - list:       "A1, A2, B1-B5, Shop 1"
  function expandUnits(b) {
    const out = [];
    const sharedFloor = b.floor === '' || b.floor == null ? null : b.floor;
    if (b.mode === 'floors') {
      const floors = Math.min(60, Math.max(0, parseInt(b.floors, 10) || 0));
      const per    = Math.min(100, Math.max(0, parseInt(b.perFloor, 10) || 0));
      const first  = Math.min(60, Math.max(0, parseInt(b.firstFloor, 10) || 0));
      const prefix = (b.prefix || '').trim();
      let run = parseInt(b.runStart, 10); if (Number.isNaN(run)) run = 1;
      for (let f = 0; f < floors; f++) {
        const fl = first + f;
        for (let u = 1; u <= per; u++) {
          const name = b.style === 'run' ? `${prefix}${run++}` : `${prefix}${fl === 0 ? 'G' : fl}${String(u).padStart(2, '0')}`;
          out.push({ unit: name, floor: fl });
        }
      }
    } else if (b.mode === 'range') {
      const n = Math.min(200, Math.max(0, parseInt(b.count, 10) || 0));
      const start = parseInt(b.start, 10);
      if (Number.isNaN(start)) return [];
      const width = b.pad ? String(start + n - 1).length : 0;
      for (let i = 0; i < n; i++) out.push({ unit: `${(b.prefix || '').trim()}${String(start + i).padStart(width, '0')}`, floor: sharedFloor });
    } else {
      String(b.list || '').split(/[\n,;]+/).map(s => s.trim()).filter(Boolean).forEach(tok => {
        const m = tok.match(/^([A-Za-z]*)(\d+)\s*-\s*(?:\1)?(\d+)$/);   // S1-S10, S1-10, 01-12
        if (m) {
          const a = parseInt(m[2], 10), z = parseInt(m[3], 10), width = m[2].startsWith('0') ? m[2].length : 0;
          for (let i = a; i <= z && out.length < 400; i++) out.push({ unit: `${m[1]}${String(i).padStart(width, '0')}`, floor: sharedFloor });
        } else out.push({ unit: tok, floor: sharedFloor });
      });
    }
    const seen = new Set();
    return out.filter(x => { const k = x.unit.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 200);
  }

  async function saveBulk(units) {
    setBulkBusy(true); setBulkResult(null); setError('');
    const shared = { house_type: bulk.house_type, rent_amount: bulk.rent_amount, deposit: bulk.deposit, status: bulk.status };
    try {
      // One request, one transaction (POST /houses/bulk).
      const r = await API.post('/houses/bulk', { plot_id: bulk.plot_id, units: units.map(u => ({ unit_number: u.unit, floor: u.floor })), ...shared });
      await load();
      setBulkResult({ created: r.data?.created ?? units.length, skipped: r.data?.skipped || [], failed: [], message: r.data?.message });
    } catch (e) {
      if (e.response?.status !== 404) {            // a real error (permission, validation...) - show it and stay on the form
        setError(e.response?.data?.error || e.message || 'Could not create the units.');
      } else {
        // Server has not been updated with /houses/bulk yet: fall back to creating them one by one.
        setBulkProgress({ done: 0, total: units.length });
        const failed = []; let created = 0; let next = 0;
        const worker = async () => {
          while (next < units.length) {
            const u = units[next++];
            try {
              await API.post('/houses', { plot_id: bulk.plot_id, unit_number: u.unit, ...shared, meter_no: '', floor: u.floor === '' || u.floor == null ? null : u.floor });
              created++;
            } catch (err) { failed.push({ unit: u.unit, msg: err.response?.data?.error || 'Could not create' }); }
            setBulkProgress(p => ({ ...(p || { total: units.length }), done: ((p && p.done) || 0) + 1 }));
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        await load();
        setBulkResult({ created, skipped: [], failed });
      }
    }
    setBulkBusy(false);
  }

  function openEditHouse(house) {
    setEditing(house);
    // house.description comes from the same PATCH /houses/:id/description
    // endpoint used below — this is the unit's public listing blurb, shown
    // as-is on the public vacant-units page. There was previously no field
    // anywhere in this form to see or change it, so whatever ended up in
    // that column (including leftover test text) stayed stuck there with
    // no way to clear it short of editing the database directly.
    setForm({ unit_number: house.unit_number, house_type: house.house_type, rent_amount: house.rent_amount, deposit: house.deposit || '', plot_id: house.plot_id, status: house.status, meter_no: house.meter_no || '', floor: house.floor != null ? String(house.floor) : '', description: house.description || '' });
    setModal('house'); setError('');
  }

  async function handleSave() {
    setSaving(true); setError('');
    try {
      if (modal === 'plot') {
        const plotPayload = {
          ...form,
          gps_lat: form.gps_lat === '' || form.gps_lat == null ? null : parseFloat(form.gps_lat),
          gps_lng: form.gps_lng === '' || form.gps_lng == null ? null : parseFloat(form.gps_lng),
        };
        if (editing) {
          await API.put(`/plots/${editing.id}`, plotPayload);
        } else {
          await API.post('/plots', plotPayload);
        }
      } else {
        const housePayload = {
          plot_id:    form.plot_id,
          unit_number: form.unit_number,
          house_type: form.house_type,
          rent_amount: form.rent_amount,
          deposit:    form.deposit,
          status:     form.status,
          meter_no:   form.meter_no || '',
          floor:      form.floor === '' || form.floor == null ? null : form.floor,
        };
        let houseId = editing?.id;
        if (editing) {
          await API.put(`/houses/${editing.id}`, housePayload);
        } else {
          const createRes = await API.post('/houses', housePayload);
          houseId = createRes.data?.data?.id;
        }
        // Separate endpoint — the main create/update above never touches
        // `description` (confirmed in backend/routes/houses.js: neither
        // POST / nor PUT /:id destructure it from the body), only
        // PATCH /houses/:id/description does. Only staff who could already
        // see this field (gated below on houses.edit, against this same
        // plot) can call it. form.plot_id is this house's property either
        // way — the plot picker above sets it on a new unit, and
        // openEditHouse seeds it from the existing house on edit.
        if (can('houses.edit', form.plot_id) && houseId) {
          await API.patch(`/houses/${houseId}/description`, { description: form.description || null });
        }
      }
      await load();
      setModal(null);
      setEditing(null);
    } catch (e) {
      setError(e.response?.data?.error || (typeof e.message === 'string' ? e.message : 'Failed to save'));
    } finally { setSaving(false); }
  }

  async function handleDeletePlot(id) {
    if (!window.confirm('Delete this plot? All units inside will also be deleted.')) return;
    try {
      await API.delete(`/plots/${id}`);
      await load();
    } catch (e) { alert(e.response?.data?.error || 'Failed to delete plot'); }
  }

  async function handleDeleteHouse(id) {
    if (!window.confirm('Delete this unit?')) return;
    try {
      await API.delete(`/houses/${id}`);
      await load();
    } catch (e) { alert(e.response?.data?.error || 'Failed to delete unit'); }
  }

  // Caretakers: a plot can have several. Matched via the admin-only
  // `caretakers` list when available (admin sees every caretaker's full
  // plot assignment string) — but that list is never fetched at all for
  // landlord/agent, who'd otherwise always see "None assigned" even when a
  // caretaker genuinely is assigned. Falls back to plot.caretaker_name,
  // which GET /plots now returns directly, already scoped correctly for
  // every role, same pattern plotAgent() below already used successfully.
  const plotCaretakers = (plot) => {
    const matched = caretakers.filter(c =>
      String(c.plot_id) === String(plot.id) ||
      (c.caretaker_plots || '').split(',').map(n => n.trim()).includes(plot.name)
    );
    if (matched.length > 0) return matched;
    return plot.caretaker_name ? [{ name: plot.caretaker_name }] : [];
  };

  // Agent: each property has its OWN agent (plots.agent_id, via GET /plots),
  // or none when self-managed — a landlord can have some properties run by
  // an agent and the rest managed themselves. The landlord's permissions on
  // each property follow it (restricted where an agent manages it, full
  // where they don't).
  const plotAgent = (plot) => {
    if (plot.agent_id == null) return undefined;
    return agents.find(a => String(a.id) === String(plot.agent_id))
        || (plot.agent_name ? { id: plot.agent_id, name: plot.agent_name } : undefined);
  };

  // Unpaid rent total for a property — sum of every active tenant's balance
  // across its units, same `tenant.balance` figure already shown per-unit
  // (clamped at 0 so a credit/overpaid tenant doesn't net against someone
  // else's arrears and understate the total).
  const plotUnpaidRent = (plotId) => {
    const houseIds = new Set(allPlotHouses(plotId).map(h => h.id));
    return tenants
      .filter(t => houseIds.has(t.house_id) && t.is_active !== false)
      .reduce((sum, t) => sum + Math.max(0, parseFloat(t.balance || 0)), 0);
  };

  // This month's collected revenue for a property — same "valid payment"
  // definition (excludes failed/pending) and same-month filter Dashboard.jsx
  // uses for its own Revenue (Month) tile, just scoped to one plot_id
  // (payments already carries plot_id directly from GET /payments' join).
  const plotMonthRevenue = (plotId) => {
    const now = new Date();
    return payments
      .filter(p => String(p.plot_id) === String(plotId))
      .filter(p => p.status !== 'failed' && p.status !== 'pending')
      .filter(p => {
        const d = new Date(p.payment_date);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      })
      .reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
  };

  // This month's confirmed expenses for a property — mirrors
  // plotMonthRevenue above, but on the cost side. Excludes 'pending'
  // (caretaker-entered, unconfirmed) expenses, same rule the Dashboard's
  // Maintenance Spend (Month) tile already uses — an unconfirmed cost isn't
  // real spend yet.
  const plotMonthExpenses = (plotId) => {
    const now = new Date();
    return expenses
      .filter(e => String(e.plot_id) === String(plotId))
      .filter(e => e.status !== 'pending')
      .filter(e => {
        const d = new Date(e.expense_date);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      })
      .reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  };

  // Maintenance requests currently pending on this property specifically —
  // same 'pending' status Dashboard.jsx's own pendingRequests stat counts.
  const plotPendingMaintenance = (plotId) =>
    maintenanceRequests.filter(m => String(m.plot_id) === String(plotId) && m.status === 'pending').length;

  // Caretaker workload — not this property's own count, but how many open
  // requests (pending + in_progress) this property's caretaker(s) are
  // carrying across EVERY property they're assigned to, so you can tell
  // "lightly loaded" from "already stretched thin" before handing them one
  // more thing. Caretakers can be matched by id or, for the plot.caretaker_name
  // fallback case, by name only — plotCaretakers() already resolves that
  // per-plot, this just reuses it against every OTHER plot too.
  const caretakerWorkload = (plot) => {
    const cts = plotCaretakers(plot);
    if (cts.length === 0) return null;
    const theirPlotIds = new Set();
    for (const other of plots) {
      const otherCts = plotCaretakers(other);
      const overlaps = otherCts.some(oc => cts.some(c =>
        (c.id != null && String(c.id) === String(oc.id)) || (c.id == null && oc.id == null && c.name === oc.name)
      ));
      if (overlaps) theirPlotIds.add(other.id);
    }
    return maintenanceRequests.filter(m =>
      theirPlotIds.has(m.plot_id) && (m.status === 'pending' || m.status === 'in_progress')
    ).length;
  };

  // Owners that actually have plots (works for any role, since each plot
  // carries its owner's id and name).
  const ownerOptions = Array.from(
    new Map(plots.map(pl => [String(pl.user_id), { id: pl.user_id, name: pl.owner_name || 'Admin' }])).values()
  ).sort((a, b) => a.name.localeCompare(b.name));

  const q = search.trim().toLowerCase();
  const visiblePlots = plots.filter(plot => {
    if (q && !`${plot.name} ${plot.location || ''}`.toLowerCase().includes(q)) return false;
    if (ownerFilter !== 'all' && String(plot.user_id) !== String(ownerFilter)) return false;

    const cts = plotCaretakers(plot);
    if (caretakerFilter === 'none' && cts.length > 0) return false;
    if (caretakerFilter !== 'all' && caretakerFilter !== 'none' &&
        !cts.some(c => String(c.id) === String(caretakerFilter))) return false;

    const ag = plotAgent(plot);
    if (agentFilter === 'none' && ag) return false;
    if (agentFilter !== 'all' && agentFilter !== 'none' &&
        !(ag && String(ag.id) === String(agentFilter))) return false;

    return true;
  });

  const plotOccupancyPct = (plotId) => {
    const list = houses.filter(h => h.plot_id === plotId);
    return list.length ? list.filter(h => h.status === 'occupied').length / list.length : 0;
  };
  const sortedPlots = [...visiblePlots].sort((a, b) => {
    if (sortBy === 'unpaid')    return plotUnpaidRent(b.id) - plotUnpaidRent(a.id);
    if (sortBy === 'occupancy') return plotOccupancyPct(a.id) - plotOccupancyPct(b.id); // emptiest first
    if (sortBy === 'collected') return plotMonthRevenue(a.id) - plotMonthRevenue(b.id); // lowest first
    return String(a.name).localeCompare(String(b.name));
  });

  const filtersActive = !!q || sortBy !== 'name' || ownerFilter !== 'all' || statusFilter !== 'all' || caretakerFilter !== 'all' || agentFilter !== 'all';
  function clearFilters() { setSearch(''); setSortBy('name'); setOwnerFilter('all'); setStatusFilter('all'); setCaretakerFilter('all'); setAgentFilter('all'); }
  const statusCounts = {
    all: houses.length,
    vacant: houses.filter(h => h.status === 'vacant').length,
    occupied: houses.filter(h => h.status === 'occupied').length,
    maintenance: houses.filter(h => h.status === 'maintenance').length,
  };

  const allPlotHouses = (plotId) => houses.filter(h => h.plot_id === plotId);
  const plotHouses = (plotId) => allPlotHouses(plotId).filter(h => statusFilter === 'all' || h.status === statusFilter);

  // Active tenant currently occupying a unit, for the occupied-unit card's
  // name/phone/balance block. Rent balance only — deposit status lives on
  // the Tenants page, not here, to avoid the "paid up: rent or deposit?"
  // ambiguity that came up before.
  const tenantForHouse = (houseId) => tenants.find(t => String(t.house_id) === String(houseId) && t.is_active !== false);

  async function approveHouse(houseId) {
    try {
      await API.patch(`/houses/${houseId}/approve`);
      setHouses(hs => hs.map(h => h.id === houseId ? { ...h, is_approved: true, rejection_reason: null } : h));
      // Tell Layout's sidebar badge (and the dashboard banner) to recount
      // immediately, instead of leaving them stuck until the next 30s poll.
      window.dispatchEvent(new Event('pending-units-changed'));
    } catch (e) { console.error(e); }
  }

  async function rejectHouse(houseId, reason) {
    try {
      await API.patch(`/houses/${houseId}/reject`, { reason });
      setHouses(hs => hs.map(h => h.id === houseId ? { ...h, is_approved: false, rejection_reason: reason || 'Rejected' } : h));
      window.dispatchEvent(new Event('pending-units-changed'));
    } catch (e) { console.error(e); }
  }

  async function openMediaManager(house) {
    setMediaUnit(house);
    setMediaErr('');
    try {
      const res = await API.get(`/listings/media/${house.id}`);
      setMedia(res.data.data || []);
    } catch { setMedia([]); }
  }

  async function handleMediaUpload(e) {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    setUploading(true); setMediaErr('');
    const formData = new FormData();
    files.forEach(f => formData.append('files', f));
    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL || 'http://localhost:5000/api'}/listings/media/${mediaUnit.id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: formData,
      });
      const data = await res.json();
      if (data.success) setMedia(m => [...m, ...data.data]);
      else setMediaErr(data.error || 'Upload failed');
    } catch { setMediaErr('Upload failed. Please try again.'); }
    finally { setUploading(false); e.target.value = ''; }
  }

  async function deleteMedia(id) {
    try {
      await API.delete(`/listings/media/${id}`);
      setMedia(m => m.filter(x => x.id !== id));
    } catch { setMediaErr('Failed to delete.'); }
  }

  return (
    <div style={{ maxWidth: 1400, margin: '0 auto' }}>
      <style>{`
        .plot-header { display: grid; grid-template-columns: minmax(0, 1fr) 280px auto; gap: 16px 24px; align-items: center; }
        @media (max-width: 900px) { .plot-header { grid-template-columns: 1fr; } .plot-header-actions { justify-content: space-between; } }
        .plot-assign-link { background: none; border: none; padding: 0; font-size: 13px; font-weight: 600; color: var(--primary, #1b6b45); cursor: pointer; }
        .plot-assign-link:hover { text-decoration: underline; }
      `}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontFamily: 'Bricolage Grotesque', fontSize: 32, fontWeight: 700, marginBottom: 4, letterSpacing: '-0.4px', color: 'var(--text)' }}>Properties</h1>
          <p style={{ color: 'var(--muted)', fontSize: 14 }}>
            {filtersActive && visiblePlots.length !== plots.length ? `Showing ${visiblePlots.length} of ${plots.length} plots` : `${plots.length} plots`} · {houses.length} units
          </p>
        </div>
        {can('plots.create') && (
          <button onClick={openAddPlot} style={{ padding: '0 18px', minHeight: 44, borderRadius: 10, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>+ Add plot</button>
        )}
      </div>

      {/* Filter bar */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 16, marginBottom: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
          <div>
            <div style={filterLabelStyle}>Show units</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[['all', 'All'], ['vacant', 'Vacant'], ['occupied', 'Occupied'], ['maintenance', 'Maintenance']]
                .filter(([val]) => val !== 'maintenance' || statusCounts.maintenance > 0 || statusFilter === 'maintenance')
                .map(([val, label]) => {
                const on = statusFilter === val;
                return (
                  <button key={val} onClick={() => setStatusFilter(val)} style={{
                    padding: '7px 12px', borderRadius: 99, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    border: `1px solid ${on ? 'var(--primary, #1b6b45)' : 'var(--border)'}`,
                    background: on ? 'var(--primary, #1b6b45)' : 'var(--surface)',
                    color: on ? '#fff' : 'var(--text)',
                    opacity: !on && statusCounts[val] === 0 && val !== 'all' ? 0.5 : 1,
                  }}>
                    {label} <span style={{ opacity: 0.7, marginLeft: 2, ...NUM }}>{statusCounts[val]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {ownerOptions.length > 1 && (
            <FilterSelect label="Owner" value={ownerFilter} onChange={setOwnerFilter}
              allLabel="All owners" options={ownerOptions} />
          )}

          {isAdmin && (
            <>
              <FilterSelect label="Caretaker" value={caretakerFilter} onChange={setCaretakerFilter}
                allLabel="All caretakers" noneLabel="No caretaker" options={caretakers} />
              <FilterSelect label="Agent" value={agentFilter} onChange={setAgentFilter}
                allLabel="All agents" noneLabel="No agent" options={agents} />
            </>
          )}

          <div style={{ minWidth: 170 }}>
            <div style={filterLabelStyle}>Sort by</div>
            <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{
              width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', outline: 'none',
              border: `1px solid ${sortBy !== 'name' ? 'var(--primary, #1b6b45)' : 'var(--border)'}`,
              background: 'var(--surface)', color: 'var(--text)',
            }}>
              <option value="name">Name (A–Z)</option>
              <option value="unpaid">Most unpaid rent</option>
              <option value="occupancy">Lowest occupancy</option>
              <option value="collected">Lowest collected this month</option>
            </select>
          </div>

          <ExpandableSearch value={search} onChange={setSearch} />

          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            {filtersActive && (
              <button onClick={clearFilters} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', fontSize: 12, fontWeight: 600, color: 'var(--text)', cursor: 'pointer' }}>Clear filters</button>
            )}
          </div>
        </div>
      </div>

      {loading ? <div style={{ color: 'var(--muted)', padding: 40, textAlign: 'center' }}>Loading...</div> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          {plots.length === 0 && <div style={{ textAlign: 'center', color: 'var(--muted)', padding: 60 }}>No properties yet. Add your first plot to get started.</div>}
          {plots.length > 0 && visiblePlots.length === 0 && <div style={{ textAlign: 'center', color: 'var(--muted)', padding: 60 }}>No plots match your filters. <button type="button" className="plot-assign-link" onClick={clearFilters}>Clear filters</button></div>}
          {sortedPlots.map(plot => {
            const expanded = expandedPlotIds.has(plot.id);
            return (
            <div key={plot.id} ref={el => { plotRefs.current[plot.id] = el; }} style={{
              background: 'var(--surface, #ffffff)', borderRadius: 'var(--radius)',
              boxShadow: String(plot.id) === String(highlightPlotId) ? '0 0 0 3px var(--amber, #d97706), 0 4px 20px rgba(217,119,6,0.35)' : 'none',
              border: String(plot.id) === String(highlightPlotId) ? '1.5px solid var(--amber, #d97706)' : '1px solid var(--border, #e3e9e4)',
              overflow: 'hidden', transition: 'box-shadow 0.4s ease, border-color 0.4s ease',
            }}>
              {/* Plot header */}
              <div className="plot-header" onClick={() => togglePlotExpanded(plot.id)} style={{ padding: '18px 24px', borderBottom: '1px solid var(--border, #cbd5e1)', background: 'var(--surface2, #f1f5f9)', cursor: 'pointer' }}>
                <div>
                  <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 17, marginBottom: 8, color: 'var(--text)' }}>{plot.name}</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: 64 }}>Location</span>
                      <span style={{ fontSize: 13, color: 'var(--text)' }}><IconInline name="📍" size={14} />{formatLocation(plot.location)}</span>
                    </div>
                    {(isAdmin || isAgent || isCaretaker) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: 64 }}>Owner</span>
                        {/* landlords.find(...) only ever resolves for admin, since that list is
                            admin-only fetched — plot.owner_name (from GET /plots directly) works
                            correctly for every role, same fix as caretaker/agent above. */}
                        <span style={{ fontSize: 13, color: 'var(--text)' }}><IconInline name="👤" size={14} />{landlords.find(l => l.id === plot.user_id)?.name || plot.owner_name || 'Admin'}</span>
                      </div>
                    )}
                    {!isCaretaker && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: 64 }}>Caretaker</span>
                        {(() => {
                          const cts = plotCaretakers(plot);
                          return cts.length
                            ? <span style={{ fontSize: 13, color: 'var(--text)' }}><IconInline name="🧑‍🔧" size={14} />{cts.map(c => c.name).join(', ')}</span>
                            : <span style={{ fontSize: 13, color: 'var(--muted)', fontStyle: 'italic' }}>
                                None assigned
                                {can('users.assign_caretaker') && (
                                  <> · <button type="button" className="plot-assign-link" onClick={e => { e.stopPropagation(); navigate('/users'); }}>+ Assign</button></>
                                )}
                              </span>;
                        })()}
                      </div>
                    )}
                    {/* Hidden when the viewer IS the agent shown — "Agent: you" is useless;
                        they need the Owner row above instead, which agents can now see. */}
                    {String(plot.agent_id) !== String(user?.id) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: 64 }}>Agent</span>
                        {(() => {
                          const ag = plotAgent(plot);
                          return ag
                            ? <span style={{ fontSize: 13, color: 'var(--text)' }}><IconInline name="🤝" size={14} />{ag.name}</span>
                            : <span style={{ fontSize: 13, color: 'var(--muted)', fontStyle: 'italic' }}>
                                None assigned
                                {can('plots.edit', plot.id) && (
                                  <> · <button type="button" className="plot-assign-link" onClick={e => { e.stopPropagation(); openEditPlot(plot); }}>+ Assign</button></>
                                )}
                              </span>;
                        })()}
                      </div>
                    )}
                  </div>
                </div>

                {/* Occupancy rate — fills the empty middle of the header, same
                    vacant/occupied/maintenance math the stat row above and the
                    Dashboard's own Occupancy Rate tile already use. */}
                {(() => {
                  const list = allPlotHouses(plot.id);
                  const total = list.length;
                  const occ = list.filter(h => h.status === 'occupied').length;
                  const vac = list.filter(h => h.status === 'vacant').length;
                  const pct = total > 0 ? Math.round((occ / total) * 100) : 0;
                  const barColor = pct >= 80 ? 'var(--green, #16a34a)' : pct >= 50 ? 'var(--amber, #d97706)' : 'var(--red, #dc2626)';
                  return total > 0 ? (
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 5 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Occupancy</span>
                        <span style={{ fontSize: 15, fontWeight: 700, color: barColor, ...NUM }}>{pct}%</span>
                      </div>
                      <div style={{ height: 7, borderRadius: 99, background: 'var(--border)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${pct}%`, borderRadius: 99, background: barColor, transition: 'width 0.3s ease' }} />
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 5 }}>{occ} occupied · {vac} vacant</div>
                    </div>
                  ) : <div />;
                })()}

                <div className="plot-header-actions" style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end' }}>
                  <span aria-hidden="true" title={expanded ? 'Collapse units' : 'Expand units'} style={{
                    width: 30, height: 30, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text)', flexShrink: 0,
                  }}>
                    <span style={{ display: 'flex', transition: 'transform 0.2s ease', transform: expanded ? 'rotate(0deg)' : 'rotate(-90deg)' }}><Icon name="▾" size={16} /></span>
                  </span>
                  <span style={{ background: isDark ? 'rgba(143,209,173,0.18)' : 'var(--primary-light)', color: isDark ? '#8fd1ad' : 'var(--primary)', padding: '4px 12px', borderRadius: 99, fontSize: 12, fontWeight: 600, minWidth: 72, textAlign: 'center', ...NUM }}>
                    {allPlotHouses(plot.id).length} units
                  </span>
                  {/* Gated on actual permissions, not role — a role-based check
                      (e.g. !isCaretaker) still shows this menu to someone like
                      landlord_with_agent, who the backend will reject on click.
                      Showing an action a click would just 403 on is worse than
                      not showing it; the menu itself disappears when nothing
                      in it is actually allowed. */}
                  {(() => {
                    // All three checked against THIS plot specifically
                    // (plot.id) — POST /houses and PUT/DELETE /plots/:id
                    // all resolve the permission the same way, against the
                    // same plot.
                    const items = [
                      ...(can('houses.create', plot.id) ? [{ label: '+ Add Unit', onClick: () => openAddHouse(plot.id) }, { label: '+ Add several units', onClick: () => openBulk(plot.id) }] : []),
                      { label: '3D view', onClick: () => navigate(`/building?plot=${plot.id}`) },
                      ...(can('plots.edit', plot.id)    ? [{ label: 'Edit', onClick: () => openEditPlot(plot) }] : []),
                      ...(can('plots.delete', plot.id)  ? [{ label: 'Delete', onClick: () => handleDeletePlot(plot.id), danger: true }] : []),
                    ];
                    return items.length > 0
                      ? <ActionMenu id={`plot-${plot.id}`} openMenu={openMenu} setOpenMenu={setOpenMenu} items={items} />
                      : null;
                  })()}
                </div>
              </div>

              {/* Secondary stat strip — unpaid rent, this month's collected
                  revenue, open maintenance requests, and (inline on the
                  caretaker's own row above) their total workload. Each pill
                  only renders once its underlying data actually loaded
                  (payments/maintenanceRequests can be empty for a role
                  that lacks that permission), so a gap in access just
                  means one fewer pill, not a broken-looking "KES 0". */}
              {(() => {
                const unpaid = plotUnpaidRent(plot.id);
                const monthRev = plotMonthRevenue(plot.id);
                const monthExp = plotMonthExpenses(plot.id);
                const pendingM = plotPendingMaintenance(plot.id);
                const workload = caretakerWorkload(plot);
                // Severity for unpaid rent = unpaid as a share of the rent the
                // occupied units are expected to bring in each month.
                const expectedMonthly = allPlotHouses(plot.id)
                  .filter(h => h.status === 'occupied')
                  .reduce((sum, h) => sum + parseFloat(h.rent_amount || 0), 0);
                const unpaidRatio = expectedMonthly > 0 ? unpaid / expectedMonthly : (unpaid > 0 ? 1 : 0);
                const unpaidTone = unpaid <= 0 ? 'green' : unpaidRatio < 0.1 ? 'neutral' : unpaidRatio < 0.5 ? 'amber' : 'red';
                const pill = (label, value, tone, muted) => (
                  <span style={{
                    ...NUM, opacity: muted ? 0.6 : 1,
                    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 99,
                    fontSize: 12, fontWeight: 600,
                    background: tone === 'red' ? 'var(--red-light, #fee2e2)' : tone === 'amber' ? 'var(--amber-light, #fef3c7)' : 'var(--surface, #ffffff)',
                    border: tone === 'red' || tone === 'amber' ? '1px solid transparent' : '1px solid var(--border)',
                    color: tone === 'red' ? 'var(--red, #b42318)' : tone === 'amber' ? 'var(--amber, #b45309)' : 'var(--text)',
                  }}>
                    <span style={{ opacity: 0.75, fontWeight: 700, textTransform: 'uppercase', fontSize: 10, letterSpacing: '0.4px' }}>{label}</span>
                    {value}
                  </span>
                );
                return (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '12px 24px', background: 'var(--surface2, #f1f5f9)', borderBottom: '1px solid var(--border, #cbd5e1)' }}>
                    {payments.length > 0 && pill('Unpaid rent', `KES ${unpaid.toLocaleString()}`, unpaidTone, unpaid <= 0)}
                    {payments.length > 0 && pill('This month', `KES ${monthRev.toLocaleString()}`, 'blue', false)}
                    {expenses.length > 0 && pill('Expenses', `KES ${monthExp.toLocaleString()}`, monthExp > 0 ? 'amber' : 'green', monthExp <= 0)}
                    {maintenanceRequests.length > 0 && pill('Maintenance', pendingM > 0 ? `${pendingM} pending` : 'none pending', pendingM > 0 ? 'amber' : 'green', pendingM <= 0)}
                    {workload != null && maintenanceRequests.length > 0 && pill('Caretaker load', `${workload} open`, workload > 5 ? 'amber' : 'green', workload === 0)}
                  </div>
                );
              })()}

              {/* Units grid — collapsed by default; clicking the chevron
                  toggles this per property, independent of every other one. */}
              {expanded && (plotHouses(plot.id).length === 0 ? (
                <div style={{ padding: '20px 24px', color: 'var(--muted)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 12, background: isDark ? 'var(--surface2)' : 'transparent' }}>
                  {allPlotHouses(plot.id).length === 0 ? (
                    <>
                      No units added yet.
                      <button onClick={() => openAddHouse(plot.id)} style={{ padding: '5px 12px', borderRadius: 8, border: 'none', background: 'var(--primary)', fontSize: 12, fontWeight: 600, color: '#fff', cursor: 'pointer' }}>+ Add Unit</button>
                    </>
                  ) : (
                    <>No units match this filter.</>
                  )}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, padding: 16 }}>
                  {plotHouses(plot.id).map(house => (
                    <div key={house.id} ref={el => { houseRefs.current[house.id] = el; }} style={{
                      padding: '14px 16px', borderRadius: 10,
                      border: String(house.id) === String(highlightHouseId) ? '1.5px solid var(--amber, #d97706)' : '1px solid var(--border)',
                      boxShadow: String(house.id) === String(highlightHouseId) ? '0 0 0 3px var(--amber, #d97706), 0 4px 20px rgba(217,119,6,0.35)' : 'none',
                      background: house.status === 'vacant' ? 'var(--surface2)' : house.status === 'maintenance' ? hexToRgba('#b42318', 0.08) : hexToRgba('#1b6b45', 0.08),
                      transition: 'box-shadow 0.4s ease, border-color 0.4s ease',
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                        <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)' }}>Unit {house.unit_number}</div>
                        {(() => {
                          // Checked against THIS house's own property
                          // (house.plot_id) — PUT/DELETE /houses/:id now
                          // resolve the permission the same way.
                          const items = [
                            ...(can('houses.edit', house.plot_id)   ? [{ label: 'Edit', onClick: () => openEditHouse(house) }] : []),
                            ...(can('houses.delete', house.plot_id) ? [{ label: 'Delete', onClick: () => handleDeleteHouse(house.id), danger: true }] : []),
                          ];
                          return items.length > 0
                            ? <ActionMenu id={`house-${house.id}`} size="sm" openMenu={openMenu} setOpenMenu={setOpenMenu} items={items} />
                            : null;
                        })()}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>{house.house_type}</div>
                      <div style={{ fontWeight: 700, color: 'var(--primary)', fontSize: 14, ...NUM }}>KES {parseFloat(house.rent_amount).toLocaleString()}/mo</div>
                      {house.status === 'occupied' && (() => {
                        const tenant = tenantForHouse(house.id);

                        // "Occupied" with no matching active tenant row means the status
                        // was set without a real tenant behind it (or one was removed
                        // without freeing the unit) — a data gap, not a rendering bug.
                        // Say so plainly instead of silently showing nothing, with a
                        // shortcut to go fix it.
                        if (!tenant) {
                          return (
                            <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--amber-light, #fef3c7)', border: '1px dashed var(--amber, #d97706)' }}>
                              <div style={{ fontSize: 11, color: 'var(--amber, #d97706)', fontWeight: 700 }}><IconInline name="⚠️" size={12} />No tenant record linked</div>
                              {!isCaretaker && (
                                <button onClick={() => navigate('/tenants')} style={{ marginTop: 5, padding: '3px 9px', borderRadius: 6, border: 'none', background: 'var(--amber, #d97706)', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>
                                  + Add tenant
                                </button>
                              )}
                            </div>
                          );
                        }

                        const balance  = parseFloat(tenant.balance || 0);
                        const initials = (tenant.full_name || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
                        return (
                          <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                              <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--primary-light, #e6efe8)', color: 'var(--primary, #1b6b45)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                                {initials}
                              </div>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={tenant.full_name}>
                                  {tenant.full_name}
                                </div>
                                <div style={{ fontSize: 11, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={tenant.phone}>
                                  <IconInline name="📞" size={13} />{tenant.phone}
                                </div>
                              </div>
                            </div>
                            <span style={{
                              display: 'inline-block', marginTop: 6, padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 700,
                              background: balance > 0 ? 'var(--amber-light, #fef3c7)' : 'var(--green-light, #dcfce7)',
                              color: balance > 0 ? 'var(--amber, #d97706)' : 'var(--green, #16a34a)',
                            }}>
                              {balance > 0 ? `KES ${balance.toLocaleString()} rent owed` : 'Rent Paid Up'}
                            </span>
                          </div>
                        );
                      })()}
                      {house.rejection_reason && (
                        <div style={{ fontSize: 11, color: 'var(--red, #dc2626)', marginTop: 4, fontStyle: 'italic' }}>"{house.rejection_reason}"</div>
                      )}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                        <span style={{ display: 'inline-block', background: house.status === 'vacant' ? 'var(--green-light, #dcfce7)' : house.status === 'maintenance' ? 'var(--red-light, #fee2e2)' : 'var(--amber-light, #fef3c7)', color: house.status === 'vacant' ? 'var(--green, #16a34a)' : house.status === 'maintenance' ? 'var(--red, #dc2626)' : 'var(--amber, #d97706)', padding: '2px 10px', borderRadius: 99, fontSize: 11, fontWeight: 600 }}>{house.status}</span>
                        {house.is_approved !== true && !house.rejection_reason && (
                          <span style={{ display: 'inline-block', background: 'var(--amber-light, #fef3c7)', color: 'var(--amber, #d97706)', padding: '2px 10px', borderRadius: 99, fontSize: 11, fontWeight: 600 }}><IconInline name="⏳" size={12} gap={4} />Pending approval</span>
                        )}
                        {house.rejection_reason && (
                          <span style={{ display: 'inline-block', background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '2px 10px', borderRadius: 99, fontSize: 11, fontWeight: 600 }}><IconInline name="❌" size={12} gap={4} />Rejected</span>
                        )}
                        {house.is_approved !== true && can('houses.approve', house.plot_id) && (
                          <>
                            <button onClick={() => approveHouse(house.id)} style={{ padding: '2px 8px', borderRadius: 6, border: 'none', background: 'var(--green, #16a34a)', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>✓ Approve</button>
                            <button onClick={() => { setRejectTarget(house.id); setRejectReason(''); }} style={{ padding: '2px 8px', borderRadius: 6, border: 'none', background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>✗ Reject</button>
                          </>
                        )}
                        {/* Inline reject reason */}
                        {rejectTarget === house.id && (
                          <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <input value={rejectReason} onChange={e => setRejectReason(e.target.value)}
                              placeholder="Reason (optional)..."
                              style={{ flex: 1, minWidth: 120, padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', fontSize: 11, color: 'var(--text)', outline: 'none' }} />
                            <button onClick={() => { rejectHouse(house.id, rejectReason); setRejectTarget(null); }}
                              style={{ padding: '4px 8px', borderRadius: 6, border: 'none', background: 'var(--red, #dc2626)', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>Confirm</button>
                            <button onClick={() => setRejectTarget(null)}
                              style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}>Cancel</button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            );
          })}
        </div>
      )}

      {/* Add several units */}
      {bulk && (() => {
        const plot = plots.find(p => String(p.id) === String(bulk.plot_id));
        const all = expandUnits(bulk);
        const existing = new Set(houses.filter(h => String(h.plot_id) === String(bulk.plot_id)).map(h => String(h.unit_number).trim().toLowerCase()));
        const dupes = all.filter(x => existing.has(x.unit.toLowerCase()));
        const todo = all.filter(x => !existing.has(x.unit.toLowerCase()));
        const rentOk = parseFloat(bulk.rent_amount) > 0;
        const set = (k, v) => setBulk(b => ({ ...b, [k]: v }));
        const byFloor = {};
        todo.forEach(x => { const k = x.floor == null || x.floor === '' ? '' : String(x.floor); (byFloor[k] = byFloor[k] || []).push(x.unit); });
        const floorKeys = Object.keys(byFloor).sort((a, b) => (a === '' ? -1 : b === '' ? 1 : Number(a) - Number(b)));
        const floorLabel = (k) => k === '' ? '' : (Number(k) === 0 ? 'Ground floor' : `Floor ${k}`);
        const chip = (u, skipped) => (
          <span key={u} style={{ padding: '3px 10px', borderRadius: 99, fontSize: 12, fontWeight: 600, background: skipped ? 'var(--amber-light, #fef3c7)' : 'var(--primary-light, #e6efe8)', color: skipped ? 'var(--amber, #b45309)' : 'var(--primary, #1b6b45)', textDecoration: skipped ? 'line-through' : 'none' }}>{u}</span>
        );
        const tab = (id, label) => (
          <button type="button" onClick={() => set('mode', id)} aria-pressed={bulk.mode === id} style={{ flex: 1, minHeight: 40, borderRadius: 10, border: `1px solid ${bulk.mode === id ? 'var(--primary, #1b6b45)' : 'var(--border)'}`, background: bulk.mode === id ? 'var(--primary-light, #e6efe8)' : 'var(--surface)', color: 'var(--text)', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>{label}</button>
        );
        const ex = bulk.style === 'run' ? `${(bulk.prefix || '').trim()}${bulk.runStart || 1}, ${(bulk.prefix || '').trim()}${(parseInt(bulk.runStart, 10) || 1) + 1} ...` : `${(bulk.prefix || '').trim()}${parseInt(bulk.firstFloor, 10) === 0 ? 'G' : (bulk.firstFloor || 1)}01, ${(bulk.prefix || '').trim()}${parseInt(bulk.firstFloor, 10) === 0 ? 'G' : (bulk.firstFloor || 1)}02 ...`;
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
            <div role="dialog" aria-modal="true" style={{ background: 'var(--surface)', borderRadius: 16, padding: 28, width: '100%', maxWidth: 580, maxHeight: '92vh', overflowY: 'auto', boxShadow: 'var(--shadow-lg)' }}>
              <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 20, margin: '0 0 4px', color: 'var(--text)' }}>Add several units</h2>
              <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--muted)' }}>Create many units in {plot?.name || 'this property'} at once. They share the details below; you can edit any unit afterwards.</p>

              {bulkResult ? (
                <div>
                  <div style={{ padding: '14px 16px', borderRadius: 12, background: 'var(--primary-light, #e6efe8)', color: 'var(--text)', fontWeight: 600, marginBottom: 12 }}>
                    {bulkResult.created} unit{bulkResult.created !== 1 ? 's' : ''} created{bulkResult.skipped?.length ? `, ${bulkResult.skipped.length} skipped because they already exist` : ''}.
                    {bulkResult.message && <div style={{ fontWeight: 500, fontSize: 13, marginTop: 4, color: 'var(--muted)' }}>{bulkResult.message}</div>}
                  </div>
                  {bulkResult.failed?.length > 0 && (
                    <div style={{ padding: '12px 16px', borderRadius: 12, background: 'var(--red-light, #fdecea)', color: 'var(--red, #b42318)', fontSize: 13, marginBottom: 12 }}>
                      <b>{bulkResult.failed.length} could not be created:</b>
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{bulkResult.failed.slice(0, 8).map(f => <li key={f.unit}>{f.unit}: {f.msg}</li>)}</ul>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
                    <button onClick={() => { setBulk(null); setBulkResult(null); setBulkProgress(null); }} style={{ minHeight: 44, padding: '0 22px', borderRadius: 10, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Done</button>
                  </div>
                </div>
              ) : (
                <>
                  {error && <div style={{ background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '10px 14px', borderRadius: 8, marginBottom: 16, fontSize: 13 }}>{error}</div>}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div>
                      <label style={labelStyle}>Property</label>
                      <select value={bulk.plot_id} onChange={e => set('plot_id', e.target.value)} style={inputStyle}>
                        {plots.filter(p => can('houses.create', p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>{tab('floors', 'By floor')}{tab('range', 'Number range')}{tab('list', 'Paste a list')}</div>

                    {bulk.mode === 'floors' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, alignItems: 'end' }}>
                        <Field label="Number of floors" value={bulk.floors} onChange={v => set('floors', v)} type="number" />
                        <Field label="Units per floor" value={bulk.perFloor} onChange={v => set('perFloor', v)} type="number" />
                        <Field label="First floor (0 = ground)" value={bulk.firstFloor} onChange={v => set('firstFloor', v)} type="number" />
                        <div style={{ gridColumn: '1 / span 2' }}>
                          <label style={labelStyle}>Numbering</label>
                          <select value={bulk.style} onChange={e => set('style', e.target.value)} style={inputStyle}>
                            <option value="floor">Floor + number (101, 102 ... 201, 202)</option>
                            <option value="run">Continuous (1, 2, 3 ...)</option>
                          </select>
                        </div>
                        <Field label="Prefix (optional)" value={bulk.prefix} onChange={v => set('prefix', v)} placeholder="e.g. A" />
                        {bulk.style === 'run' && <Field label="Start at" value={bulk.runStart} onChange={v => set('runStart', v)} type="number" />}
                        <div style={{ gridColumn: '1 / -1', fontSize: 12, color: 'var(--muted)' }}>
                          Each unit's floor is set for you. Example: {ex}. Ground floor units are numbered G01, G02 ...
                        </div>
                      </div>
                    )}

                    {bulk.mode === 'range' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, alignItems: 'end' }}>
                        <Field label="Prefix (optional)" value={bulk.prefix} onChange={v => set('prefix', v)} placeholder="e.g. S or A" />
                        <Field label="First number" value={bulk.start} onChange={v => set('start', v)} type="number" />
                        <Field label="How many (max 200)" value={bulk.count} onChange={v => set('count', v)} type="number" />
                        <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text)' }}>
                          <input type="checkbox" checked={bulk.pad} onChange={e => set('pad', e.target.checked)} /> Keep numbers the same length (01, 02, 03)
                        </label>
                      </div>
                    )}

                    {bulk.mode === 'list' && (
                      <div>
                        <label style={labelStyle}>Unit numbers</label>
                        <textarea value={bulk.list} onChange={e => set('list', e.target.value)} rows={3} placeholder="A1, A2, A3   or   A1-A10, B1-B10, Shop 1"
                          style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }} />
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>Separate with commas or new lines. A range like S1-S12 creates S1 to S12.</div>
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div>
                        <label style={labelStyle}>Type</label>
                        <select value={bulk.house_type} onChange={e => set('house_type', e.target.value)} style={inputStyle}>
                          {['Single Room','Double Room','Bedsitter','1 Bedroom','2 Bedroom','3 Bedroom','Shop','Studio'].map(x => <option key={x}>{x}</option>)}
                        </select>
                      </div>
                      {bulk.mode !== 'floors'
                        ? <Field label="Floor (optional)" value={bulk.floor} onChange={v => set('floor', v)} type="number" placeholder="0 = ground" />
                        : <div />}
                      <Field label="Rent (KES)" value={bulk.rent_amount} onChange={v => set('rent_amount', v)} type="number" placeholder="e.g. 5500" />
                      <Field label="Deposit (KES)" value={bulk.deposit} onChange={v => set('deposit', v)} type="number" placeholder="e.g. 5500" />
                    </div>
                    <div>
                      <label style={labelStyle}>Status</label>
                      <select value={bulk.status} onChange={e => set('status', e.target.value)} style={inputStyle}>
                        <option value="vacant">Vacant</option><option value="occupied">Occupied</option><option value="maintenance">Under Maintenance</option>
                      </select>
                    </div>

                    <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface2, #f7faf7)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 8 }}>
                        {todo.length === 0 ? 'Nothing to create yet' : `${todo.length} unit${todo.length !== 1 ? 's' : ''} will be created${floorKeys.filter(k => k !== '').length > 1 ? ` across ${floorKeys.filter(k => k !== '').length} floors` : ''}`}
                        {dupes.length > 0 && <span style={{ color: 'var(--amber, #b45309)', fontWeight: 500 }}> · {dupes.length} already exist and will be skipped</span>}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                        {floorKeys.slice(0, 20).map(k => (
                          <div key={k} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                            {k !== '' && <span style={{ minWidth: 84, fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>{floorLabel(k)}</span>}
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              {byFloor[k].slice(0, 24).map(u => chip(u, false))}
                              {byFloor[k].length > 24 && <span style={{ fontSize: 12, color: 'var(--muted)', alignSelf: 'center' }}>+ {byFloor[k].length - 24} more</span>}
                            </div>
                          </div>
                        ))}
                        {dupes.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 4 }}>{dupes.slice(0, 10).map(x => chip(x.unit, true))}</div>
                        )}
                      </div>
                    </div>
                  </div>

                  {bulkBusy && bulkProgress && (
                    <div style={{ marginTop: 16 }}>
                      <div style={{ height: 6, borderRadius: 9, background: 'var(--border)', overflow: 'hidden' }}>
                        <div style={{ width: `${(bulkProgress.done / Math.max(1, bulkProgress.total)) * 100}%`, height: '100%', background: 'var(--primary, #1b6b45)', transition: 'width .2s' }} />
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Creating {bulkProgress.done} of {bulkProgress.total}...</div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 10, marginTop: 24, justifyContent: 'flex-end' }}>
                    <button onClick={() => setBulk(null)} disabled={bulkBusy} style={{ minHeight: 44, padding: '0 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, color: 'var(--text)', cursor: 'pointer' }}>Cancel</button>
                    <button onClick={() => saveBulk(todo)} disabled={bulkBusy || !todo.length || !rentOk} title={!rentOk ? 'Enter the rent first' : undefined}
                      style={{ minHeight: 44, padding: '0 20px', borderRadius: 10, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer', opacity: (bulkBusy || !todo.length || !rentOk) ? 0.55 : 1 }}>
                      {bulkBusy ? 'Creating...' : `Create ${todo.length || ''} unit${todo.length === 1 ? '' : 's'}`}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Modal */}
      {modal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, padding: 28, width: '100%', maxWidth: 460, boxShadow: 'var(--shadow-lg)' }}>
            <h2 style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 18, marginBottom: 20, color: 'var(--text)' }}>
              {editing ? 'Edit' : 'Add'} {modal === 'plot' ? 'Plot' : 'Unit'}
            </h2>
            {error && <div style={{ background: 'var(--red-light, #fee2e2)', color: 'var(--red, #dc2626)', padding: '10px 14px', borderRadius: 8, marginBottom: 16, fontSize: 13 }}>{error}</div>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {modal === 'plot' ? (<>
                <Field label="Plot Name"   value={form.name}        onChange={v => setForm(f => ({ ...f, name: v }))}        placeholder="e.g. Westlands Apartments" />
                <Field label="Location"    value={form.location}    onChange={v => setForm(f => ({ ...f, location: v }))}    placeholder="e.g. Westlands, Nairobi" />
                <Field label="Description" value={form.description} onChange={v => setForm(f => ({ ...f, description: v }))} placeholder="Optional notes" />

                {/* ── GPS Coordinates (optional) ──────────────────────────
                    Admin can type/paste coordinates directly.
                    Non-admins see the current values read-only so they know
                    whether the plot has been geocoded yet.                  */}
                <div>
                  <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6 }}>
                    GPS Coordinates
                    <span style={{ fontSize: 10, fontWeight: 500, color: isDark ? 'rgba(255,255,255,0.38)' : '#94a3b8', textTransform: 'none', letterSpacing: 0 }}>
                      — optional · auto-filled from location if left blank
                    </span>
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {/* Latitude */}
                    <div>
                      <label style={{ ...labelStyle, fontSize: 10, marginBottom: 4 }}>Latitude</label>
                      {isAdmin ? (
                        <input
                          type="number"
                          step="any"
                          value={form.gps_lat}
                          onChange={e => setForm(f => ({ ...f, gps_lat: e.target.value }))}
                          placeholder="-1.2921"
                          style={inputStyle}
                        />
                      ) : (
                        <div style={{ ...inputStyle, background: isDark ? 'rgba(255,255,255,0.04)' : '#f1f5f9', color: 'var(--muted)', cursor: 'not-allowed', fontSize: 13 }}>
                          {form.gps_lat || <span style={{ fontStyle: 'italic' }}>Not set</span>}
                        </div>
                      )}
                    </div>
                    {/* Longitude */}
                    <div>
                      <label style={{ ...labelStyle, fontSize: 10, marginBottom: 4 }}>Longitude</label>
                      {isAdmin ? (
                        <input
                          type="number"
                          step="any"
                          value={form.gps_lng}
                          onChange={e => setForm(f => ({ ...f, gps_lng: e.target.value }))}
                          placeholder="36.8219"
                          style={inputStyle}
                        />
                      ) : (
                        <div style={{ ...inputStyle, background: isDark ? 'rgba(255,255,255,0.04)' : '#f1f5f9', color: 'var(--muted)', cursor: 'not-allowed', fontSize: 13 }}>
                          {form.gps_lng || <span style={{ fontStyle: 'italic' }}>Not set</span>}
                        </div>
                      )}
                    </div>
                  </div>
                  {/* Status chip — tells admin whether the plot is already on the map */}
                  {isAdmin && (
                    <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                      {form.gps_lat && form.gps_lng ? (
                        <span style={{ fontSize: 11, fontWeight: 600, color: isDark ? '#34d399' : '#16a34a', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />
                          Plot will appear on map
                        </span>
                      ) : (
                        <span style={{ fontSize: 11, fontWeight: 600, color: isDark ? '#fbbf24' : '#d97706', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />
                          Leave blank — auto-geocodes from Location on save
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {(isAdmin || isAgent) && (
                  <div>
                    <label style={labelStyle}>{editing ? 'Reassign Owner' : 'Assign to Landlord'}</label>
                    <select value={form.owner_id} onChange={e => setForm(f => ({ ...f, owner_id: e.target.value }))} style={inputStyle}>
                      {/* Admin may leave this on "— Admin (self) —" and own the plot
                          themselves; an agent has no such option — the backend
                          requires a real landlord (one actually assigned to this
                          agent) for every plot an agent creates. An agent always
                          gets an explicit "— Select landlord —" placeholder (value
                          "") rather than defaulting to landlords[0]: that default
                          was racy against the landlord list still loading or just
                          having changed, and once the control displays a name with
                          no matching option, the browser shows a selection the
                          submitted form.owner_id state doesn't actually have —
                          exactly the "owner_id is required" rejection seen with a
                          landlord visibly selected. Requiring a real pick here
                          keeps what's shown and what's submitted in sync. */}
                      {isAdmin && <option value="">— Admin (self) —</option>}
                      {isAgent && <option value="">— Select landlord —</option>}
                      {landlords.map(l => <option key={l.id} value={l.id}>{l.name} ({l.email})</option>)}
                    </select>
                  </div>
                )}

                {isAdmin && (
                  <div>
                    <label style={labelStyle}>Managing Agent</label>
                    <select value={form.agent_id ?? ''} onChange={e => setForm(f => ({ ...f, agent_id: e.target.value }))} style={inputStyle}>
                      <option value="">— Self-managed (no agent) —</option>
                      {agents.filter(a => a.is_approved || String(a.id) === String(form.agent_id)).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
                      Set per property — the owner's other properties are not affected.
                    </div>
                    {form.agent_id && (
                      <div style={{ marginTop: 12 }}>
                        <label style={labelStyle}>Agent fee (% of rent collected)</label>
                        <input type="number" min="0" max="100" step="0.1" value={form.agent_fee_percent ?? ''} placeholder="e.g. 10"
                          onChange={e => setForm(f => ({ ...f, agent_fee_percent: e.target.value }))} style={inputStyle} />
                        <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
                          The agreed percentage. It is deducted on the owner statement; leave blank if no fee is agreed.
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>) : (<>
                <div>
                  <label style={labelStyle}>Plot</label>
                  <select value={form.plot_id} onChange={e => setForm(f => ({ ...f, plot_id: e.target.value }))} style={inputStyle}>
                    {plots.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <Field label="Unit Number" value={form.unit_number} onChange={v => setForm(f => ({ ...f, unit_number: v }))} placeholder="e.g. A1" />
                <div>
                  <label style={labelStyle}>Type</label>
                  <select value={form.house_type} onChange={e => setForm(f => ({ ...f, house_type: e.target.value }))} style={inputStyle}>
                    {['Single Room','Double Room','Bedsitter','1 Bedroom','2 Bedroom','3 Bedroom','Shop','Studio'].map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <Field label="Floor (0 = ground, optional)" value={form.floor ?? ''} onChange={v => setForm(f => ({ ...f, floor: v }))} placeholder="e.g. 2" type="number" />
                <Field label="Rent (KES)"    value={form.rent_amount} onChange={v => setForm(f => ({ ...f, rent_amount: v }))} placeholder="e.g. 15000" type="number" />
                <Field label="Deposit (KES)" value={form.deposit}     onChange={v => setForm(f => ({ ...f, deposit: v }))}     placeholder="e.g. 15000" type="number" />
                <div>
                  <label style={labelStyle}>Status</label>
                  <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} style={inputStyle}>
                    <option value="vacant">Vacant</option>
                    <option value="occupied">Occupied</option>
                    <option value="maintenance">Under Maintenance</option>
                  </select>
                </div>
                {can('houses.edit', form.plot_id) && (
                  <div>
                    <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6 }}>
                      Public Description
                      <span style={{ fontSize: 10, fontWeight: 500, color: isDark ? 'rgba(255,255,255,0.38)' : '#94a3b8', textTransform: 'none', letterSpacing: 0 }}>
                        — optional · shown as-is on the public listings page
                      </span>
                    </label>
                    <textarea
                      value={form.description || ''}
                      onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                      placeholder="e.g. Bright corner unit with balcony, newly tiled."
                      rows={3}
                      style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
                    />
                  </div>
                )}
              </>)}
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 24, justifyContent: 'flex-end' }}>
              <button onClick={() => { setModal(null); setEditing(null); }} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>Cancel</button>
              <button onClick={handleSave} disabled={saving} style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: 'var(--primary, #1b6b45)', color: '#fff', fontWeight: 600, fontSize: 14 }}>
                {saving ? 'Saving...' : editing ? 'Update' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const filterLabelStyle = { fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 6 };
const labelStyle = { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.4px' };
const inputStyle = { width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface2)', fontSize: 14, color: 'var(--text)', outline: 'none' };

function Field({ label, value, onChange, placeholder, type = 'text' }) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={inputStyle} />
    </div>
  );
}

function FilterSelect({ label, value, onChange, allLabel, noneLabel, options }) {
  const active = value !== 'all';
  return (
    <div style={{ minWidth: 170 }}>
      <div style={filterLabelStyle}>{label}</div>
      <select value={value} onChange={e => onChange(e.target.value)} style={{
        width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', outline: 'none',
        border: `1px solid ${active ? 'var(--primary, #1b6b45)' : 'var(--border)'}`,
        background: 'var(--surface)', color: 'var(--text)',
      }}>
        <option value="all">{allLabel}</option>
        {noneLabel && <option value="none">{noneLabel}</option>}
        {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  );
}

// A search icon that expands into an input when clicked. Stays open while it
// has text; collapses on blur when empty or on Esc (which also clears it).
function ExpandableSearch({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef(null);
  const expanded = open || !!value;

  function openIt() {
    setOpen(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  return (
    <div style={{
      display: 'flex', alignItems: 'center', flexShrink: 0, overflow: 'hidden',
      height: 40, width: expanded ? 240 : 40, maxWidth: '100%',
      transition: 'width 0.2s ease, border-color 0.15s',
      borderRadius: 10, background: 'var(--surface)',
      border: `1px solid ${expanded ? 'var(--primary, #1b6b45)' : 'var(--border)'}`,
    }}>
      <button type="button" onClick={openIt} aria-label="Search plots" title="Search plots"
        style={{ width: 38, height: 38, flex: 'none', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}><Icon name="🔍" size={18} /></button>
      <input
        ref={inputRef}
        value={value}
        onChange={e => onChange(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={e => { if (e.key === 'Escape') { onChange(''); setOpen(false); e.currentTarget.blur(); } }}
        placeholder="Search plots…"
        tabIndex={expanded ? 0 : -1}
        style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', outline: 'none', color: 'var(--text)', fontSize: 13, paddingRight: value ? 0 : 10 }}
      />
      {value && (
        <button type="button" onClick={() => { onChange(''); inputRef.current?.focus(); }} aria-label="Clear search"
          style={{ width: 30, height: 30, flex: 'none', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 16, color: 'var(--muted)' }}>×</button>
      )}
    </div>
  );
}
