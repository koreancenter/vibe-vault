import { en, type TranslationKey, type TranslationDictionary } from './en';
import { ko } from './ko';
import { ja } from './ja';
import { eu } from './eu';

export { en, ko, ja, eu };
export type { TranslationKey, TranslationDictionary };

export const translations = {
  en,
  ko,
  ja,
  eu,
} as const;
