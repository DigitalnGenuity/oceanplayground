import type { ItemType } from './types.ts';

export const EVENT_KINDS: Record<string, string> = {
  music: 'Music', arts: 'Arts & performance', family: 'Family', festivals: 'Festivals & community', markets: 'Markets',
  food: 'Food & drink', outdoors: 'Outdoors', history: 'History & culture', sports: 'Sports & recreation',
};
export const ATTRACTION_KINDS: Record<string, string> = {
  museum: 'Museums', historic: 'Historic sites', lighthouse: 'Lighthouses', beach: 'Beaches', park: 'Parks', trail: 'Trails & falls',
  garden: 'Gardens', wildlife: 'Wildlife', gallery: 'Galleries', market: 'Farmers’ markets', drinks: 'Wineries & breweries',
  tour: 'Tours', recreation: 'Skating, skiing & play',
};
export const KIND_ONE: Record<string, string> = {
  museum: 'Museum', historic: 'Historic site', lighthouse: 'Lighthouse', beach: 'Beach', park: 'Park', trail: 'Trail', garden: 'Garden',
  wildlife: 'Wildlife', gallery: 'Gallery', market: 'Farmers’ market', drinks: 'Winery or brewery', tour: 'Tour', recreation: 'Recreation',
  restaurant: 'Restaurant',
};
export const STAY_KINDS: Record<string, string> = {
  hotel: 'Hotels', inn: 'Inns', bnb: 'B&Bs', motel: 'Motels', cottage: 'Cottages', campground: 'Campgrounds', lodge: 'Lodges', resort: 'Resorts', hostel: 'Hostels',
};
const STAY_ONE: Record<string, string> = {
  hotel: 'Hotel', inn: 'Inn', bnb: 'B&B', motel: 'Motel', cottage: 'Cottage', campground: 'Campground', lodge: 'Lodge', resort: 'Resort', hostel: 'Hostel',
};
export const kindLabel = (type: ItemType, kind: string, cuisine?: string) =>
  type === 'event' ? EVENT_KINDS[kind] ?? 'Event' : type === 'dining' ? cuisine || 'Restaurant' : type === 'stay' ? STAY_ONE[kind] ?? 'Stay' : KIND_ONE[kind] ?? 'Attraction';
export const kindsFor = (type: ItemType) => (type === 'event' ? EVENT_KINDS : type === 'attraction' ? ATTRACTION_KINDS : type === 'stay' ? STAY_KINDS : {});
export const TYPE_ONE: Record<ItemType, string> = { event: 'Event', attraction: 'Attraction', dining: 'Dining', stay: 'Stay' };
export const TYPE_MANY: Record<ItemType, string> = { event: 'Events', attraction: 'Attractions', dining: 'Dining', stay: 'Stays' };

export const LEGACY_CATEGORY: Record<string, string> = {
  'Music': 'music', 'Stage': 'arts', 'Family': 'family', 'Lights & festivals': 'festivals', 'Markets': 'markets', 'Food & drink': 'food',
};
export const TOPICS = ['Community', 'Government', 'Police & courts', 'Getting around', 'Economy', 'Health', 'Education', 'Weather', 'Environment'];
export const SECTORS = ['Health & care', 'Trades & industry', 'Office & government', 'Food & retail', 'Professional'];
export const itemUrl = (i: { type: ItemType; slug: string }) =>
  `/${i.type === 'event' ? 'event' : i.type === 'attraction' ? 'attraction' : 'place'}/${i.slug}/`;
