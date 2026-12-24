import { HttpErrorResponse } from '@angular/common/http';

import { describeRouteError, ROUTE_SPORT_LABELS, ROUTE_SPORTS } from './routes.format';

const refusal = (status: number) => new HttpErrorResponse({ status });

describe('routes format', () => {
  it('has a label for every sport, those of the segments and the others', () => {
    expect(ROUTE_SPORTS.map((s) => ROUTE_SPORT_LABELS[s])).toEqual([
      'Ciclismo',
      'Sci di fondo',
      'Escursionismo',
      'Altro',
    ]);
  });

  it('says what is wrong with the file', () => {
    expect(describeRouteError(refusal(422), 'import')).toContain('GPX');
    expect(describeRouteError(refusal(413), 'import')).toContain('5 MB');
  });

  it('words the other refusals by what was being done', () => {
    expect(describeRouteError(refusal(0), 'import')).toContain('non risponde');
    expect(describeRouteError(refusal(422), 'update')).toContain('100 caratteri');
    expect(describeRouteError(refusal(404), 'update')).toContain('non esiste più');
    expect(describeRouteError(refusal(500), 'load')).toContain('caricare');
    expect(describeRouteError(new Error(), 'delete')).toContain('eliminare');
    // The size is about the file: elsewhere it says nothing
    expect(describeRouteError(refusal(413), 'load')).toContain('caricare');
  });
});
