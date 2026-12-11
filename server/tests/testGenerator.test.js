const { generateTestFiles } = require('../src/core/testGenerator');

const sampleEndpoints = [
  { method: 'GET', path: '/api/users', file: 'routes/users.js', controller: 'userController.listUsers', middleware: [] },
  { method: 'GET', path: '/api/users/:id', file: 'routes/users.js', controller: 'userController.getUser', middleware: [] },
  { method: 'POST', path: '/api/users', file: 'routes/users.js', controller: 'userController.createUser', middleware: [] }
];

const sampleSchemas = {
  'routes/users.js': [
    {
      fields: [
        { name: 'name', type: 'string', required: true, constraints: {} },
        { name: 'email', type: 'string', required: true, constraints: { format: 'email' } }
      ]
    }
  ]
};

describe('testGenerator.generateTestFiles', () => {
  let files;

  beforeAll(() => {
    files = generateTestFiles({
      endpoints: sampleEndpoints,
      schemasByFile: sampleSchemas,
      appImportPath: '__APP_ENTRY__'
    });
  });

  test('groups endpoints into one file per resource tag', () => {
    expect(Object.keys(files)).toEqual(['users.test.js']);
  });

  test('generated file requires supertest and the app entry placeholder', () => {
    const content = files['users.test.js'];
    expect(content).toContain(`require('supertest')`);
    expect(content).toContain(`require('__APP_ENTRY__')`);
  });

  test('generates a happy-path test for every endpoint', () => {
    const content = files['users.test.js'];
    expect(content.match(/should respond successfully for a valid request/g)).toHaveLength(3);
  });

  test('generates a validation-failure test for the POST endpoint with required fields', () => {
    const content = files['users.test.js'];
    expect(content).toContain('should reject a request missing required field "name"');
  });

  test('generates a not-found test for the parameterized GET endpoint', () => {
    const content = files['users.test.js'];
    expect(content).toContain('should return 404 for a non-existent resource');
  });

  test('the sample payload includes both schema fields', () => {
    const content = files['users.test.js'];
    expect(content).toMatch(/"name":"Sample name"/);
    expect(content).toMatch(/"email":"test\.user@example\.com"/);
  });

  test('output is syntactically valid JavaScript', () => {
    expect(() => new Function(files['users.test.js'].replace(/require\('__APP_ENTRY__'\)/, "'app-placeholder'"))).not.toThrow();
  });
});
