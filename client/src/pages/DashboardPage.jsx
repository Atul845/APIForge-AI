import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import Layout from '../components/Layout.jsx';
import { getProject, analyzeProject, getEndpoints } from '../api/client.js';
import { StatusBadge } from '../components/Badge.jsx';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export default function DashboardPage() {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [stats, setStats] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = await getProject(id);
      setProject(p);
      if (p.hasAnalysis) {
        const { endpoints } = await getEndpoints(id);
        setStats(computeStats(endpoints));
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAnalyze() {
    setAnalyzing(true);
    try {
      const { analysis, warning } = await analyzeProject(id);
      toast.success(`Found ${analysis.endpoints.length} endpoints.`);
      if (warning) {
        toast(warning, { icon: '⚠️', duration: 8000 });
      }
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  if (loading) {
    return (
      <Layout>
        <div className="p-8 text-sm text-gray-400">Loading project...</div>
      </Layout>
    );
  }

  if (!project) {
    return (
      <Layout>
        <div className="p-8 text-sm text-red-400">Project not found.</div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="p-8 max-w-4xl mx-auto space-y-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">{project.name}</h1>
            <p className="text-xs text-gray-500 mt-1">{project.sourceType} · created {new Date(project.createdAt).toLocaleString()}</p>
          </div>
          <StatusBadge tone={project.status === 'tests_generated' ? 'good' : 'neutral'}>{project.status}</StatusBadge>
        </div>

        {!project.hasAnalysis && (
          <div className="border border-dashed border-border rounded-lg p-8 text-center">
            <p className="text-gray-400 mb-4 text-sm">
              This project hasn't been analyzed yet. Run the analyzer to detect routes, controllers, and validation schemas.
            </p>
            <button
              onClick={handleAnalyze}
              disabled={analyzing}
              className="bg-accentBlue text-black text-sm font-medium px-5 py-2 rounded disabled:opacity-50"
            >
              {analyzing ? 'Analyzing...' : 'Analyze Project'}
            </button>
          </div>
        )}

        {project.hasAnalysis && stats && (
          <>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
              <StatCard label="Total" value={stats.total} />
              {METHODS.map((m) => (
                <StatCard key={m} label={m} value={stats.byMethod[m] || 0} />
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <SummaryCard
                title="Documentation"
                done={project.hasOpenapi}
                doneLabel="Generated"
                pendingLabel="Not generated yet"
                linkTo={`/projects/${id}/docs`}
                linkLabel="View API Documentation →"
              />
              <SummaryCard
                title="Integration Tests"
                done={project.hasTests}
                doneLabel="Generated"
                pendingLabel="Not generated yet"
                linkTo={`/projects/${id}/tests`}
                linkLabel="View Tests →"
              />
            </div>

            <div className="flex gap-3">
              <Link to={`/projects/${id}/analysis`} className="text-sm text-accentBlue hover:underline">
                View detected endpoints →
              </Link>
              <button onClick={handleAnalyze} className="text-sm text-gray-500 hover:text-gray-300 ml-auto">
                {analyzing ? 'Re-analyzing...' : 'Re-run analysis'}
              </button>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}

function computeStats(endpoints) {
  const byMethod = {};
  for (const e of endpoints) {
    byMethod[e.method] = (byMethod[e.method] || 0) + 1;
  }
  return { total: endpoints.length, byMethod };
}

function StatCard({ label, value }) {
  return (
    <div className="border border-border bg-panel rounded-lg p-3 text-center">
      <p className="text-lg font-semibold">{value}</p>
      <p className="text-xs text-gray-500 mt-1">{label}</p>
    </div>
  );
}

function SummaryCard({ title, done, doneLabel, pendingLabel, linkTo, linkLabel }) {
  return (
    <div className="border border-border bg-panel rounded-lg p-4">
      <p className="text-sm font-medium mb-2">{title}</p>
      <StatusBadge tone={done ? 'good' : 'warn'}>{done ? doneLabel : pendingLabel}</StatusBadge>
      <div className="mt-3">
        <Link to={linkTo} className="text-xs text-accentBlue hover:underline">
          {linkLabel}
        </Link>
      </div>
    </div>
  );
}
