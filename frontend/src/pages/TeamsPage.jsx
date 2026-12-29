import { useEffect, useState } from 'react';
import { Layers, Plus, Users, ChevronDown, Loader2 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

function classifyTier(emp) {
  if (emp.role === 'TEAM_LEADER') return { rank: 1, label: 'Team Leader', badge: 'bg-indigo-100 text-indigo-800' };
  const desig = (emp.designation || '').toLowerCase();
  if (desig.includes('senior') || desig.includes('lead') || desig.includes('principal')) {
    return { rank: 2, label: 'Senior', badge: 'bg-purple-100 text-purple-800' };
  }
  if (desig.includes('intern') || desig.includes('trainee')) {
    return { rank: 4, label: 'Intern', badge: 'bg-amber-100 text-amber-800' };
  }
  return { rank: 3, label: 'Member', badge: 'bg-sky-100 text-sky-800' };
}

export default function TeamsPage() {
  const { user } = useAuth();
  const [teams, setTeams] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [hoveredTeamId, setHoveredTeamId] = useState(null);
  const [pinnedTeamId, setPinnedTeamId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [leaderId, setLeaderId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    try {
      const [tRes, eRes] = await Promise.all([
        api.get('/teams'),
        api.get('/employees', { params: { limit: 200 } }),
      ]);
      setTeams(tRes.data.teams || []);
      setEmployees(eRes.data.employees || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load teams');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await api.post('/teams', {
        name,
        description,
        leader_id: leaderId ? Number(leaderId) : null,
      });
      setName('');
      setDescription('');
      setLeaderId('');
      setShowForm(false);
      setSuccess('Team created successfully.');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to create team');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Teams &amp; Hierarchy</h2>
          <p className="text-sm text-slate-500">
            Hover or click any team card to inspect its reporting hierarchy (Team Leader → Senior → Member → Intern)
          </p>
        </div>
        {user?.role === 'HR' && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {showForm ? 'Close Form' : 'Create Team'}
          </button>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
          {success}
        </div>
      )}

      {user?.role === 'HR' && showForm && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 shadow-xs">
          <h3 className="font-semibold text-slate-900">Create Team</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              required
              placeholder="Team Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <input
              placeholder="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <select
              value={leaderId}
              onChange={(e) => setLeaderId(e.target.value)}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="">-- Select Team Leader --</option>
              {employees
                .filter((e) => e.role === 'TEAM_LEADER')
                .map((tl) => (
                  <option key={tl.id} value={tl.id}>
                    {tl.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs transition disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting ? 'Creating...' : 'Create Team'}
            </button>
          </div>
        </form>
      )}

      {teams.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-400">
          No teams available.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {teams.map((team) => {
            const isExpanded = hoveredTeamId === team.id || pinnedTeamId === team.id;
            const teamMembers = employees
              .filter((e) => e.team_id === team.id && e.is_active)
              .map((e) => ({ ...e, tier: classifyTier(e) }))
              .sort((a, b) => a.tier.rank - b.tier.rank || a.name.localeCompare(b.name));

            return (
              <div
                key={team.id}
                onMouseEnter={() => setHoveredTeamId(team.id)}
                onMouseLeave={() => setHoveredTeamId(null)}
                onClick={() => setPinnedTeamId((prev) => (prev === team.id ? null : team.id))}
                className={`bg-white rounded-xl border transition-all duration-200 p-5 shadow-xs cursor-pointer ${
                  isExpanded ? 'border-indigo-300 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-slate-900">{team.name}</h3>
                    <p className="text-xs text-slate-500 mt-1">{team.description || 'No description'}</p>
                  </div>
                  <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600 shrink-0">
                    <Layers className="w-4 h-4" />
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    <span className="font-medium text-slate-800">Lead:</span> {team.leader_name || 'Unassigned'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 font-semibold text-slate-700">
                      <Users className="w-3 h-3" />
                      {team.member_count}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform ${
                        isExpanded ? 'rotate-180 text-indigo-600' : ''
                      }`}
                    />
                  </div>
                </div>

                {/* Expanded Hierarchy View */}
                {isExpanded && (
                  <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Team Hierarchy ({teamMembers.length})
                    </p>
                    {teamMembers.length === 0 ? (
                      <p className="text-xs text-slate-400 py-1">No active members assigned.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {teamMembers.map((m) => (
                          <div
                            key={m.id}
                            className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs ${
                              m.tier.rank === 1
                                ? 'bg-indigo-50/60 border-indigo-200'
                                : m.tier.rank === 2
                                ? 'bg-slate-50 border-slate-200 ml-2'
                                : m.tier.rank === 3
                                ? 'bg-white border-slate-200 ml-4'
                                : 'bg-amber-50/40 border-amber-200 ml-6'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">{m.name}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {m.designation || m.role} · <span className="font-mono">{m.employee_code}</span>
                              </p>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${m.tier.badge}`}>
                              {m.tier.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
