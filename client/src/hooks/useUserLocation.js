import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'heyciti_location';
const DEFAULT_LOCATION = { mode: 'manual', city: 'Dallas', stateCode: 'TX' };
export const RADIUS_OPTIONS = [10, 25, 50];

// Reads the saved location. "chosen" is false until the person picks one,
// which is how the dashboard knows whether to offer turning on location.
function loadLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.mode === 'geo' || saved?.mode === 'manual') return { ...saved, chosen: true };
  } catch {
    // ignore bad data and fall back to the default
  }
  return { ...DEFAULT_LOCATION, chosen: false };
}

function saveLocation(location) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(location));
  } catch {
    // storage can be blocked (private windows); the location still works for this visit
  }
}

// Turns coordinates into a city and state code for the location pill, using
// OpenStreetMap's Nominatim service. Only a rounded position (about 1 km) is sent.
// Returns null when it can't tell, and the pill falls back to "Current location".
async function lookupPlace(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&accept-language=en&lat=${lat.toFixed(2)}&lon=${lng.toFixed(2)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const { address } = await res.json();
    if (!address) return null;

    const city = address.city || address.town || address.village || address.hamlet || address.municipality || address.county;
    if (!city) return null;

    // "US-TX" -> "TX"
    const iso = address['ISO3166-2-lvl4'] || '';
    const stateCode = iso.startsWith('US-') ? iso.slice(3) : '';
    return { city, stateCode };
  } catch {
    return null;
  }
}

// Plain-language messages for the browser's geolocation error codes.
const GEO_ERRORS = {
  1: "Location access is blocked. Allow it in your browser's site settings, or enter a city instead.",
  2: "We couldn't figure out where you are right now. Try again or enter a city.",
  3: 'Finding your location took too long. Try again or enter a city.',
};

// Where to search for events: the browser's location ("geo") or a city the
// person typed ("manual"). Returns the search params for the backend.
export default function useUserLocation() {
  const [location, setLocation] = useState(loadLocation);
  const [status, setStatus] = useState('idle'); // idle | locating | error
  const [error, setError] = useState('');

  const update = useCallback((next) => {
    saveLocation(next);
    setLocation({ ...next, chosen: true });
  }, []);

  // Adds the city name to a saved geo location, as long as it is still the same position.
  const applyPlace = useCallback((lat, lng, place) => {
    setLocation((prev) => {
      if (prev.mode !== 'geo' || prev.lat !== lat || prev.lng !== lng) return prev;
      const next = { ...prev, city: place.city, stateCode: place.stateCode };
      saveLocation(next);
      return next;
    });
  }, []);

  const requestGeo = useCallback(() => {
    if (!navigator.geolocation) {
      setStatus('error');
      setError("This browser doesn't support location. Enter a city instead.");
      return;
    }

    setStatus('locating');
    setError('');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setStatus('idle');
        // 4 decimal places is about 11 meters, plenty for finding events
        const lat = Number(position.coords.latitude.toFixed(4));
        const lng = Number(position.coords.longitude.toFixed(4));
        update({ mode: 'geo', lat, lng, radius: location.radius || 25 });

        // Look up the city name in the background; the pill updates when it arrives.
        lookupPlace(lat, lng).then((place) => {
          if (place) applyPlace(lat, lng, place);
        });
      },
      (err) => {
        setStatus('error');
        setError(GEO_ERRORS[err.code] || GEO_ERRORS[2]);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 }
    );
  }, [update, applyPlace, location.radius]);

  const setManual = useCallback(
    (city, stateCode) => {
      setStatus('idle');
      setError('');
      update({ mode: 'manual', city: city.trim() || DEFAULT_LOCATION.city, stateCode: stateCode.trim().toUpperCase().slice(0, 2) });
    },
    [update]
  );

  const setRadius = useCallback((radius) => update({ ...location, radius }), [update, location]);

  // If the person has never picked a location but already allowed location
  // access for this site, use it right away without showing a prompt.
  useEffect(() => {
    if (location.chosen || !navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((result) => {
        if (result.state === 'granted') requestGeo();
      })
      .catch(() => {});
    // Only check once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isGeo = location.mode === 'geo';

  return {
    location,
    isGeo,
    status,
    error,
    requestGeo,
    setManual,
    setRadius,
    // Params for /api/events/search
    params: isGeo ? { lat: location.lat, lng: location.lng, radius: location.radius || 25 } : { city: location.city, stateCode: location.stateCode },
    // Short label for buttons, and the words that follow "Events" in headings
    // In geo mode the pill shows the city once it has been looked up, and "Current location" until then.
    label: isGeo
      ? location.city
        ? [location.city, location.stateCode].filter(Boolean).join(', ')
        : `Current location \u00b7 ${location.radius || 25} mi`
      : [location.city, location.stateCode].filter(Boolean).join(', '),
    headingPlace: isGeo ? 'Near You' : `In ${location.city}`,
  };
}
