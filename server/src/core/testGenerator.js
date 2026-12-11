/**
 * Generates real Jest + Supertest test file contents (as strings) from
 * statically-analyzed endpoint + schema data. Grouped by resource tag so
 * output mirrors how a developer would organize test files by feature.
 *
 * Safety: never generates tests that perform bulk/destructive operations
 * beyond exercising the single detected endpoint, and always targets the
 * app under test via supertest (no real network calls, no external hosts).
 */
function generateTestFiles({ endpoints, schemasByFile, appImportPath }) {
  const byTag = groupByTag(endpoints);
  const files = {};

  for (const [tag, tagEndpoints] of Object.entries(byTag)) {
    const filename = `${tag.toLowerCase()}.test.js`;
    files[filename] = renderTestFile(tag, tagEndpoints, schemasByFile, appImportPath);
  }

  return files;
}

function groupByTag(endpoints) {
  const groups = {};
  for (const e of endpoints) {
    const parts = e.path.split('/').filter(Boolean).filter((p) => !p.startsWith(':'));
    const tag = (parts[parts.length - 1] || parts[0] || 'default').toLowerCase();
    if (!groups[tag]) groups[tag] = [];
    groups[tag].push(e);
  }
  return groups;
}

function sampleValueForField(field) {
  if (field.constraints?.format === 'email') return 'test.user@example.com';
  switch (field.type) {
    case 'number':
      return 42;
    case 'boolean':
      return true;
    case 'array':
      return [];
    case 'object':
      return {};
    case 'date':
      return new Date().toISOString();
    default:
      return `Sample ${field.name}`;
  }
}

function buildSamplePayload(schemaGroup) {
  const payload = {};
  if (!schemaGroup) return payload;
  for (const schema of schemaGroup) {
    for (const field of schema.fields) {
      payload[field.name] = sampleValueForField(field);
    }
  }
  return payload;
}

function requiredFieldNames(schemaGroup) {
  if (!schemaGroup) return [];
  const names = [];
  for (const schema of schemaGroup) {
    for (const field of schema.fields) {
      if (field.required) names.push(field.name);
    }
  }
  return names;
}

function pathWithSamplePathParams(expressPath) {
  return expressPath.replace(/:([A-Za-z0-9_]+)/g, (match, name) => {
    if (/id$/i.test(name)) return '1';
    return 'sample-value';
  });
}

function supertestMethodCall(method) {
  return method.toLowerCase();
}

function renderTestFile(tag, endpoints, schemasByFile, appImportPath) {
  const lines = [];
  lines.push(`const request = require('supertest');`);
  lines.push(`const app = require('${appImportPath}');`);
  lines.push('');
  lines.push(`// Auto-generated integration tests for the "${tag}" resource.`);
  lines.push(`// Review before relying on these in CI — statically-inferred payloads`);
  lines.push(`// may not match every business rule your controllers enforce.`);
  lines.push('');
  lines.push(`describe('${tag} endpoints', () => {`);

  for (const endpoint of endpoints) {
    const schemaGroup = endpoint.controller ? schemasByFile[endpoint.file] : null;
    const testPath = pathWithSamplePathParams(endpoint.path);
    const method = supertestMethodCall(endpoint.method);
    const hasBody = ['post', 'put', 'patch'].includes(method);
    const payload = hasBody ? buildSamplePayload(schemaGroup) : null;
    const required = hasBody ? requiredFieldNames(schemaGroup) : [];

    lines.push('');
    lines.push(`  describe('${endpoint.method} ${endpoint.path}', () => {`);

    // Happy path
    lines.push(`    it('should respond successfully for a valid request', async () => {`);
    lines.push(`      const response = await request(app)`);
    lines.push(`        .${method}('${testPath}')` + (hasBody ? '' : ';'));
    if (hasBody) {
      lines.push(`        .send(${JSON.stringify(payload)});`);
    }
    lines.push(`      expect([200, 201, 204].includes(response.status)).toBe(true);`);
    lines.push(`    });`);

    // Validation failure case (only if there are required fields to omit)
    if (hasBody && required.length > 0) {
      lines.push('');
      lines.push(`    it('should reject a request missing required field "${required[0]}"', async () => {`);
      const invalidPayload = { ...payload };
      delete invalidPayload[required[0]];
      lines.push(`      const response = await request(app)`);
      lines.push(`        .${method}('${testPath}')`);
      lines.push(`        .send(${JSON.stringify(invalidPayload)});`);
      lines.push(`      expect([400, 422].includes(response.status)).toBe(true);`);
      lines.push(`    });`);
    }

    // Not found case for parameterized GET/PUT/PATCH/DELETE
    if (/:[A-Za-z0-9_]+/.test(endpoint.path) && method !== 'post') {
      lines.push('');
      lines.push(`    it('should return 404 for a non-existent resource', async () => {`);
      const notFoundPath = endpoint.path.replace(/:([A-Za-z0-9_]+)/g, '999999999');
      lines.push(`      const response = await request(app)`);
      lines.push(`        .${method}('${notFoundPath}')` + (hasBody ? '' : ';'));
      if (hasBody) {
        lines.push(`        .send(${JSON.stringify(payload)});`);
      }
      lines.push(`      expect(response.status).toBe(404);`);
      lines.push(`    });`);
    }

    lines.push(`  });`);
  }

  lines.push('});');
  lines.push('');
  return lines.join('\n');
}

module.exports = { generateTestFiles };
