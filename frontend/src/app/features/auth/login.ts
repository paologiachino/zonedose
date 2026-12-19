import { Component, ElementRef, computed, input, viewChild } from '@angular/core';

import { Logo } from '../../shared/logo';
import { SiteFooter } from '../../shared/site-footer';
import { ActivityLayers } from './activity-layers';
import { LandingTrack } from './landing-track';

/** Messages for the error codes the backend puts in /login?error=... */
const ERROR_MESSAGES: Record<string, string> = {
  cancelled: 'Hai annullato l’accesso con Google.',
  failed: 'Accesso non riuscito. Riprova.',
  unverified_email: 'L’indirizzo email del tuo account Google non è verificato.',
  unavailable: 'L’accesso non è disponibile in questo momento. Riprova più tardi.',
  // The Zonedose backend refuses the sign-in of a disabled account
  disabled: 'Il tuo account è stato disattivato. Contatta un amministratore.',
};

/** Sign-in page, also a small landing page for visitors who do not know Zonedose yet. */
@Component({
  selector: 'app-login',
  imports: [Logo, SiteFooter, ActivityLayers, LandingTrack],
  templateUrl: './login.html',
})
export class Login {
  /** The `error` query parameter, bound by the router (withComponentInputBinding). */
  readonly error = input<string>();

  protected readonly errorMessage = computed(() => {
    const code = this.error();
    return code ? (ERROR_MESSAGES[code] ?? ERROR_MESSAGES['failed']) : null;
  });

  /** The main features; `icon` is the path of a 24x24 stroked SVG icon. */
  protected readonly features: readonly { title: string; text: string; icon: string }[] = [
    {
      title: 'Sincronizzazione Garmin',
      text: 'Le attività arrivano da sole, ogni giorno.',
      icon: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
    },
    {
      title: 'Zone cardio e di potenza',
      text: 'Quanto tempo passi in ogni zona, uscita per uscita.',
      icon: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
    },
    {
      title: 'Training Effect e carico',
      text: 'Effetto aerobico e anaerobico di ogni allenamento.',
      icon: 'M13 3 5 14h6l-1 7 8-11h-6l1-7Z',
    },
    {
      title: 'Traccia punto per punto',
      text: 'Distanza, velocità, potenza e cadenza lungo il percorso.',
      icon: 'M12 21s-6-5.7-6-11a6 6 0 0 1 12 0c0 5.3-6 11-6 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
    },
  ];

  /** Examples of sports, not a closed list; `image: null` shows a placeholder tile. */
  protected readonly sports: readonly { name: string; image: string | null }[] = [
    { name: 'Ciclismo', image: '/images/sport-cycling.webp' },
    { name: 'Corsa', image: '/images/sport-running.webp' },
    { name: 'Escursionismo', image: '/images/sport-hiking.webp' },
    { name: 'Sci di fondo', image: '/images/sport-xc-skiing.webp' },
    { name: 'Padel', image: '/images/sport-padel.webp' },
  ];

  private readonly featuresSection = viewChild.required<ElementRef<HTMLElement>>('featuresSection');

  /**
   * Scrolls on the same page. A plain href="#features" would resolve against
   * <base href="/"> to "/#features" and leave the login.
   */
  protected scrollToFeatures(): void {
    this.featuresSection().nativeElement.scrollIntoView({ behavior: 'smooth' });
  }
}
