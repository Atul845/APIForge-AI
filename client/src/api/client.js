import axios from 'axios';

const api = axios.create({ baseURL: '/api' });

function unwrapError(err) {
  const message = err.response?.data?.error || err.message || 'Unknown error';
  return new Error(message);
}

export async function getHealth() {
  try {
    const res = await api.get('/health');
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function listProjects() {
  try {
    const res = await api.get('/projects');
    return res.data.projects;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function uploadProject(file, name, onProgress) {
  try {
    const form = new FormData();
    form.append('project', file);
    if (name) form.append('name', name);
    const res = await api.post('/projects/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (onProgress && evt.total) onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    });
    return res.data.project;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function createProjectFromPath(projectPath, name) {
  try {
    const res = await api.post('/projects/from-path', { projectPath, name });
    return res.data.project;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function getProject(id) {
  try {
    const res = await api.get(`/projects/${id}`);
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function analyzeProject(id) {
  try {
    const res = await api.post(`/projects/${id}/analyze`);
    return res.data; // { analysis, warning }
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function getEndpoints(id) {
  try {
    const res = await api.get(`/projects/${id}/endpoints`);
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function getFileTree(id) {
  try {
    const res = await api.get(`/projects/${id}/files`);
    return res.data.tree;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function getFileContent(id, filePath) {
  try {
    const res = await api.get(`/projects/${id}/file-content`, { params: { path: filePath } });
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function generateDocs(id, useLlm = true) {
  try {
    const res = await api.post(`/projects/${id}/generate-docs`, { useLlm });
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function getOpenApiSpec(id) {
  try {
    const res = await api.get(`/projects/${id}/openapi`);
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function generateTests(id) {
  try {
    const res = await api.post(`/projects/${id}/generate-tests`);
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function getGeneratedTests(id) {
  try {
    const res = await api.get(`/projects/${id}/generated-tests`);
    return res.data.files;
  } catch (err) {
    throw unwrapError(err);
  }
}

export async function runTests(id) {
  try {
    const res = await api.post(`/projects/${id}/run-tests`);
    return res.data;
  } catch (err) {
    throw unwrapError(err);
  }
}
