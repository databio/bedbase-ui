// Makes the small reference tables that the site uses to recognize sequences:
//
//   public/ref/<genome>.names.json   other name -> name in our reference genome
//   src/lib/chrom-sizes.json         length of the main chromosomes
//   src/lib/genome-digests.json      sequence collection digest -> our genome
//
// Run it from the repo folder: node scripts/make-reference-names.mjs
//
// The same sequence has different names in different collections: chr1, 1 or
// NC_000001.11. So we never compare names. Two names mean the same sequence when
// their refget sequence digests are equal.
//
// Some collections mask part of a chromosome, or keep a few ambiguous bases that
// others write as N. The digest then differs, but every position is the same. So
// a long sequence that found no match by digest is matched by its exact length,
// and only between two versions of the same genome.

import { writeFileSync } from 'node:fs';

const API = 'https://api.refgenie.org/seqcol';

// Our reference genomes
const REFERENCES = {
  hg38: 'NTeQ1GQMt2ocCFkS8Z3_qkvetZjabWSt',
  hg19: 'ThZcNYiLuWWL86NdJ8dvvJG15K9mW3Fo',
  mm10: '99TjKCwZJJLjpBqkLpTgC2E_Y3OgKtMz',
};

const MAIN_CHROMOSOME = /^chr(\d+|X|Y|M)$/;
const LONG_SEQUENCE = 10_000_000;

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function rows({ names, lengths, sequences }) {
  return names.map((name, i) => ({ name, length: lengths[i], digest: sequences[i] }));
}

/** Rows whose length no other sequence of the collection has. */
function withUniqueLength(collection) {
  const count = new Map();
  for (const { length } of collection) count.set(length, (count.get(length) ?? 0) + 1);
  return collection.filter(({ length }) => count.get(length) === 1);
}

function save(path, object) {
  writeFileSync(path, JSON.stringify(object, null, 1) + '\n');
  console.log(path, Object.keys(object).length, 'entries');
}

const list = await getJson(`${API}/list/collection?page_size=1000`);
if (list.pagination.total > list.results.length) throw new Error('The list has more than one page');
const collections = new Map();
for (const digest of list.results) {
  collections.set(digest, rows(await getJson(`${API}/collection/${digest}?level=2`)));
}

const chromSizes = {};
const genomeDigests = {};

for (const [genome, digest] of Object.entries(REFERENCES)) {
  const ours = collections.get(digest);
  const main = ours.filter(({ name }) => MAIN_CHROMOSOME.test(name));
  chromSizes[genome] = Object.fromEntries(main.map(({ name, length }) => [name, length]));

  const byDigest = new Map(ours.map((s) => [s.digest, s.name]));
  const byLength = new Map(
    withUniqueLength(ours)
      .filter(({ length }) => length >= LONG_SEQUENCE)
      .map((s) => [s.length, s.name]),
  );

  const found = new Map(); // other name -> set of our names
  const add = (name, our) => found.set(name, (found.get(name) ?? new Set()).add(our));

  for (const [otherDigest, theirs] of collections) {
    const lengths = new Set(theirs.map((s) => s.length));
    const sameGenome = main.filter((s) => lengths.has(s.length)).length > main.length / 2;
    if (sameGenome) genomeDigests[otherDigest] = genome;

    for (const s of theirs) {
      if (byDigest.has(s.digest)) add(s.name, byDigest.get(s.digest));
    }
    if (!sameGenome) continue;
    for (const s of withUniqueLength(theirs)) {
      if (!byDigest.has(s.digest) && byLength.has(s.length)) add(s.name, byLength.get(s.length));
    }
  }

  const ourNames = new Set(ours.map((s) => s.name));
  const names = [...found]
    // A name that fits two of our sequences says nothing
    .filter(([name, fits]) => fits.size === 1 && !ourNames.has(name))
    .map(([name, fits]) => [name, [...fits][0]])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  save(`public/ref/${genome}.names.json`, Object.fromEntries(names));
}

save('src/lib/chrom-sizes.json', chromSizes);
save('src/lib/genome-digests.json', genomeDigests);
