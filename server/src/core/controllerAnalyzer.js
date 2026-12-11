const fs = require('fs');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

function parseAst(code) {
  try {
    return parser.parse(code, {
      sourceType: 'unambiguous',
      plugins: ['jsx', 'typescript', 'classProperties', 'objectRestSpread']
    });
  } catch {
    return null;
  }
}

/**
 * Best-effort static extraction of response shapes from a controller function.
 * Detects patterns like:
 *   res.status(201).json({ message: '...', user })
 *   res.json({ ... })            -> implicit 200
 *   res.status(404).send('...')  -> plain text / no body schema
 *   next(err) / throw new Error  -> flagged as a possible error response
 *
 * This is intentionally static-only and conservative: it records what a
 * given controller *literally does*, and marks everything as AI_INFERRED
 * confidence "medium" unless it's a trivially simple object literal — full
 * type inference is not attempted here (e.g. it won't resolve `user`'s shape
 * from a database call). That gap is exactly what the LLM enrichment step
 * is for.
 */
function analyzeControllerFile(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  const ast = parseAst(code);
  if (!ast) return { file: filePath, responses: [], parseError: true };

  const responses = [];

  traverse(ast, {
    CallExpression(nodePath) {
      const node = nodePath.node;

      // res.status(CODE).json(BODY)  or  res.status(CODE).send(BODY)
      if (
        node.callee.type === 'MemberExpression' &&
        ['json', 'send'].includes(node.callee.property.name) &&
        node.callee.object.type === 'CallExpression' &&
        node.callee.object.callee.type === 'MemberExpression' &&
        node.callee.object.callee.property.name === 'status'
      ) {
        const statusArg = node.callee.object.arguments[0];
        const statusCode = statusArg && statusArg.type === 'NumericLiteral' ? statusArg.value : null;
        responses.push(buildResponseEntry(statusCode || 200, node.arguments[0], code, node));
        return;
      }

      // res.json(BODY) with no explicit status -> implicit 200
      if (
        node.callee.type === 'MemberExpression' &&
        node.callee.property.name === 'json' &&
        node.callee.object.type === 'Identifier' &&
        node.callee.object.name === 'res'
      ) {
        responses.push(buildResponseEntry(200, node.arguments[0], code, node));
        return;
      }

      // next(err) — signals an error-handling path exists but we don't know the shape
      if (node.callee.type === 'Identifier' && node.callee.name === 'next' && node.arguments.length > 0) {
        responses.push({
          statusCode: null,
          description: 'Delegates to error-handling middleware',
          bodyShape: null,
          confidence: 'low',
          source: 'AI_INFERRED',
          line: node.loc ? node.loc.start.line : null
        });
      }
    }
  });

  return { file: filePath, responses, parseError: false };
}

function buildResponseEntry(statusCode, bodyNode, code, node) {
  const shape = objectExpressionToShape(bodyNode);
  return {
    statusCode,
    description: describeStatus(statusCode),
    bodyShape: shape,
    confidence: shape ? 'high' : 'low',
    source: 'STATICALLY_DETECTED',
    line: node.loc ? node.loc.start.line : null
  };
}

/**
 * Convert an ObjectExpression AST node into a shallow { key: 'inferredType' } map.
 * Returns null if the argument isn't a plain object literal (e.g. it's a variable
 * like `user` from a DB call) — in that case the caller should fall back to
 * AI_INFERRED / low confidence rather than guessing.
 */
function objectExpressionToShape(node) {
  if (!node || node.type !== 'ObjectExpression') return null;
  const shape = {};
  for (const prop of node.properties) {
    if (prop.type === 'ObjectProperty') {
      const key = prop.key.name || prop.key.value;
      shape[key] = inferLiteralType(prop.value);
    } else if (prop.type === 'ObjectMethod') {
      shape[prop.key.name || prop.key.value] = 'unknown';
    } else if (prop.type === 'SpreadElement' && prop.argument.type === 'Identifier') {
      // e.g. { ...user } — we know a variable is spread in, but not its shape
      shape[`...${prop.argument.name}`] = 'unknown (spread variable)';
    }
  }
  return shape;
}

function inferLiteralType(node) {
  switch (node.type) {
    case 'StringLiteral':
      return 'string';
    case 'NumericLiteral':
      return 'number';
    case 'BooleanLiteral':
      return 'boolean';
    case 'ArrayExpression':
      return 'array';
    case 'ObjectExpression':
      return 'object';
    case 'Identifier':
      return 'unknown (variable reference)';
    default:
      return 'unknown';
  }
}

function describeStatus(code) {
  const map = {
    200: 'OK',
    201: 'Created',
    204: 'No Content',
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    409: 'Conflict',
    422: 'Unprocessable Entity',
    500: 'Internal Server Error'
  };
  return map[code] || `Status ${code}`;
}

module.exports = { analyzeControllerFile };
