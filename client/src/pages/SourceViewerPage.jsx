import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import toast from 'react-hot-toast';
import Layout from '../components/Layout.jsx';
import { getFileTree, getFileContent } from '../api/client.js';

function languageForFile(name) {
  if (name.endsWith('.ts') || name.endsWith('.tsx')) return 'typescript';
  if (name.endsWith('.json')) return 'json';
  if (name.endsWith('.yaml') || name.endsWith('.yml')) return 'yaml';
  return 'javascript';
}

function FileTreeNode({ node, onSelect, selectedPath, depth = 0 }) {
  const [open, setOpen] = useState(depth < 2);

  if (node.type === 'directory') {
    return (
      <div>
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-200 w-full text-left py-1"
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
        >
          <span>{open ? '▾' : '▸'}</span> {node.name}
        </button>
        {open && node.children.map((child) => (
          <FileTreeNode key={child.path} node={child} onSelect={onSelect} selectedPath={selectedPath} depth={depth + 1} />
        ))}
      </div>
    );
  }

  return (
    <button
      onClick={() => onSelect(node.path)}
      className={`block w-full text-left text-xs py-1 truncate ${
        selectedPath === node.path ? 'text-accentBlue bg-surface' : 'text-gray-500 hover:text-gray-300'
      }`}
      style={{ paddingLeft: `${depth * 12 + 20}px` }}
    >
      {node.name}
    </button>
  );
}

export default function SourceViewerPage() {
  const { id } = useParams();
  const [tree, setTree] = useState(null);
  const [selectedPath, setSelectedPath] = useState(null);
  const [content, setContent] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);

  useEffect(() => {
    getFileTree(id)
      .then(setTree)
      .catch((err) => toast.error(err.message));
  }, [id]);

  async function handleSelect(filePath) {
    setSelectedPath(filePath);
    setLoadingFile(true);
    try {
      const data = await getFileContent(id, filePath);
      setContent(data.content);
    } catch (err) {
      toast.error(err.message);
      setContent('');
    } finally {
      setLoadingFile(false);
    }
  }

  return (
    <Layout>
      <div className="flex h-screen">
        <div className="w-64 border-r border-border bg-panel overflow-y-auto py-2">
          {tree ? (
            tree.map((node) => (
              <FileTreeNode key={node.path} node={node} onSelect={handleSelect} selectedPath={selectedPath} />
            ))
          ) : (
            <p className="px-4 text-xs text-gray-500">Loading file tree...</p>
          )}
        </div>
        <div className="flex-1">
          {selectedPath ? (
            loadingFile ? (
              <div className="p-8 text-sm text-gray-400">Loading {selectedPath}...</div>
            ) : (
              <Editor
                height="100%"
                theme="vs-dark"
                path={selectedPath}
                language={languageForFile(selectedPath)}
                value={content}
                options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13 }}
              />
            )
          ) : (
            <div className="p-8 text-sm text-gray-500">Select a file from the tree to view its source.</div>
          )}
        </div>
      </div>
    </Layout>
  );
}
