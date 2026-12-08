import { COWORK_PREVIEW_URL } from "./habituall/preview"

export const availableDemos = [
  {
    id: 'demo-habituall',
    name: 'Cowork',
    description: 'Gestión de espacios de coworking, clubes y estudios de clases deportivas.',
    url: COWORK_PREVIEW_URL
  },
  {
    id: 'demo-saas-en-123',
    name: 'SaaS B2B (English)',
    description: 'B2B Software as a Service company targeting enterprise clients.',
    url: 'https://acme-saas.demo'
  },
  {
    id: 'demo-ecom-es-456',
    name: 'Ecommerce (Español)',
    description: 'Tienda en línea de moda rápida para consumidores.',
    url: 'https://moda-rapida.demo'
  }
];

/** Fixture selection only; this never authorizes access to a real workspace. */
export function isKnownDemoSite(id: string | null | undefined): id is string {
  return availableDemos.some(demo => demo.id === id)
}

