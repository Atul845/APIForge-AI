const { v4: uuidv4 } = require('uuid');

/**
 * In-memory store, per project spec section 18 ("Database" — not required
 * for the MVP). All state is lost on server restart; that's an accepted
 * tradeoff documented in the README.
 */
const projects = new Map();

function createProject({ name, rootDir, sourceType }) {
  const id = uuidv4();
  const project = {
    id,
    name,
    rootDir,
    sourceType, // 'upload' | 'local-path'
    status: 'created', // created -> analyzed -> docs_generated -> tests_generated
    createdAt: new Date().toISOString(),
    analysis: null,
    openapi: null,
    generatedTests: null, // { filename: content }
    lastTestResults: null
  };
  projects.set(id, project);
  return project;
}

function getProject(id) {
  const project = projects.get(id);
  if (!project) {
    const err = new Error(`Project not found: ${id}`);
    err.status = 404;
    throw err;
  }
  return project;
}

function updateProject(id, patch) {
  const project = getProject(id);
  Object.assign(project, patch);
  return project;
}

function listProjects() {
  return Array.from(projects.values()).map((p) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    createdAt: p.createdAt,
    endpointCount: p.analysis?.endpoints?.length || 0
  }));
}

module.exports = { createProject, getProject, updateProject, listProjects };
