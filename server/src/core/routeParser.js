const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'all'];

/**
 * Parse a single JS file into an AST. Returns null on syntax errors
 * rather than throwing, so one bad file doesn't kill a whole scan.
 */
function parseFile(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  try {
    const ast = parser.parse(code, {
      sourceType: 'unambiguous',
      plugins: ['jsx', 'typescript', 'classProperties', 'objectRestSpread']
    });
    return { ast, code };
  } catch (err) {
    return { ast: null, code, error: err.message };
  }
}

/**
 * Given a call expression's callee like `router.get` or `app.post`,
 * return { object: 'router', method: 'get' } or null if it doesn't match
 * an HTTP-method call pattern.
 */
function matchHttpMethodCall(node) {
  if (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.property.type === 'Identifier' &&
    HTTP_METHODS.includes(node.callee.property.name.toLowerCase())
  ) {
    return {
      object: node.callee.object.name,
      method: node.callee.property.name.toLowerCase()
    };
  }
  return null;
}

/** Extract a string literal argument value, or null if not a plain string. */
function literalString(node) {
  if (!node) return null;
  if (node.type === 'StringLiteral') return node.value;
  return null;
}

/**
 * Try to render a simple identifier/member-expression argument as source text,
 * used to name the controller/middleware reference (e.g. "userController.getUser").
 */
function exprToLabel(node, code) {
  if (!node) return null;
  if (node.start != null && node.end != null) {
    return code.slice(node.start, node.end).replace(/\s+/g, ' ').trim();
  }
  return null;
}

/**
 * Scan a single file for:
 *  - `const x = express.Router()` declarations
 *  - `router.get('/path', mw1, mw2, controller)` style calls
 *  - `app.use('/prefix', someRouterVar)` mounting calls
 * Returns { routerVars: Set<string>, rawRoutes: [...], mounts: [...] }
 */
function analyzeFile(filePath, code, ast) {
  const routerVars = new Set(['app']); // treat `app` itself as a routable object
  const rawRoutes = [];
  const mounts = [];

  if (!ast) return { routerVars, rawRoutes, mounts, parseError: true };

  traverse(ast, {
    VariableDeclarator(nodePath) {
      const node = nodePath.node;
      if (
        node.init &&
        node.init.type === 'CallExpression' &&
        node.init.callee.type === 'MemberExpression' &&
        node.init.callee.property.name === 'Router' &&
        node.id.type === 'Identifier'
      ) {
        routerVars.add(node.id.name);
      }
    },
    CallExpression(nodePath) {
      const node = nodePath.node;

      // app.use('/prefix', router) or app.use(router)
      if (
        node.callee.type === 'MemberExpression' &&
        node.callee.property.type === 'Identifier' &&
        node.callee.property.name === 'use'
      ) {
        const args = node.arguments;
        let prefix = '';
        let routerArg = null;
        if (args.length === 1) {
          routerArg = args[0];
        } else if (args.length >= 2) {
          const maybePrefix = literalString(args[0]);
          if (maybePrefix !== null) {
            prefix = maybePrefix;
            routerArg = args[args.length - 1];
          }
        }
        if (routerArg && routerArg.type === 'Identifier') {
          mounts.push({
            file: filePath,
            prefix,
            routerVarName: routerArg.name,
            mountObject: node.callee.object.type === 'Identifier' ? node.callee.object.name : null
          });
        }
        return;
      }

      const match = matchHttpMethodCall(node);
      if (match && routerVars.has(match.object)) {
        const args = node.arguments;
        const routePath = literalString(args[0]) || '/';
        const handlers = args.slice(1).map((a) => exprToLabel(a, code)).filter(Boolean);
        rawRoutes.push({
          file: filePath,
          routerVarName: match.object,
          method: match.method.toUpperCase(),
          path: routePath,
          handlers,
          line: node.loc ? node.loc.start.line : null
        });
      }
    }
  });

  return { routerVars, rawRoutes, mounts, parseError: false };
}

function joinPaths(prefix, subPath) {
  const a = (prefix || '').replace(/\/+$/, '');
  const b = (subPath || '').replace(/^\/+/, '');
  const joined = `${a}/${b}`.replace(/\/+/g, '/');
  return joined === '' ? '/' : joined;
}

function walkJsFiles(dir, ignore = ['node_modules', '.git', 'dist', 'build', 'coverage']) {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (ignore.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkJsFiles(full, ignore));
    } else if (/\.(js|jsx|ts|tsx|mjs|cjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Scan an entire project directory for Express routes.
 *
 * Strategy: parse every JS/TS file, collect raw route registrations and
 * app.use() mounts *per file*, then resolve mounts across files using the
 * exported router variable name. This handles the common pattern of
 * `module.exports = router` in a route file and `app.use('/api/users', require('./routes/users'))`
 * in the entry file, as well as same-file router usage.
 *
 * Cross-file resolution here is heuristic (module-graph-light): if a file
 * does `const userRouter = require('./routes/users')` and later
 * `app.use('/api/users', userRouter)`, we resolve the prefix by matching
 * the require() target back to a file that itself registered routes on
 * its local `router` variable (commonly named `router`, since it's
 * `module.exports = router` at the end of that file).
 */
function scanProject(rootDir) {
  const files = walkJsFiles(rootDir);
  const fileAnalyses = {}; // filePath -> analysis
  const requireMap = {}; // filePath -> { localVarName -> resolvedFilePath }

  for (const file of files) {
    const { ast, code, error } = parseFile(file);
    const analysis = analyzeFile(file, code, ast);
    if (error) analysis.parseErrorMessage = error;
    fileAnalyses[file] = analysis;

    // Build a small require map for resolving mounted routers across files
    if (ast) {
      requireMap[file] = {};
      traverse(ast, {
        VariableDeclarator(nodePath) {
          const node = nodePath.node;
          if (
            node.init &&
            node.init.type === 'CallExpression' &&
            node.init.callee.name === 'require' &&
            node.init.arguments[0] &&
            node.init.arguments[0].type === 'StringLiteral' &&
            node.id.type === 'Identifier'
          ) {
            const target = node.init.arguments[0].value;
            if (target.startsWith('.')) {
              let resolved = path.resolve(path.dirname(file), target);
              // try common extensions / index files
              const candidates = [
                resolved,
                `${resolved}.js`,
                `${resolved}.ts`,
                path.join(resolved, 'index.js'),
                path.join(resolved, 'index.ts')
              ];
              const found = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
              if (found) {
                requireMap[file][node.id.name] = found;
              }
            }
          }
        }
      });
    }
  }

  // Endpoint map: method+path -> details (deduped, last-wins for handler info)
  const endpoints = [];

  for (const file of files) {
    const analysis = fileAnalyses[file];
    if (!analysis || analysis.parseError) continue;

    // Local (same-file) routes registered directly on `app` — no prefix resolution needed
    for (const route of analysis.rawRoutes.filter((r) => r.routerVarName === 'app')) {
      endpoints.push(toEndpoint(route, route.path));
    }

    // Routes registered on a router var declared with express.Router() *within this file*
    // are resolved against mounts of that router var, found either in this file or
    // in files that require() this file's router.
    for (const route of analysis.rawRoutes.filter((r) => r.routerVarName !== 'app')) {
      const prefixes = findMountPrefixesForRouterFile(
        file,
        route.routerVarName,
        fileAnalyses,
        requireMap
      );
      if (prefixes.length === 0) {
        // Router never mounted anywhere we could resolve — still report it, unprefixed,
        // and mark it so the UI can flag it as unresolved rather than silently wrong.
        endpoints.push(toEndpoint(route, route.path, { unresolvedMount: true }));
      } else {
        for (const prefix of prefixes) {
          endpoints.push(toEndpoint(route, joinPaths(prefix, route.path)));
        }
      }
    }
  }

  // Deduplicate identical method+path+file+line combos
  const seen = new Set();
  const deduped = endpoints.filter((e) => {
    const key = `${e.method} ${e.path} ${e.file}:${e.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const parseErrors = Object.entries(fileAnalyses)
    .filter(([, a]) => a.parseError)
    .map(([file, a]) => ({ file, message: a.parseErrorMessage }));

  return { endpoints: deduped, filesScanned: files.length, parseErrors };
}

/**
 * Find prefixes under which `routerVarName`, declared in `declaringFile`,
 * ends up mounted. Looks for:
 *  1. `app.use(prefix, routerVarName)` in the same file.
 *  2. Any other file that requires `declaringFile` into a local variable,
 *     then mounts that local variable with a prefix.
 */
function findMountPrefixesForRouterFile(declaringFile, routerVarName, fileAnalyses, requireMap) {
  const prefixes = [];

  // Same-file mount
  const sameFileAnalysis = fileAnalyses[declaringFile];
  for (const mount of sameFileAnalysis.mounts) {
    if (mount.routerVarName === routerVarName) {
      prefixes.push(mount.prefix);
    }
  }

  // Cross-file: does any file require(declaringFile) and then mount that local var?
  for (const [otherFile, localMap] of Object.entries(requireMap)) {
    for (const [localVar, resolvedPath] of Object.entries(localMap)) {
      if (resolvedPath === declaringFile) {
        const otherAnalysis = fileAnalyses[otherFile];
        if (!otherAnalysis) continue;
        for (const mount of otherAnalysis.mounts) {
          if (mount.routerVarName === localVar) {
            prefixes.push(mount.prefix);
          }
        }
      }
    }
  }

  return prefixes;
}

function toEndpoint(route, resolvedPath, extra = {}) {
  return {
    method: route.method,
    path: resolvedPath,
    file: route.file,
    line: route.line,
    handlers: route.handlers,
    controller: route.handlers.length ? route.handlers[route.handlers.length - 1] : null,
    middleware: route.handlers.slice(0, -1),
    ...extra
  };
}

module.exports = {
  scanProject,
  parseFile,
  analyzeFile,
  walkJsFiles,
  joinPaths
};
