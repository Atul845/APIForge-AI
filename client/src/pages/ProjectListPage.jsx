import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import Layout from '../components/Layout.jsx';
import { listProjects } from '../api/client.js';
import { StatusBadge } from '../components/Badge.jsx';

export default function ProjectListPage() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <Layout>
      <div className="p-8 max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-xl font-semibold">Projects</h1>
          <Link
            to="/upload"
            className="bg-accentBlue text-black font-medium text-sm px-4 py-2 rounded hover:opacity-90"
          >
            + New Project
          </Link>
        </div>

        {loading && <p className="text-gray-400 text-sm">Loading...</p>}

        {!loading && projects.length === 0 && (
          <div className="border border-dashed border-border rounded-lg p-10 text-center">
            <p className="text-gray-400 mb-4">No projects yet. Upload an Express project or analyze the bundled sample project to get started.</p>
            <Link to="/upload" className="text-accentBlue hover:underline text-sm">
              Upload a project →
            </Link>
          </div>
        )}

        <div className="space-y-2">
          {projects.map((p) => (
            <Link
              key={p.id}
              to={`/projects/${p.id}`}
              className="flex items-center justify-between border border-border bg-panel rounded-lg px-4 py-3 hover:border-accentBlue transition-colors"
            >
              <div>
                <p className="font-medium text-sm">{p.name}</p>
                <p className="text-xs text-gray-500">{new Date(p.createdAt).toLocaleString()}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-400">{p.endpointCount} endpoints</span>
                <StatusBadge tone={p.status === 'tests_generated' ? 'good' : 'neutral'}>{p.status}</StatusBadge>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </Layout>
  );
}
