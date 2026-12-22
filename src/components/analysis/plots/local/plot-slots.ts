import type { BedAnalysis, RefGenomicDistResult } from '../../../../lib/bed-analysis';
import type { PlotSlot } from '../../../../lib/plot-specs';
import { chromosomeBarSlot } from './chromosome-bar';
import { regionDistributionSlot } from './region-distribution';
import {
  expectedPartitionsSlot,
  neighborDistanceSlot,
  partitionsSlot,
  tssDistanceSlot,
  widthsHistogramSlot,
} from './genomicdist-plots';

const present = (slots: (PlotSlot | null | undefined)[]) => slots.filter((s): s is PlotSlot => !!s);

/** Plots that need only the regions themselves. */
export function regionPlotSlots({ plots, chromosomeStats, genomicdist }: BedAnalysis): PlotSlot[] {
  return present([
    plots.regionDistribution && regionDistributionSlot(plots.regionDistribution),
    chromosomeBarSlot(chromosomeStats),
    genomicdist && widthsHistogramSlot(genomicdist.widths),
    genomicdist?.neighborDistances && neighborDistanceSlot(genomicdist.neighborDistances),
  ]);
}

/** Plots that need the genes of the reference genome. */
export function genePlotSlots(result: RefGenomicDistResult): PlotSlot[] {
  return present([
    tssDistanceSlot(result.featureDistances),
    partitionsSlot(result.partitions.partitions),
    expectedPartitionsSlot(result.expectedPartitions),
  ]);
}
