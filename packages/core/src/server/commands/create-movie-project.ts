import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import {
  DEFAULT_PROJECT_LOCALE_TAG,
  SUPPORTED_PROJECT_LOCALES,
  type ProjectCreateReport,
  type ProjectCounts,
} from '../../client/index.js';
import { insertProjectRecord } from '../database/access/project.js';
import { currentCoreHost } from '../core-host/core-host.js';
import {
  createRandomIdGenerator,
  createUniqueIdAllocator,
} from '../entity-ids.js';
import { ensureScreenplaySingleton } from '../screenplay/persistence/screenplay.js';
import { ProjectDataError } from '../project-data-error.js';
import type { CreateMovieProjectInput } from '../project-data-service-contracts.js';
import { DEFAULT_MOVIE_PROJECT_ASPECT_RATIO } from '../database/access/project-information.js';
import { insertProjectLocaleRecords } from '../database/access/project-locales.js';
import { insertProjectSettingsRecord } from '../database/access/project-settings.js';
import { validateProjectName } from './project-name-validation.js';
import {
  DEFAULT_PROJECT_SETTINGS,
  serializeProjectSettings,
} from '../project-settings/document.js';

export async function createMovieProject(
  input: CreateMovieProjectInput
): Promise<ProjectCreateReport> {
  validateProjectTitle(input.title);
  validateProjectName(input.projectName);
  const defaultLocale = SUPPORTED_PROJECT_LOCALES.find(
    (locale) => locale.localeTag === DEFAULT_PROJECT_LOCALE_TAG
  );
  if (!defaultLocale) {
    throw new ProjectDataError(
      'PROJECT_DATA050',
      `Default project locale ${DEFAULT_PROJECT_LOCALE_TAG} is missing from the supported catalog.`
    );
  }
  const { projectFolder, session } = await currentCoreHost().projects.createProject(input);
  const ids = createUniqueIdAllocator(
    input.idGenerator ?? createRandomIdGenerator()
  );

  try {
    const now = new Date().toISOString();
    session.db.transaction((tx) => {
      const transactionSession = { ...session, db: tx };
      insertProjectRecord(
        transactionSession,
        {
          id: ids('project'),
          projectName: input.projectName,
          title: input.title,
          logline: input.logline ?? null,
          aspectRatio: input.aspectRatio ?? DEFAULT_MOVIE_PROJECT_ASPECT_RATIO,
          synopsis: input.synopsis ?? null,
          createdAt: now,
          updatedAt: now,
        }
      );
      ensureScreenplaySingleton(transactionSession);
      insertProjectSettingsRecord(
        transactionSession,
        serializeProjectSettings(DEFAULT_PROJECT_SETTINGS)
      );
      insertProjectLocaleRecords(transactionSession, [
        {
          id: ids('locale'),
          localeTag: DEFAULT_PROJECT_LOCALE_TAG,
          displayName: defaultLocale.displayName,
          isBase: true,
          supportsAudio: true,
          supportsSubtitles: true,
          position: 0,
        },
      ]);
    });

    return {
      projectName: input.projectName,
      projectPath: projectFolder,
      databasePath: session.databasePath,
      created: emptyMovieCounts(),
      warnings: [],
    };
  } finally {
    session.close();
  }
}

function emptyMovieCounts(): ProjectCounts {
  return {
    languages: 1,
    castMembers: 0,
    locations: 0,
    props: 0,
    acts: 0,
    sequences: 0,
    scenes: 0,
  };
}

function validateProjectTitle(title: string): void {
  if (title.trim() === '') {
    throw new ProjectDataError(
      'PROJECT_DATA050',
      'Project title must not be blank.',
      {
        issues: [
          createDiagnosticError(
            'PROJECT_DATA050',
            'Project title is required.',
            { path: ['title'], context: 'Project creation' },
            'Enter a Project title.'
          ),
        ],
        suggestion: 'Enter a Project title.',
      }
    );
  }
}
