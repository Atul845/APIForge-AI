const { generateOpenApiSpec } = require('../src/core/openapiGenerator');

const sampleEndpoints = [
  {
    method: 'GET',
    path: '/api/users',
    file: 'routes/users.js',
    controller: 'userController.listUsers',
    middleware: [],
    handlers: ['userController.listUsers']
  },
  {
    method: 'GET',
    path: '/api/users/:id',
    file: 'routes/users.js',
    controller: 'userController.getUser',
    middleware: [],
    handlers: ['userController.getUser']
  },
  {
    method: 'POST',
    path: '/api/users',
    file: 'routes/users.js',
    controller: 'userController.createUser',
    middleware: ['validate(createUserSchema)'],
    handlers: ['validate(createUserSchema)', 'userController.createUser']
  }
];

const sampleSchemas = {
  'routes/users.js': [
    {
      library: 'joi',
      fields: [
        { name: 'name', type: 'string', required: true, constraints: {} },
        { name: 'email', type: 'string', required: true, constraints: { format: 'email' } }
      ]
    }
  ]
};

const sampleControllerResponses = {
  'routes/users.js': {
    responses: [
      { statusCode: 200, description: 'OK', bodyShape: { users: 'array' }, confidence: 'high' },
      { statusCode: 201, description: 'Created', bodyShape: { message: 'string', user: 'object' }, confidence: 'high' },
      { statusCode: 404, description: 'Not Found', bodyShape: { message: 'string' }, confidence: 'high' }
    ]
  }
};

describe('openapiGenerator.generateOpenApiSpec', () => {
  let spec;

  beforeAll(() => {
    spec = generateOpenApiSpec({
      projectName: 'Test API',
      endpoints: sampleEndpoints,
      schemasByFile: sampleSchemas,
      controllerResponsesByFile: sampleControllerResponses,
      enrichment: null
    });
  });

  test('produces a valid OpenAPI 3.0.x document shell', () => {
    expect(spec.openapi).toMatch(/^3\.0\./);
    expect(spec.info.title).toBe('Test API');
    expect(spec.paths).toBeDefined();
  });

  test('converts Express :param syntax to OpenAPI {param} syntax', () => {
    expect(spec.paths['/api/users/{id}']).toBeDefined();
    expect(spec.paths['/api/users/{id}'].get.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
    ]);
  });

  test('builds requestBody schema from detected Joi fields with correct required list', () => {
    const postOp = spec.paths['/api/users'].post;
    expect(postOp.requestBody).toBeDefined();
    const schema = postOp.requestBody.content['application/json'].schema;
    expect(schema.required.sort()).toEqual(['email', 'name']);
    expect(schema.properties.email.format).toBe('email');
  });

  test('does not attach a requestBody to GET operations', () => {
    expect(spec.paths['/api/users'].get.requestBody).toBeUndefined();
  });

  test('maps statically-detected controller responses onto the operation', () => {
    const responses = spec.paths['/api/users'].get.responses;
    expect(responses['200']).toBeDefined();
  });

  test('falls back to a conservative default response when no static response was found', () => {
    const noResponseSpec = generateOpenApiSpec({
      projectName: 'Test API',
      endpoints: [{ method: 'DELETE', path: '/api/users/:id', file: 'unknown.js', controller: null, middleware: [], handlers: [] }],
      schemasByFile: {},
      controllerResponsesByFile: {},
      enrichment: null
    });
    expect(noResponseSpec.paths['/api/users/{id}'].delete.responses['204']).toBeDefined();
  });
});
