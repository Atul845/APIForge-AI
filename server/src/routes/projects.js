const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const AdmZip = require('adm-zip');
const yaml = require('js-yaml');

const { upload } = require('../middleware/upload');
const { safeExtractZip, validateLocalProjectPath } = require('../core/security');
const { analyzeProject } = require('../core/analyzePipeline');
const { generateOpenApiSpec } = require('../core/openapiGenerator');
const { generateTestFiles } = require('../core/testGenerator');
const { enrichEndpoints } = require('../core/llmService');
const { runGeneratedTests } = require('../services/testRunner');
const { createProject, getProject, updateProject, listProjects } = require('../services/projectStore');

const router = express.Router();

/** Guess the app entry file so generated tests know what to require(). */
function guessAppEntry(rootDir) {
  const candidates = ['app.js', 'server.js', 'index.js', path.join('src', 'app.js'), path.join('src', 'index.js')];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(rootDir, candidate))) return candidate;
  }
  return 'app.js';
}

router.get('/', (req, res) => {
  res.json({ projects: listProjects() });
});

/** POST /api/projects/upload — accepts a ZIP of an Express project. */
router.post('/upload', upload.single('project'), (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded. Attach a .zip under field name "project".' });
    }

    const extractDir = path.join(os.tmpdir(), 'api-doc-generator-projects', path.parse(req.file.filename).name);
    let zip;
    try {
      zip = new AdmZip(req.file.path);
      safeExtractZip(zip, extractDir);
    } catch (err) {
      return res.status(400).json({ error: `Could not safely extract archive: ${err.message}` });
    } finally {
      fs.unlink(req.file.path, () => {});
    }

    // If the zip contained a single top-level folder, treat that as the real root.
    const entries = fs.readdirSync(extractDir);
    let rootDir = extractDir;
    if (entries.length === 1 && fs.statSync(path.join(extractDir, entries[0])).isDirectory()) {
      rootDir = path.join(extractDir, entries[0]);
    }

    const project = createProject({
      name: req.body.name || req.file.originalname.replace(/\.zip$/i, ''),
      rootDir,
      sourceType: 'upload'
    });

    res.status(201).json({ project: { id: project.id, name: project.name, status: project.status } });
  } catch (err) {
    next(err);
  }
});

/** POST /api/projects/from-path — for the sample project / local dev use, avoids requiring a zip every time. */
router.post('/from-path', express.json(), (req, res, next) => {
  try {
    const { projectPath, name } = req.body;
    if (!projectPath) return res.status(400).json({ error: 'projectPath is required' });
    const resolved = validateLocalProjectPath(projectPath);
    const project = createProject({
      name: name || path.basename(resolved),
      rootDir: resolved,
      sourceType: 'local-path'
    });
    res.status(201).json({ project: { id: project.id, name: project.name, status: project.status } });
  } catch (err) {
    err.status = err.status || 400;
    next(err);
  }
});

router.get('/:id', (req, res, next) => {
  try {
    const p = getProject(req.params.id);
    res.json({
      id: p.id,
      name: p.name,
      status: p.status,
      sourceType: p.sourceType,
      createdAt: p.createdAt,
      hasAnalysis: Boolean(p.analysis),
      hasOpenapi: Boolean(p.openapi),
      hasTests: Boolean(p.generatedTests)
    });
  } catch (err) {
    next(err);
  }
});

/** POST /api/projects/:id/analyze — runs the static analyzer (Phase 3). */
router.post('/:id/analyze', (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    const analysis = analyzeProject(project.rootDir);
    updateProject(project.id, { analysis, status: 'analyzed' });

    const appEntry = guessAppEntry(project.rootDir);
    const appEntryExists = fs.existsSync(path.join(project.rootDir, appEntry));
    const warning = appEntryExists
      ? null
      : `No app.js/server.js/index.js found directly inside "${project.rootDir}". Test execution (Run Tests) will fail until the project path points at the folder that directly contains your Express app's entry file — not a parent/monorepo folder.`;

    res.json({ analysis: summarizeAnalysis(analysis), warning });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/endpoints', (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    if (!project.analysis) return res.status(409).json({ error: 'Project has not been analyzed yet. Call analyze first.' });
    res.json({ endpoints: project.analysis.endpoints, stats: project.analysis.stats });
  } catch (err) {
    next(err);
  }
});

/** GET /api/projects/:id/files — list source files under the project root, for the Monaco file tree. */
router.get('/:id/files', (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    const tree = buildFileTree(project.rootDir);
    res.json({ tree });
  } catch (err) {
    next(err);
  }
});

/** GET /api/projects/:id/file-content?path=... — read a single source file for the Monaco viewer. */
router.get('/:id/file-content', (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    const relPath = req.query.path;
    if (!relPath) return res.status(400).json({ error: 'path query param is required' });
    const fullPath = path.resolve(project.rootDir, relPath);
    if (!fullPath.startsWith(path.resolve(project.rootDir))) {
      return res.status(400).json({ error: 'Invalid path' });
    }
    const content = fs.readFileSync(fullPath, 'utf8');
    res.json({ path: relPath, content });
  } catch (err) {
    next(err);
  }
});

/** POST /api/projects/:id/generate-docs — builds OpenAPI, optionally enriched by the LLM. */
router.post('/:id/generate-docs', express.json(), async (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    if (!project.analysis) return res.status(409).json({ error: 'Project has not been analyzed yet. Call analyze first.' });

    const useLlm = req.body?.useLlm !== false; // default true
    let enrichment = null;
    let llmWarning = null;

    if (useLlm) {
      try {
        const batch = project.analysis.endpoints.map((e) => ({
          method: e.method,
          path: e.path,
          controller: e.controller,
          schema: project.analysis.schemasByFile[e.file] || null,
          controllerResponses: project.analysis.controllerResponsesByFile[e.file] || null
        }));
        enrichment = await enrichEndpoints(batch);
      } catch (err) {
        // Don't fail doc generation just because the LLM step failed —
        // fall back to purely static generation and surface the reason.
        llmWarning = err.code === 'LLM_NOT_CONFIGURED' ? err.message : `LLM enrichment skipped: ${err.message}`;
      }
    }

    const openapi = generateOpenApiSpec({
      projectName: project.name,
      endpoints: project.analysis.endpoints,
      schemasByFile: project.analysis.schemasByFile,
      controllerResponsesByFile: project.analysis.controllerResponsesByFile,
      enrichment
    });

    updateProject(project.id, { openapi, status: 'docs_generated' });
    res.json({ openapi, llmWarning });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/openapi', (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    if (!project.openapi) return res.status(409).json({ error: 'OpenAPI spec has not been generated yet.' });
    if (req.query.format === 'yaml') {
      res.type('text/yaml').send(yaml.dump(project.openapi));
    } else {
      res.json(project.openapi);
    }
  } catch (err) {
    next(err);
  }
});

/** POST /api/projects/:id/generate-tests — builds Jest/Supertest files from the analysis. */
router.post('/:id/generate-tests', express.json(), (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    if (!project.analysis) return res.status(409).json({ error: 'Project has not been analyzed yet. Call analyze first.' });

    const testFiles = generateTestFiles({
      endpoints: project.analysis.endpoints,
      schemasByFile: project.analysis.schemasByFile,
      appImportPath: '__APP_ENTRY__'
    });

    updateProject(project.id, { generatedTests: testFiles, status: 'tests_generated' });
    res.json({ files: Object.keys(testFiles), totalTests: countTests(testFiles) });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/generated-tests', (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    if (!project.generatedTests) return res.status(409).json({ error: 'Tests have not been generated yet.' });
    res.json({ files: project.generatedTests });
  } catch (err) {
    next(err);
  }
});

/** POST /api/projects/:id/run-tests — executes the generated suite via the sandboxed test runner. */
router.post('/:id/run-tests', async (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    if (!project.generatedTests) return res.status(409).json({ error: 'Tests have not been generated yet.' });

    const appEntry = guessAppEntry(project.rootDir);
    const results = await runGeneratedTests({
      testFiles: project.generatedTests,
      projectRootDir: project.rootDir,
      appEntryRelativePath: appEntry
    });

    updateProject(project.id, { lastTestResults: results });
    res.json(results);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/test-results', (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    if (!project.lastTestResults) return res.status(409).json({ error: 'No test run has been executed yet.' });
    res.json(project.lastTestResults);
  } catch (err) {
    next(err);
  }
});

/** POST /api/projects/:id/regenerate — re-runs analyze + generate-docs + generate-tests. */
router.post('/:id/regenerate', express.json(), async (req, res, next) => {
  try {
    const project = getProject(req.params.id);
    const analysis = analyzeProject(project.rootDir);
    updateProject(project.id, { analysis });

    let enrichment = null;
    try {
      const batch = analysis.endpoints.map((e) => ({
        method: e.method,
        path: e.path,
        controller: e.controller,
        schema: analysis.schemasByFile[e.file] || null
      }));
      enrichment = await enrichEndpoints(batch);
    } catch {
      enrichment = null;
    }

    const openapi = generateOpenApiSpec({
      projectName: project.name,
      endpoints: analysis.endpoints,
      schemasByFile: analysis.schemasByFile,
      controllerResponsesByFile: analysis.controllerResponsesByFile,
      enrichment
    });
    const testFiles = generateTestFiles({
      endpoints: analysis.endpoints,
      schemasByFile: analysis.schemasByFile,
      appImportPath: '__APP_ENTRY__'
    });

    updateProject(project.id, { openapi, generatedTests: testFiles, status: 'tests_generated' });
    res.json({ analysis: summarizeAnalysis(analysis), openapi, testFiles: Object.keys(testFiles) });
  } catch (err) {
    next(err);
  }
});

function summarizeAnalysis(analysis) {
  const byMethod = {};
  for (const e of analysis.endpoints) {
    byMethod[e.method] = (byMethod[e.method] || 0) + 1;
  }
  return { endpoints: analysis.endpoints, stats: analysis.stats, byMethod };
}

function countTests(testFiles) {
  let total = 0;
  for (const content of Object.values(testFiles)) {
    total += (content.match(/\bit\(/g) || []).length;
  }
  return total;
}

function buildFileTree(rootDir, relDir = '') {
  const fullDir = path.join(rootDir, relDir);
  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  const ignore = ['node_modules', '.git', 'dist', 'build'];
  return entries
    .filter((e) => !ignore.includes(e.name))
    .map((entry) => {
      const relPath = path.join(relDir, entry.name);
      if (entry.isDirectory()) {
        return { name: entry.name, path: relPath, type: 'directory', children: buildFileTree(rootDir, relPath) };
      }
      return { name: entry.name, path: relPath, type: 'file' };
    });
}

module.exports = router;
