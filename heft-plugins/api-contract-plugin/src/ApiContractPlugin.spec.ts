import { rmSync, utimesSync } from 'node:fs';
import * as path from 'node:path';
import ApiContractPlugin, { type IApiContractPluginOptions, type IContract } from './ApiContractPlugin.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';

const CONTRACT: IContract = { openApiFile: 'api/openapi.yaml', schema: 'Order', typeFile: 'src/IOrder.ts', type: 'IOrder' };
const API = `openapi: 3.0.3
components:
  schemas:
    Order:
      type: object
      required: [id, lines]
      properties:
        id: { type: string }
        lines: { type: array, items: { $ref: '#/components/schemas/Line' } }
    Line:
      type: object
      required: [price]
      properties:
        price: { type: number }
`;
const ORDER = `import type { ILine } from './models/ILine';

export interface IOrder {
  id: string;
  lines: ILine[];
}
`;
const LINE = 'export interface ILine {\n  price: number;\n}\n';
const FILES = {
  'tsconfig.json': '{ "compilerOptions": { "strict": true, "types": [], "moduleResolution": "node" }, "include": ["src"] }',
  'api/openapi.yaml': API,
  'src/IOrder.ts': ORDER,
  'src/models/ILine.ts': LINE
};
const WRONG = 'src/models/ILine.ts:2:3 - IOrder.lines[].price: the API says number, and the type says string (Order in api/openapi.yaml)';
const COMPARED = 'Compared IOrder in src/IOrder.ts with Order in api/openapi.yaml: 3 fields';

function use(
  options: IApiContractPluginOptions | undefined,
  files: Record<string, string>,
  work: (heft: IFakeHeft) => Promise<void>,
  production: boolean = false
): Promise<void> {
  return withFakeHeft(new ApiContractPlugin(), options, { ...FILES, ...files }, work, { production });
}
const wrongLine = LINE.replace('number', 'string');

describe('ApiContractPlugin', () => {
  it.each([undefined, {}, { contracts: [] }])('with %j, names the option once and passes', async (options) => {
    await use(options, {}, async (heft) => {
      await heft.run();
      expect(heft.lines).toEqual(['Nothing to check. Set the "contracts" option in config/heft.json.']);
      await heft.run();
      expect(heft.lines).toEqual([]);
      expect(heft.errors).toEqual([]);
    });
  });

  it.each([false, true])('passes when the type fits, and fails when it does not (production: %s)', async (production) => {
    await use(
      { contracts: [CONTRACT] },
      {},
      async (heft) => {
        await heft.run();
        expect([heft.errors, heft.warnings, heft.lines]).toEqual([[], [], [COMPARED]]);
        heft.write('src/models/ILine.ts', wrongLine);
        await heft.run();
        expect(heft.errors).toEqual([WRONG]);
      },
      production
    );
  });

  it('reports every contract, also after one that cannot be compared', async () => {
    const contracts: IContract[] = [
      { ...CONTRACT, openApiFile: 'nope.yaml' },
      { ...CONTRACT, typeFile: 'nope.ts' },
      { ...CONTRACT, schema: 'Ordr' },
      { ...CONTRACT, type: 'Ordr' },
      { ...CONTRACT, openApiFile: 'swagger.json' },
      { ...CONTRACT, openApiFile: 'broken.yaml' },
      { ...CONTRACT, openApiFile: 'remote.yaml' },
      CONTRACT
    ];
    const files = {
      'swagger.json': '{ "swagger": "2.0" }',
      'broken.yaml': 'a: [',
      'remote.yaml': 'openapi: 3.0.0\ncomponents: { schemas: { Order: { $ref: "https://example.com/a.yaml" } } }',
      'src/models/ILine.ts': wrongLine
    };
    await use({ contracts }, files, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([
        expect.stringMatching(/^The "openApiFile" option of contracts\[0\] is "nope\.yaml", and .*nope\.yaml is not a file\. Fix/),
        expect.stringMatching(/^The "typeFile" option of contracts\[1\] is "nope\.ts", and .*nope\.ts is not a file\. Fix/),
        'The "schema" option of contracts[2] is "Ordr", and in api/openapi.yaml, components.schemas does not have it. It has "Order", "Line". Fix the file, or the option in config/heft.json.',
        'The "type" option of contracts[3] is "Ordr", and in src/IOrder.ts, the file does not have it. It has IOrder. Fix the file, or the option in config/heft.json.',
        expect.stringMatching(/^The "openApiFile" option of contracts\[4\] is "swagger\.json", and it is a Swagger 2\.0 file/),
        expect.stringMatching(/^The "openApiFile" option of contracts\[5\] is "broken\.yaml", and .* at line 1, column 5\. Fix/),
        expect.stringMatching(/^Order in remote\.yaml cannot be compared with IOrder: "\$ref": "https:\/\/example\.com\/a\.yaml" points outside/),
        WRONG
      ]);
    });
  });

  it('warns about a field that it cannot compare, and fails when that is the whole type', async () => {
    const files = { 'src/IOrder.ts': ORDER.replace('id: string', 'id: any'), 'src/Any.ts': 'export type Any = any;' };
    await use({ contracts: [CONTRACT, { ...CONTRACT, typeFile: 'src/Any.ts', type: 'Any' }] }, files, async (heft) => {
      await heft.run();
      expect(heft.warnings).toEqual([expect.stringContaining('src/IOrder.ts:4:3 - IOrder.id: not compared, because the type is any')]);
      expect(heft.errors).toEqual([expect.stringContaining('src/Any.ts:1:1 - Any: not compared, because the type is any')]);
    });
  });

  it.each(['unknown', 'unknown[]'])('fails when the whole type is %s, because nothing is compared', async (type) => {
    const files = { 'src/IOrder.ts': `export type IOrder = ${type};`, 'api/openapi.yaml': type === 'unknown' ? API : API.replace('Order:\n      type: object', 'Order:\n      type: array\n      items: { type: string }') };
    await use({ contracts: [CONTRACT] }, files, async (heft) => {
      await heft.run();
      expect(heft.errors.join()).toContain('not compared, because the type is unknown, so this contract checks nothing');
    });
  });

  it('says what the code can read when a field is optional in the API', async () => {
    await use({ contracts: [CONTRACT] }, { 'api/openapi.yaml': API.replace('[id, lines]', '[lines]') }, async (heft) => {
      await heft.run();
      expect(heft.lines).toEqual([COMPARED, '  Optional in the API and required in the type, so the code can read undefined there: IOrder.id']);
    });
  });

  it('says what passes and is not the same', async () => {
    const files = { 'src/IOrder.ts': ORDER.replace('id: string', 'id: string; selected?: boolean; open?: boolean') };
    await use({ contracts: [CONTRACT] }, files, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([COMPARED, '  Only in the type: IOrder.selected, IOrder.open']);
    });
  });

  it('uses global types and paths of the project', async () => {
    const files = {
      'tsconfig.json': '{ "compilerOptions": { "strict": true, "types": [], "baseUrl": ".", "paths": { "@models/*": ["src/models/*"] } }, "include": ["src"] }',
      'src/globals.d.ts': 'type OrderId = string;',
      'src/IOrder.ts': ORDER.replace('./models', '@models').replace('id: string', 'id: OrderId')
    };
    await use({ contracts: [CONTRACT] }, files, async (heft) => {
      await heft.run();
      expect([heft.errors, heft.warnings]).toEqual([[], []]);
    });
  });

  it('fails for a syntax error, and for a tsconfig.json that it cannot read', async () => {
    await use({ contracts: [CONTRACT] }, { 'src/models/ILine.ts': 'export interface ILine { price: ; }' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow('TypeScript cannot read src/models/ILine.ts:1:33: Type expected.');
    });
    await use({ contracts: [CONTRACT] }, { 'tsconfig.json': '{ "extends": "./nope.json" }' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow('TypeScript cannot read tsconfig.json: ');
    });
  });

  it('in watch mode, follows the type file, its imports and the OpenAPI file, and checks only after a change', async () => {
    await use({ contracts: [CONTRACT] }, { 'src/other.ts': '', 'package.json': '{}' }, async (heft) => {
      await heft.runIncremental();
      expect(heft.lines).toEqual([COMPARED]);
      expect(heft.watched).toEqual(expect.arrayContaining(['tsconfig.json', 'api/openapi.yaml', 'src/IOrder.ts', 'src/models/ILine.ts']));
      expect(heft.watched).not.toContain('src/other.ts');
      expect(heft.watched.join()).not.toMatch(/node_modules|package\.json/);

      heft.write('src/other.ts', 'export {};');
      await heft.runIncremental();
      expect(heft.lines).toEqual([]);

      heft.write('src/models/ILine.ts', wrongLine);
      await heft.runIncremental();
      expect(heft.errors).toEqual([WRONG]);

      // nothing changed: the problem is still there, so it still fails
      await heft.runIncremental();
      expect([heft.errors, heft.lines]).toEqual([[WRONG], []]);

      heft.write('api/openapi.yaml', API.replace('price: { type: number }', 'price: { type: string }'));
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);

      heft.write('src/IOrder.ts', ORDER.replace('  id: string;\n', ''));
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('IOrder.id: the API has this field')]);
    });
  });

  it('in watch mode, checks again when a missing file arrives, and after a round that failed', async () => {
    await use({ contracts: [CONTRACT] }, {}, async (heft) => {
      rmSync(path.join(heft.root, 'src/models'), { recursive: true });
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('TypeScript cannot find this type')]);
      heft.write('src/models/ILine.ts', LINE);
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);

      heft.write('tsconfig.json', '{ "extends": "./base.json" }');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('TypeScript cannot read tsconfig.json')]);
      heft.write('base.json', FILES['tsconfig.json']);
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);

      heft.remove('api/openapi.yaml');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('is not a file')]);
      heft.write('api/openapi.yaml', API);
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      utimesSync(path.join(heft.root, 'api/openapi.yaml'), 1, 1);
      await heft.runIncremental();
      expect(heft.lines).toEqual([COMPARED]);
    });
  });
});
