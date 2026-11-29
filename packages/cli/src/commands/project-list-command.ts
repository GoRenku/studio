import type { RenkuCliIo } from '../cli.js';

/** `renku project list`: the Projects in the Project Library, sorted by title, as Core lists them for Studio. */
export async function runProjectListCommand(options: {
  storageRoot?: string;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}): Promise<number> {
  const { createProjectDataService } = await import('@gorenku/studio-core/server');
  const library = await createProjectDataService().listLibrary({
    homeDir: options.homeDir,
    storageRoot: options.storageRoot,
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify(library, null, 2));
  } else if (library.projects.length === 0) {
    options.io.stdout.log(`No projects in ${library.storageRoot}.`);
  } else {
    for (const project of library.projects) {
      options.io.stdout.log(`${project.title} (${project.projectName})`);
    }
  }
  return 0;
}
