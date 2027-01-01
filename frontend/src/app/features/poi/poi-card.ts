import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
} from '@angular/core';

import { BoxSection } from '../../shared/map/box-section';
import { button } from '../../shared/ui/ui-classes';
import { formatNumber } from '../activities/format';
import { AttachmentsStore } from '../attachments/attachments.store';
import { PhotosAndPosts } from '../attachments/photos-and-posts';
import { PoiActions } from './poi-actions';
import { PoiForm } from './poi-form';
import { PoiIcon } from './poi-icon';
import { describePoiError } from './poi.format';
import { fromMine, KIND_NAMES, MapPoi, PoiStore } from './poi.store';

/** What was touched on the map, under it: what it is, and what can be done with it. */
@Component({
  selector: 'app-poi-card',
  host: { class: 'block' },
  imports: [BoxSection, PhotosAndPosts, PoiActions, PoiForm, PoiIcon],
  // Its own: a page can have those of an activity
  providers: [AttachmentsStore],
  template: `
    @if (editing() && own(); as p) {
      <app-poi-form [target]="p" (saved)="editing.set(false)" (closed)="editing.set(false)" />
    } @else {
      <div
        role="group"
        aria-label="Punto di interesse"
        class="flex flex-col gap-3 rounded-2xl border border-hairline bg-white p-3"
      >
        <div class="flex items-start gap-3">
          <app-poi-icon class="h-10 w-8" [source]="shown().source" [kind]="shown().kind" />
          <div class="min-w-0 flex-1">
            <p class="font-bold wrap-break-word">{{ shown().name }}</p>
            <p class="text-sm text-muted">{{ about() }}</p>
            @if (shown().note; as note) {
              <p class="mt-1 text-sm wrap-break-word whitespace-pre-line">{{ note }}</p>
            }
          </div>
          <button
            type="button"
            aria-label="Chiudi"
            class="px-1 text-lg leading-none text-muted hover:text-navy"
            (click)="closed.emit()"
          >
            ×
          </button>
        </div>
        @if (passing() !== 'no' || poi().source !== 'mine') {
          <div class="flex flex-wrap items-center gap-2">
            @if (passing() !== 'no') {
              <button
                type="button"
                [class]="ui.primary"
                [disabled]="passing() === 'full'"
                (click)="passed.emit(poi().at)"
              >
                Passa di qui
              </button>
            }
            @if (saved()) {
              @if (poi().source !== 'mine') {
                <span role="status" class="px-2 text-sm font-bold text-ok">Salvato</span>
              }
            } @else {
              <button type="button" [class]="ui.secondary" [disabled]="busy()" (click)="save()">
                {{ busy() ? 'Salvo…' : 'Salva tra i miei' }}
              </button>
            }
          </div>
        }
        @if (error(); as message) {
          <p role="alert" class="text-sm text-danger">{{ message }}</p>
        }
        @if (!lookOnly() || attachments.count() > 0) {
          <!-- One for each point: what was being written on the one before does not stay -->
          @for (id of ownIds(); track id) {
            <app-box-section [heading]="photosHeading()" [open]="true"
              ><ng-template
                ><app-photos-and-posts
                  [readonly]="lookOnly()"
                  columns="grid-cols-4 sm:grid-cols-6" /></ng-template
            ></app-box-section>
          }
        }
        @if (own(); as p) {
          <app-poi-actions [poi]="p" (edit)="editing.set(true)" (removed)="closed.emit()" />
        }
      </div>
    }
  `,
})
export class PoiCard {
  private readonly store = inject(PoiStore);
  protected readonly attachments = inject(AttachmentsStore);

  readonly poi = input.required<MapPoi>();
  /** Whether a route can be made to pass there: only while drawing, and not with too many points. */
  readonly passing = input<'no' | 'yes' | 'full'>('no');
  /** Photos and posts only to look at: over a map as large as the window. */
  readonly lookOnly = input(false);
  readonly passed = output<[number, number]>();
  readonly closed = output<void>();

  /** One of the person's own, as it is after a change. */
  protected readonly own = computed(() => this.store.ownOf(this.poi()));
  private readonly ownId = computed(() => this.own()?.id ?? null);
  protected readonly ownIds = computed(() => {
    const id = this.ownId();
    return id === null ? [] : [id];
  });
  protected readonly photosHeading = computed(() => {
    const count = this.attachments.count();
    return count > 0 ? `Foto e post (${count})` : 'Foto e post';
  });
  protected readonly shown = computed(() => {
    const own = this.own();
    return own ? fromMine(own) : this.poi();
  });
  protected readonly about = computed(() => {
    const { kind, altitude, source, owner } = this.shown();
    return [
      KIND_NAMES[kind],
      altitude === null ? null : formatNumber(altitude, 'm'),
      source === 'osm' ? '© OpenStreetMap' : null,
      this.own()?.shared ? 'Condiviso' : null,
      source === 'shared' ? `di ${owner ?? 'un’altra persona'}` : null,
    ]
      .filter((part) => part !== null)
      .join(' · ');
  });
  protected readonly saved = computed(() => this.store.isMine(this.poi()));
  // Of this one: another starts afresh
  protected readonly busy = linkedSignal({ source: this.poi, computation: () => false });
  protected readonly editing = linkedSignal({ source: this.poi, computation: () => false });
  protected readonly error = linkedSignal<MapPoi, string | null>({
    source: this.poi,
    computation: () => null,
  });
  protected readonly ui = { primary: button('primary'), secondary: button('secondary') };

  constructor() {
    effect(() => {
      const id = this.ownId();
      untracked(() => void this.attachments.show(id === null ? null : { on: 'poi', id }));
    });
  }

  protected async save(): Promise<void> {
    const poi = this.poi();
    this.busy.set(true);
    this.error.set(null);
    let error: string | null = null;
    try {
      await this.store.save({
        name: poi.name,
        kind: poi.kind,
        note: null,
        lon: poi.at[0],
        lat: poi.at[1],
        altitude_m: poi.altitude,
        osm_ref: poi.osmRef,
      });
    } catch (e) {
      error = describePoiError(e);
    }
    if (poi === this.poi()) {
      this.busy.set(false);
      this.error.set(error);
    }
  }
}
