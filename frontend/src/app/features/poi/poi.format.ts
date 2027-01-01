import { HttpErrorResponse } from '@angular/common/http';

/** PoiRules in the backend. */
export const MAX_POI_NAME = 100;
export const MAX_POI_NOTE = 1000;

const NOT_DONE = {
  save: 'Non è stato salvato',
  change: 'Non è stato modificato',
  delete: 'Non è stato eliminato',
};

/** Why something could not be done with a point of interest. */
export function describePoiError(
  error: unknown,
  action: 'save' | 'change' | 'delete' = 'save',
): string {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  // The page checks the rest before asking
  const why =
    status === 422 && action === 'save'
      ? 'forse hai già 1.000 POI, il massimo.'
      : status === 404
        ? 'non esiste più. Ricarica la pagina.'
        : 'il server non risponde. Riprova tra poco.';
  return `${NOT_DONE[action]}: ${why}`;
}

/** Said after saving one; it is not on the map unless one's own are switched on. */
export function savedText(name: string, onMap: boolean): string {
  return `«${name}» è tra i tuoi POI.${onMap ? '' : ' Per vederlo accendi «I miei POI».'}`;
}
