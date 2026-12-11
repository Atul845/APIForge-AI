import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import Layout from '../components/Layout.jsx';
import { getEndpoints } from '../api/client.js';
import { MethodBadge, StatusBadge } from '../components/Badge.jsx';

export default function AnalysisPage() {
  const { id } = useParams();
  const [endpoints, setEndpoints] = useState(null);
  const [stats, setStats] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getEndpoints(id)
      .then((data) => {
        setEndpoints(data.endpoints);
        setStats(data.stats);
      })
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <Layout>
        <div className="p-8 text-sm text-gray-400">Loading endpoints...</div>
      </Layout>
    );
  }

  if (!endpoints) {
    return (
      <Layout>
        <div className="p-8 text-sm text-gray-400">
          No analysis found. Go to the Dashboard and run "Analyze Project" first.
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="p-8 max-w-5xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">Detected Endpoints</h1>
          <p className="text-xs text-gray-500">
            {stats.filesScanned} files scanned · {endpoints.length} endpoints
            {stats.parseErrors.length > 0 && ` · ${stats.parseErrors.length} parse errors`}
          </p>
        </div>

        {stats.parseErrors.length > 0 && (
          <div className="border border-yellow-800 bg-yellow-950/40 rounded-lg p-3 text-xs text-yellow-300">
            {stats.parseErrors.map((pe, i) => (
              <p key={i}>⚠ {pe.file}: {pe.message}</p>
            ))}
          </div>
        )}

        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-panel text-gray-400 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-2">Method</th>
                <th className="text-left px-4 py-2">Path</th>
                <th className="text-left px-4 py-2">Controller</th>
                <th className="text-left px-4 py-2">Validation</th>
                <th className="text-left px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((e, i) => (
                <React.Fragment key={i}>
                  <tr
                    onClick={() => setExpanded(expanded === i ? null : i)}
                    className="border-t border-border hover:bg-panel cursor-pointer"
                  >
                    <td className="px-4 py-2"><MethodBadge method={e.method} /></td>
                    <td className="px-4 py-2 font-mono text-xs">{e.path}</td>
                    <td className="px-4 py-2 text-xs text-gray-400">{e.controller || '—'}</td>
                    <td className="px-4 py-2 text-xs text-gray-400">
                      {e.hasStaticSchema ? (
                        <StatusBadge tone="good">Statically detected</StatusBadge>
                      ) : (
                        <StatusBadge tone="neutral">None detected</StatusBadge>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      {e.unresolvedMount ? (
                        <StatusBadge tone="bad">Unresolved mount</StatusBadge>
                      ) : (
                        <StatusBadge tone="good">Resolved</StatusBadge>
                      )}
                    </td>
                  </tr>
                  {expanded === i && (
                    <tr className="border-t border-border bg-panel/50">
                      <td colSpan={5} className="px-4 py-3 text-xs text-gray-400 space-y-1">
                        <p><span className="text-gray-500">File:</span> {e.file}{e.line ? `:${e.line}` : ''}</p>
                        <p><span className="text-gray-500">Middleware:</span> {e.middleware.length ? e.middleware.join(', ') : 'none'}</p>
                        <p><span className="text-gray-500">Response detected:</span> {e.hasStaticResponse ? 'yes' : 'no (AI inference required for full docs)'}</p>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
