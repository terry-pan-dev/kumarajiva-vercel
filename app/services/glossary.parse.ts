import Papa from 'papaparse';

import { LocalizedError } from '~/i18n/errors';

// Client-safe glossary file parsing.
//
// This module is imported by browser event handlers (the Preview button on the
// import/replace routes), so it must never reach into `~/lib/db.server`, Algolia
// or OpenAI — doing so would drag a `.server` module into the client bundle.
// Server-side glossary work lives in `glossary.service.ts`.

// Number of glossary terms (not rows) written per chunk.
export const CHUNK_SIZE = 15;

export type GlossaryImportRow = {
  uuid: string;
  chineseTerm: string;
  englishTerm: string;
  chineseSutraText: string;
  englishSutraText: string;
  sutraName: string;
  volume: string;
  cbetaFrequency: string;
  author: string;
  phonetic: string;
  // Optional columns. Undefined when the file has no such column: an older file, or one that
  // left it out, then leaves stored discussions alone. '' is a blank cell.
  translationUuid?: string;
  discussion?: string;
  // When the translation was made, as the file gives it (free text, not parsed as a date).
  // Stored in the translation's metadata as translationDate.
  translationDate?: string;
};

export type GroupedTerm = {
  // The Chinese term. This is the group's identity — see groupRows.
  key: string;
  // First non-empty SourceTermUUID (UUID in older files) among the rows; '' when the file
  // supplied none.
  uuid: string;
  // Set when the rows for this term disagree on SourceTermUUID, which makes the file ambiguous.
  uuidConflict: boolean;
  rows: GlossaryImportRow[];
};

// Thrown for problems we can explain to the user; anything else is an unexpected parse failure.
// Parsing runs in the browser, so the page renders it with localizeError in the viewer's language.
export class GlossaryParseError extends LocalizedError {}

// Maps lowercase header variants to canonical GlossaryImportRow field names.
const XLSX_COLUMNS: Record<string, keyof GlossaryImportRow> = {
  sourcetermuuid: 'uuid',
  'source term uuid': 'uuid',
  // The column's name in exports before it was renamed (2026-11-07).
  uuid: 'uuid',
  chineseterm: 'chineseTerm',
  'chinese term': 'chineseTerm',
  englishterm: 'englishTerm',
  'english term': 'englishTerm',
  chinesesutratext: 'chineseSutraText',
  'chinese sutra text': 'chineseSutraText',
  englishsutratext: 'englishSutraText',
  'english sutra text': 'englishSutraText',
  sutraname: 'sutraName',
  'sutra name': 'sutraName',
  volume: 'volume',
  cbetafrequency: 'cbetaFrequency',
  'cbeta frequency': 'cbetaFrequency',
  author: 'author',
  phonetic: 'phonetic',
  translationuuid: 'translationUuid',
  'translation uuid': 'translationUuid',
  discussion: 'discussion',
  // The column's name in exports before it was renamed (2026-11-07).
  rationale: 'discussion',
  translationdate: 'translationDate',
  'translation date': 'translationDate',
};

// PapaParse is isomorphic — safe to call in browser event handlers.
export function parseGlossaryCSV(csvText: string): GlossaryImportRow[] {
  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });
  return result.data
    .filter((row) => row.ChineseTerm?.trim())
    .map((row) => ({
      // SourceTermUUID, or UUID in a file exported before the rename (2026-11-07).
      uuid: (row.SourceTermUUID ?? row.UUID)?.trim() ?? '',
      chineseTerm: row.ChineseTerm?.trim() ?? '',
      englishTerm: row.EnglishTerm?.trim() ?? '',
      chineseSutraText: row.ChineseSutraText?.trim() ?? '',
      englishSutraText: row.EnglishSutraText?.trim() ?? '',
      sutraName: row.SutraName?.trim() ?? '',
      volume: row.Volume?.trim() ?? '',
      cbetaFrequency: row.CBetaFrequency?.trim() ?? '',
      author: row.Author?.trim() ?? '',
      phonetic: row.Phonetic?.trim() ?? '',
      // Left out, not '', when the file has no such column (see GlossaryImportRow).
      ...(row.TranslationUUID !== undefined && { translationUuid: row.TranslationUUID.trim() }),
      // Discussion, or Rationale in a file exported before the rename (2026-11-07).
      ...((row.Discussion ?? row.Rationale) !== undefined && { discussion: (row.Discussion ?? row.Rationale).trim() }),
      ...(row.TranslationDate !== undefined && { translationDate: row.TranslationDate.trim() }),
    }));
}

// SheetJS is dynamically imported so it's only bundled when the user actually clicks Preview on an XLSX.
export async function parseGlossaryXLSX(file: File): Promise<GlossaryImportRow[]> {
  const { read, utils } = await import('xlsx');
  const arrayBuffer = await file.arrayBuffer();
  const workbook = read(new Uint8Array(arrayBuffer), { type: 'array' });
  const worksheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!worksheet) return [];

  // aoa[0] = header row; aoa[1..] = data rows.
  const aoa = utils.sheet_to_json<string[]>(worksheet, { header: 1, defval: '', raw: false });
  if (aoa.length === 0) return [];

  const colMap: Record<number, keyof GlossaryImportRow> = {};
  aoa[0].forEach((header, idx) => {
    const field =
      XLSX_COLUMNS[
        String(header ?? '')
          .trim()
          .toLowerCase()
      ];
    if (field) colMap[idx] = field;
  });

  return aoa
    .slice(1)
    .map((row) => {
      const entry: GlossaryImportRow = {
        uuid: '',
        chineseTerm: '',
        englishTerm: '',
        chineseSutraText: '',
        englishSutraText: '',
        sutraName: '',
        volume: '',
        cbetaFrequency: '',
        author: '',
        phonetic: '',
      };
      Object.entries(colMap).forEach(([idxStr, field]) => {
        entry[field] = String(row[Number(idxStr)] ?? '').trim();
      });
      return entry;
    })
    .filter((entry) => entry.chineseTerm);
}

// Dispatches on file extension. Throws GlossaryParseError for anything worth showing the user.
export async function parseGlossaryFile(file: File): Promise<GlossaryImportRow[]> {
  const lowerName = file.name.toLowerCase();

  let rows: GlossaryImportRow[];
  if (lowerName.endsWith('.csv')) {
    rows = parseGlossaryCSV(await file.text());
  } else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    rows = await parseGlossaryXLSX(file);
  } else {
    throw new GlossaryParseError('glossary:errors.invalidFileType');
  }

  if (rows.length === 0) {
    throw new GlossaryParseError('glossary:errors.noValidRows');
  }

  return rows;
}

// Groups rows into one entry per Chinese term. One group = one glossary entry.
//
// The term — not the UUID — is the identity, because `unique_glossary_idx` permits only one
// row per term. Keying on UUID instead would let a UUID-bearing row and a bare row for the
// same term become two groups that the database can never hold at once. A UUID is still
// carried along so a newly created entry can keep the id from the file.
//
// Sorted by term so chunk boundaries are deterministic and the preview reads alphabetically.
export function groupRows(rows: GlossaryImportRow[]): GroupedTerm[] {
  const byTerm = new Map<string, GlossaryImportRow[]>();
  for (const row of rows) {
    const bucket = byTerm.get(row.chineseTerm) ?? [];
    bucket.push(row);
    byTerm.set(row.chineseTerm, bucket);
  }

  return [...byTerm.entries()]
    .map(([term, termRows]) => {
      const uuids = [...new Set(termRows.map((r) => r.uuid).filter(Boolean))];
      return {
        key: term,
        uuid: uuids[0] ?? '',
        uuidConflict: uuids.length > 1,
        rows: termRows,
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key, 'zh-Hans-CN'));
}

// Splits groups into CHUNK_SIZE-term batches, flattened back to rows for posting.
export function chunkGroupsToRows(groups: GroupedTerm[]): GlossaryImportRow[][] {
  const queue: GlossaryImportRow[][] = [];
  for (let i = 0; i < groups.length; i += CHUNK_SIZE) {
    queue.push(groups.slice(i, i + CHUNK_SIZE).flatMap((g) => g.rows));
  }
  return queue;
}

// The translation a file row describes, as both the importer and the import preview read it,
// so the preview shows what the import will store. `id` is the file's TranslationUUID, which
// only an update of that same stored translation uses (see mergeTranslationsWithStatus).
// Blank passages and author are null; a blank Discussion or TranslationDate is null and a missing
// column undefined.
export function translationFromRow(row: GlossaryImportRow) {
  return {
    id: row.translationUuid || undefined,
    term: row.englishTerm,
    sourceName: row.sutraName,
    volume: row.volume,
    sourceText: row.chineseSutraText || null,
    targetText: row.englishSutraText || null,
    author: row.author || null,
    discussion: row.discussion === undefined ? undefined : row.discussion || null,
    translationDate: row.translationDate === undefined ? undefined : row.translationDate || null,
  };
}
