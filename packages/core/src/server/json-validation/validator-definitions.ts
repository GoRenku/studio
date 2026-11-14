import { createRequire } from 'node:module';
import Ajv2020, { type AnySchemaObject, type Options } from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import {
  castingRoundCreateDocumentSchema,
  castingRouteSchema,
  castingSettingsSchema,
  castLooksPlanDocumentSchema,
  castWardrobePlanDocumentSchema,
  storedCastingEstimatedCostSchema,
  storedCastingIdListSchema,
  storedCastingRoutesSchema,
  storedCastingTextListSchema,
} from '../../client/casting/schemas.js';
import {
  characterArcSchema,
  characterArcsWriteDocumentSchema,
  storedCharacterArcSchema,
} from '../../client/character-arcs/schemas.js';
import {
  castDesignSchema,
  castOperationsSchema,
  departmentPlacementSchema,
  locationDesignSchema,
  locationOperationsSchema,
  propDesignSchema,
  propOperationsSchema,
} from '../../client/department-design-json-schemas.js';
import { locationSetLayoutSchema } from '../../client/location-set-layouts/set-layout-json-schema.js';
import {
  castMemberDescriptionSchema,
  locationDescriptionSchema,
  propDescriptionSchema,
} from '../../client/profile-descriptions/schemas.js';
import {
  sceneBeatsInputSchema,
  sceneBeatsOperationsInputSchema,
  sceneStoryboardImagesImportDocumentSchema,
} from '../../client/scene-beats/index.js';
import { screenplayAnalysisSchema } from '../../client/screenplay-analysis/index.js';
import { fdxUpdateReviewSchema } from '../../client/screenplay/fdx-updates.js';
import {
  openingElementSchema,
  sceneSchema,
  screenplayBlockSchema,
  screenplayInputSchema,
  screenplayMutationReportSchema,
  screenplayOperationSchema,
  screenplayOperationsInputSchema,
  screenplayReferenceSchema,
  screenplaySchema,
  screenplaySectionSchema,
  screenplayStructureEntrySchema,
  screenplayTextRangeSchema,
} from '../../client/screenplay/index.js';
import {
  shotBriefSchema,
  shotDocumentSchema,
  shotPlanCoverageSchema,
  shotPlanCreateDocumentSchema,
  shotPlanUpdateDocumentSchema,
} from '../../client/shot-plan-json-schemas.js';
import { shotPlanStagingSchema } from '../../client/shot-plan-staging/staging-json-schema.js';
import { castStandInSchema, propStandInSchema } from '../../client/stand-ins/stand-in-json-schemas.js';
import {
  cameraSectionSchema,
  inspirationAnalysisDocumentSchema,
  inspirationAnalysisSectionsSchema,
  inspiredBySectionSchema,
  lookbookDocumentSchema,
  lookbookSourceInspirationsDocumentSchema,
  paletteSectionSchema,
  patternSectionSchema,
  productionLookbookSectionsSchema,
  storyboardLookbookSectionsSchema,
  textureSectionSchema,
  thesisSectionSchema,
  toneMoodSectionSchema,
} from '../../client/visual-language-json-schemas.js';
import { projectSettingsSchema } from '../project-settings/document-schema.js';
import {
  importFdxScreenplayReportSchema,
  screenplayImportCandidatesSchema,
  screenplayImportLogEntrySchema,
} from '../screenplay/fdx/schemas.js';

/**
 * One generated validator module in `packages/core/json-validators/`. Core's
 * runtime modules import these ahead-of-time validators; nothing at runtime
 * constructs Ajv, because Cloudflare Workers forbid runtime code generation.
 */
export interface JsonValidatorModuleDefinition {
  /** File name in `packages/core/json-validators/`, without extension. */
  readonly fileName: string;
  /** The Ajv options the owning module validates with. */
  readonly options: Options;
  /** Schemas the owning module registers for `$ref` resolution, in registration order. */
  readonly registeredSchemas: readonly AnySchemaObject[];
  /** Each exported validate function and the schema it checks. */
  readonly validators: Readonly<Record<string, AnySchemaObject>>;
}

export interface JsonValidatorModuleSource {
  /** The ESM module holding the validate functions. */
  readonly code: string;
  /** The matching declaration file. */
  readonly declarations: string;
}

const CLOSED_DOCUMENT_OPTIONS: Options = {
  allErrors: true,
  strict: true,
  strictRequired: false,
  removeAdditional: false,
  useDefaults: false,
  coerceTypes: false,
};

const CLOSED_STRICT_REQUIRED_OPTIONS: Options = {
  allErrors: true,
  strict: true,
  removeAdditional: false,
  useDefaults: false,
  coerceTypes: false,
};

const storedScreenplayOpeningSchema = {
  type: 'array',
  items: { $ref: openingElementSchema.$id },
};

const storedSceneBlocksSchema = {
  type: 'array',
  items: { $ref: screenplayBlockSchema.$id },
};

export const JSON_VALIDATOR_MODULES: readonly JsonValidatorModuleDefinition[] = [
  {
    fileName: 'casting-documents',
    options: CLOSED_STRICT_REQUIRED_OPTIONS,
    registeredSchemas: [
      castingRouteSchema,
      castLooksPlanDocumentSchema,
      castWardrobePlanDocumentSchema,
      castingRoundCreateDocumentSchema,
      castingSettingsSchema,
    ],
    validators: {
      castLooksPlanDocumentValidator: castLooksPlanDocumentSchema,
      castWardrobePlanDocumentValidator: castWardrobePlanDocumentSchema,
      castingRoundCreateDocumentValidator: castingRoundCreateDocumentSchema,
      castingSettingsValidator: castingSettingsSchema,
    },
  },
  {
    fileName: 'stored-casting-json',
    options: CLOSED_STRICT_REQUIRED_OPTIONS,
    registeredSchemas: [
      castingRouteSchema,
      storedCastingRoutesSchema,
      storedCastingEstimatedCostSchema,
      storedCastingIdListSchema,
      storedCastingTextListSchema,
    ],
    validators: {
      storedCastingRoutesValidator: storedCastingRoutesSchema,
      storedCastingEstimatedCostValidator: storedCastingEstimatedCostSchema,
      storedCastingIdListValidator: storedCastingIdListSchema,
      storedCastingTextListValidator: storedCastingTextListSchema,
    },
  },
  {
    fileName: 'character-arcs',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [characterArcSchema, characterArcsWriteDocumentSchema, storedCharacterArcSchema],
    validators: {
      characterArcsWriteDocumentValidator: characterArcsWriteDocumentSchema,
      storedCharacterArcValidator: storedCharacterArcSchema,
    },
  },
  {
    fileName: 'department-design-json',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [
      departmentPlacementSchema,
      castMemberDescriptionSchema,
      locationDescriptionSchema,
      propDescriptionSchema,
      castOperationsSchema,
      locationOperationsSchema,
      propOperationsSchema,
      castDesignSchema,
      locationDesignSchema,
      propDesignSchema,
    ],
    validators: {
      castOperationsValidator: castOperationsSchema,
      locationOperationsValidator: locationOperationsSchema,
      propOperationsValidator: propOperationsSchema,
      castDesignValidator: castDesignSchema,
      locationDesignValidator: locationDesignSchema,
      propDesignValidator: propDesignSchema,
    },
  },
  {
    fileName: 'profile-descriptions',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [castMemberDescriptionSchema, locationDescriptionSchema, propDescriptionSchema],
    validators: {
      castMemberDescriptionValidator: castMemberDescriptionSchema,
      locationDescriptionValidator: locationDescriptionSchema,
      propDescriptionValidator: propDescriptionSchema,
    },
  },
  {
    fileName: 'project-settings',
    options: CLOSED_STRICT_REQUIRED_OPTIONS,
    registeredSchemas: [castingRouteSchema, castingSettingsSchema],
    validators: {
      projectSettingsValidator: projectSettingsSchema,
    },
  },
  {
    fileName: 'scene-beats',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [
      sceneBeatsInputSchema,
      sceneBeatsOperationsInputSchema,
      sceneStoryboardImagesImportDocumentSchema,
    ],
    validators: {
      sceneBeatsInputValidator: sceneBeatsInputSchema,
      sceneBeatsOperationsInputValidator: sceneBeatsOperationsInputSchema,
      sceneStoryboardImagesImportDocumentValidator: sceneStoryboardImagesImportDocumentSchema,
    },
  },
  {
    fileName: 'screenplay',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [
      screenplayTextRangeSchema,
      screenplayBlockSchema,
      openingElementSchema,
      sceneSchema,
      screenplaySectionSchema,
      screenplayStructureEntrySchema,
      screenplayReferenceSchema,
      screenplaySchema,
      screenplayInputSchema,
      screenplayOperationSchema,
      screenplayOperationsInputSchema,
      screenplayMutationReportSchema,
    ],
    validators: {
      screenplayValidator: screenplaySchema,
      screenplayInputValidator: screenplayInputSchema,
      screenplayOperationsInputValidator: screenplayOperationsInputSchema,
      storedScreenplayOpeningValidator: storedScreenplayOpeningSchema,
      storedSceneBlocksValidator: storedSceneBlocksSchema,
    },
  },
  {
    fileName: 'screenplay-analysis',
    options: { allErrors: true, strict: true, strictRequired: false },
    registeredSchemas: [screenplayAnalysisSchema],
    validators: {
      screenplayAnalysisValidator: screenplayAnalysisSchema,
    },
  },
  {
    fileName: 'screenplay-fdx',
    options: { allErrors: true, strict: true },
    registeredSchemas: [screenplayImportLogEntrySchema, screenplayImportCandidatesSchema],
    validators: {
      importFdxScreenplayReportValidator: importFdxScreenplayReportSchema,
      fdxUpdateReviewValidator: fdxUpdateReviewSchema,
    },
  },
  {
    fileName: 'shot-plans',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [],
    validators: {
      shotPlanCoverageValidator: shotPlanCoverageSchema,
      shotBriefValidator: shotBriefSchema,
      shotPlanCreateDocumentValidator: shotPlanCreateDocumentSchema,
      shotPlanUpdateDocumentValidator: shotPlanUpdateDocumentSchema,
      shotDocumentValidator: shotDocumentSchema,
    },
  },
  {
    fileName: 'staging-json',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [shotPlanStagingSchema, locationSetLayoutSchema, castStandInSchema, propStandInSchema],
    validators: {
      shotPlanStagingValidator: shotPlanStagingSchema,
      locationSetLayoutValidator: locationSetLayoutSchema,
      castStandInValidator: castStandInSchema,
      propStandInValidator: propStandInSchema,
    },
  },
  {
    fileName: 'visual-language-json',
    options: CLOSED_DOCUMENT_OPTIONS,
    registeredSchemas: [
      thesisSectionSchema,
      paletteSectionSchema,
      toneMoodSectionSchema,
      patternSectionSchema,
      textureSectionSchema,
      inspiredBySectionSchema,
      cameraSectionSchema,
      inspirationAnalysisSectionsSchema,
      inspirationAnalysisDocumentSchema,
      productionLookbookSectionsSchema,
      storyboardLookbookSectionsSchema,
      lookbookDocumentSchema,
      lookbookSourceInspirationsDocumentSchema,
    ],
    validators: {
      thesisSectionValidator: thesisSectionSchema,
      paletteSectionValidator: paletteSectionSchema,
      toneMoodSectionValidator: toneMoodSectionSchema,
      patternSectionValidator: patternSectionSchema,
      textureSectionValidator: textureSectionSchema,
      inspiredBySectionValidator: inspiredBySectionSchema,
      cameraSectionValidator: cameraSectionSchema,
      storyboardLookbookSectionsValidator: storyboardLookbookSectionsSchema,
      inspirationAnalysisDocumentValidator: inspirationAnalysisDocumentSchema,
      lookbookDocumentValidator: lookbookDocumentSchema,
      lookbookSourceInspirationsDocumentValidator: lookbookSourceInspirationsDocumentSchema,
    },
  },
];

const GENERATED_HEADER = [
  '// Generated by packages/core/src/server/json-validation/json-validators.test.ts',
  '// from validator-definitions.ts. Do not edit. Regenerate in packages/core with:',
  '// npx vitest run src/server/json-validation -u',
].join('\n');

/**
 * Ajv's standalone code loads its runtime helpers with `require`. These helpers
 * are self-contained functions, so each generated module carries its own copy
 * instead: the module then has no imports, and loads the same way in Node,
 * Vitest and a Workers bundle, which disagree on how a CommonJS `default`
 * export is imported.
 */
const SELF_CONTAINED_RUNTIME_HELPERS: ReadonlySet<string> = new Set([
  'ajv/dist/runtime/equal',
  'ajv/dist/runtime/ucs2length',
]);

const RUNTIME_HELPER_REQUIRE = /require\("([^"]+)"\)\.default/g;

const requireRuntimeHelper = createRequire(import.meta.url);

/** Builds the standalone ESM module and declarations for one definition. */
export function jsonValidatorModuleSource(definition: JsonValidatorModuleDefinition): JsonValidatorModuleSource {
  const ajv = new Ajv2020({ ...definition.options, code: { source: true, esm: true, lines: true } });
  for (const schema of definition.registeredSchemas) {
    ajv.addSchema(schema);
  }
  const keys = Object.fromEntries(
    Object.entries(definition.validators).map(([name, schema]) => [
      name,
      validatorKey(ajv, name, schema, definition.registeredSchemas),
    ])
  );
  return {
    code: `${GENERATED_HEADER}\n${inlineRuntimeHelpers(standaloneCode(ajv, keys), definition.fileName)}`,
    declarations: declarationSource(Object.keys(definition.validators)),
  };
}

/**
 * Returns the key a validator's schema is registered under. A schema the owning
 * module compiles on its own is registered here: by its `$id`, or by the
 * export name when it has none.
 */
function validatorKey(
  ajv: Ajv2020,
  name: string,
  schema: AnySchemaObject,
  registeredSchemas: readonly AnySchemaObject[]
): string {
  if (typeof schema.$id === 'string') {
    if (!registeredSchemas.includes(schema)) {
      ajv.addSchema(schema);
    }
    return schema.$id;
  }
  ajv.addSchema(schema, name);
  return name;
}

function inlineRuntimeHelpers(code: string, fileName: string): string {
  return code.replace(RUNTIME_HELPER_REQUIRE, (_match, specifier: string) => {
    if (!SELF_CONTAINED_RUNTIME_HELPERS.has(specifier)) {
      throw new Error(
        `json-validators/${fileName}.js needs the Ajv runtime helper ${specifier}, which is not known to be self-contained. ` +
          'Check its source before adding it to SELF_CONTAINED_RUNTIME_HELPERS.'
      );
    }
    return String(requireRuntimeHelper(specifier).default);
  });
}

function declarationSource(names: string[]): string {
  return [
    GENERATED_HEADER,
    "import type { ValidateFunction } from 'ajv/dist/2020.js';",
    '',
    ...names.map((name) => `export declare const ${name}: ValidateFunction;`),
    '',
  ].join('\n');
}
