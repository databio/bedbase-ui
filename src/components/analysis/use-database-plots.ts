import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RegionSet } from '@databio/gtars';
import { computeRefGenomicdist, fromRegionSet, type BedAnalysis } from '../../lib/bed-analysis';
import { parseBedInWorker } from '../../lib/bed-parser';
import { BED_FILE_HOST } from '../../lib/const';
import type { PlotSlot } from '../../lib/plot-specs';
import { isReferenceGenome, toReferenceNames } from '../../lib/reference-data';
import { useVisitorActed } from '../../lib/visitor';
import { partitionsSlot } from './plots/local/genomicdist-plots';
import { genePlotSlots, regionPlotSlots } from './plots/local/plot-slots';

// Larger files are downloaded only when the visitor asks for it
const MAX_REGIONS = 100_000;
const MAX_BYTES = 5 * 1024 * 1024;

function isSmall({ bedFile, summary }: BedAnalysis): boolean {
  // regions is 0 when the count is missing. Then the size decides.
  return bedFile?.size != null && bedFile.size <= MAX_BYTES && summary.regions <= MAX_REGIONS;
}

/** Download a BED file of the database and draw its plots. */
async function drawPlots(path: string, genome: string | undefined, signal: AbortSignal): Promise<PlotSlot[]> {
  const res = await fetch(BED_FILE_HOST + path, { signal });
  if (!res.ok) throw new Error(`Failed to download ${path}: ${res.status}`);
  const file = new File([await res.blob()], path);

  const entries = await parseBedInWorker(file, { signal });
  if (isReferenceGenome(genome)) await toReferenceNames(entries, genome);
  signal.throwIfAborted();

  const regionSet = new RegionSet(entries);
  try {
    const plots = regionPlotSlots(await fromRegionSet(regionSet, file, null, { genome, signal }));
    if (isReferenceGenome(genome)) {
      const result = await computeRefGenomicdist(regionSet, genome, signal);
      if (result) plots.push(...genePlotSlots(result));
    }
    return plots;
  } finally {
    regionSet.free();
  }
}

/**
 * Plots for a file of the database, drawn in the browser.
 *
 * A small file is downloaded by itself, once its plots are near the screen and the
 * visitor has done something on the site. For any other file, call `draw`.
 */
export function useDatabasePlots(analysis: BedAnalysis, nearScreen: boolean) {
  const { id, bedFile, genomeAlias, partitionCounts, serverPlots } = analysis;
  const [asked, setAsked] = useState(false);
  const visitorActed = useVisitorActed();

  const query = useQuery({
    queryKey: ['bed-plots', id],
    queryFn: ({ signal }) => drawPlots(bedFile!.path, genomeAlias, signal),
    enabled: !!bedFile && (asked || (isSmall(analysis) && nearScreen && visitorActed)),
    staleTime: Infinity,
    retry: false,
  });

  const plots = useMemo(() => {
    // The saved partition counts need no download, and agree with the numbers on the page
    const saved = partitionCounts && partitionsSlot(partitionCounts);
    const drawn = (query.data ?? []).map((p) => (p.id === saved?.id ? saved : p));
    if (saved && !drawn.includes(saved)) drawn.push(saved);
    const ids = new Set(drawn.map((p) => p.id));
    return [...drawn, ...(serverPlots ?? []).filter((p) => !ids.has(p.id))];
  }, [query.data, partitionCounts, serverPlots]);

  let status: 'waiting' | 'drawing' | 'failed' | 'done' = 'waiting';
  if (query.isFetching) status = 'drawing';
  else if (query.isError) status = 'failed';
  else if (query.isSuccess || !bedFile) status = 'done';

  const draw = () => {
    if (query.isError) query.refetch();
    else setAsked(true);
  };

  return { plots, status, draw };
}
