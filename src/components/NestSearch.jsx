import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, MapPin, X } from 'lucide-react';
import { searchPlaces } from '../services/placeSearch';
import { getNestStatus } from '../nestStatus';
import './NestSearch.css';

const distanceFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const MAX_NAME_RESULTS = 8;

function normalizeName(text) {
    return text.toLocaleLowerCase('de').replaceAll('ß', 'ss')
        .normalize('NFD').replace(/\p{M}/gu, '');
}

function formatDistance(meters) {
    if (meters < 1000) return `${Math.round(meters)} m`;
    return `${distanceFormat.format(meters / 1000)} km`;
}

export default function NestSearch({
    nests, nearbyNests, place, radius, onPlaceChange, onNestSelect, onClose
}) {
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);
    const [lookup, setLookup] = useState({ status: 'idle' });
    const container = useRef(null);
    const input = useRef(null);
    const pending = useRef(null);
    const trimmedQuery = query.trim();
    const terms = normalizeName(trimmedQuery).split(/\s+/);
    const nameMatches = trimmedQuery ? nests.filter(nest => {
        const name = normalizeName(nest.name || '');
        return !nest.isLoading && terms.every(term => name.includes(term));
    }).slice(0, MAX_NAME_RESULTS) : [];

    useEffect(() => {
        input.current?.focus();
        const handleOutsidePointer = event => {
            if (!container.current?.contains(event.target)) setOpen(false);
        };
        document.addEventListener('pointerdown', handleOutsidePointer);
        return () => {
            document.removeEventListener('pointerdown', handleOutsidePointer);
            const controller = pending.current;
            pending.current = null;
            controller?.abort();
        };
    }, []);

    function updateQuery(value) {
        pending.current?.abort();
        pending.current = null;
        setQuery(value);
        setLookup({ status: 'idle' });
        setOpen(true);
        if (place) onPlaceChange(null);
    }

    function selectPlace(nextPlace) {
        const searchHasFocus = container.current?.contains(document.activeElement);
        setLookup({ status: 'idle' });
        setQuery(nextPlace.name);
        onPlaceChange(nextPlace);
        if (searchHasFocus) input.current?.focus();
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (trimmedQuery.length < 2 || pending.current) return;

        if (place) onPlaceChange(null);
        const controller = new AbortController();
        pending.current = controller;
        const timeout = setTimeout(() => controller.abort(), 8000);
        setOpen(true);
        setLookup({ status: 'loading' });
        try {
            const places = await searchPlaces(trimmedQuery, controller.signal);
            if (pending.current !== controller || controller.signal.aborted) return;
            if (places.length === 1) selectPlace(places[0]);
            else setLookup({ status: 'ready', places });
        } catch {
            if (pending.current === controller) setLookup({ status: 'error' });
        } finally {
            clearTimeout(timeout);
            if (pending.current === controller) pending.current = null;
        }
    }

    function selectNest(nest) {
        setOpen(false);
        onNestSelect(nest);
    }

    const showResults = open && (trimmedQuery || place);
    const nestMatches = place ? nearbyNests : nameMatches.map(nest => ({ nest }));

    return (
        <section
            ref={container}
            className="nest-search"
            aria-label="Nester und Orte suchen"
            onFocus={() => setOpen(true)}
            onBlur={event => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
            }}
            onKeyDown={event => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    if (showResults) setOpen(false);
                    else onClose();
                }
            }}
        >
            <form className="nest-search-form" role="search" onSubmit={handleSubmit}>
                <button type="button" className="nest-search-icon" aria-label="Suche schließen" onClick={onClose}>
                    <ArrowLeft size={20} aria-hidden="true" />
                </button>
                <input
                    ref={input}
                    type="text"
                    aria-label="Nestname, Stadtteil oder Ort"
                    placeholder="Nest, Stadtteil, Ort"
                    autoComplete="off"
                    maxLength={150}
                    value={query}
                    onChange={event => updateQuery(event.target.value)}
                    onClick={() => setOpen(true)}
                />
                {query && (
                    <button type="button" className="nest-search-icon" aria-label="Suche leeren" onClick={() => {
                        updateQuery('');
                        input.current?.focus();
                    }}>
                        <X size={18} aria-hidden="true" />
                    </button>
                )}
                <button className="nest-search-submit" disabled={trimmedQuery.length < 2 || lookup.status === 'loading'}>
                    Ort suchen
                </button>
            </form>

            {showResults && (
                <div className="nest-search-results">
                    <div className="nest-search-message" role="status">
                        {place && `${nestMatches.length} ${nestMatches.length === 1 ? 'Nest' : 'Nester'} im Umkreis von ${formatDistance(radius)} um ${place.name} (Luftlinie)`}
                        {lookup.status === 'loading' && 'Orte werden gesucht …'}
                        {lookup.status === 'error' && 'Die Ortssuche ist gerade nicht erreichbar. Bitte versuche es erneut.'}
                        {lookup.status === 'ready' && !lookup.places.length && 'Kein passender Ort gefunden.'}
                        {!place && lookup.status === 'idle' && !nestMatches.length && 'Kein Nestname gefunden. Für Stadtteile oder Adressen „Ort suchen“ wählen.'}
                    </div>
                    {lookup.status === 'ready' && lookup.places.length > 0 && (
                        <>
                            <h2>Ort auswählen</h2>
                            <ul>
                                {lookup.places.map(result => (
                                    <li key={`${result.lat},${result.lng},${result.name}`}>
                                        <button type="button" className="nest-search-result" onClick={() => selectPlace(result)}>
                                            <MapPin size={18} aria-hidden="true" />
                                            <span>
                                                <strong>{result.name}</strong>
                                                {result.context && <small>{result.context}</small>}
                                            </span>
                                            <ChevronRight size={16} aria-hidden="true" />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                            <a className="nest-search-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                                Ortsdaten © OpenStreetMap
                            </a>
                        </>
                    )}
                    {nestMatches.length > 0 && (
                        <>
                            {!place && <h2>Passende Nester</h2>}
                            <ul>
                                {nestMatches.map(({ nest, distance }) => (
                                    <li key={nest.id}>
                                        <button type="button" className="nest-search-result" onClick={() => selectNest(nest)}>
                                            <MapPin size={18} aria-hidden="true" />
                                            <span>
                                                <strong>{nest.name || 'Nest ohne Namen'}</strong>
                                                <small>{getNestStatus(nest)}</small>
                                            </span>
                                            {place ? <small>{formatDistance(distance)}</small> : <ChevronRight size={16} aria-hidden="true" />}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </div>
            )}
        </section>
    );
}
