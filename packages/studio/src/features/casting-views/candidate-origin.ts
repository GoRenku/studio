/** What made a round image: its route's model, or "Edited" / "Added" when no route generated it. */
export function candidateOriginLabel(candidate: { model: { name: string } | null; isEdit: boolean }): string {
  return candidate.model?.name ?? (candidate.isEdit ? 'Edited' : 'Added');
}
