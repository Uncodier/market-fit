import settingsIndexEn from './settings-index-en.json';
import settingsIndexEs from './settings-index-es.json';
import settingsIndexFr from './settings-index-fr.json';
import settingsIndexDe from './settings-index-de.json';
import settingsIndexJa from './settings-index-ja.json';
import attendanceHomeEn from './attendance-home-en.json';
import attendanceHomeEs from './attendance-home-es.json';
import attendanceSettingsEn from './attendance-settings-en.json';
import attendanceSettingsEs from './attendance-settings-es.json';
import attendanceTimesheetsEn from './attendance-timesheets-en.json';
import attendanceTimesheetsEs from './attendance-timesheets-es.json';
import workforcePeopleEn from './workforce-people-en.json';
import workforcePeopleEs from './workforce-people-es.json';
import workforcePayrollEn from './workforce-payroll-en.json';
import workforcePayrollEs from './workforce-payroll-es.json';
import payrollPeriodsEn from './payroll-periods-en.json';
import payrollPeriodsEs from './payroll-periods-es.json';
import attendanceClockEn from './attendance-clock-en.json';
import attendanceClockEs from './attendance-clock-es.json';
import workforceShellEn from './workforce-shell-en.json';
import workforceShellEs from './workforce-shell-es.json';
import workforceContractsEn from './workforce-contracts-en.json';
import workforceContractsEs from './workforce-contracts-es.json';
import missingEn from './missing-en.json';
import dealsEn from './deals-en.json';
import dealsEs from './deals-es.json';
import missingEs from './missing-es.json';
import missingFr from './missing-fr.json';
import missingDe from './missing-de.json';
import missingJa from './missing-ja.json';
import systemEn from './system-en.json';
import systemEs from './system-es.json';
import accountEn from './account-en.json';
import accountEs from './account-es.json';
import authFlowsEn from './auth-flows-en.json';
import authFlowsEs from './auth-flows-es.json';
import commercePagesEn from './commerce-pages-en.json';
import commercePagesEs from './commerce-pages-es.json';
import contentEn from './content-en.json';
import contentEs from './content-es.json';
import detailsEn from './details-en.json';
import detailsEs from './details-es.json';
import filesEn from './files-en.json';
import operationsEn from './operations-en.json';
import operationsEs from './operations-es.json';
import operationsFr from './operations-fr.json';
import operationsDe from './operations-de.json';
import operationsJa from './operations-ja.json';
import publicEn from './public-en.json';
import publicEs from './public-es.json';
import bookingFr from './booking-fr.json';
import bookingDe from './booking-de.json';
import bookingJa from './booking-ja.json';
import procurementSharedEn from './procurement-shared-en.json';
import procurementSharedEs from './procurement-shared-es.json';
import procurementSharedFr from './procurement-shared-fr.json';
import procurementSharedDe from './procurement-shared-de.json';
import procurementSharedJa from './procurement-shared-ja.json';
import type { SupportedLocale } from '../../locale-preferences';
import previewEn from './workspace-preview-en.json';
import previewEs from './workspace-preview-es.json';
import previewFr from './workspace-preview-fr.json';
import previewDe from './workspace-preview-de.json';
import previewJa from './workspace-preview-ja.json';
import workspaceEmptyEn from './workspace-empty-en.json';
import workspaceEmptyEs from './workspace-empty-es.json';

export const screenMessages: Record<SupportedLocale, Record<string, string>> = {
  en: {
    ...settingsIndexEn,
    ...workforceContractsEn,
    'layout.sidebar.salesContracts': 'Sales contracts',
    'layout.sidebar.contractTemplates': 'Contract Templates',
    'layout.sidebar.humanResources': workforcePeopleEn['workforce.people.hr'],
    'layout.sidebar.recruitment': 'Recruitment',
    'dashboard.tabs.recruitment': 'Recruitment report',
    'layout.sidebar.hrJobs': 'Jobs', 'layout.sidebar.hrApplications': 'Applications', 'layout.sidebar.hrCandidates': 'Candidates',
    'layout.sidebar.hrInterviews': 'Interviews', 'layout.sidebar.hrOffers': 'Offers',
    ...workforceShellEn,
    ...attendanceClockEn,
    ...workforcePayrollEn,
    ...payrollPeriodsEn,
    ...workforcePeopleEn,
    ...attendanceTimesheetsEn,
    ...attendanceSettingsEn,
    ...attendanceHomeEn,
    ...missingEn, ...systemEn, ...accountEn, ...authFlowsEn, ...commercePagesEn,
    ...contentEn, ...detailsEn, ...operationsEn, ...publicEn, ...procurementSharedEn, ...dealsEn, ...previewEn, ...filesEn, ...workspaceEmptyEn,
  },
  es: {
    ...settingsIndexEs,
    ...workforceContractsEs,
    'layout.sidebar.salesContracts': 'Contratos comerciales',
    'layout.sidebar.contractTemplates': 'Plantillas de contratos',
    'layout.sidebar.humanResources': workforcePeopleEs['workforce.people.hr'],
    'layout.sidebar.recruitment': 'Reclutamiento',
    'dashboard.tabs.recruitment': 'Reporte de reclutamiento',
    'layout.sidebar.hrJobs': 'Vacantes', 'layout.sidebar.hrApplications': 'Postulaciones', 'layout.sidebar.hrCandidates': 'Candidatos',
    'layout.sidebar.hrInterviews': 'Entrevistas', 'layout.sidebar.hrOffers': 'Ofertas',
    ...workforceShellEs,
    ...attendanceClockEs,
    ...workforcePayrollEs,
    ...payrollPeriodsEs,
    ...workforcePeopleEs,
    ...attendanceTimesheetsEs,
    ...attendanceSettingsEs,
    ...attendanceHomeEs,
    ...missingEs, ...systemEs, ...accountEs, ...authFlowsEs, ...commercePagesEs,
    ...contentEs, ...detailsEs, ...operationsEs, ...publicEs, ...procurementSharedEs, ...dealsEs, ...previewEs, ...workspaceEmptyEs,
  },
  fr: {
    'layout.sidebar.salesContracts': 'Contrats commerciaux',
    'layout.sidebar.contractTemplates': 'Modèles de contrats',
    'layout.sidebar.humanResources': 'Ressources humaines',
    'layout.sidebar.recruitment': 'Recrutement',
    'dashboard.tabs.recruitment': 'Rapport de recrutement',
    'layout.sidebar.hrJobs': 'Postes', 'layout.sidebar.hrApplications': 'Candidatures', 'layout.sidebar.hrCandidates': 'Candidats',
    'layout.sidebar.hrInterviews': 'Entretiens', 'layout.sidebar.hrOffers': 'Offres',
    ...settingsIndexFr, ...missingFr, ...operationsFr, ...bookingFr, ...procurementSharedFr, ...previewFr, 'layout.sidebar.contracts': 'Contrats' },
  de: {
    'layout.sidebar.salesContracts': 'Verkaufsverträge',
    'layout.sidebar.contractTemplates': 'Vertragsvorlagen',
    'layout.sidebar.humanResources': 'Personalverwaltung',
    'layout.sidebar.recruitment': 'Personalbeschaffung',
    'dashboard.tabs.recruitment': 'Rekrutierungsbericht',
    'layout.sidebar.hrJobs': 'Stellen', 'layout.sidebar.hrApplications': 'Bewerbungen', 'layout.sidebar.hrCandidates': 'Kandidaten',
    'layout.sidebar.hrInterviews': 'Vorstellungsgespräche', 'layout.sidebar.hrOffers': 'Angebote',
    ...settingsIndexDe, ...missingDe, ...operationsDe, ...bookingDe, ...procurementSharedDe, ...previewDe, 'layout.sidebar.contracts': 'Arbeitsverträge' },
  ja: {
    'layout.sidebar.salesContracts': '販売契約',
    'layout.sidebar.contractTemplates': '契約書テンプレート',
    'layout.sidebar.humanResources': '人事管理',
    'layout.sidebar.recruitment': '採用',
    'dashboard.tabs.recruitment': '採用レポート',
    'layout.sidebar.hrJobs': '求人', 'layout.sidebar.hrApplications': '応募', 'layout.sidebar.hrCandidates': '候補者',
    'layout.sidebar.hrInterviews': '面接', 'layout.sidebar.hrOffers': 'オファー',
    ...settingsIndexJa, ...missingJa, ...operationsJa, ...bookingJa, ...procurementSharedJa, ...previewJa, 'layout.sidebar.contracts': '雇用契約' },
};