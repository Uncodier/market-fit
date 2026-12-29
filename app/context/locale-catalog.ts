import enLegacy from './locales/en.json';
import esLegacy from './locales/es.json';
import frLegacy from './locales/fr.json';
import deLegacy from './locales/de.json';
import jaLegacy from './locales/ja.json';
import enCommerce from './locales/commerce/en.json';
import esCommerce from './locales/commerce/es.json';
import frCommerce from './locales/commerce/fr.json';
import deCommerce from './locales/commerce/de.json';
import jaCommerce from './locales/commerce/ja.json';
import { flattenMessages, type MessageTree } from './locale-messages';
import type { SupportedLocale } from './locale-preferences';
import { spanishWorkspaceMessages } from './locales/workspace/es';
import { screenMessages } from './locales/screens';
import { settingsSocialMessages } from './locales/screens/settings-social';
import { settingsCalendarMessages } from './locales/screens/settings-calendars';
import { copywritingMessages } from './locales/screens/copywriting';
import { appsLauncherMessages } from './locales/screens/apps-launcher';
import { collectionGroupingMessages } from './locales/screens/collection-grouping';
import { taskFilterMessages } from './locales/screens/task-filters';
import { recordAccessMessages } from './locales/screens/record-access';
import { documentEmailMessages } from './locales/screens/document-email';
import { procurementMessages } from './locales/procurement';
import { selfServiceMessages } from './locales/self-service';
import { selfServiceHeaderMessages } from './locales/self-service/header';
import enChat from './locales/chat/en.json';
import esChat from './locales/chat/es.json';
import frChat from './locales/chat/fr.json';
import deChat from './locales/chat/de.json';
import jaChat from './locales/chat/ja.json';
import enConnectors from './locales/connectors/en.json';
import { billingInvoiceMessages } from './locales/billing/invoice';
import { billingWorkspaceAccessMessages } from './locales/billing/workspace-access';
import { billingEmergencyAccessMessages } from './locales/billing/emergency-access';
import { billingReceiptMessages } from './locales/billing/receipt';
import { billingAttendanceMessages } from './locales/billing/attendance';

export const chatMessages: Record<SupportedLocale, Record<string, string>> = {
  en: enChat, es: esChat, fr: frChat, de: deChat, ja: jaChat,
};

/** Raw feature messages, without legacy or English fallback. */
export const commerceMessages: Record<SupportedLocale, Record<string, string>> = {
  en: flattenMessages(enCommerce),
  es: flattenMessages(esCommerce),
  fr: flattenMessages(frCommerce),
  de: flattenMessages(deCommerce),
  ja: flattenMessages(jaCommerce),
};

function ownMessages(locale: SupportedLocale, legacy: MessageTree): Record<string, string> {
  return {
    ...flattenMessages(legacy),
    ...(locale === 'es' ? spanishWorkspaceMessages : {}),
    ...screenMessages[locale],
    ...settingsSocialMessages(locale),
    ...settingsCalendarMessages(locale),
    ...copywritingMessages(locale),
    ...appsLauncherMessages(locale),
    ...collectionGroupingMessages(locale),
    ...taskFilterMessages(locale),
    ...recordAccessMessages(locale),
    ...documentEmailMessages[locale],
    ...commerceMessages[locale],
    ...procurementMessages[locale],
    ...chatMessages[locale],
    ...selfServiceMessages[locale],
    ...selfServiceHeaderMessages[locale],
    ...billingInvoiceMessages[locale],
    ...billingWorkspaceAccessMessages[locale],
    ...billingEmergencyAccessMessages[locale],
    ...billingReceiptMessages[locale],
    ...billingAttendanceMessages[locale],
    ...(locale === 'en' ? enConnectors : {}),
  };
}

/** Each language's own entries, without fallback, for coverage checks. */
export const rawLocaleMessages: Record<SupportedLocale, Record<string, string>> = {
  en: ownMessages('en', enLegacy),
  es: ownMessages('es', esLegacy),
  fr: ownMessages('fr', frLegacy),
  de: ownMessages('de', deLegacy),
  ja: ownMessages('ja', jaLegacy),
};

/** Shared client/document catalog; preserve English fallback for incomplete languages. */
export const localeMessages: Record<SupportedLocale, Record<string, string>> = {
  en: rawLocaleMessages.en,
  es: { ...rawLocaleMessages.en, ...rawLocaleMessages.es },
  fr: { ...rawLocaleMessages.en, ...rawLocaleMessages.fr },
  de: { ...rawLocaleMessages.en, ...rawLocaleMessages.de },
  ja: { ...rawLocaleMessages.en, ...rawLocaleMessages.ja },
};