import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import Layout from '../components/Layout.jsx';
import { uploadProject, createProjectFromPath } from '../api/client.js';

export default function UploadPage() {
  const [file, setFile] = useState(null);
  const [name, setName] = useState('');
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [localPath, setLocalPath] = useState('../sample-project');
  const navigate = useNavigate();

  async function handleUploadSubmit(e) {
    e.preventDefault();
    if (!file) {
      toast.error('Choose a .zip file first.');
      return;
    }
    setUploading(true);
    setProgress(0);
    try {
      const project = await uploadProject(file, name, setProgress);
      toast.success('Project uploaded.');
      navigate(`/projects/${project.id}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  }

  async function handlePathSubmit(e) {
    e.preventDefault();
    if (!localPath.trim()) return;
    try {
      const project = await createProjectFromPath(localPath.trim());
      toast.success('Project registered.');
      navigate(`/projects/${project.id}`);
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <Layout>
      <div className="p-8 max-w-xl mx-auto space-y-8">
        <h1 className="text-xl font-semibold">New Project</h1>

        <form onSubmit={handleUploadSubmit} className="border border-border bg-panel rounded-lg p-6 space-y-4">
          <h2 className="text-sm font-medium text-gray-300">Upload a ZIP archive</h2>
          <input
            type="file"
            accept=".zip"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="block w-full text-sm text-gray-400 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-surface file:text-gray-200 file:text-sm"
          />
          <input
            type="text"
            placeholder="Project name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full bg-surface border border-border rounded px-3 py-2 text-sm outline-none focus:border-accentBlue"
          />
          {uploading && (
            <div className="w-full bg-surface rounded h-2 overflow-hidden">
              <div className="bg-accentBlue h-2 transition-all" style={{ width: `${progress}%` }} />
            </div>
          )}
          <button
            type="submit"
            disabled={uploading}
            className="bg-accentBlue text-black text-sm font-medium px-4 py-2 rounded disabled:opacity-50"
          >
            {uploading ? `Uploading ${progress}%...` : 'Upload & Continue'}
          </button>
          <p className="text-xs text-gray-500">Max 25MB. Only .zip archives are accepted.</p>
        </form>

        <div className="text-center text-xs text-gray-500">— or —</div>

        <form onSubmit={handlePathSubmit} className="border border-border bg-panel rounded-lg p-6 space-y-4">
          <h2 className="text-sm font-medium text-gray-300">Analyze a local path (server-side dev mode)</h2>
          <input
            type="text"
            value={localPath}
            onChange={(e) => setLocalPath(e.target.value)}
            className="w-full bg-surface border border-border rounded px-3 py-2 text-sm font-mono outline-none focus:border-accentBlue"
          />
          <p className="text-xs text-gray-500">
            Path is resolved on the server. Use this to point at the bundled{' '}
            <code className="text-gray-400">sample-project/</code> without zipping it.
          </p>
          <button type="submit" className="bg-surface border border-border text-sm px-4 py-2 rounded hover:border-accentBlue">
            Use this path
          </button>
        </form>
      </div>
    </Layout>
  );
}
