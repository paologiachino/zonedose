import { Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Terrain } from '../../shared/map/terrain';
import { PageHeader } from '../../shared/page-header';
import { ALERT, button } from '../../shared/ui/ui-classes';
import { LAYERS_CHOICE, LayersChoice, MapLayers } from '../layers/map-layers';
import type { PlaceId } from '../layers/map-signs';
import { PlacePopover } from '../layers/place-popover';
import { ConditionsStore } from '../routes/conditions.store';
import { PoiCard } from './poi-card';
import { NewPlace, PoiForm } from './poi-form';
import { PoiList } from './poi-list';
import { Place, PoiMap } from './poi-map';
import { savedText } from './poi.format';
import type { Poi } from './poi.service';
import { fromMine, MapPoi, POI_CHOICE, POI_ON_AT_FIRST, PoiStore } from './poi.store';

/** The map to look at the points of interest without drawing, and the list of one's own. */
@Component({
  selector: 'app-poi-page',
  imports: [PageHeader, PoiCard, PoiForm, PoiList, PoiMap, RouterLink, PlacePopover],
  providers: [
    PoiStore,
    ConditionsStore,
    MapLayers,
    {
      provide: LAYERS_CHOICE,
      useValue: { key: 'zonedose.layers.poi', on: ['webcams'] } satisfies LayersChoice,
    },
    // Its own: what is on here is not on every other map
    { provide: POI_CHOICE, useValue: 'zonedose.poi.map' },
    { provide: POI_ON_AT_FIRST, useValue: true },
  ],
  templateUrl: './poi-page.html',
})
export class PoiPage {
  protected readonly store = inject(PoiStore);
  protected readonly layers = inject(MapLayers);
  private readonly terrain = inject(Terrain);

  /** What is under the map: one thing at a time. */
  private readonly under = signal<
    | { show: 'card'; poi: MapPoi }
    | ({ show: 'place' | 'form' } & NewPlace)
    | { show: 'layer'; id: PlaceId }
    | { show: 'saved'; text: string }
    | null
  >(null);
  protected readonly card = computed(() => {
    const under = this.under();
    return under?.show === 'card' ? under.poi : null;
  });
  /** The weather station or the webcam shown, while it is on the map. */
  protected readonly place = computed(() => {
    const under = this.under();
    return under?.show === 'layer'
      ? (this.layers.places().find((p) => p.id === under.id) ?? null)
      : null;
  });
  protected readonly form = computed(() => {
    const under = this.under();
    return under?.show === 'form' ? under : null;
  });
  protected readonly notice = computed(() => {
    const under = this.under();
    return under?.show === 'saved' ? under.text : null;
  });
  /** The place chosen for a new one. */
  protected readonly mark = computed<Place | null>(() => {
    const under = this.under();
    return under?.show === 'place' || under?.show === 'form' ? under.at : null;
  });

  private readonly map = viewChild.required(PoiMap);

  protected readonly ui = {
    alert: ALERT,
    primary: button('primary'),
    secondary: button('secondary'),
  };

  constructor() {
    this.store.loadOwn();
    let opened = false;
    effect(() => {
      // Once, where the person's own are: afterwards the map stays where it is left
      if (!opened && this.map().ready() && this.store.ownState() === 'ready') {
        opened = true;
        if (untracked(this.under) === null) {
          this.map().fit(untracked(this.store.own).map((p): Place => [p.lon, p.lat]));
        }
      }
    });
  }

  protected pick(poi: MapPoi): void {
    this.under.set({ show: 'card', poi });
  }

  /** Shows a weather station or a webcam; pressed again, closes it. */
  protected pickPlace(id: PlaceId): void {
    this.under.set(this.place()?.id === id ? null : { show: 'layer', id });
  }

  protected touch(at: Place): void {
    this.under.set({ show: 'place', at, altitude: null });
  }

  /** Opens the form; the altitude comes meanwhile, if it can be had. */
  protected async write(): Promise<void> {
    const at = this.mark();
    if (!at) {
      return;
    }
    this.under.set({ show: 'form', at, altitude: null });
    const [altitude] = await this.terrain.elevations([at]);
    if (this.form()?.at === at) {
      this.under.set({
        show: 'form',
        at,
        altitude: altitude === null ? null : Math.round(altitude),
      });
    }
  }

  protected saved(name: string): void {
    this.under.set({ show: 'saved', text: savedText(name, this.store.shown().has('mine')) });
  }

  protected close(): void {
    this.under.set(null);
  }

  protected center(poi: Poi): void {
    if (!this.store.shown().has('mine')) {
      this.store.toggle('mine');
    }
    this.pick(fromMine(poi));
    this.map().center([poi.lon, poi.lat]);
  }
}
