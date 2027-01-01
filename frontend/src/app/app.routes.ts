import { Routes } from '@angular/router';

import { unsavedGuard } from './features/routes/planner/unsaved.guard';
import { activeGuard, adminGuard, signedOutGuard, statusGuard } from './core/session/guards';

// Every page is lazy-loaded: its code is downloaded only when the route opens
export const routes: Routes = [
  {
    path: 'login',
    title: 'Zonedose',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./features/auth/login').then((m) => m.Login),
  },
  {
    path: 'pending',
    title: 'In attesa di approvazione · Zonedose',
    canActivate: [statusGuard('pending')],
    data: { status: 'pending' },
    loadComponent: () => import('./features/auth/account-status').then((m) => m.AccountStatus),
  },
  {
    path: 'disabled',
    title: 'Account disattivato · Zonedose',
    canActivate: [statusGuard('disabled')],
    data: { status: 'disabled' },
    loadComponent: () => import('./features/auth/account-status').then((m) => m.AccountStatus),
  },
  {
    // The signed-in site: the header frame, with the pages inside it
    path: '',
    canActivate: [activeGuard],
    loadComponent: () => import('./features/shell/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        title: 'Zonedose',
        loadComponent: () => import('./features/home/home').then((m) => m.Home),
      },
      {
        path: 'activities',
        title: 'Attività · Zonedose',
        loadComponent: () => import('./features/activities/activities').then((m) => m.Activities),
      },
      {
        // Before activities/:id, or "compare" would be read as an activity id
        path: 'activities/compare',
        title: 'Confronto · Zonedose',
        loadComponent: () =>
          import('./features/activities/activity-compare').then((m) => m.ActivityCompare),
      },
      {
        path: 'activities/:id',
        title: 'Attività · Zonedose',
        loadComponent: () =>
          import('./features/activities/activity-detail').then((m) => m.ActivityDetail),
      },
      {
        path: 'segments',
        title: 'Segmenti · Zonedose',
        loadComponent: () => import('./features/segments/segments').then((m) => m.Segments),
      },
      {
        path: 'segments/:id',
        title: 'Segmento · Zonedose',
        loadComponent: () =>
          import('./features/segments/segment-detail').then((m) => m.SegmentDetailPage),
      },
      {
        path: 'routes',
        title: 'Percorsi · Zonedose',
        loadComponent: () => import('./features/routes/routes').then((m) => m.RoutesPage),
      },
      {
        // Before routes/:id, or "new" would be read as a route id
        path: 'routes/new',
        title: 'Pianifica · Zonedose',
        canDeactivate: [unsavedGuard],
        loadComponent: () =>
          import('./features/routes/planner/route-planner').then((m) => m.RoutePlanner),
      },
      {
        // As above
        path: 'routes/map',
        title: 'Mappa dei POI · Zonedose',
        loadComponent: () => import('./features/poi/poi-page').then((m) => m.PoiPage),
      },
      {
        path: 'routes/:id/edit',
        title: 'Modifica il tracciato · Zonedose',
        canDeactivate: [unsavedGuard],
        loadComponent: () =>
          import('./features/routes/planner/route-planner').then((m) => m.RoutePlanner),
      },
      {
        path: 'routes/:id',
        title: 'Percorso · Zonedose',
        loadComponent: () =>
          import('./features/routes/route-detail').then((m) => m.RouteDetailPage),
      },
      {
        // One day of HRV, sleep, Body Battery or resting heart rate
        path: 'recovery/:metric/:date',
        title: 'Recupero · Zonedose',
        loadComponent: () => import('./features/recovery/recovery').then((m) => m.Recovery),
      },
      {
        path: 'profile',
        title: 'Profilo · Zonedose',
        loadComponent: () => import('./features/profile/profile').then((m) => m.Profile),
      },
      // The Garmin connection had its own page: old links and bookmarks still work
      { path: 'garmin', redirectTo: 'profile' },
      {
        path: 'admin/users',
        title: 'Utenti · Zonedose',
        canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/admin-users').then((m) => m.AdminUsers),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
