import { JSON_VALIDATOR_MODULES, jsonValidatorModuleSource } from './validator-definitions.js';

const GENERATED_FOLDER = '../../../json-validators';

describe('generated JSON validators', () => {
  it.each(JSON_VALIDATOR_MODULES.map((definition) => [definition.fileName, definition] as const))(
    'json-validators/%s.js matches its schemas',
    async (fileName, definition) => {
      const source = jsonValidatorModuleSource(definition);
      expect(source.code).not.toMatch(/\brequire\(|\bnew Function\b|\beval\(|^import /mu);
      await expect(source.code).toMatchFileSnapshot(`${GENERATED_FOLDER}/${fileName}.js`);
      await expect(source.declarations).toMatchFileSnapshot(`${GENERATED_FOLDER}/${fileName}.d.ts`);
    }
  );
});
