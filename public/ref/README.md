# Reference files

The browser downloads these to draw plots for hg38, hg19 and mm10.

## `<genome>.gda.bin.gz`: genes

GENCODE gene annotation, packed by gtars and then gzipped. `GenomicDistAnnotation.fromBin` in `@databio/gtars` reads the unzipped file. The BEDbase statistics run (`bedboss fill-stats`) uses the same GTF files, so plots and saved numbers agree. If one side gets a new GTF, change the other too.

| Genome | GENCODE file | GTF md5 | md5 of the unzipped packed file |
|---|---|---|---|
| hg38 | release 47, `gencode.v47.basic.annotation.gtf.gz` | `823c2d44a2268d2c79a11986ffa29028` | `2877e0edaa02f98364f6a95c19424041` |
| hg19 | release 47 moved to GRCh37, `gencode.v47lift37.basic.annotation.gtf.gz` | `a9a0aff95e2efe3af6c27b7c55a9acc3` | `2bc97e3cb0a13c2f8f4f9db465b5b5e5` |
| mm10 | release M25, `gencode.vM25.basic.annotation.gtf.gz` | `c932fc112d751039afb435777ce4a947` | `766e100770d646e2f10fe6b4cebd7f8c` |

Made with the gtars program, version 0.11.1:

```bash
gtars prep --gtf <gtf> --output <genome>.gda.bin
gzip -9 -n <genome>.gda.bin
```

## `<genome>.names.json`: other names of the same sequences

BED files name chromosomes in different ways: `chr1`, `1`, `NC_000001.11`. Each table turns a name into the one that our reference genome uses. Always use the table of the file's own genome, because `1` is a different sequence in hg38 and hg19.

`scripts/make-reference-names.mjs` makes the tables from the sequence collections at api.refgenie.org. Names match when their refget sequence digests are equal. Some collections mask part of a chromosome or keep ambiguous bases, which changes the digest but no position. Those sequences are matched by length instead, but only if they are 10 Mb or longer and belong to another version of the same genome. A name that fits two of our sequences is left out.

The same script writes `src/lib/chrom-sizes.json` (main chromosomes) and `src/lib/genome-digests.json` (which collections are versions of our three genomes).
