import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { useSearchParams } from 'next/navigation';
import SettingsPage from '@/app/settings/page';
import { getSettingsNavigationItems, resolveSettingsSegment } from '@/app/settings/settings-navigation';
import { useSettingsQuickNav } from '@/app/settings/use-settings-quick-nav';
import { SettingsContentLayout } from '@/app/settings/settings-content-layout';
import { MODULE_ICON_FILES } from '@/app/config/module-icon-files';

const settingsLabel = 'layout.sidebar.settings';

const mockTranslate = (key: string) => key === 'procurement.workflow.tender.tenders' ? 'Tenders' : key;
const mockRefreshSites = jest.fn().mockResolvedValue(undefined);
const mockMountForm = jest.fn();
const mockSite = { id: 'site-1', name: 'Test site' };
let mockCurrentSite: typeof mockSite | null = mockSite;
let mockLoading = false;
let mockScreenScopeStatus: 'loading' | 'ready' = 'ready';
const mockCanAccessNavKey = jest.fn(() => true);

jest.mock('@/app/context/ScreenAccessContext', () => ({
  useOptionalScreenAccess: () => ({ isReady: true, screenScopeStatus: mockScreenScopeStatus, isSiteAdmin: true, canAccessNavKey: mockCanAccessNavKey }),
}));

jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: mockTranslate }) }));
jest.mock('@/app/context/SiteContext', () => ({
  useSite: () => ({ currentSite: mockCurrentSite, requestScope:{siteId:mockCurrentSite?.id,actorId:'actor'}, isLoading: mockLoading, refreshSites: mockRefreshSites }),
}));
jest.mock('@/app/hooks/use-prevent-refresh', () => ({ useSimpleRefreshPrevention: jest.fn() }));
jest.mock('@/app/components/settings/data-adapter', () => ({ adaptSiteToForm: (site: unknown) => site }));
jest.mock('@/app/components/settings/save-handlers', () => ({}));
jest.mock('@/app/inventory/actions', () => ({ listLocations: jest.fn(async () => ({ data: [] })) }));
jest.mock('@/app/catalog/actions', () => ({ listCatalogCategories: jest.fn(), listCatalogItems: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/app/hooks/use-auth', () => ({ useAuth: () => ({}) }));
jest.mock('@/app/components/settings/site-form', () => ({
  SiteForm: function Form({ activeSegment, siteId }: { activeSegment: string; siteId: string }) {
    const { useEffect } = jest.requireActual('react');
    useEffect(() => { mockMountForm(siteId) }, [siteId]);
    return <div data-testid="site-form">{activeSegment}<input aria-label="draft" /></div>;
  },
}));
jest.mock('@/app/purchases/procurement/components/procurement-page', () => ({
  ProcurementPage: ({ screen: value, embedded }: { screen: string; embedded?: boolean }) => <div data-testid="procurement-page" data-embedded={embedded}>{value}</div>,
}));
jest.mock('@/app/attendance/settings/attendance-settings', () => ({
  AttendanceSettings: ({ embedded }: { embedded?: boolean }) => <section data-testid="attendance-settings" data-embedded={embedded} />,
}));
jest.mock('@/app/settings/hr-settings', () => ({
  HrSettings: ({ siteId, actorId }: { siteId: string; actorId: string }) => <section data-testid="hr-settings">{siteId}:{actorId}</section>,
}));
jest.mock('@/app/payroll/settings/payroll-settings', () => ({
  PayrollSettings: ({ context, showLedger, ledgerFirst }: { context: { actor: string; site: string }; showLedger:boolean; ledgerFirst:boolean }) =>
    <SettingsContentLayout wide><section data-testid="payroll-settings">{`${context.actor}:${context.site}`}
      {showLedger && <div data-testid="ledger-settings" data-first={ledgerFirst}>{`${context.actor}:${context.site}`}</div>}
    </section></SettingsContentLayout>,
}));
jest.mock('@/app/settings/ads-connectors-settings', () => ({
  AdsConnectorsSettings: () => <section data-testid="ads-settings" />,
}));
jest.mock('@/app/settings/commerce-settings', () => ({
  CommerceSettings: ({ siteId }: { siteId: string }) => <section data-testid="commerce-settings">{siteId}</section>,
}));
jest.mock('@/app/components/ui/quick-nav', () => ({ QuickNav: () => <aside data-testid="quick-nav" /> }));

function setQuery(query: string) {
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(query) as ReturnType<typeof useSearchParams>);
}

beforeEach(() => {
  window.history.replaceState(null, '', '/settings');
  mockCanAccessNavKey.mockReturnValue(true);
  mockMountForm.mockClear();
  mockCurrentSite = mockSite;
  mockLoading = false;
  mockScreenScopeStatus = 'ready';
  setQuery('');
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); localStorage.removeItem('currentSiteId'); });

describe('Settings navigation', () => {
  it('opens Commerce from Company and directly from the launcher without duplicating the site form', async () => {
    setQuery('tab=commerce&settingsNav=hidden');
    const view = render(<SettingsPage />);
    expect(await screen.findByTestId('commerce-settings')).toHaveTextContent('site-1');
    expect(mockMountForm).not.toHaveBeenCalled();
    setQuery('tab=company');
    view.rerender(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'settings.tabs.commerce' }));
    expect(window.location.search).toBe('?tab=commerce');
    expect(await screen.findByTestId('commerce-settings')).toBeVisible();
    expect(mockMountForm).toHaveBeenCalledTimes(1);
  });

  it('does not mount or offer a blocked Commerce panel', () => {
    mockCanAccessNavKey.mockReturnValue(false);
    setQuery('tab=commerce');
    render(<SettingsPage />);
    expect(screen.getByText('settings.commerce.denied')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'settings.tabs.commerce' })).toBeNull();
    expect(screen.queryByTestId('commerce-settings')).toBeNull();
  });

  it('does not show the workforce shortcut box in General settings', () => {
    render(<SettingsPage />);
    expect(screen.getByTestId('site-form')).toHaveTextContent('general');
    expect(screen.queryByRole('navigation', { name: 'Workforce settings' })).not.toBeInTheDocument();
  });

  it('puts the section selector in the sidebar, not in a sticky header or tab list', () => {
    render(<SettingsPage />);
    const navigation = screen.getByRole('navigation', { name: settingsLabel });
    expect(navigation.closest('aside')).toHaveAttribute('data-settings-sidebar');
    expect(within(navigation).getByRole('button', { name: 'settings.tabs.general', current: 'page' })).toBeVisible();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('uses the same section list in the mobile drawer and restores focus after selecting', async () => {
    setQuery('segment=general&source=launcher');
    render(<SettingsPage />);
    const trigger = screen.getByRole('button', { name: `${settingsLabel}: settings.tabs.general` });
    fireEvent.click(trigger);
    const drawer = screen.getByRole('dialog', { name: settingsLabel });
    expect(within(drawer).getByRole('button', { name: 'settings.tabs.general', current: 'page' })).toBeVisible();
    expect(within(drawer).getByRole('button', { name: 'settings.tabs.company' }).querySelector('img'))
      .toHaveAttribute('src', `/images/modules/catalog/${MODULE_ICON_FILES.company}`);
    fireEvent.click(within(drawer).getByRole('button', { name: 'settings.tabs.company' }));
    expect(screen.queryByRole('dialog', { name: settingsLabel })).not.toBeInTheDocument();
    expect(screen.getByTestId('site-form')).toHaveTextContent('company');
    expect(window.location.search).toBe('?source=launcher&tab=company');
    expect(trigger).toHaveAccessibleName(`${settingsLabel}: settings.tabs.company`);
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('reuses launcher or shortcut artwork for every Settings section without changing its accessible name', () => {
    render(<SettingsPage />);
    const navigation = screen.getByRole('navigation', { name: settingsLabel });
    for (const { label, navKey } of getSettingsNavigationItems(mockTranslate, true, true, true, true)) {
      const file = MODULE_ICON_FILES[navKey];
      expect(file).toBeTruthy();
      expect(within(navigation).getByRole('button', { name: label }).querySelector('img'))
        .toHaveAttribute('src', `/images/modules/catalog/${file}`);
    }
  });

  it.each([['payroll', 'payroll-settings'], ['payroll-accounting', 'ledger-settings']])('opens the fixture panel for ?tab=%s without waiting for a live screen scope', async (tab, panel) => {
    mockScreenScopeStatus = 'loading';
    mockCurrentSite = {id:'demo-saas-en-123',name:'Demo'};
    localStorage.setItem('currentSiteId', mockCurrentSite.id);
    setQuery(`tab=${tab}`);
    const view = render(<SettingsPage />);
    expect(await screen.findByTestId(panel)).toHaveTextContent('demo-viewer:demo-saas-en-123');
    mockCurrentSite = {id:'demo-unknown',name:'Unknown'};
    view.rerender(<SettingsPage />);
    expect(screen.queryByTestId(panel)).toBeNull();
    expect(screen.getByText('workforce.payroll.denied')).toBeVisible();
  });
  it('combines payroll and ledger under one tab and respects ledger permissions and deep links', async () => {
    const view = render(<SettingsPage />);
    const name = 'layout.sidebar.payroll';
    expect(screen.queryByRole('button',{name:'settings.tabs.payroll-accounting'})).toBeNull();
    expect(screen.queryByRole('button',{name:'settings.tabs.payroll-calendar'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name}));
    expect(window.location.search).toBe('?tab=payroll');
    expect(await screen.findByTestId('ledger-settings')).toHaveAttribute('data-first','false');
    expect(screen.queryByTestId('attendance-settings')).toBeNull();
    setQuery('tab=payroll-accounting'); view.rerender(<SettingsPage />);
    expect(await screen.findByTestId('ledger-settings')).toHaveAttribute('data-first','true');
    expect(screen.getByRole('button',{name,current:'page'})).toBeVisible();
    mockCanAccessNavKey.mockImplementation((key?: string)=>key!=='payrollAccountingSettings');
    view.rerender(<SettingsPage />);
    expect(screen.queryByTestId('ledger-settings')).toBeNull();
    expect(screen.getByText('workforce.payroll.denied')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name}));
    expect(await screen.findByTestId('payroll-settings')).toBeVisible();
    expect(screen.queryByTestId('ledger-settings')).toBeNull();
  });
  it.each(['site', 'scope', 'ready'])('uses the combined payroll width for the ledger deep link (%s)', async state => {
    mockLoading = state === 'site';
    mockScreenScopeStatus = state === 'scope' ? 'loading' : 'ready';
    setQuery('tab=payroll-accounting');
    const { container } = render(<SettingsPage />);
    const content = state === 'ready' ? await screen.findByTestId('ledger-settings') :
      container.querySelector('[data-settings-skeleton="payroll-accounting"]');
    expect(content?.closest('[class~="max-w-[1400px]"]')).toHaveClass('px-4', 'md:px-16');
  });
  it('opens scoped payroll settings from the tab and deep link, but not when payroll access is blocked', async () => {
    const view = render(<SettingsPage />);
    const tab = 'layout.sidebar.payroll';
    fireEvent.click(screen.getByRole('button', { name: tab }));
    expect(window.location.search).toBe('?tab=payroll');
    expect(await screen.findByTestId('payroll-settings')).toHaveTextContent('actor:site-1');
    expect(screen.getByTestId('site-form')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'settings.tabs.company' }));
    setQuery('tab=payroll'); view.rerender(<SettingsPage />);
    expect(await screen.findByTestId('payroll-settings')).toBeVisible();
    mockCanAccessNavKey.mockImplementation((key?: string) => key !== 'payroll'); view.rerender(<SettingsPage />);
    expect(screen.queryByTestId('payroll-settings')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tab })).not.toBeInTheDocument();
    expect(screen.getByText('workforce.payroll.denied')).toBeVisible();
  });
  it('offers the Attendance tab within Settings and hides it when access is blocked', () => {
    const view = render(<SettingsPage />);
    expect(screen.getByRole('button', {name:'layout.sidebar.attendance'})).toBeVisible();
    expect(mockCanAccessNavKey).toHaveBeenCalledWith('attendanceSettings');
    mockCanAccessNavKey.mockReturnValueOnce(false);
    view.rerender(<SettingsPage />);
    expect(screen.queryByRole('button', {name:'layout.sidebar.attendance'})).toBeNull();
  });

  it('opens HR from Settings and the launcher without mounting the site form or bypassing access', async () => {
    setQuery('tab=hr&settingsNav=hidden');
    const view = render(<SettingsPage />);
    expect(await screen.findByTestId('hr-settings')).toHaveTextContent('site-1:actor');
    expect(mockMountForm).not.toHaveBeenCalled();
    setQuery('tab=general'); view.rerender(<SettingsPage />);
    fireEvent.click(screen.getByRole('button',{name:'workforce.people.hr'}));
    expect(await screen.findByTestId('hr-settings')).toBeVisible();
    expect(screen.getByTestId('site-form')).not.toBeVisible();
    mockCanAccessNavKey.mockImplementation((key?: string) => key !== 'humanResources');
    view.rerender(<SettingsPage />);
    expect(screen.queryByTestId('hr-settings')).toBeNull();
    expect(screen.queryByRole('button',{name:'workforce.people.hr'})).toBeNull();
  });

  it('opens the same attendance settings panel in place from the tab or a deep link', async () => {
    const view = render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button',{name:'layout.sidebar.attendance'}));
    expect(await screen.findByTestId('attendance-settings')).toHaveAttribute('data-embedded','true');
    expect(screen.getByTestId('site-form')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'settings.tabs.company'}));
    expect(screen.queryByTestId('attendance-settings')).toBeNull();
    setQuery('tab=attendance'); view.rerender(<SettingsPage />);
    expect(await screen.findByTestId('attendance-settings')).toBeVisible();
    mockCanAccessNavKey.mockReturnValue(false); view.rerender(<SettingsPage />);
    expect(screen.queryByTestId('attendance-settings')).toBeNull();
  });

  it('starts section effects once for a ready site and discards drafts only on a selection change', () => {
    setQuery('tab=team');
    const view = render(<SettingsPage />);
    expect(mockMountForm.mock.calls).toEqual([['site-1']]);
    fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'unsaved' } });
    mockCurrentSite = { ...mockSite, name: 'Updated metadata' };
    view.rerender(<SettingsPage />);
    expect(screen.getByLabelText('draft')).toHaveValue('unsaved');
    mockCurrentSite = { id: 'site-2', name: 'Another site' };
    view.rerender(<SettingsPage />);
    expect(screen.getByLabelText('draft')).toHaveValue('');
    expect(mockMountForm.mock.calls).toEqual([['site-1'], ['site-2']]);
  });

  it('uses the existing localized Tenders label and preserves the section order', () => {
    const items = getSettingsNavigationItems(mockTranslate);
    expect(items.find(item => item.value === 'tenders')?.label).toBe('Tenders');
    expect(items.filter(item => item.value !== 'tenders').map(item => item.value)).toEqual([
      'general', 'company', 'commerce', 'marketplace', 'visits', 'channels', 'ads-connectors', 'team', 'activities', 'calendar', 'secrets', 'printers', 'social',
    ]);
  });

  it('preserves the unsaved Company editor across Ads Connectors and other standalone panels', async () => {
    jest.spyOn(jest.requireMock('@/app/components/settings/site-form'), 'SiteForm')
      .mockImplementation(jest.requireActual('@/app/components/settings/site-form').SiteForm);
    setQuery('tab=company');
    await act(async () => { render(<SettingsPage />); });
    const profile = { name: 'settings.company.profile.about' };
    const office = { name: 'settings.company.locations.placeholder.name' };
    fireEvent.change(screen.getByRole('textbox', profile), { target: { value: 'Draft profile' } });
    fireEvent.click(screen.getByRole('button', { name: 'settings.company.locations.add' }));
    fireEvent.change(screen.getByRole('textbox', office), { target: { value: 'New office' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ads Connectors' }));
    expect(window.location.search).toBe('?tab=ads-connectors');
    expect(await screen.findByTestId('ads-settings')).toBeVisible();
    expect(screen.queryByRole('textbox', profile)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tenders' }));
    expect(screen.getByTestId('procurement-page')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'settings.tabs.company' }));
    expect(screen.getByRole('textbox', profile)).toHaveValue('Draft profile');
    expect(screen.getByRole('textbox', office)).toHaveValue('New office');
  });

  it('opens the Ads launcher deep link without initializing the site form', async () => {
    setQuery('tab=ads-connectors&settingsNav=hidden');
    const view = render(<SettingsPage />);
    expect(await screen.findByTestId('ads-settings')).toBeVisible();
    expect(screen.queryByTestId('site-form')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: settingsLabel })).not.toBeInTheDocument();
    setQuery('tab=ads-connectors');
    view.rerender(<SettingsPage />);
    expect(await screen.findByTestId('ads-settings')).toBeVisible();
    mockCanAccessNavKey.mockImplementation((key?: string) => key !== 'adsConnectors');
    view.rerender(<SettingsPage />);
    expect(screen.queryByRole('button', { name: 'Ads Connectors' })).not.toBeInTheDocument();
  });

  it.each(['tenders', 'procurement'])('renders procurement settings for ?tab=%s', tab => {
    setQuery(`tab=${tab}`);
    render(<SettingsPage />);
    expect(screen.getByTestId('procurement-page')).toHaveTextContent('settings');
    expect(screen.getByTestId('procurement-page')).toHaveAttribute('data-embedded', 'true');
    const navigation = screen.getByRole('navigation', { name: settingsLabel });
    expect(within(navigation).getByRole('button', { name: 'Tenders', current: 'page' })).toBeVisible();
    expect(screen.queryByTestId('site-form')).not.toBeInTheDocument();
    expect(screen.queryByTestId('quick-nav')).not.toBeInTheDocument();
  });

  it('switches to Tenders and back without resetting manual selections', () => {
    const { rerender } = render(<SettingsPage />);
    expect(screen.getByTestId('site-form')).toHaveTextContent('general');
    fireEvent.click(screen.getByRole('button', { name: 'Tenders' }));
    rerender(<SettingsPage />);
    expect(screen.getByTestId('procurement-page')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'settings.tabs.company' }));
    expect(screen.getByTestId('site-form')).toHaveTextContent('company');
    expect(screen.getByTestId('quick-nav')).toBeInTheDocument();
  });

  it('responds to query changes and retains the selected tab for invalid queries', () => {
    const { rerender } = render(<SettingsPage />);
    setQuery('tab=procurement');
    rerender(<SettingsPage />);
    expect(screen.getByTestId('procurement-page')).toBeInTheDocument();
    setQuery('tab=invalid');
    rerender(<SettingsPage />);
    expect(screen.getByTestId('procurement-page')).toBeInTheDocument();
    setQuery('segment=channels');
    rerender(<SettingsPage />);
    expect(screen.getByTestId('site-form')).toHaveTextContent('channels');
  });

  it('opens AI Activities from General without losing the Settings sidebar', () => {
    render(<SettingsPage />);
    const navigation = screen.getByRole('navigation', { name: settingsLabel });
    fireEvent.click(within(navigation).getByRole('button', { name: 'settings.nav.activities' }));
    expect(window.location.search).toBe('?tab=activities');
    expect(screen.getByTestId('site-form')).toHaveTextContent('activities');
    expect(within(navigation).getByRole('button', { name: 'settings.nav.activities', current: 'page' })).toBeVisible();
  });

  it('omits AI Activities when the screen is blocked', () => {
    mockCanAccessNavKey.mockImplementation((key?: string) => key !== 'activities');
    render(<SettingsPage />);
    expect(screen.queryByRole('button', { name: 'settings.nav.activities' })).toBeNull();
  });

  it('omits both section selectors for shortcuts and restores them on normal entry', () => {
    setQuery('tab=company&settingsNav=hidden');
    mockLoading = true;
    const { container, rerender } = render(<SettingsPage />);
    expect(container.querySelector('[data-settings-sidebar]')).toBeNull();
    mockLoading = false;
    rerender(<SettingsPage />);
    expect(screen.getByTestId('site-form')).toHaveTextContent('company');
    expect(container.querySelector('[data-settings-sidebar]')).toBeNull();
    const selector = { name: `${settingsLabel}: settings.tabs.company` };
    expect(screen.queryByRole('button', selector)).not.toBeInTheDocument();
    setQuery('tab=company');
    rerender(<SettingsPage />);
    expect(screen.getByRole('navigation', { name: settingsLabel })).toBeInTheDocument();
    expect(screen.getByRole('button', selector)).toBeInTheDocument();
  });

  it('keeps the Settings sidebar hidden when opening the AI Activities shortcut', () => {
    mockLoading = true;
    setQuery('tab=activities&settingsNav=hidden');
    const { container, rerender } = render(<SettingsPage />);
    expect(container.querySelector('[data-settings-skeleton="activities"]')).not.toBeNull();
    expect(container.querySelector('[data-settings-sidebar]')).toBeNull();
    mockLoading = false;
    rerender(<SettingsPage />);
    expect(screen.getByTestId('site-form')).toHaveTextContent('activities');
    expect(container.querySelector('[data-settings-sidebar]')).toBeNull();
  });

  it.each(['channels', 'tenders', 'ads-connectors'])('renders only skeletons while %s is loading', segment => {
    mockLoading = true;
    setQuery(`tab=${segment}`);
    const { container } = render(<SettingsPage />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.querySelector('[data-settings-sidebar-loading]')).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: settingsLabel })).not.toBeInTheDocument();
    expect(screen.queryByTestId('site-form')).toBeNull();
    expect(screen.queryByTestId('procurement-page')).not.toBeInTheDocument();
  });

  it('preserves the no-site state', () => {
    mockCurrentSite = null;
    setQuery('tab=tenders');
    render(<SettingsPage />);
    expect(screen.getByText('settings.empty.noSite')).toBeInTheDocument();
    expect(screen.queryByTestId('procurement-page')).not.toBeInTheDocument();
  });

  it.each(['general', 'company', 'channels', 'ads-connectors', 'team', 'activities', 'social', 'calendar', 'secrets', 'marketplace', 'visits', 'printers', 'tenders'])('accepts the %s segment', segment => {
    expect(resolveSettingsSegment(segment)).toBe(segment);
  });

  it('rejects missing and unknown segments', () => {
    expect(resolveSettingsSegment(null)).toBeNull();
    expect(resolveSettingsSegment('unknown')).toBeNull();
  });

  it('preserves company event children across locale changes and cleans up listeners', () => {
    const { result, rerender, unmount } = renderHook(({ t }) => useSettingsQuickNav(t), {
      initialProps: { t: mockTranslate },
    });
    const children = [{ id: 'office-1', title: 'Main office' }];
    act(() => window.dispatchEvent(new CustomEvent('officeLocationsUpdated', { detail: children })));
    expect(result.current('company').find(section => section.id === 'office-locations')?.children).toEqual(children);
    rerender({ t: key => `localized:${key}` });
    const office = result.current('company').find(section => section.id === 'office-locations');
    expect(office?.title).toBe('localized:settings.nav.officeLocations');
    expect(office?.children).toEqual(children);
    const removeListener = jest.spyOn(window, 'removeEventListener');
    unmount();
    expect(removeListener).toHaveBeenCalledWith('officeLocationsUpdated', expect.any(Function));
  });
});
