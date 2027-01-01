import { OpenApiFile } from './openApi.js';

describe('OpenApiFile', () => {
  it.each(['openapi: 3.0.3', 'openapi: 3.0', 'openapi: 3.1', 'openapi: 3.1.1', '\uFEFF{ "openapi": "3.2.0" }'])('reads %s', (text) => {
    expect(() => new OpenApiFile(text, false)).not.toThrow();
  });

  it('refuses Swagger 2.0, other versions and other files', () => {
    expect(() => new OpenApiFile('swagger: "2.0"', false)).toThrow('it is a Swagger 2.0 file, and this plugin reads OpenAPI 3.0 and 3.1');
    expect(() => new OpenApiFile('openapi: 4.0.0', false)).toThrow('it is OpenAPI 4.0.0');
    expect(() => new OpenApiFile('a: 1', false)).toThrow('it has no "openapi" field');
    expect(() => new OpenApiFile('', false)).toThrow('it is not an OpenAPI file');
    expect(() => new OpenApiFile('{ "openapi": ', true)).toThrow('JSON');
    expect(() => new OpenApiFile('a: 1\na: 2', false)).toThrow('Map keys must be unique at line 2');
  });

  it('names schemas that are like the one that is missing', () => {
    const api = new OpenApiFile('{ "openapi": "3.0.0", "components": { "schemas": { "OrderDto": {}, "Line": {} } } }', true);
    expect(() => api.getSchema('order')).toThrow('components.schemas does not have it. It has "OrderDto" and others');
    expect(() => api.getSchema('constructor')).toThrow('It has "OrderDto", "Line"');
    expect(() => new OpenApiFile('openapi: 3.0.0', false).getSchema('A')).toThrow('the file has no components.schemas');
  });

  it('keeps text that older YAML reads as something else', () => {
    const api = new OpenApiFile('openapi: 3.0.0\ncomponents: { schemas: { A: { type: string, enum: [no, 2024-01-01, off] } } }', false);
    expect(api.describe(api.getValue([api.getSchema('A')]))).toBe('"no" | "2024-01-01" | "off"');
  });

  it('reads anchors and merge keys', () => {
    const api = new OpenApiFile('openapi: 3.0.0\nx: &base { type: integer }\ncomponents:\n  schemas:\n    A: { <<: *base, enum: [1] }', false);
    expect(api.describe(api.getValue([api.getSchema('A')]))).toBe('1');
  });
});
