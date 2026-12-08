/** Keep generated evaluation data defensive and PDF payloads free of media/metadata. */
export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function score(value: unknown, maximum: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum ? value : null;
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

export function feedbackData(source: Record<string, unknown>, hadJobDescription: boolean) {
  const categories: Record<string, { score: number | null; feedback: string }> = {};
  for (const [name, value] of Object.entries(record(source.categories))) {
    if (!name.trim() || value === null || typeof value !== 'object' || Array.isArray(value)) continue;
    const category = record(value);
    categories[name] = { score: score(category.score, 10), feedback: text(category.feedback) };
  }
  const match = hadJobDescription ? score(source.jd_match_score, 100) : null;
  return {
    overall_score: score(source.overall_score, 10), summary: text(source.summary),
    categories, gap_analysis: list(source.gap_analysis), tailored_tips: list(source.tailored_tips),
    ...(match !== null ? { jd_match_score: match } : {}),
  };
}
