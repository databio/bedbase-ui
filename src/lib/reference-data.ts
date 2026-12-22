/**
 * Reference data for the genomes that have a gene file: hg38, hg19 and mm10.
 * See public/ref/README.md for where the files come from.
 */

import { GenomicDistAnnotation, type PartitionList, type TssIndex } from '@databio/gtars';
import { inflate } from 'pako';
import type { components } from '../bedbase-types';
import type { BedEntry } from './bed-parser';
import { CORE_PROMOTER_BP, PROXIMAL_PROMOTER_BP } from './partition-settings';
import chromSizes from './chrom-sizes.json';
import genomeDigests from './genome-digests.json';

type ComparedGenome = components['schemas']['RefGenValidModel'];

export type ReferenceGenome = keyof typeof chromSizes;

const CHROM_SIZES: Record<ReferenceGenome, Record<string, number>> = chromSizes;
const GENOME_OF_DIGEST = genomeDigests as Record<string, ReferenceGenome>;

export function isReferenceGenome(genome: string | null | undefined): genome is ReferenceGenome {
  return !!genome && Object.hasOwn(CHROM_SIZES, genome);
}

/** Lengths of the main chromosomes, or undefined for a genome without a gene file. */
export function chromSizesFor(genome: string | null | undefined): Record<string, number> | undefined {
  return isReferenceGenome(genome) ? CHROM_SIZES[genome] : undefined;
}

/**
 * The best match for an uploaded file, from the server's genome comparison.
 * The digest decides which genome it is. Names mislead: the collection
 * "GRCh38-igenomes-build37-2-ncbi" holds the sequences of hg19.
 */
export function bestGenomeMatch(
  compared: ComparedGenome[],
): { genome: string | null; tier: number } | null {
  const sorted = [...compared].sort((a, b) => a.tier_ranking - b.tier_ranking || b.xs - a.xs);
  const top = sorted[0];
  if (!top) return null;
  const known = sorted.find(
    (g) =>
      g.tier_ranking === top.tier_ranking &&
      g.xs === top.xs &&
      Object.hasOwn(GENOME_OF_DIGEST, g.genome_digest ?? ''),
  );
  return {
    genome: known ? GENOME_OF_DIGEST[known.genome_digest!] : top.compared_genome,
    tier: top.tier_ranking,
  };
}

/** Result of a download, kept for the session. A failed download is not kept. */
function remember<T>(load: (genome: ReferenceGenome) => Promise<T>) {
  const cache = new Map<ReferenceGenome, Promise<T>>();
  return (genome: ReferenceGenome): Promise<T> => {
    let result = cache.get(genome);
    if (!result) {
      result = load(genome);
      cache.set(genome, result);
      result.catch(() => cache.delete(genome));
    }
    return result;
  };
}

async function fetchRef(file: string): Promise<Response> {
  const res = await fetch(`/ref/${file}`);
  if (!res.ok) throw new Error(`Failed to download ${file}: ${res.status}`);
  return res;
}

/** Other names of the sequences of a genome, e.g. 1 or NC_000001.11 for chr1. */
const loadSequenceNames = remember(
  async (genome) => (await fetchRef(`${genome}.names.json`)).json() as Promise<Record<string, string>>,
);

/** True if some of these sequence names need translating. */
export async function hasOtherNames(names: string[], genome: ReferenceGenome): Promise<boolean> {
  const table = await loadSequenceNames(genome);
  return names.some((name) => Object.hasOwn(table, name));
}

/**
 * Give the sequences the names of the reference genome, in place. The genome
 * must be the file's own: "1" is a different sequence in hg38 and hg19.
 */
export async function toReferenceNames(entries: BedEntry[], genome: ReferenceGenome): Promise<void> {
  const table = await loadSequenceNames(genome);
  for (const entry of entries) {
    if (Object.hasOwn(table, entry[0])) entry[0] = table[entry[0]];
  }
}

/** Partitions (promoter, exon, ...) and gene starts of a genome. */
export const loadGenes = remember(
  async (genome): Promise<{ partitionList: PartitionList; tssIndex: TssIndex }> => {
    const res = await fetchRef(`${genome}.gda.bin.gz`);
    let bytes = new Uint8Array(await res.arrayBuffer());
    // Some hosts send the file as it is. Others say "Content-Encoding: gzip", and
    // then the browser has already unzipped it.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      bytes = inflate(bytes) as Uint8Array<ArrayBuffer>;
    }
    const annotation = GenomicDistAnnotation.fromBin(bytes);
    try {
      return {
        // Without chromosome sizes, like the statistics run
        partitionList: annotation.partitionList(CORE_PROMOTER_BP, PROXIMAL_PROMOTER_BP, undefined),
        tssIndex: annotation.tssIndex(),
      };
    } finally {
      annotation.free();
    }
  },
);
