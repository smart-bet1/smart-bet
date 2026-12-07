/**
 * Whether a rate's sample is small: strictly below the threshold (docs/GLOSSARY.md, "Small
 * sample"). A sample equal to the threshold is not small; an empty sample always is. The
 * threshold comes from configuration, never a literal. Throws on a sample size that is not a
 * non-negative integer or a threshold that is not a positive integer.
 */
export function isSmallSample(sampleSize: number, threshold: number): boolean {
  if (!Number.isSafeInteger(sampleSize) || sampleSize < 0) {
    throw new RangeError(`Sample size must be a non-negative integer, got ${sampleSize}`);
  }
  if (!Number.isSafeInteger(threshold) || threshold < 1) {
    throw new RangeError(`Small-sample threshold must be a positive integer, got ${threshold}`);
  }
  return sampleSize < threshold;
}
