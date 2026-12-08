import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useSearchParams } from 'next/navigation';
import SettingsPage from '@/app/settings/page';
import { getSettingsTabs, resolveSettingsSegment } from '@/app/settings/settings-navigation';
import { useSettingsQuickNav } from '@/app/settings/use-settings-quick-nav';
import type { ReactNode } from 'react';
import type { TabItem } from '@/app/components/ui/responsive-tabs-list';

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
jest.mock('@/app/payroll/settings/payroll-settings', () => ({
  PayrollSettings: ({ context }: { context: { actor: string; site: string } }) => <section data-testid="payroll-settings">{`${context.actor}:${context.site}`}</section>,
}));
jest.mock('@/app/payroll/settings/ledger-settings', () => ({
  LedgerSettings: ({context}: {context:{actor:string;site:string}}) => <section data-testid="ledger-settings">{`${context.actor}:${context.site}`}</section>,
}));
jest.mock('@/app/components/ui/sticky-header', () => ({ StickyHeader: ({ children }: { children: ReactNode }) => <header>{children}</header> }));
jest.mock('@/app/components/ui/quick-nav', () => ({ QuickNav: () => <aside data-testid="quick-nav" /> }));
jest.mock('@/app/components/ui/responsive-tabs-list', () => ({
  ResponsiveTabsList: ({ tabs, activeTab, onTabChange }: { tabs: TabItem[]; activeTab: string; onTabChange: (tab: string) => void }) => (
    <nav>{tabs.map(tab => <button key={tab.value} aria-pressed={activeTab === tab.value} onClick={() => onTabChange(tab.value)}>{tab.label}</button>)}</nav>
  ),
}));

function setQuery(query: string) {
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(query) as ReturnType<typeof useSearchParams>);
}

beforeEach(() => {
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
  it('opens payroll accounting directly and from its own tab, separately from payroll and attendance', async () => {
    const view = render(<SettingsPage />);
    const name = 'settings.tabs.payroll-accounting';
    expect(screen.getByRole('link',{name:'layout.sidebar.payrollAccountingSettings'})).toHaveAttribute('href','/settings?tab=payroll-accounting');
    fireEvent.click(screen.getByRole('button',{name}));
    expect(window.location.search).toBe('?tab=payroll-accounting');
    expect(await screen.findByTestId('ledger-settings')).toHaveTextContent('actor:site-1');
    expect(screen.queryByTestId('attendance-settings')).toBeNull();
    expect(screen.queryByTestId('payroll-settings')).toBeNull();
    setQuery('tab=payroll'); view.rerender(<SettingsPage />);
    expect(await screen.findByTestId('payroll-settings')).toBeVisible();
    expect(screen.queryByTestId('ledger-settings')).toBeNull();
    setQuery('tab=payroll-accounting'); view.rerender(<SettingsPage />);
    expect(await screen.findByTestId('ledger-settings')).toBeVisible();
    mockCanAccessNavKey.mockImplementation((key?: string)=>key!=='payrollAccountingSettings');
    view.rerender(<SettingsPage />);
    expect(screen.queryByRole('button',{name})).toBeNull();
    expect(screen.queryByTestId('ledger-settings')).toBeNull();
    expect(screen.getByText('workforce.payroll.denied')).toBeVisible();
  });
  it('opens scoped payroll settings from the tab and deep link, but not when payroll access is blocked', async () => {
    const view = render(<SettingsPage />);
    const tab = 'settings.tabs.payroll-calendar';
    expect(screen.getByRole('link', { name: 'workforce.payroll.settingsTitle' })).toHaveAttribute('href', '/settings?tab=payroll');
    fireEvent.click(screen.getByRole('button', { name: tab }));
    expect(window.location.search).toBe('?tab=payroll');
    expect(await screen.findByTestId('payroll-settings')).toHaveTextContent('actor:site-1');
    expect(screen.queryByTestId('site-form')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'settings.tabs.company' }));
    setQuery('tab=payroll'); view.rerender(<SettingsPage />);
    expect(await screen.findByTestId('payroll-settings')).toBeVisible();
    mockCanAccessNavKey.mockImplementation((key?: string) => key !== 'payroll'); view.rerender(<SettingsPage />);
    expect(screen.queryByTestId('payroll-settings')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tab })).not.toBeInTheDocument();
    expect(screen.getByText('workforce.payroll.denied')).toBeVisible();
  });
  it('offers Attendance within Settings and hides both entries when access is blocked', () => {
    const view = render(<SettingsPage />);
    const name = 'layout.sidebar.attendanceSettings';
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/settings?tab=attendance');
    expect(screen.getByRole('button', {name:'layout.sidebar.attendance'})).toBeVisible();
    expect(mockCanAccessNavKey).toHaveBeenCalledWith('attendanceSettings');
    mockCanAccessNavKey.mockReturnValueOnce(false);
    view.rerender(<SettingsPage />);
    expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name:'layout.sidebar.attendance'})).toBeNull();
  });

  it('opens the same attendance settings panel in place from the tab or a deep link', async () => {
    const view = render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button',{name:'layout.sidebar.attendance'}));
    expect(await screen.findByTestId('attendance-settings')).toHaveAttribute('data-embedded','true');
    expect(screen.queryByTestId('site-form')).toBeNull();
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

  it('uses the existing localized Tenders label and preserves existing tab order', () => {
    const tabs = getSettingsTabs(mockTranslate);
    expect(tabs.find(tab => tab.value === 'tenders')?.label).toBe('Tenders');
    expect(tabs.filter(tab => tab.value !== 'tenders').map(tab => tab.value)).toEqual([
      'general', 'company', 'marketplace', 'visits', 'channels', 'team', 'calendar', 'secrets', 'printers', 'social',
    ]);
  });

  it.each(['tenders', 'procurement'])('renders procurement settings for ?tab=%s', tab => {
    setQuery(`tab=${tab}`);
    render(<SettingsPage />);
    expect(screen.getByTestId('procurement-page')).toHaveTextContent('settings');
    expect(screen.getByTestId('procurement-page')).toHaveAttribute('data-embedded', 'true');
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(screen.getByRole('banner')).toContainElement(screen.getByRole('button', { name: 'Tenders' }));
    expect(screen.getByRole('button', { name: 'Tenders' })).toHaveAttribute('aria-pressed', 'true');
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

  it('keeps the legacy activities segment without the Settings tab bar', () => {
    setQuery('segment=activities');
    render(<SettingsPage />);
    expect(screen.getByTestId('site-form')).toHaveTextContent('activities');
    expect(screen.queryByRole('button', { name: 'Tenders' })).not.toBeInTheDocument();
  });

  it('also hides the Settings tab bar while legacy activities are loading', () => {
    mockLoading = true;
    setQuery('segment=activities');
    const { container } = render(<SettingsPage />);
    expect(container.querySelector('[data-settings-skeleton="activities"]')).not.toBeNull();
    expect(screen.queryByTestId('settings-tabs')).not.toBeInTheDocument();
  });

  it.each(['channels', 'tenders'])('renders only skeletons while %s is loading', segment => {
    mockLoading = true;
    setQuery(`tab=${segment}`);
    const { container } = render(<SettingsPage />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByTestId('settings-tabs')).toBeNull();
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

  it.each(['general', 'company', 'channels', 'team', 'activities', 'social', 'calendar', 'secrets', 'marketplace', 'visits', 'printers', 'tenders'])('accepts the %s segment', segment => {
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
