// The numbers in the browser's plots must equal the ones that the BEDbase
// statistics run (bedboss fill-stats) saves for the same file.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { calcPartitions, GenomicDistAnnotation, initSync, RegionSet } from '@databio/gtars';
import { CORE_PROMOTER_BP, PROXIMAL_PROMOTER_BP } from '../src/lib/partition-settings.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url));

// Output of `bedboss fill-stats run` (gtars 0.12.1) for BEDbase file
// 9f943e5ac8f1697709ec0fa96af6e9da. `gtars genomicdist` 0.11.1 gives the same.
const EXPECTED = {
  counts: {
    promoterCore: 83,
    promoterProx: 20,
    threeUTR: 16,
    fiveUTR: 47,
    exon: 18,
    intron: 256,
    intergenic: 311,
  },
  medianTssDistance: 38659.5,
};

function median(values) {
  const sorted = values.sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

test('partitions and TSS distance equal the statistics run, whatever the chromosomes are called', () => {
  initSync({ module: read('../node_modules/@databio/gtars/gtars_js_bg.wasm') });
  const genes = GenomicDistAnnotation.fromBin(gunzipSync(read('../public/ref/hg38.gda.bin.gz')));
  const partitionList = genes.partitionList(CORE_PROMOTER_BP, PROXIMAL_PROMOTER_BP, undefined);
  const tssIndex = genes.tssIndex();
  const names = JSON.parse(read('../public/ref/hg38.names.json'));

  const regions = read('regions.hg38.bed')
    .toString()
    .trim()
    .split('\n')
    .map((line) => line.split('\t'))
    .map(([chr, start, end]) => [chr, Number(start), Number(end), '']);

  // The same regions, with the names that Ensembl and NCBI use
  const renamed = (pattern) => {
    const other = Object.fromEntries(
      Object.entries(names).filter(([name]) => pattern.test(name)).map(([name, ours]) => [ours, name]),
    );
    return regions.map(([chr, ...rest]) => [other[chr] ?? chr, ...rest]);
  };
  const ensembl = renamed(/^(\d+|X|Y|MT)$/);
  const ncbi = renamed(/^NC_/);
  for (const other of [ensembl, ncbi]) assert(!other.some(([chr]) => /^chr(\d+|X|Y|M)$/.test(chr)));

  for (const entries of [regions, ensembl, ncbi]) {
    const regionSet = new RegionSet(entries.map(([chr, ...rest]) => [names[chr] ?? chr, ...rest]));
    const { partitions } = calcPartitions(regionSet, partitionList, false);
    assert.deepEqual(Object.fromEntries(partitions.map((p) => [p.name, p.count])), EXPECTED.counts);

    const distances = tssIndex.calcFeatureDistances(regionSet).filter((d) => d != null);
    assert.equal(median(distances.map(Math.abs)), EXPECTED.medianTssDistance);
  }
});
