import { useState, useEffect, useMemo } from 'react';
import type { RegionSet } from '@databio/gtars';
import { computeRefGenomicdist } from '../../lib/bed-analysis';
import type { PlotSlot } from '../../lib/plot-specs';
import { isReferenceGenome } from '../../lib/reference-data';
import { genePlotSlots } from './plots/local/plot-slots';

/**
 * Hook that computes the plots that need the genes of the reference genome.
 *
 * @param regionSet - regions with the sequence names of the reference genome
 * @param genome - the genome of these regions
 */
export function useRefGenomicDistPlots(
  regionSet: RegionSet | null,
  genome: string | null,
): { plots: PlotSlot[]; loading: boolean } {
  // Kept together with its region set, so that plots never show for another file
  const [done, setDone] = useState<{ regionSet: RegionSet; plots: PlotSlot[] } | null>(null);

  useEffect(() => {
    if (!regionSet || !isReferenceGenome(genome)) return;
    const controller = new AbortController();
    const { signal } = controller;

    computeRefGenomicdist(regionSet, genome, signal)
      .then((result) => (result ? genePlotSlots(result) : []))
      // Plots that cannot be computed do not appear
      .catch(() => [])
      .then((plots) => {
        if (!signal.aborted) setDone({ regionSet, plots });
      });

    return () => controller.abort();
  }, [regionSet, genome]);

  const current = done?.regionSet === regionSet ? done : null;
  return useMemo(
    () => ({
      plots: current?.plots ?? [],
      loading: !!regionSet && isReferenceGenome(genome) && !current,
    }),
    [current, regionSet, genome],
  );
}
