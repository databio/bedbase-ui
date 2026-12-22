import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Loader2, AlertCircle, Search, Copy, Check, Dna, ScatterChart } from 'lucide-react';
import { Breadcrumb } from '../shared/breadcrumb';
import { useFile } from '../../contexts/file-context';
import { useTab } from '../../contexts/tab-context';
import { fromApiResponse, type BedAnalysis } from '../../lib/bed-analysis';
import { regionPlotSlots } from './plots/local/plot-slots';
import { useBedMetadata } from '../../queries/use-bed-metadata';
import { useGenomeStats } from '../../queries/use-genome-stats';
import { useAnalyzeGenome } from '../../queries/use-analyze-genome';
import { AnalysisEmpty } from './analysis-empty';
import { ChromosomeStats } from './chromosome-stats';
import { PlotGallery } from './plot-gallery';
import { SimilarFiles } from './similar-files';
import { BedsetMemberships } from './bedset-memberships';
import { useRefGenomicDistPlots } from './genomicdist-debug';
import { useDatabasePlots } from './use-database-plots';
import { ActionBar } from './action-bar';
import { GenomeCompatModal } from './genome-compat-modal';
import { KvTable, type KvRow } from '../shared/kv-table';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

// --- Shared stats grid (used by both headers) ---

function StatsGrid({ analysis }: { analysis: BedAnalysis }) {
  const { summary } = analysis;

  const items: { label: string; value: string }[] = [
    { label: 'Regions', value: summary.regions.toLocaleString() },
    { label: 'Mean width', value: `${Math.round(summary.meanRegionWidth).toLocaleString()} bp` },
  ];
  if (summary.nucleotides > 0) {
    items.push({ label: 'Nucleotides', value: summary.nucleotides.toLocaleString() });
  }
  if (summary.gcContent != null) {
    items.push({ label: 'GC content', value: `${(summary.gcContent * 100).toFixed(1)}%` });
  }
  if (summary.medianTssDist != null) {
    items.push({ label: 'Median TSS dist', value: `${Math.round(summary.medianTssDist).toLocaleString()} bp` });
  }
  if (summary.dataFormat) items.push({ label: 'Format', value: summary.dataFormat });
  if (summary.bedCompliance) items.push({ label: 'Compliance', value: summary.bedCompliance });

  return (
    <div className="grid grid-cols-1 @xl:grid-cols-3 @4xl:grid-cols-5 gap-2">
      {items.map((item) => (
        <div key={item.label} className="bg-base-200/50 rounded-lg px-3 py-2">
          <p className="text-xs text-base-content/40">{item.label}</p>
          <p className="text-sm font-medium text-base-content">{item.value}</p>
        </div>
      ))}
    </div>
  );
}

// --- Upload header ---

const localLinkClass = 'inline-flex items-center gap-1.5 text-xs font-medium text-base-content/60 hover:text-base-content/80 bg-base-200 hover:bg-base-300 px-2.5 py-1.5 rounded-md transition-colors cursor-pointer';

function LocalHeader({ analysis }: { analysis: BedAnalysis }) {
  const { openTab } = useTab();
  const [showGenomeModal, setShowGenomeModal] = useState(false);

  const bedFileData = useMemo(() => {
    if (analysis.chromosomeStats.length === 0) return undefined;
    const data: Record<string, number> = {};
    for (const row of analysis.chromosomeStats) {
      data[row.chromosome] = row.end;
    }
    return data;
  }, [analysis.chromosomeStats]);

  const { data: genomeStats, isLoading: genomeLoading } = useAnalyzeGenome(bedFileData);

  return (
    <div className="space-y-5">
      <div className="flex flex-col @5xl:flex-row @5xl:items-start @5xl:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-base-content">{analysis.fileName}</p>
          <p className="text-xs text-base-content/40 mt-0.5">
            {analysis.fileSize != null && formatBytes(analysis.fileSize)}
            {analysis.parseTime != null && ` · parsed in ${analysis.parseTime.toFixed(0)} ms`}
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-1">
          <button
            onClick={() => openTab('umap', '')}
            className={localLinkClass}
          >
            <ScatterChart size={13} />
            View on UMAP
          </button>
        </div>
      </div>

      <StatsGrid analysis={analysis} />

      <div>
        {genomeStats ? (
          <GenomeSection
            genomeStats={genomeStats}
            showModal={showGenomeModal}
            onShowModal={setShowGenomeModal}
          />
        ) : genomeLoading ? (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-base-content/50 uppercase tracking-wide">
              Reference Genome
            </h3>
            <div className="flex items-center gap-1.5 text-xs text-base-content/50 px-4 py-3">
              <Loader2 size={13} className="animate-spin" />
              Analyzing...
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function externalIdUrl(id: string, kind: 'sample' | 'experiment'): string | undefined {
  if (id.includes('geo:')) {
    return `https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=${id.replace('geo:', '')}`;
  }
  if (id.includes('encode:')) {
    const accession = id.replace('encode:', '');
    return kind === 'sample'
      ? `https://www.encodeproject.org/files/${accession}`
      : `https://www.encodeproject.org/experiments/${accession}`;
  }
  return undefined;
}

// --- Inline copy ID ---

function CopyableId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    await navigator.clipboard.writeText(id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1 text-xs font-mono text-base-content/30 hover:text-base-content/50 transition-colors cursor-pointer"
      title="Copy ID"
    >
      <span className="truncate">{id}</span>
      {copied ? <Check size={12} className="text-success shrink-0" /> : <Copy size={12} className="shrink-0" />}
    </button>
  );
}

// --- Reference genome section card ---

function GenomeSection({
  genomeAlias,
  genomeStats,
  showModal,
  onShowModal,
}: {
  genomeAlias?: string;
  genomeStats?: import('../../bedbase-types').components['schemas']['RefGenValidReturnModel'];
  showModal: boolean;
  onShowModal: (v: boolean) => void;
}) {
  const sorted = genomeStats?.compared_genome
    ? [...genomeStats.compared_genome].sort(
        (a, b) =>
          a.tier_ranking - b.tier_ranking ||
          b.xs - a.xs ||
          (b.oobr ?? 0) - (a.oobr ?? 0) ||
          (b.sequence_fit ?? 0) - (a.sequence_fit ?? 0),
      )
    : [];
  const topMatch = sorted[0];

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-base-content/50 uppercase tracking-wide">
        Reference Genome
      </h3>
      <button
        onClick={sorted.length > 0 ? () => onShowModal(true) : undefined}
        className={`border rounded-lg px-4 py-3 w-full text-left flex flex-wrap @lg:flex-nowrap items-center gap-x-6 gap-y-1 transition-colors ${
          topMatch
            ? topMatch.tier_ranking === 1
              ? 'bg-success/10 border-success/30 hover:bg-success/15'
              : topMatch.tier_ranking === 2
                ? 'bg-warning/10 border-warning/30 hover:bg-warning/15'
                : topMatch.tier_ranking === 3
                  ? 'bg-warning/20 border-warning/40 hover:bg-warning/25'
                  : 'bg-error/10 border-error/30 hover:bg-error/15'
            : 'bg-base-100 border-base-300'
        } ${sorted.length > 0 ? 'cursor-pointer' : ''}`}
      >
        <div className="flex items-center gap-2 shrink-0">
          <Dna size={16} className="text-primary" />
          <span className="text-sm font-semibold text-base-content">
            {genomeAlias || (topMatch ? <><span className="font-normal">Best match:</span> {topMatch.compared_genome}</> : 'Unknown')}
          </span>
        </div>
        {topMatch && (
          <>
            {genomeAlias && (
              <div className="hidden @lg:block text-xs text-base-content/50">
                Best match: <span className="font-medium text-base-content">{topMatch.compared_genome}</span>
              </div>
            )}
            <div className={`text-xs font-medium ${topMatch.tier_ranking === 1 ? 'text-success' : topMatch.tier_ranking === 2 ? 'text-warning' : 'text-error'}`}>
              Tier {topMatch.tier_ranking}
            </div>
            <div className="hidden @lg:flex items-center gap-4">
              {topMatch.xs != null && (
                <div className="text-xs text-base-content/50">
                  XS {(topMatch.xs * 100).toFixed(1)}%
                </div>
              )}
              {topMatch.oobr != null && (
                <div className="text-xs text-base-content/50">
                  OOBR {(topMatch.oobr * 100).toFixed(1)}%
                </div>
              )}
              {topMatch.sequence_fit != null && (
                <div className="text-xs text-base-content/50">
                  SF {(topMatch.sequence_fit * 100).toFixed(1)}%
                </div>
              )}
            </div>
          </>
        )}
        {sorted.length > 1 && (
          <span className="text-xs text-primary font-medium ml-auto shrink-0">
            +{sorted.length - 1} more
          </span>
        )}
      </button>
      {genomeStats && (
        <GenomeCompatModal
          open={showModal}
          onClose={() => onShowModal(false)}
          genomeStats={genomeStats}
        />
      )}
    </div>
  );
}

// --- Database header ---

function DatabaseHeader({ analysis }: { analysis: BedAnalysis }) {
  const { summary, metadata } = analysis;
  const [showGenomeModal, setShowGenomeModal] = useState(false);
  const { data: genomeStats } = useGenomeStats(analysis.id);

  // Stats table rows
  const statsRows: KvRow[] = [
    { label: 'Regions', value: summary.regions.toLocaleString() },
    { label: 'Mean width', value: `${Math.round(summary.meanRegionWidth).toLocaleString()} bp` },
  ];
  if (summary.nucleotides > 0) {
    statsRows.push({ label: 'Nucleotides', value: summary.nucleotides.toLocaleString() });
  }
  if (summary.gcContent != null) {
    statsRows.push({ label: 'GC content', value: `${(summary.gcContent * 100).toFixed(1)}%` });
  }
  if (summary.medianTssDist != null) {
    statsRows.push({ label: 'Median TSS dist', value: `${Math.round(summary.medianTssDist).toLocaleString()} bp` });
  }
  if (summary.dataFormat) statsRows.push({ label: 'Format', value: summary.dataFormat });
  if (summary.bedCompliance) statsRows.push({ label: 'Compliance', value: summary.bedCompliance });
  if (analysis.licenseId) statsRows.push({ label: 'License', value: analysis.licenseId });

  // Annotation table rows
  const annoRows: KvRow[] = [];
  if (metadata?.species) annoRows.push({ label: 'Species name', value: metadata.species });
  if (metadata?.speciesId) annoRows.push({ label: 'Species ID', value: metadata.speciesId });
  if (metadata?.cellLine) annoRows.push({ label: 'Cell line', value: metadata.cellLine });
  if (metadata?.cellType) annoRows.push({ label: 'Cell type', value: metadata.cellType });
  if (metadata?.tissue) annoRows.push({ label: 'Tissue', value: metadata.tissue });
  if (metadata?.assay) annoRows.push({ label: 'Assay', value: metadata.assay });
  if (metadata?.antibody) annoRows.push({ label: 'Antibody', value: metadata.antibody });
  if (metadata?.target) annoRows.push({ label: 'Target', value: metadata.target });
  if (metadata?.treatment) annoRows.push({ label: 'Treatment', value: metadata.treatment });
  if (metadata?.librarySource) annoRows.push({ label: 'Library source', value: metadata.librarySource });
  if (metadata?.globalSampleId) annoRows.push({ label: 'Global sample ID', value: metadata.globalSampleId, href: externalIdUrl(metadata.globalSampleId, 'sample') });
  if (metadata?.globalExperimentId) annoRows.push({ label: 'Global experiment ID', value: metadata.globalExperimentId, href: externalIdUrl(metadata.globalExperimentId, 'experiment') });
  if (metadata?.originalFileName) annoRows.push({ label: 'Original file name', value: metadata.originalFileName });

  return (
    <div className="space-y-5">
      <div className="flex flex-col @5xl:flex-row @5xl:items-start @5xl:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <p className="text-lg font-semibold text-base-content">
              {analysis.fileName || 'BED file'}
            </p>
            {analysis.id && <CopyableId id={analysis.id} />}
          </div>
          <p className="text-sm text-base-content/50 mt-1 leading-relaxed">
            {metadata?.description || <span className="text-base-content/30 italic">No description available</span>}
          </p>
        </div>
        <div className="shrink-0 flex flex-col @5xl:items-end gap-1.5">
          <ActionBar analysis={analysis} />
          {(analysis.submissionDate || analysis.lastUpdateDate) && (
            <p className="text-[11px] text-base-content/30">
              {analysis.submissionDate && `Created: ${new Date(analysis.submissionDate).toLocaleDateString()}`}
              {analysis.submissionDate && analysis.lastUpdateDate && ' · '}
              {analysis.lastUpdateDate && `Updated: ${new Date(analysis.lastUpdateDate).toLocaleDateString()}`}
            </p>
          )}
        </div>
      </div>

      {/* Reference genome section card */}
      {(analysis.genomeAlias || genomeStats) && (
        <GenomeSection
          genomeAlias={analysis.genomeAlias}
          genomeStats={genomeStats ?? undefined}
          showModal={showGenomeModal}
          onShowModal={setShowGenomeModal}
        />
      )}

      <div className="grid grid-cols-1 @xl:grid-cols-2 gap-3">
        {annoRows.length > 0 && <KvTable title="Annotation" rows={annoRows} />}
        <KvTable title="Statistics" rows={statsRows} />
      </div>
    </div>
  );
}

// --- Header router ---

function AnalysisHeader({ analysis }: { analysis: BedAnalysis }) {
  if (analysis.source === 'local') return <LocalHeader analysis={analysis} />;
  return <DatabaseHeader analysis={analysis} />;
}

// --- Plots ---

function PlotsHeading() {
  return (
    <h3 className="text-sm font-semibold text-base-content/50 uppercase tracking-wide">
      Plots
    </h3>
  );
}

function PlotsBusy({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs text-base-content/40 flex items-center gap-1.5 px-1">
      <Loader2 size={12} className="animate-spin" />
      {children}
    </p>
  );
}

function LocalPlots({ analysis }: { analysis: BedAnalysis }) {
  const { refRegionSet, genome } = useFile();
  const { plots: refPlots, loading } = useRefGenomicDistPlots(refRegionSet, genome);
  const plots = useMemo(() => [...regionPlotSlots(analysis), ...refPlots], [analysis, refPlots]);

  if (plots.length === 0 && !loading) return null;
  return (
    <div className="space-y-2">
      <PlotsHeading />
      <PlotGallery plots={plots} />
      {loading && <PlotsBusy>Loading reference plots...</PlotsBusy>}
    </div>
  );
}

/** True once the element has been on the screen, or within 400 px of it. */
function useNearScreen(ref: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current || near) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setNear(true),
      { rootMargin: '400px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, near]);
  return near;
}

function DatabasePlots({ analysis }: { analysis: BedAnalysis }) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const nearScreen = useNearScreen(sectionRef);
  const { plots, status, draw } = useDatabasePlots(analysis, nearScreen);
  const size = analysis.bedFile?.size;

  if (plots.length === 0 && status === 'done') return null;
  return (
    <div ref={sectionRef} className="space-y-2">
      <PlotsHeading />
      <PlotGallery plots={plots} />
      {status === 'drawing' && <PlotsBusy>Drawing plots...</PlotsBusy>}
      {status === 'failed' && (
        <p className="text-sm text-error">The plots could not be drawn. A download may have failed.</p>
      )}
      {(status === 'waiting' || status === 'failed') && (
        <button onClick={draw} className="btn btn-sm btn-outline">
          {status === 'failed' ? 'Try again' : 'Draw plots'}
          {size != null && ` (downloads ${formatBytes(size)})`}
        </button>
      )}
    </div>
  );
}

// --- Upload analysis view ---

function LocalAnalysis() {
  const { bedFile, parsing, parseError, parseProgress, analysis, analyzing, analysisProgress, lockFileSwitch, unlockFileSwitch } = useFile();

  // Lock file switching while parsing or analyzing the uploaded file
  const busy = parsing || analyzing;
  useEffect(() => {
    if (busy) lockFileSwitch('analysis');
    else unlockFileSwitch('analysis');
  }, [busy, lockFileSwitch, unlockFileSwitch]);
  useEffect(() => () => unlockFileSwitch('analysis'), [unlockFileSwitch]);

  if (!bedFile) return <AnalysisEmpty />;

  if (parsing || analyzing || (!analysis && !parseError)) {
    const progress = parsing ? parseProgress * 0.5 : 0.5 + analysisProgress * 0.5;
    return (
      <div className="flex flex-col items-center justify-center h-full py-16 gap-4 px-4">
        <div className="w-full max-w-xs space-y-2">
          <div className="flex items-center justify-between text-xs text-base-content/50">
            <span>{parsing ? 'Parsing BED file...' : 'Analyzing regions...'}</span>
            <span>{Math.round(progress * 100)}%</span>
          </div>
          <div className="w-full h-1.5 bg-base-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-[width] duration-150 ease-out"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (parseError) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-16 gap-2">
        <p className="text-sm font-medium text-error">Failed to parse file</p>
        <p className="text-xs text-base-content/50 max-w-md text-center">{parseError}</p>
      </div>
    );
  }

  if (!analysis) return <AnalysisEmpty />;

  return <AnalysisPanels analysis={analysis} />;
}

// --- Database analysis view ---

function DatabaseAnalysis({ bedId }: { bedId: string }) {
  const { openTab } = useTab();
  const { data, isLoading, error, refetch } = useBedMetadata(bedId);

  const analysis = useMemo<BedAnalysis | null>(() => {
    if (!data) return null;
    return fromApiResponse(data);
  }, [data]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-16 gap-3">
        <Loader2 size={28} className="text-primary animate-spin" />
        <p className="text-sm text-base-content/50">Loading BED file metadata...</p>
      </div>
    );
  }

  if (error) {
    const is404 = (error as { response?: { status?: number } })?.response?.status === 404;
    return (
      <div className="flex flex-col items-center justify-center h-full py-16 gap-3">
        <AlertCircle size={28} className={is404 ? 'text-base-content/30' : 'text-error'} />
        <p className="text-sm font-medium text-base-content">
          {is404 ? 'BED file not found' : 'Failed to load metadata'}
        </p>
        <p className="text-xs text-base-content/50 max-w-md text-center">
          {is404
            ? `No BED file with ID "${bedId}" exists in the database.`
            : String((error as Error).message || 'An unexpected error occurred.')}
        </p>
        <div className="flex gap-2 mt-1">
          {!is404 && (
            <button onClick={() => refetch()} className="btn btn-sm btn-outline">
              Retry
            </button>
          )}
          <button onClick={() => openTab('search')} className="btn btn-sm btn-ghost gap-1.5">
            <Search size={14} />
            Back to search
          </button>
        </div>
      </div>
    );
  }

  if (!analysis) return <AnalysisEmpty />;

  return <AnalysisPanels key={bedId} analysis={analysis} />;
}

// --- Shared panel layout ---

function AnalysisPanels({ analysis }: { analysis: BedAnalysis }) {
  const { openTab } = useTab();
  const isLocal = analysis.source === 'local';
  const isDatabase = analysis.source === 'database';

  const pageTitle = analysis.fileName
    ? `${analysis.fileName} — BEDbase`
    : 'Analysis — BEDbase';
  const pageDescription = analysis.metadata?.description
    || `BED file with ${analysis.summary.regions.toLocaleString()} regions, mean width ${Math.round(analysis.summary.meanRegionWidth).toLocaleString()} bp${analysis.genomeAlias ? ` (${analysis.genomeAlias})` : ''}`;

  return (
    <div className="flex flex-col h-full overflow-auto p-4 @md:p-6">
      <title>{pageTitle}</title>
      <meta name="description" content={pageDescription} />
      <Breadcrumb crumbs={[
        { label: 'Analysis', onClick: () => openTab('analysis') },
        { label: analysis.fileName || (isLocal ? 'Uploaded file' : analysis.id || 'BED') },
      ]} />
      <div className="space-y-6">
      <AnalysisHeader analysis={analysis} />

      {isLocal ? <LocalPlots analysis={analysis} /> : <DatabasePlots analysis={analysis} />}

      {analysis.chromosomeStats.length > 0 && (
        <ChromosomeStats rows={analysis.chromosomeStats} fileName={analysis.fileName ?? 'regions'} />
      )}

      {isDatabase && analysis.id && <SimilarFiles bedId={analysis.id} />}


      {analysis.bedsets && analysis.bedsets.length > 0 && (
        <BedsetMemberships bedsets={analysis.bedsets} />
      )}
      </div>
    </div>
  );
}

// --- Main entry point ---

export function AnalysisView({ param }: { param?: string }) {
  if (param === 'file') return <LocalAnalysis />;
  if (param?.startsWith('bed/')) return <DatabaseAnalysis bedId={param.slice(4)} />;
  return <AnalysisEmpty />;
}
