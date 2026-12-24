import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';

import { ChipGroup, ChipOption, OptionValue } from '../../shared/ui/chip-group';
import { button, FIELD_LABEL, INPUT } from '../../shared/ui/ui-classes';
import {
  describeRouteError,
  MAX_GPX_MEGABYTES,
  MAX_ROUTE_NAME,
  ROUTE_SPORT_LABELS,
  ROUTE_SPORTS,
  TOO_LARGE,
} from './routes.format';
import { PlannedRouteDetail, RoutesService, RouteSport } from './routes.service';

/**
 * The form that imports a GPX file: the file, the sport, which the file does not
 * say reliably, and a name if the one in the file will not do.
 */
@Component({
  selector: 'app-route-import',
  imports: [ChipGroup],
  template: `
    <form class="flex flex-col gap-4" (submit)="send($event)">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" [class]="ui.secondary" [disabled]="busy()" (click)="picker.click()">
          {{ file() ? 'Cambia file' : 'Scegli il file GPX' }}
        </button>
        <!-- Always in the page: a screen reader reads out only what changes in it -->
        <p aria-live="polite" class="min-w-0 text-sm wrap-anywhere text-muted">
          {{ file()?.name ?? 'Nessun file scelto' }}
        </p>
        <!-- No "accept": phones do not know the GPX type and would grey the file out -->
        <input #picker type="file" hidden (change)="pick(picker)" />
      </div>

      <div class="flex min-w-0 flex-col gap-1.5">
        <p class="text-[13px] font-bold">Sport</p>
        <app-chip-group
          label="Sport"
          [options]="sports"
          [selected]="sport()"
          (selectedChange)="chooseSport($event)"
        />
      </div>

      <label [class]="ui.fieldLabel">
        <span>Nome <span class="font-normal text-muted">(facoltativo)</span></span>
        <input
          type="text"
          [class]="ui.input"
          [attr.maxlength]="maxName"
          placeholder="Senza, resta quello del file"
          [value]="name()"
          (input)="name.set($any($event.target).value)"
        />
      </label>

      @if (error(); as message) {
        <p role="alert" class="text-sm text-danger">{{ message }}</p>
      }

      <div>
        <button type="submit" [class]="ui.primary" [disabled]="!ready()">
          {{ busy() ? 'Importo…' : 'Importa il percorso' }}
        </button>
      </div>
    </form>
  `,
})
export class RouteImport {
  private readonly api = inject(RoutesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly imported = output<PlannedRouteDetail>();
  /** While it is sending: the page does not close the form then. */
  readonly busy = signal(false);

  protected readonly ui = {
    fieldLabel: FIELD_LABEL,
    input: INPUT,
    primary: button('primary'),
    secondary: button('secondary'),
  };
  protected readonly maxName = MAX_ROUTE_NAME;
  protected readonly sports: readonly ChipOption[] = ROUTE_SPORTS.map((value) => ({
    value,
    label: ROUTE_SPORT_LABELS[value],
  }));

  protected readonly file = signal<File | null>(null);
  protected readonly sport = signal<RouteSport | null>(null);
  protected readonly name = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly ready = computed(
    () => this.file() !== null && this.sport() !== null && !this.busy(),
  );

  protected chooseSport(value: OptionValue): void {
    this.sport.set(value as RouteSport);
  }

  protected pick(picker: HTMLInputElement): void {
    const file = picker.files?.[0];
    // Without this, picking the same file again would not count as a change
    picker.value = '';
    if (!file) {
      return;
    }
    const tooLarge = file.size > MAX_GPX_MEGABYTES * 1024 * 1024;
    this.file.set(tooLarge ? null : file);
    this.error.set(tooLarge ? TOO_LARGE : null);
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    const file = this.file();
    const sport = this.sport();
    if (!file || !sport || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const gpx = await this.read(file);
      if (gpx === null) {
        this.error.set('Non è stato possibile leggere il file. Sceglilo di nuovo.');
        return;
      }
      const name = this.name().trim();
      const route = await this.api.import({ gpx, sport, ...(name && { name }) });
      // Nobody listens once the page was left
      if (!this.destroyRef.destroyed) {
        this.imported.emit(route);
      }
    } catch (error) {
      this.error.set(describeRouteError(error, 'import'));
    } finally {
      this.busy.set(false);
    }
  }

  /** The text of the file; null if it was moved or changed since it was chosen. */
  private async read(file: File): Promise<string | null> {
    try {
      return await file.text();
    } catch {
      return null;
    }
  }
}
