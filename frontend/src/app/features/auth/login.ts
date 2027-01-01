import { Component, ElementRef, computed, input, viewChild } from '@angular/core';

import { Logo } from '../../shared/logo';
import { SiteFooter } from '../../shared/site-footer';
import { ActivityPreview } from './activity-preview';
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
  imports: [Logo, SiteFooter, ActivityPreview, LandingTrack],
  templateUrl: './login.html',
})
export class Login {
  /** The `error` query parameter, bound by the router (withComponentInputBinding). */
  readonly error = input<string>();

  protected readonly errorMessage = computed(() => {
    const code = this.error();
    return code ? (ERROR_MESSAGES[code] ?? ERROR_MESSAGES['failed']) : null;
  });

  /** The main features, numbered in this order like the badges on the sample activity. */
  protected readonly features: readonly { title: string; text: string }[] = [
    { title: 'Sincronizzazione Garmin', text: 'Le attività arrivano da sole, ogni giorno.' },
    {
      title: 'Zone cardio e di potenza',
      text: 'Quanto tempo passi in ogni zona, uscita per uscita.',
    },
    {
      title: 'Training Effect e carico',
      text: 'Effetto aerobico e anaerobico di ogni allenamento.',
    },
    {
      title: 'Traccia punto per punto',
      text: 'Distanza, velocità, potenza e cadenza lungo il percorso.',
    },
  ];

  /** Examples of sports, not a closed list; `image: null` shows a placeholder tile. */
  protected readonly sports: readonly { name: string; caption: string; image: string | null }[] = [
    {
      name: 'Ciclismo',
      caption: 'Strada, gravel e mountain bike',
      image: '/images/sport-cycling.webp',
    },
    { name: 'Corsa', caption: 'Strada e pista', image: '/images/sport-running.webp' },
    { name: 'Trail running', caption: 'Sentieri, salite e discese', image: null },
    { name: 'Escursionismo', caption: 'Montagna a piedi', image: '/images/sport-hiking.webp' },
    { name: 'Sci di fondo', caption: 'Classico e skating', image: '/images/sport-xc-skiing.webp' },
    { name: 'Padel', caption: 'Partite e allenamenti', image: '/images/sport-padel.webp' },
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
