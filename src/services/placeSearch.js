const photonUrl = import.meta.env.VITE_PLACE_SEARCH_URL || 'https://photon.komoot.io/api/';
const resultCache = new Map();

export async function searchPlaces(query, signal) {
    const key = query.toLocaleLowerCase('de');
    if (resultCache.has(key)) return resultCache.get(key);

    const url = new URL(photonUrl);
    url.search = new URLSearchParams({
        q: query,
        lat: '53.5511',
        lon: '9.9937',
        zoom: '12',
        lang: 'de',
        limit: '5'
    });

    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error('Ortssuche fehlgeschlagen');

    const data = await response.json();
    const places = data.features.flatMap(({ geometry, properties }) => {
        if (geometry?.type !== 'Point' || !properties) return [];
        const [lng, lat] = geometry.coordinates;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

        const address = [properties.street, properties.housenumber].filter(Boolean).join(' ');
        const name = properties.name || address || properties.city;
        if (!name) return [];
        const context = [...new Set([properties.district, properties.city, properties.state])]
            .filter(part => part && part !== name)
            .join(', ');

        return [{ name, context, lat, lng }];
    });

    if (resultCache.size >= 32) resultCache.delete(resultCache.keys().next().value);
    resultCache.set(key, places);
    return places;
}
