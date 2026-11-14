/** The sample film Renku Cloud placed in the account's Project Library, or found there already. */
export interface PlacedSampleFilm {
  outcome: 'installed' | 'alreadyInLibrary';
  /** The published release that was placed; null when the library had the sample film already. */
  version: string | null;
}

/**
 * How Renku Cloud brings the sample film into an account: it places the
 * release it published, rows and files already in its storage, as the
 * Project named SAMPLE_FILM_PROJECT_NAME. Nothing is downloaded.
 */
export interface SampleFilmPlacement {
  place(): Promise<PlacedSampleFilm>;
}

/**
 * Where the sample film comes from, as the host that composes Core says:
 * downloaded from its GitHub release into a Project folder on a person's
 * computer, or placed by Renku Cloud from the release it published.
 */
export type SampleFilmSource =
  | { kind: 'download' }
  | { kind: 'placement'; placement: SampleFilmPlacement };
