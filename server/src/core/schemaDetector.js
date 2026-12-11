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
 * Detect Joi-style schemas: Joi.object({ field: Joi.string().required(), ... })
 * Walks the chained CallExpression to pull out type + modifiers (required, email, min, max, valid()).
 */
function detectJoiSchemas(code, filePath) {
  const ast = parseAst(code);
  if (!ast) return [];
  const schemas = [];

  traverse(ast, {
    CallExpression(nodePath) {
      const node = nodePath.node;
      if (
        node.callee.type === 'MemberExpression' &&
        node.callee.object.name === 'Joi' &&
        node.callee.property.name === 'object' &&
        node.arguments[0] &&
        node.arguments[0].type === 'ObjectExpression'
      ) {
        const fields = [];
        for (const prop of node.arguments[0].properties) {
          if (prop.type !== 'ObjectProperty') continue;
          const fieldName = prop.key.name || prop.key.value;
          fields.push(parseJoiFieldChain(prop.value, fieldName));
        }
        schemas.push({
          library: 'joi',
          file: filePath,
          line: node.loc ? node.loc.start.line : null,
          fields,
          source: 'STATICALLY_DETECTED'
        });
      }
    }
  });

  return schemas;
}

function parseJoiFieldChain(node, fieldName) {
  const field = {
    name: fieldName,
    type: 'string',
    required: false,
    constraints: {}
  };

  // Walk the chain of CallExpressions from outermost to Joi.<type>()
  let current = node;
  const calls = [];
  while (current && current.type === 'CallExpression') {
    if (current.callee.type === 'MemberExpression') {
      calls.unshift(current.callee.property.name);
    }
    current = current.callee.type === 'MemberExpression' ? current.callee.object : null;
  }

  for (const call of calls) {
    switch (call) {
      case 'string':
      case 'number':
      case 'boolean':
      case 'date':
      case 'array':
      case 'object':
        field.type = call;
        break;
      case 'required':
        field.required = true;
        break;
      case 'email':
        field.constraints.format = 'email';
        break;
      case 'min':
        field.constraints.min = true;
        break;
      case 'max':
        field.constraints.max = true;
        break;
      case 'valid':
        field.constraints.enum = true;
        break;
      default:
        break;
    }
  }

  return field;
}

/**
 * Detect express-validator style: body('email').isEmail(), check('name').notEmpty(), etc.
 */
function detectExpressValidator(code, filePath) {
  const ast = parseAst(code);
  if (!ast) return [];
  const fieldsByCallSite = [];

  traverse(ast, {
    CallExpression(nodePath) {
      const node = nodePath.node;
      // Match body('field') / check('field') / param('field') / query('field')
      if (
        node.callee.type === 'Identifier' &&
        ['body', 'check', 'param', 'query'].includes(node.callee.name) &&
        node.arguments[0] &&
        node.arguments[0].type === 'StringLiteral'
      ) {
        const fieldName = node.arguments[0].value;
        const source = node.callee.name;
        // Walk up the member-expression chain to find chained validators like .isEmail(), .notEmpty()
        let parentPath = nodePath.parentPath;
        const modifiers = [];
        while (
          parentPath &&
          parentPath.node.type === 'MemberExpression' &&
          parentPath.parentPath &&
          parentPath.parentPath.node.type === 'CallExpression'
        ) {
          modifiers.push(parentPath.node.property.name);
          parentPath = parentPath.parentPath.parentPath;
        }
        fieldsByCallSite.push({
          name: fieldName,
          source,
          required: modifiers.includes('notEmpty') || modifiers.includes('exists'),
          type: inferTypeFromValidatorModifiers(modifiers),
          constraints: {
            email: modifiers.includes('isEmail'),
            numeric: modifiers.includes('isNumeric') || modifiers.includes('isInt'),
            length: modifiers.includes('isLength')
          },
          line: node.loc ? node.loc.start.line : null
        });
      }
    }
  });

  if (fieldsByCallSite.length === 0) return [];

  return [
    {
      library: 'express-validator',
      file: filePath,
      fields: fieldsByCallSite,
      source: 'STATICALLY_DETECTED'
    }
  ];
}

function inferTypeFromValidatorModifiers(modifiers) {
  if (modifiers.includes('isEmail')) return 'string';
  if (modifiers.includes('isInt') || modifiers.includes('isNumeric') || modifiers.includes('isFloat')) return 'number';
  if (modifiers.includes('isBoolean')) return 'boolean';
  if (modifiers.includes('isArray')) return 'array';
  return 'string';
}

/**
 * Detect Zod schemas: z.object({ field: z.string().min(1), ... })
 */
function detectZodSchemas(code, filePath) {
  const ast = parseAst(code);
  if (!ast) return [];
  const schemas = [];

  traverse(ast, {
    CallExpression(nodePath) {
      const node = nodePath.node;
      if (
        node.callee.type === 'MemberExpression' &&
        node.callee.object.name === 'z' &&
        node.callee.property.name === 'object' &&
        node.arguments[0] &&
        node.arguments[0].type === 'ObjectExpression'
      ) {
        const fields = [];
        for (const prop of node.arguments[0].properties) {
          if (prop.type !== 'ObjectProperty') continue;
          const fieldName = prop.key.name || prop.key.value;
          fields.push(parseZodFieldChain(prop.value, fieldName));
        }
        schemas.push({
          library: 'zod',
          file: filePath,
          line: node.loc ? node.loc.start.line : null,
          fields,
          source: 'STATICALLY_DETECTED'
        });
      }
    }
  });

  return schemas;
}

function parseZodFieldChain(node, fieldName) {
  const field = { name: fieldName, type: 'string', required: true, constraints: {} };
  let current = node;
  const calls = [];
  while (current && current.type === 'CallExpression') {
    if (current.callee.type === 'MemberExpression') {
      calls.unshift(current.callee.property.name);
    }
    current = current.callee.type === 'MemberExpression' ? current.callee.object : null;
  }
  for (const call of calls) {
    if (['string', 'number', 'boolean', 'date', 'array', 'object'].includes(call)) field.type = call;
    if (call === 'optional') field.required = false;
    if (call === 'email') field.constraints.format = 'email';
    if (call === 'min') field.constraints.min = true;
    if (call === 'max') field.constraints.max = true;
  }
  return field;
}

/**
 * Run all detectors against a file's source. Returns [] if none match —
 * the caller (controllerAnalyzer / scan pipeline) treats an empty result
 * as "pass this file to the LLM for schema inference" per project spec.
 */
function detectSchemasInFile(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  return [
    ...detectJoiSchemas(code, filePath),
    ...detectExpressValidator(code, filePath),
    ...detectZodSchemas(code, filePath)
  ];
}

module.exports = { detectSchemasInFile, detectJoiSchemas, detectExpressValidator, detectZodSchemas };
