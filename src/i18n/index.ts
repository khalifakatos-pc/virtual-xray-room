import type { Language } from '../types/lab';
import { ar, type TranslationDict } from './ar';
import { en } from './en';

export { ar, en };
export type { TranslationDict };

export function getDictionary(lang: Language): TranslationDict {
  return lang === 'en' ? en : ar;
}
