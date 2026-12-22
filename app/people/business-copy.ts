import { useLocalization } from '@/app/context/LocalizationContext'

const english = {
  peopleTab: 'People', businessTab: 'Businesses', listsTab: 'Lists',
  route: 'Route', open: 'Open now', closed: 'Closed now', soon: 'Opening soon', service: 'Service area',
  noNew: 'No new matches on this page. Try another page or adjust your filters.',
  search: 'Search businesses', query: 'Business name or category', location: 'Location',
  discover: 'Find businesses by area',
  example: 'e.g. Coffee shops', locationExample: 'City, neighborhood or region',
  help: 'Search Google Maps by name or category. Add a location to narrow the results.',
  empty: 'No matching businesses', loading: 'Searching…', back: 'Back', page: 'Page',
  previous: 'Previous', next: 'Next', business: 'Business', address: 'Address', phone: 'Phone',
  website: 'Website', rating: 'Rating', actions: 'Actions', lead: 'Add as lead', view: 'View lead',
  add: 'Add to list', create: 'Create list', selected: 'selected', people: 'Current employees',
  credits: 'Add to list searches for current employees using Finder credits. Only selected people will be saved.',
  review: 'Select the people to save. Matches may include other branches of this company.',
  none: 'No current employees found. Nothing was added to a list.',
  unresolved: 'Could not identify a unique employer. Nothing was added to a list.',
  failed: 'Could not load results. Try again.', retry: 'Retry',
  details: 'Show business details', hide: 'Hide business details',
  reference: 'Save the business without a contact. View current Google Maps details from the lead.',
  leadError: 'Could not save the lead. Try again.',
}

const spanish: typeof english = {
  peopleTab: 'Personas', businessTab: 'Negocios', listsTab: 'Listas',
  route: 'Ruta', open: 'Abierto ahora', closed: 'Cerrado ahora', soon: 'Próxima apertura', service: 'A domicilio',
  noNew: 'No hay coincidencias nuevas en esta página. Prueba otra página o cambia los filtros.',
  search: 'Buscar negocios', query: 'Nombre o categoría del negocio', location: 'Ubicación',
  discover: 'Encuentra negocios por zona',
  example: 'Ej. Cafeterías', locationExample: 'Ciudad, colonia o región',
  help: 'Busca en Google Maps por nombre o categoría. Agrega una ubicación para acotar los resultados.',
  empty: 'No se encontraron negocios', loading: 'Buscando…', back: 'Volver', page: 'Página',
  previous: 'Anterior', next: 'Siguiente', business: 'Negocio', address: 'Dirección', phone: 'Teléfono',
  website: 'Sitio web', rating: 'Calificación', actions: 'Acciones', lead: 'Agregar como lead', view: 'Ver lead',
  add: 'Agregar a lista', create: 'Crear lista', selected: 'seleccionados', people: 'Empleados actuales',
  credits: 'Agregar a lista busca empleados actuales con créditos de Finder. Solo se guardan las personas que selecciones.',
  review: 'Selecciona las personas que quieras guardar. Pueden aparecer otras sucursales de la misma empresa.',
  none: 'No se encontraron empleados actuales. No se agregó nadie a la lista.',
  unresolved: 'No se pudo identificar una empresa única. No se agregó nadie a la lista.',
  failed: 'No se pudieron cargar los resultados. Inténtalo de nuevo.', retry: 'Reintentar',
  details: 'Ver datos del negocio', hide: 'Ocultar datos del negocio',
  reference: 'Guarda el negocio sin un contacto. Podrás consultar sus datos actualizados de Google Maps desde el lead.',
  leadError: 'No se pudo guardar el lead. Inténtalo de nuevo.',
}

export function useBusinessCopy() {
  return useLocalization().locale === 'es' ? spanish : english
}