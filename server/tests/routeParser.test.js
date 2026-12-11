const path = require('path');
const { scanProject } = require('../src/core/routeParser');

const SAMPLE_PROJECT = path.resolve(__dirname, '../../sample-project');

describe('routeParser.scanProject', () => {
  let result;

  beforeAll(() => {
    result = scanProject(SAMPLE_PROJECT);
  });

  test('scans all expected source files', () => {
    expect(result.filesScanned).toBeGreaterThanOrEqual(9);
  });

  test('produces no parse errors on well-formed source', () => {
    expect(result.parseErrors).toEqual([]);
  });

  test('detects all user CRUD endpoints with the /api/users prefix resolved', () => {
    const userPaths = result.endpoints
      .filter((e) => e.path.startsWith('/api/users'))
      .map((e) => `${e.method} ${e.path}`)
      .sort();

    expect(userPaths).toEqual(
      [
        'DELETE /api/users/:id',
        'GET /api/users',
        'GET /api/users/:id',
        'POST /api/users',
        'PUT /api/users/:id'
      ].sort()
    );
  });

  test('detects product endpoints with the /api/products prefix resolved', () => {
    const productPaths = result.endpoints
      .filter((e) => e.path.startsWith('/api/products'))
      .map((e) => `${e.method} ${e.path}`)
      .sort();

    expect(productPaths).toEqual(['GET /api/products', 'POST /api/products'].sort());
  });

  test('detects order endpoints with the /api/orders prefix resolved', () => {
    const orderPaths = result.endpoints
      .filter((e) => e.path.startsWith('/api/orders'))
      .map((e) => `${e.method} ${e.path}`)
      .sort();

    expect(orderPaths).toEqual(['POST /api/orders', 'GET /api/orders/:id'].sort());
  });

  test('no endpoint is left with an unresolved router mount', () => {
    const unresolved = result.endpoints.filter((e) => e.unresolvedMount);
    expect(unresolved).toEqual([]);
  });

  test('captures the controller reference for each endpoint', () => {
    const getUserEndpoint = result.endpoints.find((e) => e.method === 'GET' && e.path === '/api/users/:id');
    expect(getUserEndpoint.controller).toBe('userController.getUser');
  });
});
