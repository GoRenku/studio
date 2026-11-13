import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { sumCastingRouteImageEstimates, castingRoundEstimatedCost } from '../../../client/casting/cost-estimate.js';
import type { CastingEstimatedCost, CastingRoundCreateDocument, CastingRoundFromDefaultsReport, CastingRoute } from '../../../client/casting/model.js';
import { CASTING_ROUND_SUBJECT_DEFAULTS, castingRoundIdentityReferences } from '../../../client/casting/round-defaults.js';
import type { DefaultModelListGenerationTypes, ImageDetailLevel } from '../../../client/default-models.js';
import { readLinkedDefaultModelList } from '../../default-models/index.js';
import { withProject } from '../../project-operation.js';
import type { CastingRoundFromDefaultsInput } from '../../project-data-service-contracts.js';
import { readProjectSettingsFromSession } from '../../project-settings/service.js';
import { castingIssue, throwCastingIssues } from '../diagnostics.js';
import { readSceneOrder, toCastLook } from '../projection.js';
import { createCastingRound } from './commands.js';
import { resolveCastingRoundSubject } from './subjects.js';

type CastingRoundDefaults = Omit<CastingRoundCreateDocument, 'estimatedCost'> & { detail: ImageDetailLevel };

/**
 * Creates a round from the Project's casting defaults, as the Casting round
 * panel opens with them: the subject's saved models, counts and detail, the
 * image generation type's concurrency and the identity references the subject starts
 * from. Its estimate prices one image of each route at that detail from saved
 * provider prices, through the Default Model List the panel reads.
 */
export async function createCastingRoundFromDefaults(input: CastingRoundFromDefaultsInput): Promise<CastingRoundFromDefaultsReport> {
  const { detail, ...document } = await readCastingRoundDefaults(input);
  const estimatedCost = await estimateDefaultRoutes(input, document.routes, detail);
  const report = await createCastingRound({
    homeDir: input.homeDir,
    storageRoot: input.storageRoot,
    projectName: input.projectName,
    idGenerator: input.idGenerator,
    document: { ...document, estimatedCost },
  });
  return { ...report, detail };
}

function readCastingRoundDefaults(input: CastingRoundFromDefaultsInput): Promise<CastingRoundDefaults> {
  return withProject(input, ({ session }) => {
    const resolved = resolveCastingRoundSubject(session, input.subject);
    const settings = readProjectSettingsFromSession(session).settings;
    const defaults = CASTING_ROUND_SUBJECT_DEFAULTS[input.subject.kind];
    const routes = defaults.routes(settings.casting);
    if (routes.length === 0) {
      throwCastingIssues([castingIssue('CASTING_ROUND_DEFAULTS_EMPTY', 'The Project has no saved casting models for this kind of round.', ['casting'],
        'Save casting defaults with `renku settings casting set`, or write the round with `renku cast casting round create --file`.')]);
    }
    return {
      kind: 'castingRoundCreate',
      subject: input.subject,
      routes,
      maxConcurrentGenerations: settings.generation.image.maxConcurrentGenerations,
      referenceAssetFileIds: castingRoundIdentityReferences(input.subject.kind, toCastLook(session, resolved.look, readSceneOrder(session))),
      detail: defaults.detail(settings.casting),
    };
  });
}

async function estimateDefaultRoutes(
  input: CastingRoundFromDefaultsInput,
  routes: CastingRoute[],
  detail: ImageDetailLevel,
): Promise<CastingEstimatedCost | null> {
  const generationTypes = await readLinkedDefaultModelList(input);
  const issues: DiagnosticIssue[] = [];
  const listed = routes.map((route, index) => {
    const fields = listedImageRoute(generationTypes, route, detail);
    if (!fields) {
      issues.push(castingIssue('CASTING_ROUND_DEFAULT_ROUTE_NOT_LISTED', `${route.model.key} on ${route.provider} is not an image model of the Default Model List.`, ['casting', 'routes', String(index)],
        'Save casting defaults from models the Default Model List offers, or write the round with `renku cast casting round create --file`.'));
    }
    return fields;
  });
  if (issues.length > 0) {
    throwCastingIssues(issues);
  }
  const estimates = await Promise.all(routes.map(async (route, index) => ({
    name: route.model.name,
    count: route.count,
    estimate: await input.estimator.estimate({ homeDir: input.homeDir, provider: route.provider, model: listed[index]!.route, fields: listed[index]!.fields, requestSha256: null }),
  })));
  return castingRoundEstimatedCost(sumCastingRouteImageEstimates(estimates, 1));
}

/** The provider route and the detail level's native fields a saved route has in the image generation type. */
function listedImageRoute(generationTypes: DefaultModelListGenerationTypes, route: CastingRoute, detail: ImageDetailLevel) {
  const provider = generationTypes.image
    .find((entry) => entry.model === route.model.key)
    ?.providers.find((offered) => offered.provider === route.provider);
  const fields = provider?.detail?.[detail];
  return provider && fields ? { route: provider.route, fields } : undefined;
}
