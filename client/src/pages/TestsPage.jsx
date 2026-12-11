import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import toast from 'react-hot-toast';
import Layout from '../components/Layout.jsx';
import { getProject, generateTests, getGeneratedTests, runTests } from '../api/client.js';
import { StatusBadge } from '../components/Badge.jsx';

export default function TestsPage() {
  const { id } = useParams();
  const [files, setFiles] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const project = await getProject(id);
      if (project.hasTests) {
        const data = await getGeneratedTests(id);
        setFiles(data);
        setSelectedFile(Object.keys(data)[0] || null);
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
    try {
      const result = await generateTests(id);
      toast.success(`Generated ${result.totalTests} tests across ${result.files.length} file(s).`);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setGenerating(false);
    }
  }

  async function handleRun() {
    setRunning(true);
    setResults(null);
    try {
      const res = await runTests(id);
      setResults(res);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(`${res.passed}/${res.totalTests} tests passed.`);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRunning(false);
    }
  }

  function downloadAll() {
    // Bundle as individual downloadable text files (a real zip would need a client-side zip lib;
    // this keeps the dependency list honest — download-one-at-a-time via the file list, plus a
    // combined text export here for convenience).
    const combined = Object.entries(files)
      .map(([name, content]) => `// ==== ${name} ====\n${content}`)
      .join('\n\n');
    const blob = new Blob([combined], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'generated-tests.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Layout>
      <div className="p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-xl font-semibold">Integration Tests</h1>
          <div className="flex items-center gap-3">
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="bg-accentBlue text-black text-sm font-medium px-4 py-2 rounded disabled:opacity-50"
            >
              {generating ? 'Generating...' : files ? 'Regenerate Tests' : 'Generate Tests'}
            </button>
            {files && (
              <>
                <button
                  onClick={handleRun}
                  disabled={running}
                  className="bg-green-700 text-white text-sm font-medium px-4 py-2 rounded disabled:opacity-50"
                >
                  {running ? 'Running...' : 'Run Tests'}
                </button>
                <button onClick={downloadAll} className="text-xs text-gray-400 hover:text-gray-200 border border-border rounded px-3 py-2">
                  Download All
                </button>
              </>
            )}
          </div>
        </div>

        {loading && <p className="text-sm text-gray-400">Loading...</p>}

        {!loading && !files && (
          <div className="border border-dashed border-border rounded-lg p-10 text-center text-sm text-gray-400">
            No tests generated yet. Click "Generate Tests" above (requires the project to be analyzed first).
          </div>
        )}

        {files && (
          <div className="grid grid-cols-4 gap-4">
            <div className="col-span-1 border border-border rounded-lg bg-panel overflow-hidden">
              {Object.keys(files).map((name) => (
                <button
                  key={name}
                  onClick={() => setSelectedFile(name)}
                  className={`block w-full text-left text-xs px-3 py-2 border-b border-border last:border-b-0 ${
                    selectedFile === name ? 'bg-surface text-accentBlue' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="col-span-3 border border-border rounded-lg overflow-hidden" style={{ height: 420 }}>
              {selectedFile && (
                <Editor
                  height="100%"
                  theme="vs-dark"
                  language="javascript"
                  value={files[selectedFile]}
                  options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13 }}
                />
              )}
            </div>
          </div>
        )}

        {results && <TestResultsPanel results={results} />}
      </div>
    </Layout>
  );
}

function TestResultsPanel({ results }) {
  if (results.error) {
    return (
      <div className="border border-red-800 bg-red-950/30 rounded-lg p-4 text-sm text-red-300 space-y-2">
        <p className="font-medium">Test run failed</p>
        <p className="text-xs">{results.error}</p>
        {results.stderr && <pre className="text-xs whitespace-pre-wrap text-gray-400 max-h-48 overflow-auto">{results.stderr}</pre>}
      </div>
    );
  }

  return (
    <div className="border border-border rounded-lg bg-panel p-4 space-y-3">
      <div className="flex items-center gap-4 text-sm">
        <StatusBadge tone={results.failed === 0 ? 'good' : 'bad'}>
          {results.passed}/{results.totalTests} passed
        </StatusBadge>
        <span className="text-xs text-gray-500">{results.durationMs}ms</span>
      </div>
      <div className="space-y-1">
        {results.testResults.map((t, i) => (
          <div key={i} className="text-xs font-mono flex items-start gap-2">
            <span className={t.status === 'passed' ? 'text-green-400' : 'text-red-400'}>
              {t.status === 'passed' ? '✓' : '✗'}
            </span>
            <div>
              <p className={t.status === 'passed' ? 'text-gray-300' : 'text-red-300'}>{t.title}</p>
              {t.failureMessages?.length > 0 && (
                <pre className="text-gray-500 whitespace-pre-wrap mt-1">{t.failureMessages[0]}</pre>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
