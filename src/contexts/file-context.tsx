import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { RegionSet } from '@databio/gtars';
import { parseBedInWorker } from '../lib/bed-parser';
import { fromRegionSet, type BedAnalysis } from '../lib/bed-analysis';
import { bestGenomeMatch, hasOtherNames, isReferenceGenome, toReferenceNames } from '../lib/reference-data';
import { useAnalyzeGenome } from '../queries/use-analyze-genome';
import { useApi } from './api-context';

type FileContextValue = {
  bedFile: File | null;
  setBedFile: (file: File | null) => void;
  regionSet: RegionSet | null;
  /**
   * The same regions with the sequence names of the reference genome (chr1 instead
   * of 1). Null until the genome is known, and for genomes without a gene file.
   */
  refRegionSet: RegionSet | null;
  parsing: boolean;
  parseProgress: number;
  parseError: string | null;
  parseTime: number | null;
  analysis: BedAnalysis | null;
  analyzing: boolean;
  analysisProgress: number;
  umapCoordinates: number[] | null;
  setUmapCoordinates: (coords: number[] | null) => void;
  /** True when any tab holds a file-switch lock (UMAP projecting, search fetching, etc.) */
  fileLocked: boolean;
  lockFileSwitch: (key: string) => void;
  unlockFileSwitch: (key: string) => void;
  genome: string | null;
  genomeTier: number | null;
};

const FileContext = createContext<FileContextValue | null>(null);

export function FileProvider({ children }: { children: ReactNode }) {
  const [bedFile, setBedFileRaw] = useState<File | null>(null);
  const [regionSet, setRegionSet] = useState<RegionSet | null>(null);
  const [refRegionSet, setRefRegionSet] = useState<RegionSet | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseTime, setParseTime] = useState<number | null>(null);
  const [analysis, setAnalysis] = useState<BedAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [umapCoordinates, setUmapCoordinates] = useState<number[] | null>(null);
  const fileLockRef = useRef(new Set<string>());
  const [fileLocked, setFileLocked] = useState(false);
  const lockFileSwitch = useCallback((key: string) => {
    fileLockRef.current.add(key);
    setFileLocked(true);
  }, []);
  const unlockFileSwitch = useCallback((key: string) => {
    fileLockRef.current.delete(key);
    setFileLocked(fileLockRef.current.size > 0);
  }, []);
  const rsRef = useRef<RegionSet | null>(null);
  const bedFileRef = useRef<File | null>(null);

  // Clear stale UMAP coordinates when switching to a different file so
  // the projection + auto-center cycle re-runs for the new file.
  const setBedFile = useCallback((file: File | null) => {
    if (file !== bedFileRef.current) {
      setUmapCoordinates(null);
    }
    bedFileRef.current = file;
    setBedFileRaw(file);
  }, []);

  // --- Genome detection (runs after analysis completes) ---
  const bedFileData = useMemo(() => {
    if (!analysis || analysis.chromosomeStats.length === 0) return undefined;
    const d: Record<string, number> = {};
    for (const row of analysis.chromosomeStats) d[row.chromosome] = row.end;
    return d;
  }, [analysis]);

  const { data: genomeStats } = useAnalyzeGenome(bedFileData);

  const { genome, genomeTier } = useMemo<{ genome: string | null; genomeTier: number | null }>(() => {
    const match = bestGenomeMatch(genomeStats?.compared_genome ?? []);
    return { genome: match?.genome ?? null, genomeTier: match?.tier ?? null };
  }, [genomeStats]);

  // --- Auto-fetch UMAP coordinates for hg38 files ---
  const { api } = useApi();

  useEffect(() => {
    if (!bedFile || !genome || umapCoordinates) return;
    if (genome !== 'hg38') return;
    let cancelled = false;

    const fetchUmap = async () => {
      try {
        const formData = new FormData();
        formData.append('file', bedFile);
        const { data } = await api.post<number[]>('/bed/umap', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        if (!cancelled && data && data.length >= 2) {
          setUmapCoordinates(data);
        }
      } catch {
        /* UMAP coords are optional — silently fail */
      }
    };

    fetchUmap();
    return () => { cancelled = true; };
  }, [bedFile, genome, api]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!bedFile) {
      // Clean up previous RegionSet
      if (rsRef.current) {
        try {
          (rsRef.current as unknown as { free?: () => void }).free?.();
        } catch {
          /* ignore */
        }
        rsRef.current = null;
      }
      setRegionSet(null);
      setParseError(null);
      setParseTime(null);
      setParseProgress(0);
      setAnalysis(null);
      setAnalyzing(false);
      setAnalysisProgress(0);
      setUmapCoordinates(null);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;

    setParsing(true);
    setAnalysis(null);
    setParseError(null);
    setParseTime(null);
    setParseProgress(0);

    const run = async () => {
      const start = performance.now();
      let rs: RegionSet;
      try {
        rs = new RegionSet(await parseBedInWorker(bedFile, { onProgress: setParseProgress, signal }));
      } catch (err) {
        if (signal.aborted) return;
        setParseError(err instanceof Error ? err.message : 'Failed to parse BED file');
        setRegionSet(null);
        setParsing(false);
        return;
      }
      const elapsed = performance.now() - start;

      rsRef.current?.free();
      rsRef.current = rs;
      setRegionSet(rs);
      setParseTime(elapsed);
      setParsing(false);

      // Run stepped analysis
      setAnalyzing(true);
      setAnalysisProgress(0);
      try {
        setAnalysis(await fromRegionSet(rs, bedFile, elapsed, { onProgress: setAnalysisProgress, signal }));
      } catch {
        // Analysis failed — regionSet is still available
      }
      if (!signal.aborted) setAnalyzing(false);
    };
    run();

    return () => controller.abort();
  }, [bedFile]);

  // --- Region set for everything that needs genes (runs after genome detection) ---
  useEffect(() => {
    if (!bedFile || !regionSet || !analysis || !isReferenceGenome(genome)) return;
    const controller = new AbortController();
    const { signal } = controller;
    let renamed: RegionSet | null = null;

    const run = async () => {
      const names = analysis.chromosomeStats.map((row) => row.chromosome);
      if (await hasOtherNames(names, genome)) {
        // A RegionSet cannot be renamed, so read the file again
        const entries = await parseBedInWorker(bedFile, { signal });
        await toReferenceNames(entries, genome);
        signal.throwIfAborted();
        renamed = new RegionSet(entries);
      }
      if (!signal.aborted) setRefRegionSet(renamed ?? regionSet);
    };
    run().catch(() => {
      // The plots that need genes do not appear
    });

    return () => {
      controller.abort();
      setRefRegionSet(null);
      renamed?.free();
    };
  }, [bedFile, regionSet, analysis, genome]);

  return (
    <FileContext.Provider
      value={{ bedFile, setBedFile, regionSet, refRegionSet, parsing, parseProgress, parseError, parseTime, analysis, analyzing, analysisProgress, umapCoordinates, setUmapCoordinates, fileLocked, lockFileSwitch, unlockFileSwitch, genome, genomeTier }}
    >
      {children}
    </FileContext.Provider>
  );
}

export function useFile() {
  const ctx = useContext(FileContext);
  if (!ctx) throw new Error('useFile must be used within a FileProvider');
  return ctx;
}
