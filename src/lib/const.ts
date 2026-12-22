// --- Example data used across the app ---
// Update these when you want to change the featured examples.

/** A known BED file ID to use as a showcase example. */
export const EXAMPLE_BED_ID = 'dcc005e8761ad5599545cc538f6a2a4d';

/** Example text search queries shown on the search empty state. */
export const EXAMPLE_QUERIES = ['K562 CTCF', 'ENCODE DNase-seq', 'H3K27ac ChIP-seq'];

/** Example BEDset search queries shown on the hub when in BEDset mode. */
export const EXAMPLE_BEDSET_QUERIES = ['ENCODE', 'K562'];

// --- Files ---

/**
 * Public storage of the BED files. Downloads through the API count as a file
 * download in the usage numbers, so the browser does not use it for plots.
 */
export const BED_FILE_HOST = 'https://data2.bedbase.org/';
