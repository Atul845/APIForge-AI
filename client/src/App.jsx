import { Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import ProjectListPage from './pages/ProjectListPage.jsx';
import UploadPage from './pages/UploadPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import AnalysisPage from './pages/AnalysisPage.jsx';
import SourceViewerPage from './pages/SourceViewerPage.jsx';
import DocsPage from './pages/DocsPage.jsx';
import TestsPage from './pages/TestsPage.jsx';

export default function App() {
  return (
    <>
      <Toaster
        position="top-right"
        toastOptions={{
          style: { background: '#161b22', color: '#e6edf3', border: '1px solid #30363d', fontSize: '13px' }
        }}
      />
      <Routes>
        <Route path="/" element={<ProjectListPage />} />
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/projects/:id" element={<DashboardPage />} />
        <Route path="/projects/:id/analysis" element={<AnalysisPage />} />
        <Route path="/projects/:id/source" element={<SourceViewerPage />} />
        <Route path="/projects/:id/docs" element={<DocsPage />} />
        <Route path="/projects/:id/tests" element={<TestsPage />} />
      </Routes>
    </>
  );
}
