import { act } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server.node';
import { LocalePendingFrame } from '@/app/components/locale/LocalePendingFrame';
import { LocalizationProvider, useLocalization } from '@/app/context/LocalizationContext';
import { LOCALE_PREPAINT_SCRIPT, LOCALE_PENDING_ATTRIBUTE } from '@/app/context/locale-prepaint';
import { readStoredLocale } from '@/app/context/locale-preferences';

function runPrepaint() { new Function(LOCALE_PREPAINT_SCRIPT)(); }

beforeEach(() => {
  localStorage.clear();
  document.cookie = 'makinari-locale=; Max-Age=0; path=/';
  document.documentElement.removeAttribute(LOCALE_PENDING_ATTRIBUTE);
  document.documentElement.lang = 'en';
});

it.each(['es', 'fr', 'de', 'ja', 'ES-MX', 'fr_CA'])('marks %s as pending without applying it', value => {
  document.cookie = `makinari-locale=${value}; path=/`;
  runPrepaint();
  expect(document.documentElement).toHaveAttribute(LOCALE_PENDING_ATTRIBUTE);
  expect(document.documentElement.lang).toBe('en');
  expect(localStorage.length).toBe(0);
});

it.each(['', 'makinari-locale=en', 'makinari-locale=english', 'makinari-locale=pt', 'other-makinari-locale=es'])(
  'does not mask content for %j even if storage has an actor preference', cookie => {
    localStorage.setItem('makinari-locale:user:a', 'es');
    if (cookie) document.cookie = `${cookie}; path=/`;
    runPrepaint();
    expect(document.documentElement).not.toHaveAttribute(LOCALE_PENDING_ATTRIBUTE);
  },
);

it('keeps the default document readable if cookie access throws', () => {
  const blocked = jest.spyOn(Document.prototype, 'cookie', 'get').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });
  try {
    runPrepaint();
    expect(document.documentElement).not.toHaveAttribute(LOCALE_PENDING_ATTRIBUTE);
    expect(readStoredLocale()).toBeNull();
  } finally { blocked.mockRestore(); }
});

function Content() {
  const { t } = useLocalization();
  return <main>{t('checkout.success.title')}</main>;
}

it.each([
  [null, 'es', 'Pedido confirmado'], ['fr', 'fr', 'Commande confirmée'], ['en', 'en', 'Order Confirmed'],
])('reveals the committed preference (storage: %s) without replacing the SSR node', async (stored, lang, text) => {
  document.cookie = 'makinari-locale=es; path=/';
  if (stored) localStorage.setItem('makinari-locale', stored);
  const tree = <LocalizationProvider><LocalePendingFrame><Content /></LocalePendingFrame></LocalizationProvider>;
  const host = document.body.appendChild(document.createElement('div'));
  host.innerHTML = renderToString(tree);
  const original = host.querySelector('main');
  expect(original).toHaveTextContent('Order Confirmed');
  runPrepaint();
  const revealed: (string | null | undefined)[] = [];
  const html = document.documentElement;
  const remove = html.removeAttribute.bind(html);
  const spy = jest.spyOn(html, 'removeAttribute').mockImplementation(name => {
    if (name === LOCALE_PENDING_ATTRIBUTE && html.hasAttribute(name)) revealed.push(original?.textContent);
    remove(name);
  });
  const errors = jest.fn();
  let root: Root | undefined;
  try {
    await act(async () => { root = hydrateRoot(host, tree, { onRecoverableError: errors }); });
    expect(errors).not.toHaveBeenCalled();
    expect(host.querySelector('main')).toBe(original);
    expect(revealed).toEqual([text]);
    expect(html.lang).toBe(lang);
    expect(html).not.toHaveAttribute(LOCALE_PENDING_ATTRIBUTE);
  } finally {
    spy.mockRestore();
    await act(async () => root?.unmount());
    host.remove();
  }
});