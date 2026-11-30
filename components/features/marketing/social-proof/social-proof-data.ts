/** Replace with verified customer stories and measured results before rendering them. */
export const socialProof = {
  testimonials: [] as Array<{ quote: string; name: string; business: string }>,
  metrics: [] as Array<{ value: string; label: string }>,
  logos: [] as Array<{ name: string; src: string }>,
};

export const socialProofHasRealData =
  socialProof.testimonials.length > 0 || socialProof.metrics.length > 0 || socialProof.logos.length > 0;
