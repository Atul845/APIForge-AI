import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import SwaggerUI from 'swagger-ui-react';
import 'swagger-ui-react/swagger-ui.css';
import toast from 'react-hot-toast';
import Layout from '../components/Layout.jsx';
import { getOpenApiSpec, generateDocs, getProject } from '../api/client.js';

export default function DocsPage() {
  const { id } = useParams();
  const [spec, setSpec] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [useLlm, setUseLlm] = useState(true);
  const [llmWarning, setLlmWarning] = useState(null);

  async function load() {
    setLoading(true);
    try {
      const project = await getProject(id);
      if (project.hasOpenapi) {
        const data = await getOpenApiSpec(id);
        setSpec(data);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleGenerate() {
    setGenerating(true);
    setLlmWarning(null);
    try {
      const result = await generateDocs(id, useLlm);
      setSpec(result.openapi);
      if (result.llmWarning) {
        setLlmWarning(result.llmWarning);
        toast(result.llmWarning, { icon: '⚠️' });
      } else {
        toast.success('OpenAPI specification generated.');
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setGenerating(false);
    }
  }

  function download(format) {
    const blob = new Blob(
      [format === 'yaml' ? toYamlLike(spec) : JSON.stringify(spec, null, 2)],
      { type: 'text/plain' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = format === 'yaml' ? 'swagger.yaml' : 'openapi.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  // Client-side download only needs valid JSON; for a true YAML file, use GET /openapi?format=yaml directly.
  function toYamlLike(obj) {
    return JSON.stringify(obj, null, 2);
  }

  return (
    <Layout>
      <div className="p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-xl font-semibold">API Documentation</h1>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-gray-400">
              <input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} />
              Use AI enrichment
            </label>
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="bg-accentBlue text-black text-sm font-medium px-4 py-2 rounded disabled:opacity-50"
            >
              {generating ? 'Generating...' : spec ? 'Regenerate' : 'Generate OpenAPI Spec'}
            </button>
            {spec && (
              <>
                <a
                  href={`/api/projects/${id}/openapi?format=yaml`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-gray-400 hover:text-gray-200 border border-border rounded px-3 py-2"
                >
                  Download YAML
                </a>
                <button
                  onClick={() => download('json')}
                  className="text-xs text-gray-400 hover:text-gray-200 border border-border rounded px-3 py-2"
                >
                  Download JSON
                </button>
              </>
            )}
          </div>
        </div>

        {llmWarning && (
          <div className="border border-yellow-800 bg-yellow-950/40 rounded-lg p-3 text-xs text-yellow-300">
            ⚠ {llmWarning}
          </div>
        )}

        {loading && <p className="text-sm text-gray-400">Loading...</p>}

        {!loading && !spec && (
          <div className="border border-dashed border-border rounded-lg p-10 text-center text-sm text-gray-400">
            No OpenAPI spec generated yet for this project. Click "Generate OpenAPI Spec" above.
          </div>
        )}

        {spec && (
          <div className="bg-white rounded-lg overflow-hidden">
            <SwaggerUI spec={spec} />
          </div>
        )}
      </div>
    </Layout>
  );
}
