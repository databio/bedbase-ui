import {
  calcExpectedPartitions,
  calcPartitions,
  type ChromosomeStatistics,
  type RegionSet,
} from '@databio/gtars';
import type { components } from '../bedbase-types';
import type { PlotSlot } from './plot-specs';
import { fileModelToUrl, fileModelToPlotSlot } from './file-model-utils';
import { compressedDistributionSlots, type CompressedDistributions } from '../components/analysis/plots/server/compressed-plots';
import { chromSizesFor, loadGenes, type ReferenceGenome } from './reference-data';

type BedMetadataAll = components['schemas']['BedMetadataAll'];

export const REGION_DIST_BINS = 250;

// --- Normalized data types consumed by all analysis panels ---

export type ChromosomeRow = {
  chromosome: string;
  count: number;
  start: number;
  end: number;
  min: number;
  max: number;
  mean: number;
  median: number;
};

export type DistributionPoint = {
  chr: string;
  start: number;
  end: number;
  n: number;
  rid: number;
};

export type GenomicDistResult = {
  widths: number[];
  neighborDistances: number[] | null;
  nearestNeighbors: unknown[] | null;
  reducedCount: number;
  promotersCount: number;
};

export type PartitionRow = { name: string; count: number };
export type ExpectedPartitionRow = {
  partition: string;
  observed: number;
  expected: number;
  log10Oe: number;
  pvalue: number;
};

export type RefGenomicDistResult = {
  /** Undefined for a region on a chromosome without genes */
  featureDistances: (number | undefined)[];
  partitions: { partitions: PartitionRow[]; total: number };
  expectedPartitions: ExpectedPartitionRow[];
};

export type BedAnalysis = {
  source: 'local' | 'database';

  // Identity
  id?: string;
  fileName?: string;
  fileSize?: number;
  parseTime?: number;

  // Summary stats (both sources)
  summary: {
    regions: number;
    meanRegionWidth: number;
    nucleotides: number;
    gcContent?: number;
    medianTssDist?: number;
    dataFormat: string | null;
    bedCompliance: string | null;
  };

  // Overview metadata (database only)
  metadata?: {
    species?: string;
    speciesId?: string;
    cellLine?: string;
    cellType?: string;
    assay?: string;
    antibody?: string;
    target?: string;
    tissue?: string;
    treatment?: string;
    librarySource?: string;
    description?: string;
    globalSampleId?: string;
    globalExperimentId?: string;
    originalFileName?: string;
  };

  // Genomic feature percentages (database only)
  genomicFeatures?: {
    exon: number;
    intron: number;
    intergenic: number;
    promoterCore: number;
    promoterProx: number;
    fiveUtr: number;
    threeUtr: number;
  };

  // Saved region counts per partition (database only)
  partitionCounts?: PartitionRow[];

  // The BED file to download for plots (database only)
  bedFile?: { path: string; size?: number };

  // Table data
  chromosomeStats: ChromosomeRow[];

  // Plot data — keyed by plot ID, each holds raw data for spec builders
  plots: {
    regionDistribution?: DistributionPoint[];
  };

  // New genomicdist results (local only)
  genomicdist?: GenomicDistResult;

  // Database only — image-based plots from server
  serverPlots?: PlotSlot[];
  bedsets?: { id: string; name: string; description?: string }[];
  genomeAlias?: string;
  genomeDigest?: string;
  downloadUrls?: { bed?: string; bigBed?: string };
  submissionDate?: string;
  lastUpdateDate?: string;
  isUniverse?: boolean;
  licenseId?: string;
};

// --- Helpers ---

function nonEmpty(s: string | null | undefined): string | undefined {
  return s && s.trim() ? s.trim() : undefined;
}

// --- Producers ---

export function fromApiResponse(data: BedMetadataAll): BedAnalysis {
  const { stats, plots, files, annotation } = data;

  // Build server plot slots — prefer compressed distributions over image plots
  const serverPlots: PlotSlot[] = [];
  const distributions = (stats as Record<string, unknown> | undefined)?.distributions as CompressedDistributions | undefined;
  if (distributions?.distributions || distributions?.partitions) {
    serverPlots.push(...compressedDistributionSlots(distributions));
  } else if (plots) {
    const plotEntries: [string, string][] = [
      // The browser draws all other plots itself
      ['gccontent', 'GC content'],
      ['open_chromatin', 'Open chromatin'],
    ];
    for (const [key, title] of plotEntries) {
      const fm = plots[key as keyof typeof plots];
      const slot = fileModelToPlotSlot(fm, key, fm?.title ?? title);
      if (slot) serverPlots.push(slot);
    }
  }

  // Build genomic features if any percentage data exists
  const hasFeatures =
    stats?.exon_percentage != null ||
    stats?.intron_percentage != null ||
    stats?.intergenic_percentage != null;

  const genomicFeatures = hasFeatures
    ? {
        exon: stats?.exon_percentage ?? 0,
        intron: stats?.intron_percentage ?? 0,
        intergenic: stats?.intergenic_percentage ?? 0,
        promoterCore: stats?.promotercore_percentage ?? 0,
        promoterProx: stats?.promoterprox_percentage ?? 0,
        fiveUtr: stats?.fiveutr_percentage ?? 0,
        threeUtr: stats?.threeutr_percentage ?? 0,
      }
    : undefined;

  // Same names and order as gtars gives them
  const savedCounts: [string, number | null | undefined][] = [
    ['promoterCore', stats?.promotercore_frequency],
    ['promoterProx', stats?.promoterprox_frequency],
    ['threeUTR', stats?.threeutr_frequency],
    ['fiveUTR', stats?.fiveutr_frequency],
    ['exon', stats?.exon_frequency],
    ['intron', stats?.intron_frequency],
    ['intergenic', stats?.intergenic_frequency],
  ];
  const partitionCounts = savedCounts.some(([, count]) => count)
    ? savedCounts.map(([name, count]) => ({ name, count: count ?? 0 }))
    : undefined;

  // Build bedsets
  const bedsets = data.bedsets?.map((bs) => ({
    id: bs.id,
    name: bs.name ?? bs.id,
    description: bs.description ?? undefined,
  }));

  return {
    source: 'database',
    id: data.id,
    fileName: data.name || undefined,
    summary: {
      regions: stats?.number_of_regions ?? 0,
      meanRegionWidth: stats?.mean_region_width ?? 0,
      nucleotides: 0,
      gcContent: stats?.gc_content ?? undefined,
      medianTssDist: stats?.median_tss_dist ?? undefined,
      dataFormat: data.data_format ?? null,
      bedCompliance: data.bed_compliance ?? null,
    },
    metadata: annotation
      ? {
          species: nonEmpty((annotation as Record<string, unknown>).species_name as string) || nonEmpty(annotation.organism),
          speciesId: nonEmpty(annotation.species_id),
          cellLine: nonEmpty(annotation.cell_line),
          cellType: nonEmpty(annotation.cell_type),
          assay: nonEmpty(annotation.assay),
          antibody: nonEmpty(annotation.antibody),
          target: nonEmpty(annotation.target),
          tissue: nonEmpty(annotation.tissue),
          treatment: nonEmpty(annotation.treatment),
          librarySource: nonEmpty(annotation.library_source),
          description: nonEmpty(data.description),
          globalSampleId: annotation.global_sample_id?.filter(Boolean).join(', ') || undefined,
          globalExperimentId: annotation.global_experiment_id?.filter(Boolean).join(', ') || undefined,
          originalFileName: nonEmpty((annotation as Record<string, unknown>).original_file_name as string),
        }
      : data.description
        ? { description: nonEmpty(data.description) }
        : undefined,
    genomicFeatures,
    partitionCounts,
    bedFile: files?.bed_file
      ? { path: files.bed_file.path, size: files.bed_file.size ?? undefined }
      : undefined,
    chromosomeStats: [],
    plots: {},
    serverPlots: serverPlots.length > 0 ? serverPlots : undefined,
    bedsets: bedsets && bedsets.length > 0 ? bedsets : undefined,
    genomeAlias: data.genome_alias || undefined,
    genomeDigest: data.genome_digest || undefined,
    downloadUrls: {
      bed: fileModelToUrl(files?.bed_file),
      bigBed: fileModelToUrl(files?.bigbed_file),
    },
    submissionDate: data.submission_date,
    lastUpdateDate: data.last_update_date ?? undefined,
    isUniverse: data.is_universe ?? undefined,
    licenseId: data.license_id ?? undefined,
  };
}

/**
 * Build a BedAnalysis from a RegionSet in steps, yielding between each
 * so the browser can repaint and update a progress bar.
 *
 * @param options.genome - genome of the region set, if known. Its names must be
 *   the reference names. Region distribution bins then follow the chromosome sizes.
 * @param options.onProgress - called with 0–1 between steps
 * @param options.signal - stops the work between steps
 */
export async function fromRegionSet(
  rs: RegionSet,
  file: File,
  parseTime: number | null,
  options: {
    genome?: string;
    onProgress?: (p: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<BedAnalysis> {
  const { genome, onProgress, signal } = options;

  // Step 1: basic stats + classify (~instant)
  const classify = rs.classify;
  const summary = {
    regions: rs.numberOfRegions,
    meanRegionWidth: rs.meanRegionWidth,
    nucleotides: rs.nucleotidesLength,
    dataFormat: classify?.data_format ?? null,
    bedCompliance: classify?.bed_compliance ?? null,
  };
  onProgress?.(0.2);
  await yieldToMain(signal);

  // Step 2: chromosome statistics (~heavy)
  const chromosomeStats: ChromosomeRow[] = [];
  const calc = rs.chromosomeStatistics();
  if (calc) {
    for (const entry of Array.from(calc.entries())) {
      const [chrom, stats] = entry as [unknown, ChromosomeStatistics];
      chromosomeStats.push({
        chromosome: String(chrom),
        count: stats.number_of_regions,
        start: stats.start_nucleotide_position,
        end: stats.end_nucleotide_position,
        min: stats.minimum_region_length,
        max: stats.maximum_region_length,
        mean: stats.mean_region_length,
        median: stats.median_region_length,
      });
      try {
        (stats as unknown as { free?: () => void }).free?.();
      } catch {
        /* ignore */
      }
    }
    chromosomeStats.sort((a, b) =>
      a.chromosome.localeCompare(b.chromosome, undefined, { numeric: true, sensitivity: 'base' }),
    );
  }
  onProgress?.(0.7);
  await yieldToMain(signal);

  // Step 3: region distribution (~heavy)
  // The genome of an upload is not known yet at this point. The bins then follow
  // the largest position in the file.
  const regionDistribution =
    (rs.regionDistribution(REGION_DIST_BINS, chromSizesFor(genome)) as DistributionPoint[]) ?? [];
  onProgress?.(0.85);
  await yieldToMain(signal);

  // Step 4: genomicdist functions (local WASM only — types not in npm package yet)
  let genomicdist: GenomicDistResult | undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rsAny = rs as any;
  try {
    const widths: number[] = Array.from(rsAny.calcWidths());

    let neighborDistances: number[] | null = null;
    try {
      neighborDistances = rsAny.calcNeighborDistances() as number[];
    } catch {
      /* may fail for single-region chromosomes */
    }

    let nearestNeighbors: unknown[] | null = null;
    try {
      nearestNeighbors = rsAny.calcNearestNeighbors() as unknown[];
    } catch {
      /* may fail for single-region chromosomes */
    }

    const reduced = rsAny.reduce() as RegionSet;
    const reducedCount = reduced.numberOfRegions;
    try {
      (reduced as unknown as { free?: () => void }).free?.();
    } catch { /* ignore */ }

    const proms = rsAny.promoters(2000, 200) as RegionSet;
    const promotersCount = proms.numberOfRegions;
    try {
      (proms as unknown as { free?: () => void }).free?.();
    } catch { /* ignore */ }

    genomicdist = { widths, neighborDistances, nearestNeighbors, reducedCount, promotersCount };
  } catch {
    /* genomicdist not available — likely using npm build without these functions */
  }
  onProgress?.(1);

  return {
    source: 'local',
    fileName: file.name,
    fileSize: file.size,
    parseTime: parseTime ?? undefined,
    summary,
    chromosomeStats,
    plots: {
      regionDistribution: regionDistribution.length > 0 ? regionDistribution : undefined,
    },
    genomicdist,
  };
}

/** Let the browser repaint. Throws if the work was cancelled. */
async function yieldToMain(signal?: AbortSignal): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  signal?.throwIfAborted();
}

/**
 * Compute the results that need genes: TSS distances, partitions, and expected
 * against observed partitions.
 *
 * The region set must use the names of the reference genome. Returns null if
 * fewer than half of its regions are on a chromosome with genes. Then the genome
 * or the names are wrong, and nearly every region would count as intergenic.
 */
export async function computeRefGenomicdist(
  rs: RegionSet,
  genome: ReferenceGenome,
  signal?: AbortSignal,
): Promise<RefGenomicDistResult | null> {
  const { partitionList, tssIndex } = await loadGenes(genome);
  await yieldToMain(signal);

  const featureDistances = tssIndex.calcFeatureDistances(rs) as (number | undefined)[];
  const onKnownChromosome = featureDistances.filter((d) => d != null).length;
  if (onKnownChromosome < featureDistances.length / 2) return null;
  await yieldToMain(signal);

  const partitions = calcPartitions(rs, partitionList, false) as RefGenomicDistResult['partitions'];
  await yieldToMain(signal);

  const expectedPartitions = calcExpectedPartitions(
    rs, partitionList, chromSizesFor(genome), false,
  ) as ExpectedPartitionRow[];

  return { featureDistances, partitions, expectedPartitions };
}
