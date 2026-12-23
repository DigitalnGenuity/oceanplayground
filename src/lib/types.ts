export type ItemType = 'event' | 'attraction' | 'dining' | 'stay';

export type PriceState = 'free' | 'fixed' | 'range' | 'starting' | 'donation' | 'variable' | 'unknown';
export type PriceUnit =
  | 'adult' | 'child' | 'person' | 'ticket' | 'meal'
  | 'room-night' | 'site-night' | 'group' | 'vehicle';

export interface Price {
  state: PriceState;
  low?: number;
  high?: number;
  currency?: string;
  unit?: PriceUnit;
  /** published: stated by the organizer. estimated: worked out from cited evidence. */
  basis?: 'published' | 'estimated';
  evidence?: string[];
  wording?: string;
  assumptions?: string;
  taxes?: string;
  asOf?: string;
}

export type Lifecycle = 'scheduled' | 'cancelled' | 'rescheduled' | 'ended';

/** The one shape every list, map, search and itinerary works with. */
export interface Item {
  id: string;
  type: ItemType;
  /** Event category or place kind. */
  kind: string;
  title: string;
  slug: string;
  communityId?: string;
  regionId?: string;
  lat?: number;
  lon?: number;
  /** True when the pin marks the community, not the venue. */
  approx?: boolean;
  start?: string;
  end?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  cuisine?: string;
  price: Price;
  url?: string;
  image?: string;
  lifecycle?: Lifecycle;
  archived?: boolean;
  curated?: boolean;
}

export interface NewsItem {
  id: string; title: string; publisher: string; date: string; url: string;
  communityIds: string[]; topic: string; summary?: string;
}
export interface JobItem {
  id: string; title: string; employer: string; communityId?: string; regionId?: string;
  posted: string; closes?: string; pay?: string; sector: string; url: string; publisher: string;
}
export interface Community {
  id: string; name: string; slug: string; county: string; regionId: string;
  aliases?: string[]; lat?: number; lon?: number;
}
export interface Region { id: string; name: string; slug: string; counties: string[] }
export interface Geo { communities: Community[]; regions: Region[] }
