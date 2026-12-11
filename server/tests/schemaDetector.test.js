const path = require('path');
const { detectSchemasInFile, detectJoiSchemas } = require('../src/core/schemaDetector');

const USER_SCHEMA_FILE = path.resolve(__dirname, '../../sample-project/schemas/userSchema.js');

describe('schemaDetector', () => {
  test('detects Joi schemas in the sample project user schema file', () => {
    const schemas = detectSchemasInFile(USER_SCHEMA_FILE);
    expect(schemas.length).toBeGreaterThan(0);
    expect(schemas[0].library).toBe('joi');
    expect(schemas[0].source).toBe('STATICALLY_DETECTED');
  });

  test('extracts required fields and email format constraint', () => {
    const schemas = detectSchemasInFile(USER_SCHEMA_FILE);
    const createSchema = schemas.find((s) => s.fields.some((f) => f.name === 'email'));
    const emailField = createSchema.fields.find((f) => f.name === 'email');

    expect(emailField.required).toBe(true);
    expect(emailField.constraints.format).toBe('email');
  });

  test('returns an empty array for a file with no validation schemas', () => {
    const controllerFile = path.resolve(__dirname, '../../sample-project/controllers/productController.js');
    const schemas = detectSchemasInFile(controllerFile);
    expect(schemas).toEqual([]);
  });

  test('detectJoiSchemas parses inline Joi.object() code directly', () => {
    const code = `
      const Joi = require('joi');
      const schema = Joi.object({
        title: Joi.string().required(),
        views: Joi.number()
      });
    `;
    const schemas = detectJoiSchemas(code, 'inline.js');
    expect(schemas).toHaveLength(1);
    const titleField = schemas[0].fields.find((f) => f.name === 'title');
    expect(titleField.required).toBe(true);
    expect(titleField.type).toBe('string');
  });
});
