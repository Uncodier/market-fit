import { SUPPORTED_LOCALES, VISITOR_LOCALE_COOKIE } from './locale-preferences';

export const LOCALE_PENDING_ATTRIBUTE = 'data-locale-pending';

// Static, parser-blocking head script. The cookie is a presentation hint only:
// the account-scoped provider still resolves the language after hydration.
export const LOCALE_PREPAINT_SCRIPT = `(function(){try{
  var m=document.cookie.match(${VISITOR_LOCALE_COOKIE});
  var lang=m&&m[1].trim().toLowerCase().split(/[-_]/)[0];
  if(${JSON.stringify(SUPPORTED_LOCALES.filter(locale => locale !== 'en'))}.indexOf(lang)!==-1)
    document.documentElement.setAttribute('${LOCALE_PENDING_ATTRIBUTE}','');
}catch(e){}})();`;