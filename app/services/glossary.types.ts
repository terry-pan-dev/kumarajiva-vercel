// The shapes the glossary is read in, everywhere outside the storage layer: services, routes,
// components, import/export and search. Client-safe (types only).
//
// They are deliberately not derived from storage (the `glossary_translations` table, which
// replaced the `glossaries.translations` JSON column; docs/plans/glossary-refactor.md):
// spelling the read shape out here is what let storage change underneath while the rest of the
// app kept reading the same fields.
//
// Translation field names follow the table's (`term`, `sourceName`, `sourceText`, `targetText`;
// PRs 8a–8b). The term's headword is `sourceTerm` (PR 11), still stored in the column `glossary`.
// File columns (ChineseTerm, EnglishTerm, SutraName, …), the Algolia record (`glossary`,
// `translations[].glossary`) and the assistant's `sutraTexts` keep their names.
import { type ReadGlossary } from '~/drizzle/tables';
import { type Lang } from '~/utils/constants';

export type GlossaryTranslation = {
  // The translation's own id. Always present on a stored translation; absent on a new one
  // (not saved yet), which is how GlossaryStore.update tells an addition from an edit.
  id?: string;
  // The rendering.
  term: string;
  language: Lang;
  sourceName: string;
  volume: string;
  sourceText?: string | null;
  targetText?: string | null;
  author?: string | null;
  partOfSpeech?: string | null;
  phonetic?: string | null;
  // Notes on this translation, e.g. why this rendering was chosen. Was `rationale` until
  // 2026-11-07. Not the term's own `discussion` (GlossaryTerm).
  discussion?: string | null;
  // When the translation was made, free text as given (file column TranslationDate). Stored in
  // the row's metadata.
  translationDate?: string | null;
  updatedBy: string;
  // ISO timestamp.
  updatedAt: string;
};

// A term without its translations.
export type GlossaryTerm = ReadGlossary;

// A term with its translations, in display order.
export type GlossaryEntry = GlossaryTerm & { translations: GlossaryTranslation[] };

// Accepted by the pure helpers (export, search record, inspector checks). Translations are
// optional so they also take a term on its own.
export type WithTranslations<T> = T & { translations?: readonly GlossaryTranslation[] | null };
