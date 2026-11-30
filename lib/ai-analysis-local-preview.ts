export function localAnalysisPreviewAllowed(slug: string): boolean {
  return process.env.NODE_ENV === "development" &&
    process.env.AI_ANALYSIS_LOCAL_PREVIEW === "true" &&
    slug === "lucasbarbearia";
}
