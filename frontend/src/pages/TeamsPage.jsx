import { useEffect, useState } from 'react';
import { Layers, Plus, Users, ChevronDown, Loader2 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { CardSkeleton } from '../components/Skeleton';
import FormModal from '../components/FormModal';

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

function buildTeamTree(members, leaderId) {
  const byId = new Map(
    members.map((m) => [m.id, { ...m, tier: classifyTier(m), reports: [] }])
  );
  const roots = [];
  const sorted = [...byId.values()].sort(
    (a, b) => a.tier.rank - b.tier.rank || a.name.localeCompare(b.name)
  );
  for (const person of sorted) {
    let parent = person.manager_id != null ? byId.get(person.manager_id) : null;
    if (!parent && leaderId && leaderId !== person.id) {
      parent = byId.get(leaderId) || null;
    }
    if (parent && parent.id !== person.id) {
      parent.reports.push(person);
    } else {
      roots.push(person);
    }
  }
  return roots;
}

function TeamTreeNode({ person }) {
  return (
    <li>
      <div
        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs ${
          person.tier.rank === 1
            ? 'bg-indigo-50/70 border-indigo-200'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 truncate">{person.name}</p>
          <p className="text-[11px] text-slate-500 truncate">
            {person.designation || person.role} · <span className="font-mono">{person.employee_code}</span>
          </p>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${person.tier.badge}`}>
          {person.tier.label}
        </span>
      </div>
      {person.reports.length > 0 && (
        <ul className="ml-3.5 mt-1.5 space-y-1.5 border-l-2 border-indigo-200 pl-3">
          {person.reports.map((child) => (
            <TeamTreeNode key={child.id} person={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function TeamsPage() {
  const { user } = useAuth();
  const canCreateTeam = user?.role === 'OWNER' || user?.role === 'HR';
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
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const [tRes, eRes] = await Promise.all([
        api.get('/teams'),
        api.get('/employees', { params: { limit: 200 } }),
      ]);
      setTeams(tRes.data.teams || []);
      setEmployees(eRes.data.employees || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load teams');
    } finally {
      setLoading(false);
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
        {canCreateTeam && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Team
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

      {canCreateTeam && (
        <FormModal
          open={showForm}
          title="Create Team"
          description="Create the team and optionally assign its team leader."
          onClose={() => setShowForm(false)}
          busy={submitting}
          maxWidth="max-w-3xl"
        >
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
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
              disabled={submitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              Close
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
        </FormModal>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => <CardSkeleton key={`team-skeleton-${index}`} className="h-40" />)}
        </div>
      ) : teams.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-400">
          No teams available.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {teams.map((team) => {
            const isExpanded = hoveredTeamId === team.id || pinnedTeamId === team.id;
            const teamMembers = employees.filter((e) => e.team_id === team.id && e.is_active);
            const teamRoots = isExpanded ? buildTeamTree(teamMembers, team.leader_id) : [];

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
                      <ul className="space-y-2 max-h-72 overflow-y-auto pr-1">
                        {teamRoots.map((root) => (
                          <TeamTreeNode key={root.id} person={root} />
                        ))}
                      </ul>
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
