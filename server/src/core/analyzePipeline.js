const path = require('path');
const { scanProject } = require('./routeParser');
const { detectSchemasInFile } = require('./schemaDetector');
const { analyzeControllerFile } = require('./controllerAnalyzer');

/**
 * Run full static analysis over a project directory:
 *  1. Parse routes (routeParser) -> endpoint list with resolved paths.
 *  2. For each unique controller/handler file referenced by an endpoint,
 *     run schema detection and controller response analysis.
 *
 * Returns everything the OpenAPI generator and test generator need, plus
 * a flat `endpoints` array shaped for the frontend's analysis page.
 */
function analyzeProject(rootDir) {
  const { endpoints, filesScanned, parseErrors } = scanProject(rootDir);

  // Resolve each endpoint's controller reference (e.g. "userController.createUser")
  // back to a file, by checking require() targets referenced in the route file.
  // For simplicity and reliability, we scan every file for schema/response info once,
  // then attach based on the route file itself, which is where most small/medium
  // Express projects also colocate or directly import their validation middleware.
  const uniqueFiles = [...new Set(endpoints.map((e) => e.file))];

  const schemasByFile = {};
  const controllerResponsesByFile = {};

  for (const file of uniqueFiles) {
    try {
      const schemas = detectSchemasInFile(file);
      if (schemas.length > 0) schemasByFile[file] = schemas;
    } catch {
      // ignore unreadable/binary files
    }
  }

  // Also inspect files required by route files (typical controller/schema imports),
  // one directory level deep, so schemas/responses defined in separate files are found.
  const relatedFiles = findRelatedFiles(rootDir, uniqueFiles);
  for (const file of relatedFiles) {
    try {
      if (!schemasByFile[file]) {
        const schemas = detectSchemasInFile(file);
        if (schemas.length > 0) schemasByFile[file] = schemas;
      }
      const controllerInfo = analyzeControllerFile(file);
      if (controllerInfo.responses.length > 0) {
        controllerResponsesByFile[file] = controllerInfo;
      }
    } catch {
      // ignore unreadable/binary files
    }
  }

  // Also check the route files themselves for controller-style res.json calls
  // (common in small projects where handlers are defined inline).
  for (const file of uniqueFiles) {
    if (!controllerResponsesByFile[file]) {
      try {
        const controllerInfo = analyzeControllerFile(file);
        if (controllerInfo.responses.length > 0) {
          controllerResponsesByFile[file] = controllerInfo;
        }
      } catch {
        // ignore
      }
    }
  }

  // Map schema/response info onto each endpoint by pairing its route file with
  // any sibling controller/schema file discovered, falling back to the route file itself.
  const enrichedEndpoints = endpoints.map((e) => {
    const schema = schemasByFile[e.file] || findSchemaForEndpoint(e, schemasByFile, relatedFiles);
    const controllerInfo = controllerResponsesByFile[e.file] || findControllerForEndpoint(e, controllerResponsesByFile, relatedFiles);
    return {
      ...e,
      hasStaticSchema: Boolean(schema),
      hasStaticResponse: Boolean(controllerInfo)
    };
  });

  return {
    endpoints: enrichedEndpoints,
    schemasByFile,
    controllerResponsesByFile,
    stats: {
      filesScanned,
      endpointsFound: endpoints.length,
      parseErrors
    }
  };
}

/** Naive directory-proximity match: find a related file whose name overlaps the route file's resource name. */
function findSchemaForEndpoint(endpoint, schemasByFile, relatedFiles) {
  const resourceGuess = path.basename(endpoint.file, path.extname(endpoint.file)).replace(/routes?$/i, '');
  const match = relatedFiles.find(
    (f) => schemasByFile[f] && path.basename(f).toLowerCase().includes(resourceGuess.toLowerCase())
  );
  return match ? schemasByFile[match] : null;
}

function findControllerForEndpoint(endpoint, controllerResponsesByFile, relatedFiles) {
  const resourceGuess = path.basename(endpoint.file, path.extname(endpoint.file)).replace(/routes?$/i, '');
  const match = relatedFiles.find(
    (f) =>
      controllerResponsesByFile[f] && path.basename(f).toLowerCase().includes(resourceGuess.toLowerCase())
  );
  return match ? controllerResponsesByFile[match] : null;
}

/**
 * Walk the whole project (bounded) collecting files under common
 * controllers/ and schemas/ (or validators/, middleware/) directory names,
 * since route files typically require() these rather than inlining them.
 */
function findRelatedFiles(rootDir, alreadyKnown) {
  const fs = require('fs');
  const targetDirNames = ['controllers', 'schemas', 'validators', 'middleware', 'validation'];
  const results = [];

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (['node_modules', '.git', 'dist', 'build'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        /\.(js|jsx|ts|tsx)$/.test(entry.name) &&
        !alreadyKnown.includes(full) &&
        targetDirNames.some((d) => full.split(path.sep).includes(d))
      ) {
        results.push(full);
      }
    }
  }

  walk(rootDir);
  return results;
}

module.exports = { analyzeProject };
